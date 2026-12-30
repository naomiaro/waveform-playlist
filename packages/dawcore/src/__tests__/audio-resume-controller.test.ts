import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

import { AudioResumeController } from '../controllers/audio-resume-controller';

let rafCallbacks: Array<(time: number) => void>;

function createMockAudioContext(state: AudioContextState = 'suspended') {
  return {
    state,
    sampleRate: 48000,
    resume: vi.fn(() => Promise.resolve()),
  } as unknown as AudioContext;
}

function createMockHost(audioContext?: AudioContext) {
  const ctx = audioContext ?? createMockAudioContext();
  const el = document.createElement('div');
  document.body.appendChild(el);
  Object.assign(el, {
    addController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
    audioContext: ctx,
  });
  return el as any;
}

function flushRaf() {
  const cbs = rafCallbacks.splice(0);
  cbs.forEach((cb) => cb(performance.now()));
}

describe('AudioResumeController', () => {
  let host: any;

  beforeEach(() => {
    vi.clearAllMocks();
    rafCallbacks = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: (time: number) => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      })
    );
    host = createMockHost();
  });

  afterEach(() => {
    host.remove();
    vi.unstubAllGlobals();
  });

  it('skips listener attachment when target is undefined (inert mode)', () => {
    const addSpy = vi.spyOn(host, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.hostConnected();
    flushRaf();

    expect(addSpy).not.toHaveBeenCalled();
  });

  // WebKit's is `interrupted` before a click.
  it.each(['suspended', 'interrupted'])('resumes a context that is %s on pointerdown', (state) => {
    host.audioContext.state = state;
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('listens in the capture phase: a child that stops propagation still resumes', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();
    const child = document.createElement('button');
    child.addEventListener('pointerdown', (e) => e.stopPropagation());
    host.appendChild(child);

    child.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('resumes suspended AudioContext on first keydown', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(new Event('keydown', { bubbles: true }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('only resumes once (second event is no-op)', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    host.dispatchEvent(new Event('keydown', { bubbles: true }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('skips resume when AudioContext is already running', () => {
    const ctx = createMockAudioContext('running');
    host = createMockHost(ctx);
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it('removes listeners on hostDisconnected before any event fires', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    controller.hostDisconnected();
    host.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    host.dispatchEvent(new Event('keydown', { bubbles: true }));

    expect(host.audioContext.resume).not.toHaveBeenCalled();
  });

  it('attaches to document when target is "document"', () => {
    const docSpy = vi.spyOn(document, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.target = 'document';
    controller.hostConnected();
    flushRaf();

    document.dispatchEvent(new Event('pointerdown'));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
    docSpy.mockRestore();
  });

  it('resolves CSS selector target', () => {
    const target = document.createElement('div');
    target.id = 'audio-scope';
    document.body.appendChild(target);

    const targetSpy = vi.spyOn(target, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.target = '#audio-scope';
    controller.hostConnected();
    flushRaf();

    expect(targetSpy.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true);

    target.remove();
    targetSpy.mockRestore();
  });

  it('falls back to host when selector does not match', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const hostSpy = vi.spyOn(host, 'addEventListener');

    const controller = new AudioResumeController(host);
    controller.target = '#nonexistent';
    controller.hostConnected();
    flushRaf();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('#nonexistent'));
    expect(hostSpy.mock.calls.some(([type]) => type === 'pointerdown')).toBe(true);

    warnSpy.mockRestore();
    hostSpy.mockRestore();
  });

  it('skips attachment when host is disconnected before rAF fires', () => {
    const addSpy = vi.spyOn(host, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();

    host.remove();
    flushRaf();

    const captureListeners = addSpy.mock.calls.filter(
      ([, , opts]) => (opts as any)?.capture === true
    );
    expect(captureListeners.length).toBe(0);
  });

  it('logs warning when context.resume() rejects', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host.audioContext.resume.mockRejectedValueOnce(new Error('Context closed'));

    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    await new Promise((r) => setTimeout(r, 0));

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('eager resume failed'));
    warnSpy.mockRestore();
  });

  it('warns and becomes inert on invalid CSS selector', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const addSpy = vi.spyOn(host, 'addEventListener');

    const controller = new AudioResumeController(host);
    controller.target = '[invalid';
    controller.hostConnected();
    flushRaf();

    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('failed to resolve target'));
    const captureListeners = addSpy.mock.calls.filter(
      ([, , opts]) => (opts as any)?.capture === true
    );
    expect(captureListeners.length).toBe(0);

    warnSpy.mockRestore();
  });

  it('removes listeners and returns when audioContext throws "No PlayoutAdapter set"', () => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    Object.defineProperties(el, {
      addController: { value: vi.fn() },
      requestUpdate: { value: vi.fn() },
      updateComplete: { value: Promise.resolve(true) },
      audioContext: {
        get() {
          reads++;
          throw new Error('No PlayoutAdapter set on <daw-editor>.');
        },
      },
    });
    let reads = 0;
    const throwHost = el as any;

    const controller = new AudioResumeController(throwHost);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    throwHost.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    expect(reads).toBe(1);
    // The other gesture's listener went too: a key press reads nothing.
    throwHost.dispatchEvent(new Event('keydown', { bubbles: true }));
    expect(reads).toBe(1);
    throwHost.remove();
  });

  it('logs warning for unexpected audioContext errors', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('div');
    document.body.appendChild(el);
    Object.defineProperties(el, {
      addController: { value: vi.fn() },
      requestUpdate: { value: vi.fn() },
      updateComplete: { value: Promise.resolve(true) },
      audioContext: {
        get() {
          throw new TypeError('Cannot read properties of undefined');
        },
      },
    });
    const throwHost = el as any;

    const controller = new AudioResumeController(throwHost);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    throwHost.dispatchEvent(new Event('pointerdown', { bubbles: true }));

    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('unexpected error accessing audioContext')
    );
    throwHost.remove();
    warnSpy.mockRestore();
  });

  it('ignores stale rAF from previous hostConnected after disconnect/reconnect', () => {
    const addSpy = vi.spyOn(host, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.target = '';

    controller.hostConnected();
    controller.hostDisconnected();
    controller.hostConnected();
    flushRaf();

    const captureListeners = addSpy.mock.calls.filter(
      ([, , opts]) => (opts as any)?.capture === true
    );
    expect(captureListeners.length).toBe(2);
  });
});
