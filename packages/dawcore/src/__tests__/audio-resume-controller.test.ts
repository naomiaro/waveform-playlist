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

/** An input event with the fields the browser gives it. */
const press = (type: string, fields: object = {}) =>
  Object.assign(new Event(type, { bubbles: true }), fields);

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

    host.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));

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

    child.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('resumes suspended AudioContext on first keydown', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(press('keydown', { key: 'a' }));

    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  /** The controller on `host`, listening on it. */
  const attach = () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();
    return controller;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  // The HTML standard, "activation triggering input event".
  it.each([
    ['a mouse button that goes down', 'pointerdown', { pointerType: 'mouse' }],
    ['the same without pointer events', 'mousedown', {}],
    ['a finger that is lifted', 'pointerup', { pointerType: 'touch' }],
    ['a pen that is lifted', 'pointerup', { pointerType: 'pen' }],
    ['a finger without pointer events', 'touchend', {}],
    ['a key', 'keydown', { key: 'Enter' }],
  ])('resumes at %s', (_name, type, fields) => {
    attach();
    host.dispatchEvent(press(type, fields));
    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it.each([
    ['a finger that goes down', 'pointerdown', { pointerType: 'touch' }],
    ['a pen that goes down', 'pointerdown', { pointerType: 'pen' }],
    ['a mouse button that is let go', 'pointerup', { pointerType: 'mouse' }],
    ['Escape', 'keydown', { key: 'Escape' }],
  ])('waits for the next event after %s: the browser lets no audio start by it', (_n, type, f) => {
    attach();
    host.dispatchEvent(press(type, f));
    expect(host.audioContext.resume).not.toHaveBeenCalled();
    host.dispatchEvent(press('pointerup', { pointerType: 'touch' }));
    expect(host.audioContext.resume).toHaveBeenCalledOnce();
  });

  it('listens until the context runs, and then no more', async () => {
    const context = host.audioContext;
    let start = () => {};
    // As the browser: a refused `resume()` never settles.
    context.resume.mockImplementationOnce(() => new Promise(() => {}));
    context.resume.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          start = () => {
            context.state = 'running';
            resolve();
          };
        })
    );
    attach();
    host.dispatchEvent(press('keydown', { key: 'a' }));
    host.dispatchEvent(press('mousedown'));
    expect(context.resume).toHaveBeenCalledTimes(2);
    start();
    await settle();
    // The page suspends it: that is the page's to take back.
    context.state = 'suspended';
    host.dispatchEvent(press('mousedown'));
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it('goes on listening where the resume settled and the context does not run', async () => {
    attach();
    host.dispatchEvent(press('mousedown'));
    await settle();
    host.dispatchEvent(press('mousedown'));
    expect(host.audioContext.resume).toHaveBeenCalledTimes(2);
  });

  it('a resume from before the element left and came back does not end the new listeners', async () => {
    const context = host.audioContext;
    let settleFirst = () => {};
    context.resume.mockImplementationOnce(
      () => new Promise<void>((resolve) => (settleFirst = resolve))
    );
    const controller = attach();
    host.dispatchEvent(press('mousedown'));
    controller.hostDisconnected();
    controller.hostConnected();
    flushRaf();
    context.state = 'running';
    settleFirst();
    await settle();
    context.state = 'suspended';
    host.dispatchEvent(press('mousedown'));
    expect(context.resume).toHaveBeenCalledTimes(2);
  });

  it('a closed context ends it, with one warning', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    host.audioContext.state = 'closed';
    attach();
    host.dispatchEvent(press('mousedown'));
    host.dispatchEvent(press('mousedown'));
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('is closed'));
    warnSpy.mockRestore();
  });

  it('skips resume when AudioContext is already running', () => {
    const ctx = createMockAudioContext('running');
    host = createMockHost(ctx);
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    host.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));

    expect(ctx.resume).not.toHaveBeenCalled();
  });

  it('removes listeners on hostDisconnected before any event fires', () => {
    const controller = new AudioResumeController(host);
    controller.target = '';
    controller.hostConnected();
    flushRaf();

    controller.hostDisconnected();
    host.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));
    host.dispatchEvent(press('keydown', { key: 'a' }));

    expect(host.audioContext.resume).not.toHaveBeenCalled();
  });

  it('attaches to document when target is "document"', () => {
    const docSpy = vi.spyOn(document, 'addEventListener');
    const controller = new AudioResumeController(host);
    controller.target = 'document';
    controller.hostConnected();
    flushRaf();

    document.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));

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

    host.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));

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

  it('waits for an adapter: a press before there is one is not the last', () => {
    const { audioContext } = host;
    let isSet = false;
    Object.defineProperty(host, 'audioContext', {
      get() {
        if (!isSet) throw new Error('No PlayoutAdapter set on <daw-editor>.');
        return audioContext;
      },
    });
    attach();
    host.dispatchEvent(press('mousedown'));
    isSet = true;
    host.dispatchEvent(press('mousedown'));
    expect(audioContext.resume).toHaveBeenCalledOnce();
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

    throwHost.dispatchEvent(press('pointerdown', { pointerType: 'mouse' }));
    throwHost.dispatchEvent(press('keydown', { key: 'a' }));

    expect(warnSpy).toHaveBeenCalledTimes(1);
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
    // One for each event, of one connect.
    const types = captureListeners.map(([type]) => type);
    expect(types).toContain('touchend');
    expect(new Set(types).size).toBe(types.length);
  });
});
