import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The worker asks a canvas for its 2d context once and keeps it beside the
 * canvas. Firefox 159 throws on the second `getContext('2d')` of a canvas that
 * was transferred to a worker, after the resize had already cleared it.
 *
 * Drives the real worker module, as worker-render-mapping.test.ts does.
 */

interface FakeContext {
  imageSmoothingEnabled: boolean;
  /** Set by drawImage/putImageData, cleared by a resize: what the canvas shows. */
  picture: 'blank' | 'drawn';
  /** Smoothing at the moment of the last scaled draw. */
  smoothingAtDraw: boolean | null;
  /** False until resetTransform; a test spoils it to see it set again. */
  transformIsIdentity: boolean;
}

interface FakeCanvas {
  width: number;
  height: number;
  getContext: () => unknown;
}

const posted: Array<{ id: string; type: string; cacheKey?: string; error?: string }> = [];
let handler: (e: { data: unknown }) => void;
let cacheKey: string;
let nextRender = 0;

/** A canvas that, as in Firefox 159, gives its context once and then throws. */
function makeCanvas(options: { nullFirst?: boolean } = {}) {
  let asked = 0;
  let size = { width: 0, height: 0 };
  const context: FakeContext & Record<string, unknown> = {
    imageSmoothingEnabled: true,
    picture: 'blank',
    smoothingAtDraw: null,
    transformIsIdentity: true,
    resetTransform: () => {
      context.transformIsIdentity = true;
    },
    clearRect: () => {
      context.picture = 'blank';
    },
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      width,
      height,
    }),
    putImageData: () => {
      context.picture = 'drawn';
    },
    drawImage: () => {
      context.picture = 'drawn';
      context.smoothingAtDraw = context.imageSmoothingEnabled;
    },
  };
  // Setting a size, also the same one, clears the canvas and its context's state.
  const resize = (next: Partial<typeof size>) => {
    size = { ...size, ...next };
    context.picture = 'blank';
    context.imageSmoothingEnabled = true;
  };
  const canvas: FakeCanvas = {
    get width() {
      return size.width;
    },
    set width(width: number) {
      resize({ width });
    },
    get height() {
      return size.height;
    },
    set height(height: number) {
      resize({ height });
    },
    getContext: () => {
      asked += 1;
      if (options.nullFirst) {
        if (asked === 1) return null;
        if (asked === 2) return context;
      } else if (asked === 1) {
        return context;
      }
      throw new Error('Cannot update created context to different thread');
    },
  };
  return { canvas, context, timesAsked: () => asked };
}

const register = (canvasId: string, canvas: FakeCanvas) =>
  handler({ data: { type: 'register-canvas', canvasId, canvas } });

const unregister = (canvasId: string) => handler({ data: { type: 'unregister-canvas', canvasId } });

function draw(
  canvasIds: string[],
  options: {
    width?: number;
    dpr?: number;
    zoom?: number;
    height?: number;
    reportsShown?: boolean;
  } = {}
) {
  const id = `render-${nextRender++}`;
  handler({
    data: {
      type: 'render-chunks',
      id,
      generation: 0,
      cacheKey,
      canvasIds,
      canvasWidths: canvasIds.map(() => options.width ?? 4),
      globalPixelOffsets: canvasIds.map(() => 0),
      canvasHeight: options.height ?? 4,
      devicePixelRatio: options.dpr ?? 1,
      samplesPerPixel: options.zoom ?? 500,
      colorLUT: new Uint8Array(256 * 3),
      frequencyScale: 'mel',
      minFrequency: 0,
      maxFrequency: 0,
      gainDb: 20,
      rangeDb: 80,
      channelIndex: 0,
      reportsShown: options.reportsShown,
    },
  });
  return posted.find((message) => message.id === id);
}

