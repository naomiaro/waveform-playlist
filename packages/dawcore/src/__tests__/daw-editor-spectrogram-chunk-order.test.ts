// #1031: the chunks of a spectrogram that are on screen are drawn first, also
// after its clip has moved. The clip keeps its canvases, so they have to say
// where the tracks have them, not where they were when they registered.
//
// The real editor, <daw-spectrogram> and orchestrator; only the worker pool is a fake.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { SpectrogramOrchestratorOptions } from '@dawcore/spectrogram';
import type { DawSpectrogramElement } from '../elements/daw-spectrogram';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

const pool = vi.hoisted(() => ({
  /** The canvases of each draw the worker was asked for. */
  draws: [] as string[][],
  /** Asked for each FFT; a test can hold one. */
  computeFFT: async () => {},
}));

vi.mock('@dawcore/spectrogram', async (importActual) => {
  const actual = await importActual<typeof import('@dawcore/spectrogram')>();
  const none = () => {};
  const inertWorker = {
    postMessage: none,
    terminate: none,
    addEventListener: none,
    removeEventListener: none,
  } as unknown as Worker;
  class Orchestrator extends actual.SpectrogramOrchestrator {
    constructor(options: SpectrogramOrchestratorOptions) {
      super({ ...options, workerFactory: () => inertWorker });
      this.pool = {
        registerCanvas: none,
        unregisterCanvas: none,
        registerAudioData: none,
        unregisterAudioData: none,
        abortGeneration: none,
        terminate: none,
        computeFFT: async () => {
          await pool.computeFFT();
          return { cacheKey: 'k' };
        },
        renderChunks: async (
          { canvasIds }: { canvasIds: string[] },
          _generation: number,
          onShown: () => void
        ) => {
          pool.draws.push(canvasIds);
          onShown();
        },
      } as unknown as typeof this.pool;
    }
  }
  return { ...actual, SpectrogramOrchestrator: Orchestrator };
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  pool.draws = [];
  pool.computeFFT = async () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'transferControlToOffscreen').mockImplementation(
    () => ({}) as OffscreenCanvas
  );
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const LENGTH = 60;

/** A clip of 60 s, six chunks at 100 px a second, with its first chunk on screen. */
async function mounted(start: number) {
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('samples-per-pixel', '480');
    },
  });
  // What is on screen, which happy-dom does not lay out.
  const from = start * 100 + 50;
  const screen = { scrollLeft: from, updated: from };
  Object.defineProperties(editor._viewport, {
    _scrollContainer: { value: screen, writable: true },
    containerWidth: { value: 900 },
    // Of the last scroll of 100 px or more, as the controller has them.
    visibleStart: { get: () => Math.max(0, screen.updated - 1350) },
    visibleEnd: { get: () => screen.updated + 2250 },
  });
  const clip = createClipFromSeconds({
    start,
    duration: LENGTH,
    audioBuffer: makeAudioBuffer(LENGTH),
  });
  const settled = async () => {
    await editor.updateComplete;
    await new Promise((resolve) => setTimeout(resolve, 60)); // the frame that registers
    await tick(20); // each lets a pass go on past one wait for an idle page
  };
  editor.arrangement.addTrack({
    ...createTrack({ name: 's', clips: [clip] }),
    renderMode: 'spectrogram',
  });
  return {
    editor,
    settled,
    async scrollTo(px: number) {
      screen.scrollLeft = screen.updated = px;
      editor.requestUpdate();
      await settled();
    },
    /** A scroll of less than 100 px, for which the editor does not update. */
    scrollALittle(px: number) {
      screen.scrollLeft += px;
    },
    async moveTo(seconds: number) {
      editor.arrangement.moveClip(
        clip.id,
        seconds - editor.arrangement.getTracks()[0].clips[0].start
      );
      await settled();
    },
    chunks: () => pool.draws.map((ids) => ids.map((id) => Number(id.replace(/^.*-chunk/, '')))),
  };
}

describe('<daw-editor>: the chunks of a spectrogram on screen are drawn first (#1031)', () => {
  it('after its clip has moved and the view was scrolled to it', async () => {
    const { editor, settled, moveTo, scrollTo, chunks } = await mounted(0);
    await settled();
    expect(chunks().flat().sort()).toEqual([0, 1, 2, 3, 4, 5]);
    pool.draws = [];

    await moveTo(40);
    expect(chunks()).toEqual([]); // the canvases are drawn, and move with the clip
    await scrollTo(6050);
    expect(chunks()).toEqual([]);

    // In other colours: then those up to a screen and a half beside it, on both
    // sides, then the rest.
    editor.spectrogramColorMap = 'magma';
    await settled();
    expect(chunks()).toEqual([[2], [0, 1], [3, 4], [5]]);
  });

  it('when a move brings one on screen that waits behind the others', async () => {
    // Chunk 0 is drawn; the FFT of 1 and 2, just past the screen, takes long.
    let release = () => {};
    let asked = 0;
    pool.computeFFT = () =>
      ++asked === 2 ? new Promise((resolve) => (release = resolve)) : Promise.resolve();
    const { settled, moveTo, chunks } = await mounted(50);
    await vi.waitFor(() => expect(asked).toBe(2));
    expect(chunks()).toEqual([[0]]);
    pool.draws = [];

    await moveTo(20); // chunk 3 is at 5000 px now, where chunk 0 was
    release();
    await settled();
    expect(chunks()[0]).toEqual([3]);
  });
});

