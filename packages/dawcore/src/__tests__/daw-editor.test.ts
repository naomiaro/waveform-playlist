import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import { installSpecs } from '../../../../scripts/build/install-specs.mjs';
import { makeFakeAdapter, mountEditor, stubTrackRowRects } from './helpers/editor-harness';
import { probeListeners, type ListenerProbe } from './helpers/listener-probe';
import type { DawEditorElement } from '../elements/daw-editor';

// What each dawcore hint names (#884): a caret on the version in the manifests
// where dawcore's peer floor admits it, else the peer range; playout (no peer) a caret.
const specs = installSpecs('dawcore', ['@waveform-playlist/playout']);

beforeAll(async () => {
  await import('../elements/daw-clip');
  await import('../elements/daw-track');
  await import('../elements/daw-editor');
});

describe('DawEditorElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-editor')).toBeDefined();
  });

  it('reflects attribute defaults', () => {
    const el = document.createElement('daw-editor') as any;
    expect(el.samplesPerPixel).toBe(1024);
    expect(el.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
    expect(el.timescale).toBe(false);
    expect(el.mono).toBe(false);
  });

  describe('snapTo (#1139)', () => {
    it("is 'off' by default and takes every SnapTo value, from the attribute too", () => {
      const el = document.createElement('daw-editor') as DawEditorElement;
      expect(el.snapTo).toBe('off');
      el.setAttribute('snap-to', '1/64T');
      expect(el.snapTo).toBe('1/64T');
      el.snapTo = 'millisecond';
      expect(el.snapTo).toBe('millisecond');
    });

    it("removing the attribute, null and undefined are 'off', without a warning", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const el = document.createElement('daw-editor') as DawEditorElement;
      el.setAttribute('snap-to', 'beat');
      el.removeAttribute('snap-to');
      expect(el.snapTo).toBe('off');
      el.snapTo = 'bar';
      el.snapTo = null as never;
      expect(el.snapTo).toBe('off');
      el.snapTo = 'bar';
      el.snapTo = undefined as never;
      expect(el.snapTo).toBe('off');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('an unknown value is kept, warned once per value, and snaps nothing', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { snapSecondsAt } = await import('../interactions/snap-position');
      const el = document.createElement('daw-editor') as DawEditorElement;
      el.snapTo = 'nope' as never;
      el.snapTo = 'nope' as never;
      el.setAttribute('snap-to', 'nope');
      expect(el.snapTo).toBe('nope');
      expect(snapSecondsAt(el, 1.234)).toBe(1.234);
      el.snapTo = true as never;
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages).toEqual([
        '[dawcore] daw-editor: snap-to the string "nope" is not a snap value; snapping is off.',
        '[dawcore] daw-editor: snap-to a value of type boolean is not a snap value; snapping is off.',
      ]);
      warn.mockRestore();
    });

    it('a time value snaps through the editor itself in time mode', async () => {
      const { snapSecondsAt } = await import('../interactions/snap-position');
      const el = document.createElement('daw-editor') as DawEditorElement;
      el.snapTo = 'decisecond';
      expect(snapSecondsAt(el, 1.234)).toBeCloseTo(1.2, 12);
    });
  });

  it('samplesPerPixel set to NaN draws the default, 1024, with a warning (the native rule, #980)', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-editor') as any;
    el.samplesPerPixel = 512;
    el.samplesPerPixel = NaN;
    expect(el.samplesPerPixel).toBe(1024);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('samplesPerPixel set to zero or a negative value draws the default, 1024', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-editor') as any;
    el.samplesPerPixel = 512;
    el.samplesPerPixel = 0;
    expect(el.samplesPerPixel).toBe(1024);
    el.samplesPerPixel = 512;
    el.samplesPerPixel = -1;
    expect(el.samplesPerPixel).toBe(1024);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });

  it('samplesPerPixel setter clamps to _minSamplesPerPixel synchronously', () => {
    const el = document.createElement('daw-editor') as any;
    el._minSamplesPerPixel = 256;
    el.samplesPerPixel = 128;
    // Should read back as clamped value immediately (no async)
    expect(el.samplesPerPixel).toBe(256);
  });

  it('samplesPerPixel setter allows values at or above _minSamplesPerPixel', () => {
    const el = document.createElement('daw-editor') as any;
    el._minSamplesPerPixel = 256;
    el.samplesPerPixel = 256;
    expect(el.samplesPerPixel).toBe(256);
    el.samplesPerPixel = 1024;
    expect(el.samplesPerPixel).toBe(1024);
  });

  it('samplesPerPixel setter has no limit when _minSamplesPerPixel is 0', () => {
    const el = document.createElement('daw-editor') as any;
    expect(el._minSamplesPerPixel).toBe(0);
    el.samplesPerPixel = 64;
    expect(el.samplesPerPixel).toBe(64);
  });

  it('exposes playback methods', () => {
    const el = document.createElement('daw-editor') as any;
    expect(typeof el.play).toBe('function');
    expect(typeof el.pause).toBe('function');
    expect(typeof el.stop).toBe('function');
    expect(typeof el.seekTo).toBe('function');
  });

  it('uses Shadow DOM', () => {
    const el = document.createElement('daw-editor') as any;
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
    document.body.removeChild(el);
  });

  it('discovers child daw-track elements', async () => {
    const el = document.createElement('daw-editor') as any;
    const track = document.createElement('daw-track');
    track.setAttribute('name', 'Test Track');
    el.appendChild(track);
    document.body.appendChild(el);

    // Wait for Lit to update and MutationObserver to fire
    await new Promise((r) => setTimeout(r, 50));

    // Editor should have discovered the track
    expect(el.tracks.length).toBe(1);
    expect(el.tracks[0].name).toBe('Test Track');

    document.body.removeChild(el);
  });

  it('attaches AudioResumeController listeners when eager-resume is set', async () => {
    const el = document.createElement('daw-editor') as any;
    el.setAttribute('eager-resume', '');
    const spy = vi.spyOn(el, 'addEventListener');
    document.body.appendChild(el);

    // Wait for Lit update cycle + rAF
    await new Promise((r) => setTimeout(r, 50));

    const captureListeners = spy.mock.calls.filter(([, , opts]) => (opts as any)?.capture === true);
    expect(captureListeners.length).toBeGreaterThanOrEqual(2);

    document.body.removeChild(el);
    spy.mockRestore();
  });

  it('does not attach listeners when eager-resume is not set', async () => {
    const el = document.createElement('daw-editor') as any;
    const spy = vi.spyOn(el, 'addEventListener');
    document.body.appendChild(el);

    await new Promise((r) => setTimeout(r, 50));

    const captureListeners = spy.mock.calls
      .filter(([type]) => type === 'pointerdown' || type === 'keydown')
      .filter(([, , opts]) => (opts as any)?.capture === true);
    expect(captureListeners.length).toBe(0);

    document.body.removeChild(el);
    spy.mockRestore();
  });

  it('effectiveSampleRate defaults to sampleRate property', () => {
    const el = document.createElement('daw-editor') as any;
    expect(el.effectiveSampleRate).toBe(48000);
  });

  describe('adapter pluggability', () => {
    it('throws when _ensureEngine is called without adapter', async () => {
      const editor = document.createElement('daw-editor') as any;
      document.body.appendChild(editor);
      await expect(editor._ensureEngine()).rejects.toThrow('No PlayoutAdapter set');
      editor.remove();
    });

    it('names an adapter package of each kind with the range built in', () => {
      const editor = document.createElement('daw-editor');
      expect(() => editor.audioContext).toThrow(`npm install "${specs['@dawcore/transport']}"`);
      expect(() => editor.audioContext).toThrow(
        `npm install "${specs['@waveform-playlist/playout']}"`
      );
    });

    it('audioContext getter throws without adapter', () => {
      const editor = document.createElement('daw-editor') as any;
      expect(() => editor.audioContext).toThrow('No PlayoutAdapter set');
    });

    it('rejects adapter with closed AudioContext', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = { audioContext: { state: 'closed', sampleRate: 48000 } };
      expect(editor.adapter).toBeNull();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('already closed'));
      warnSpy.mockRestore();
    });

    it('warns when adapter set after engine is built', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      // The first adapter builds the engine at connect (#848); a second one warns.
      const editor = (await mountEditor()) as any;
      expect(editor.engine).not.toBeNull();
      editor.adapter = makeFakeAdapter().adapter;
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('adapter set after engine is built')
      );
      editor.remove();
      warnSpy.mockRestore();
    });
  });

  it('passes eager-resume="document" to controller target', async () => {
    const docSpy = vi.spyOn(document, 'addEventListener');
    const el = document.createElement('daw-editor') as any;
    el.setAttribute('eager-resume', 'document');
    document.body.appendChild(el);

    await new Promise((r) => setTimeout(r, 50));

    const docCapture = docSpy.mock.calls.filter(
      ([type, , opts]) =>
        (type === 'pointerdown' || type === 'keydown') && (opts as any)?.capture === true
    );
    expect(docCapture.length).toBeGreaterThanOrEqual(2);

    document.body.removeChild(el);
    docSpy.mockRestore();
  });
});