beforeAll(async () => {
  (self as unknown as { postMessage: (msg: unknown) => void }).postMessage = (msg: unknown) => {
    posted.push(msg as (typeof posted)[number]);
  };
  // The temporary canvas the worker scales from when the DPR is not 1.
  vi.stubGlobal(
    'OffscreenCanvas',
    class {
      getContext() {
        return { putImageData: () => {} };
      }
    }
  );
  await import('../src/worker/spectrogram.worker');
  handler = self.onmessage as unknown as (e: { data: unknown }) => void;
  handler({
    data: {
      type: 'compute-fft',
      id: 'fft',
      generation: 0,
      clipId: 'clip',
      channelDataArrays: [new Float32Array(2000).fill(0.5)],
      config: { fftSize: 256, zeroPaddingFactor: 1 },
      sampleRate: 8000,
      offsetSamples: 0,
      durationSamples: 2000,
      mono: false,
    },
  });
  await vi.waitFor(() => expect(posted.some((message) => message.id === 'fft')).toBe(true));
  cacheKey = posted.find((message) => message.id === 'fft')!.cacheKey!;
});

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('spectrogram worker: one context per canvas', () => {
  it('draws a canvas again, and the ones after it, with the context it has', () => {
    const first = makeCanvas();
    const second = makeCanvas();
    register('a', first.canvas);
    register('b', second.canvas);

    expect(draw(['a', 'b'])?.type).toBe('done');
    const again = draw(['a', 'b'], { width: 6 });

    expect(again).toMatchObject({ type: 'done' });
    expect(first.context.picture).toBe('drawn');
    expect(second.context.picture).toBe('drawn');
    expect([first.timesAsked(), second.timesAsked()]).toEqual([1, 1]);
    expect(first.canvas.width).toBe(6);
  });

  it('sets the state a resize or an earlier draw left on the kept context', () => {
    const { canvas, context } = makeCanvas();
    register('a', canvas);
    draw(['a'], { dpr: 2 });
    context.transformIsIdentity = false;
    context.smoothingAtDraw = null;

    expect(draw(['a'], { width: 6, dpr: 2 })?.type).toBe('done');

    expect(context.transformIsIdentity).toBe(true);
    expect(context.smoothingAtDraw).toBe(false);
  });

  it("draws an id registered again with the new canvas's own context", () => {
    const old = makeCanvas();
    const replacement = makeCanvas();
    register('a', old.canvas);
    draw(['a']);
    old.context.picture = 'blank';

    register('a', replacement.canvas);

    expect(draw(['a'])?.type).toBe('done');
    expect(replacement.context.picture).toBe('drawn');
    expect(old.context.picture).toBe('blank');
  });

  it('says that a drawing is shown after two frames of its own, when asked', () => {
    const frames: Array<() => void> = [];
    vi.stubGlobal('requestAnimationFrame', (callback: () => void) => frames.push(callback));
    register('a', makeCanvas().canvas);
    draw(['a']);
    expect(frames).toHaveLength(0);
    const { id } = draw(['a'], { reportsShown: true })!;
    const types = () => posted.filter((message) => message.id === id).map(({ type }) => type);
    frames.shift()!();
    expect(types()).toEqual(['done']);
    frames.shift()!();
    expect(types()).toEqual(['done', 'shown']);
    // A worker without frames.
    vi.stubGlobal('requestAnimationFrame', undefined);
    draw(['a'], { reportsShown: true });
    expect(posted[posted.length - 1].type).toBe('shown');
  });

  // The page can still show it, and Firefox blanks it when it is collected here.
  describe('holds a released canvas for a while', () => {
    const { WeakRef } = globalThis as unknown as {
      WeakRef: new (target: object) => { deref(): object | undefined };
    };
    let collect: () => void;
    beforeAll(() => {
      setFlagsFromString('--expose-gc');
      collect = runInNewContext('gc') as () => void;
    });
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    });
    afterEach(() => {
      vi.runAllTimers();
      vi.useRealTimers();
    });

    const release = (isDrawn: boolean) => {
      const { canvas } = makeCanvas();
      register('held', canvas);
      if (isDrawn) draw(['held']);
      unregister('held');
      return new WeakRef(canvas);
    };
    const areHeld = async (refs: ReadonlyArray<{ deref(): object | undefined }>) => {
      // A WeakRef holds its target until the end of the task that read it.
      await new Promise((resolve) => setImmediate(resolve));
      collect();
      return refs.map((ref) => ref.deref() !== undefined);
    };

    it('the last ten of an id that were drawn', async () => {
      const refs = Array.from({ length: 12 }, () => release(true));
      expect(await areHeld(refs)).toEqual(refs.map((_, i) => i >= 2));
      vi.advanceTimersByTime(3000);
      expect(await areHeld(refs)).toEqual(refs.map(() => false));
    });

    it('not one that was never drawn, which takes no place either', async () => {
      const first = release(true);
      const empty = Array.from({ length: 12 }, () => release(false));
      expect(await areHeld([first, ...empty])).toEqual([true, ...empty.map(() => false)]);
    });

    it.each([
      ['zoom', { zoom: 250 }],
      ['height', { height: 8 }],
    ])('not at another %s, from its first draw', async (_what, options) => {
      const refs = [release(true), release(true)];
      const [between, next] = [makeCanvas(), makeCanvas()];
      // One that was replaced before its draw says nothing yet.
      register('held', between.canvas);
      register('held', next.canvas);
      expect(await areHeld(refs)).toEqual([true, true]);
      draw(['held'], options);
      expect(await areHeld(refs)).toEqual([false, false]);

      // Those of the new one are held again, for their own three seconds.
      vi.advanceTimersByTime(1000);
      unregister('held');
      const second = new WeakRef(next.canvas);
      next.canvas = undefined as never;
      vi.advanceTimersByTime(2999);
      expect(await areHeld([second])).toEqual([true]);
      vi.advanceTimersByTime(1);
      expect(await areHeld([second])).toEqual([false]);
    });

    it('through a draw again of the same picture, also at another pixel ratio', async () => {
      const ref = release(true);
      register('held', makeCanvas().canvas);
      draw(['held']);
      draw(['held'], { dpr: 2, width: 6 });
      expect(await areHeld([ref])).toEqual([true]);
      unregister('held');
    });

    it.each([
      ['drawn', true],
      ['never drawn', false],
    ])(
      'for three seconds from the last release (%s): a longer drag loses none',
      async (_what, isDrawn) => {
        const first = release(true);
        vi.advanceTimersByTime(2000);
        const second = release(isDrawn);
        vi.advanceTimersByTime(2999);
        expect(await areHeld([first, second])).toEqual([true, isDrawn]);
        vi.advanceTimersByTime(1);
        expect(await areHeld([first, second])).toEqual([false, false]);
      }
    );
  });

  it('draws nothing on a released canvas', () => {
    const { canvas, context } = makeCanvas();
    register('a', canvas);
    draw(['a']);
    context.picture = 'blank';

    unregister('a');
    draw(['a']);

    expect(context.picture).toBe('blank');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('"a" not found in registry'));
  });

  it('skips a canvas that has no context, and asks it again at the next draw', () => {
    const late = makeCanvas({ nullFirst: true });
    const other = makeCanvas();
    register('a', late.canvas);
    register('b', other.canvas);

    expect(draw(['a', 'b'])?.type).toBe('done');
    expect(late.context.picture).toBe('blank');
    expect(other.context.picture).toBe('drawn');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('returned null for canvas "a"'));

    draw(['a', 'b']);
    draw(['a', 'b']);
    expect(late.context.picture).toBe('drawn');
    expect(late.timesAsked()).toBe(2);
  });
});
