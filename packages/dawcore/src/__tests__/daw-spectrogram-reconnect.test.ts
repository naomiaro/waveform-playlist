// #1004: a <daw-spectrogram> removed and put back (what a keyed Lit `repeat`
// does when it moves an item) registers canvases with its editor again. Its
// old canvases went to the worker with transferControlToOffscreen and cannot
// be transferred twice, so it registers new ones.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { DawSpectrogramElement } from '../elements/daw-spectrogram';

beforeAll(async () => {
  await import('../elements/daw-spectrogram');
});

let rafCallbacks: Array<(time: number) => void>;
let warn: ReturnType<typeof vi.spyOn>;
function flushRaf() {
  rafCallbacks.splice(0).forEach((cb) => cb(performance.now()));
}

beforeEach(() => {
  rafCallbacks = [];
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((cb: (time: number) => void) => {
      rafCallbacks.push(cb);
      return rafCallbacks.length;
    })
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  // happy-dom has no OffscreenCanvas; a canvas can be transferred once, as in a browser.
  const transferred = new WeakSet<HTMLCanvasElement>();
  vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    if (transferred.has(this)) throw new DOMException('already transferred', 'InvalidStateError');
    transferred.add(this);
    return {} as OffscreenCanvas;
  });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A stand-in for <daw-editor>: the spectrogram lives in its shadow root. */
function mountInEditor() {
  const registered = new Set<string>();
  const editor = document.createElement('daw-editor') as unknown as HTMLElement & {
    _spectrogramRegisterCanvas: (reg: { canvasId: string }) => void;
    _spectrogramUnregisterCanvas: (canvasId: string) => void;
  };
  editor._spectrogramRegisterCanvas = vi.fn((reg: { canvasId: string }) => {
    registered.add(reg.canvasId);
  });
  editor._spectrogramUnregisterCanvas = vi.fn((canvasId: string) => {
    registered.delete(canvasId);
  });
  const shadow = editor.attachShadow({ mode: 'open' });
  const row = document.createElement('div');
  shadow.appendChild(row);
  document.body.appendChild(editor);

  const el = document.createElement('daw-spectrogram') as DawSpectrogramElement;
  el.clipId = 'c1';
  el.length = 1500;
  el.waveHeight = 50;
  row.appendChild(el);
  return { editor, row, el, registered };
}

/** The same canvas objects (toEqual would pass two fresh canvases alike). */
function expectSameCanvases(el: DawSpectrogramElement, canvases: HTMLCanvasElement[]) {
  const now = [...el.shadowRoot!.querySelectorAll('canvas')];
  expect(now).toHaveLength(canvases.length);
  now.forEach((canvas, i) => expect(canvas).toBe(canvases[i]));
}

describe('<daw-spectrogram> put back in its editor (#1004)', () => {
  it('registers its canvases again after a remove and re-insert', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);

    el.remove();
    expect(registered.size).toBe(0);

    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(4);
    expect(el.shadowRoot!.querySelectorAll('canvas')).toHaveLength(2);
  });

  it('removed and put back before its canvases were registered, it registers them once', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    const canvases = [...el.shadowRoot!.querySelectorAll('canvas')];
    el.remove();
    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(2);
    // Never transferred, so the same canvases are kept.
    expectSameCanvases(el, canvases);
    expect(warn).not.toHaveBeenCalled();
  });

  it('its frame firing while it is removed, it registers once when put back, with no warning', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    el.remove();
    flushRaf();
    expect(editor._spectrogramRegisterCanvas).not.toHaveBeenCalled();

    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('its layout changed while it is removed, it registers the new canvases when put back', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    flushRaf();
    el.remove();
    el.length = 2500;
    await el.updateComplete;
    flushRaf();
    const canvases = [...el.shadowRoot!.querySelectorAll('canvas')];
    expect(canvases).toHaveLength(3);

    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1', 'c1-ch0-chunk2']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(5);
    // Made while removed and never transferred: kept, not made again.
    expectSameCanvases(el, canvases);
    expect(warn).not.toHaveBeenCalled();
  });

  it('its layout changed while it is removed before its first frame, it registers when put back', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    el.remove();
    el.length = 2500;
    await el.updateComplete;
    flushRaf();

    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1', 'c1-ch0-chunk2']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('put back once, then removed and put back again before its frame, it keeps its new canvases', async () => {
    const { editor, row, el, registered } = mountInEditor();
    await el.updateComplete;
    flushRaf();
    el.remove();
    row.appendChild(el);
    await el.updateComplete;
    const canvases = [...el.shadowRoot!.querySelectorAll('canvas')];

    el.remove();
    row.appendChild(el);
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(4);
    expectSameCanvases(el, canvases);
    expect(warn).not.toHaveBeenCalled();
  });

  it('two updates before its frame register its canvases once', async () => {
    const { editor, el, registered } = mountInEditor();
    await el.updateComplete;
    el.trackId = 't1';
    await el.updateComplete;
    flushRaf();
    expect([...registered].sort()).toEqual(['c1-ch0-chunk0', 'c1-ch0-chunk1']);
    expect(editor._spectrogramRegisterCanvas).toHaveBeenCalledTimes(2);
    expect(warn).not.toHaveBeenCalled();
  });
});