describe('DawEditorElement: the listeners of a connection (D8, #848)', () => {
  const TYPES = [
    'daw-track-connected',
    'daw-track-update',
    'daw-clip-connected',
    'daw-annotation-track-connected',
    'daw-annotation-select',
  ];

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('go when it disconnects and come back on a reconnect', async () => {
    const onWindow = probeListeners(window);
    let onEditor: ListenerProbe | null = null;
    const editor = await mountEditor({
      before: (e) => {
        onEditor = probeListeners(e);
      },
    });
    const live = () => [onWindow.live('keydown'), ...TYPES.map((t) => onEditor!.live(t))];
    const connected = live();
    expect(connected.every((n) => n >= 1)).toBe(true);
    editor.remove();
    expect(live()).toEqual(connected.map(() => 0));
    document.body.appendChild(editor);
    expect(live()).toEqual(connected);
    editor.remove();
    expect(live()).toEqual(connected.map(() => 0));
  });

  it('a removed editor does not begin a reorder drag or answer an Escape; a reconnected one does', async () => {
    stubTrackRowRects();
    const editor = await mountEditor({
      html: '<daw-track id="kick" name="Kick" kind="midi"></daw-track>',
      before: (e) => e.setAttribute('track-reordering', ''),
    });
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    const trackId = editor.tracks[0].trackId;
    const drag = (editor as unknown as { _trackReorderDrag: { isActive: boolean } })
      ._trackReorderDrag;
    const grip = document.createElement('button');
    document.body.appendChild(grip);
    const cancel = vi.spyOn(editor, '_cancelDrags');
    const grab = () => {
      editor._beginTrackReorder(
        trackId,
        new PointerEvent('pointerdown', { pointerId: 1, clientY: 10, cancelable: true }),
        grip
      );
      grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 20 }));
    };
    const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    editor.remove();
    cancel.mockClear(); // the disconnect cancels the drags itself
    grab();
    expect(drag.isActive).toBe(false);
    escape();
    expect(cancel).not.toHaveBeenCalled();
    document.body.appendChild(editor);
    await editor.updateComplete;
    grab();
    expect(drag.isActive).toBe(true);
    escape();
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(drag.isActive).toBe(false);
  });
});