it('<daw-editor>: a chunk a small scroll brought on screen is on screen (#1031)', async () => {
  const release: Array<() => void> = [];
  pool.computeFFT = () => new Promise((resolve) => release.push(resolve));
  const { settled, scrollALittle, chunks } = await mounted(50);
  await vi.waitFor(() => expect(release).toHaveLength(1));
  scrollALittle(99); // chunk 1 is 50 px past the screen, which is 900 px wide
  release[0]();
  await settled();
  release[1]();
  await settled();
  expect(chunks()).toEqual([[0], [1]]); // without chunk 2 of the buffer
});

describe('<daw-spectrogram>: a registered canvas says where it is (#1031)', () => {
  async function registered() {
    const places: Array<() => number> = [];
    const editor = document.createElement('div') as unknown as HTMLElement;
    Object.defineProperty(editor, 'tagName', { value: 'DAW-EDITOR' });
    Object.assign(editor, {
      _spectrogramRegisterCanvas: (reg: { globalPixelOffset: number }) =>
        places.push(() => reg.globalPixelOffset),
      _spectrogramUnregisterCanvas: () => {},
    });
    document.body.append(editor);
    const el = document.createElement('daw-spectrogram') as DawSpectrogramElement;
    // 100 px a second, from second 10 of the audio.
    Object.assign(el, { clipId: 'c', sampleRate: 48000, samplesPerPixel: 480 });
    Object.assign(el, { length: 2500, originX: 1000, clipOffsetSeconds: 10 });
    editor.attachShadow({ mode: 'open' }).append(el);
    await el.updateComplete;
    await vi.waitFor(() => expect(places).toHaveLength(3));
    return { el, now: () => places.slice(0, 3).map((place) => place()) };
  }

  it('after the clip has moved', async () => {
    const { el, now } = await registered();
    expect(now()).toEqual([1000, 2000, 3000]);
    el.originX = 7000;
    expect(now()).toEqual([7000, 8000, 9000]);
  });

  it('while its left edge is held: the picture on its way stays where its audio is', async () => {
    const { el, now } = await registered();
    Object.assign(el, { length: 3000, originX: 500, clipOffsetSeconds: 5 });
    await el.updateComplete;
    expect(now()).toEqual([1000, 2000, 3000]);
  });
});

describe('<daw-spectrogram>: all of them register in one frame (#1031)', () => {
  /** An editor with an element for each clip, whose registration goes to `register`. */
  function mountElements(clipIds: string[], register: (clipId: string) => void) {
    const editor = document.createElement('div');
    Object.defineProperty(editor, 'tagName', { value: 'DAW-EDITOR' });
    Object.assign(editor, {
      _spectrogramRegisterCanvas: (reg: { clipId: string }) => register(reg.clipId),
      _spectrogramUnregisterCanvas: () => {},
    });
    document.body.append(editor);
    const elements = clipIds.map((clipId) =>
      Object.assign(document.createElement('daw-spectrogram'), { clipId, length: 500 })
    );
    editor.attachShadow({ mode: 'open' }).append(...elements);
    return elements;
  }

  it('so that nothing is drawn between two of them', async () => {
    const seen: string[] = [];
    mountElements(['a', 'b', 'c'], (clipId) => {
      seen.push(clipId);
      queueMicrotask(() => seen.push('-'));
    });
    await vi.waitFor(() => expect(seen).toHaveLength(6));
    expect(seen.join('')).toBe('abc---');
  });

  it('also when one of them fails, or was removed before the frame', async () => {
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
    const seen: string[] = [];
    const elements = mountElements(['a', 'b', 'c', 'd'], (clipId) => {
      if (clipId === 'a') throw new Error('no worker');
      seen.push(clipId);
    });
    await Promise.all(elements.map((element) => element.updateComplete));
    elements[2].remove();
    expect(() => frames[0](0)).toThrow('no worker');
    frames.slice(1).forEach((frame) => frame(0));
    vi.unstubAllGlobals();
    expect(seen).toEqual(['b', 'd']);
  });
});
