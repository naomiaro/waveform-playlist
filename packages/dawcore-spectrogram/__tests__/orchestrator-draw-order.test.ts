// #1031: what is on screen is drawn first, over all the clips of all tracks, and
// what comes on screen while a pass runs is next. The worker pool is a fake whose
// FFTs the test answers one by one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { holdsUpScreen, isSameBounds, type Tier } from '../src/orchestrator/draw-order';
import type { ViewportState } from '../src/orchestrator/registrations';
import { SpectrogramAbortError } from '../src/worker';
import {
  ONE_BY_ONE,
  clipOfAudio,
  makeOrchestratorWithMockPool,
  settle,
} from './helpers/orchestratorTestUtils';

/** 1000 px on screen from 0, and a buffer up to `bufferEnd`. */
const showing = (bufferEndPx = 1000, from = 0): ViewportState => ({
  visibleStartPx: from,
  visibleEndPx: from + 1000,
  bufferStartPx: from,
  bufferEndPx: from + bufferEndPx,
  samplesPerPixel: 10,
});

/** Clips by id: `a1` is on track `a`. Each has `chunks` chunks from `left`. */
function setup(clips: Record<string, { left: number; chunks: number }>) {
  const { orch, mockPool } = makeOrchestratorWithMockPool(ONE_BY_ONE);
  const asked: Array<{ clipId: string; answer(): void; fail(err: Error): void }> = [];
  mockPool.computeFFT.mockImplementation(
    ({ clipId: audio }: { clipId: string }) =>
      new Promise((resolve, reject) =>
        asked.push({
          clipId: clipOfAudio(orch, audio)!,
          answer: () => resolve({ cacheKey: 'k' }),
          fail: reject,
        })
      )
  );
  // As the worker: a computation of an older generation is dropped.
  mockPool.abortGeneration.mockImplementation(() =>
    asked.splice(0).forEach(({ fail }) => fail(new SpectrogramAbortError()))
  );
  const registerClip = (clipId: string) =>
    orch.registerClip({
      clipId,
      trackId: clipId[0],
      channelData: [new Float32Array(60_000)],
      sampleRate: 48000,
      offsetSamples: 0,
      durationSamples: 60_000,
    });
  const registerCanvas = (clipId: string, chunkIndex: number) =>
    orch.registerCanvas({
      canvasId: `${clipId}-ch0-chunk${chunkIndex}`,
      canvas: {} as OffscreenCanvas,
      clipId,
      trackId: clipId[0],
      channelIndex: 0,
      chunkIndex,
      get globalPixelOffset() {
        return clips[clipId].left + chunkIndex * 1000;
      },
      widthPx: 1000,
      heightPx: 50,
    });
  for (const [clipId, { chunks }] of Object.entries(clips)) {
    registerClip(clipId);
    for (let i = 0; i < chunks; i++) registerCanvas(clipId, i);
  }
  const events: string[] = [];
  for (const type of ['viewport-ready', 'viewport-error']) {
    orch.addEventListener(type, (e) =>
      events.push(`${type.slice(9)} ${(e as CustomEvent<{ trackId: string }>).detail.trackId}`)
    );
  }
  const draws = () =>
    mockPool.renderChunks.mock.calls.map(([{ canvasIds }]) =>
      (canvasIds as string[]).map((id) => id.replace('-ch0-chunk', ':')).join(' ')
    );
  return {
    orch,
    mockPool,
    clips,
    asked,
    events,
    draws,
    registerClip,
    registerCanvas,
    aborts: () => mockPool.abortGeneration.mock.calls.length,
    /** Answers the FFT under way, and lets the pass go on to the next. */
    async answer(count = 1) {
      for (let i = 0; i < count; i++) {
        asked.shift()!.answer();
        await settle();
      }
    },
    async answerAll() {
      while (asked.length > 0) {
        asked.shift()!.answer();
        await settle();
      }
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SpectrogramOrchestrator: the order over all clips (#1031)', () => {
  it('draws what is on screen of every track, then the buffer of every track, then the rest', async () => {
    const { orch, answerAll, draws } = setup({
      a1: { left: 0, chunks: 3 },
      a2: { left: 500, chunks: 3 },
      b1: { left: 0, chunks: 3 },
    });
    orch.setViewport(showing(2000));
    await settle();
    await answerAll();
    expect(draws()).toEqual([
      'a1:0',
      'a2:0',
      'b1:0',
      'a1:1',
      'a2:1',
      'b1:1',
      'a1:2',
      'a2:2',
      'b1:2',
    ]);
  });

  it.each(['a1', 'b1'])('a move that brings %s on screen stops the work off screen', async (id) => {
    const { orch, clips, answer, answerAll, aborts, draws } = setup({
      a1: { left: 3000, chunks: 2 },
      b1: { left: 3000, chunks: 2 },
      c1: { left: 0, chunks: 4 },
    });
    orch.setViewport(showing());
    await settle();
    await answer(); // c1:0; the FFT of a1 is under way
    const before = aborts();

    // With a1, whose FFT it is, its canvases go on to be drawn by that FFT.
    clips[id].left = id === 'a1' ? -500 : 0;
    clips.c1.left = -5000;
    orch.setViewport(showing());
    await settle();
    expect(aborts()).toBe(id === 'a1' ? before : before + 1);
    await answer();
    expect(draws()[1].startsWith(id)).toBe(true);
    await answerAll();
    // Each canvas once.
    expect(draws().join(' ').split(' ').sort()).toEqual(
      ['a1:0', 'a1:1', 'b1:0', 'b1:1', 'c1:0', 'c1:1', 'c1:2', 'c1:3'].sort()
    );
  });

  it('a chunk on screen whose FFT is under way is not begun again', async () => {
    const { orch, clips, answer, answerAll, aborts, draws } = setup({
      a1: { left: 0, chunks: 1 },
      a2: { left: 3000, chunks: 1 },
      b1: { left: 4000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    const before = aborts();
    orch.setViewport(showing()); // an update of the editor that changes nothing
    clips.b1.left = 0; // and one that brings b1 on screen
    orch.setViewport(showing());
    expect(aborts()).toBe(before);
    await answer();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a2:0']);
  });

  it('moves that go on do not hold back what is on screen', async () => {
    const ids = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'];
    const { orch, clips, asked, draws } = setup({
      far: { left: 9000, chunks: 1 },
      ...Object.fromEntries(ids.map((id) => [id, { left: 5000, chunks: 1 }])),
    });
    orch.setViewport(showing());
    await settle(); // the FFT of `far` is under way
    for (const id of ids) {
      clips[id].left = 0; // each move brings one more on screen
      orch.setViewport(showing());
      await settle();
      asked.shift()!.answer();
      await settle();
    }
    // One draw for each move: none was drawn a second time.
    expect(draws()).toEqual(ids.map((id) => `${id}:0`));
  });

  it('a move leaves what is drawn, and a new look draws all of it again', async () => {
    const { orch, clips, answer, answerAll, draws, mockPool } = setup({
      a1: { left: 0, chunks: 4 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    await answer(); // a1:0; the FFT of the rest of a1 is under way
    clips.b1.left = 0;
    orch.setViewport(showing());
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a1:1 a1:2 a1:3']);

    mockPool.renderChunks.mockClear();
    orch.setColorMap('magma');
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a1:1 a1:2 a1:3']);
  });

  it('a clip registered again is drawn again, also when its draw was under way', async () => {
    const { orch, registerClip, answer, answerAll, draws, events, mockPool } = setup({
      a1: { left: 0, chunks: 1 },
    });
    let drawn = () => {};
    mockPool.renderChunks.mockImplementationOnce(
      () => new Promise<void>((resolve) => (drawn = resolve))
    );
    orch.setViewport(showing());
    await settle();
    await answer();
    registerClip('a1'); // other audio, while the old one is drawn
    drawn();
    await settle();
    expect(events).toEqual([]); // what is on screen is of the old audio
    await answerAll();
    expect(events).toEqual(['ready a']);
    expect(draws()).toEqual(['a1:0', 'a1:0']);
    registerClip('a1');
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'a1:0', 'a1:0']);
  });

  it('a canvas registered while the pass is off screen is next when it is on screen', async () => {
    const { orch, registerCanvas, answer, answerAll, draws } = setup({
      a1: { left: 3000, chunks: 1 },
      a2: { left: 6000, chunks: 1 },
      b1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle(); // the FFT of a1 is under way
    registerCanvas('b1', 0);
    await answer();
    await answerAll();
    expect(draws()).toEqual(['b1:0', 'a1:0', 'a2:0']);
  });

  it('so is one whose audio comes then', async () => {
    const { orch, registerClip, answer, answerAll, draws } = setup({
      a1: { left: 3000, chunks: 1 },
      a2: { left: 6000, chunks: 1 },
      b1: { left: 0, chunks: 1 },
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    orch.unregisterClip('b1');
    orch.setViewport(showing());
    await settle(); // the FFT of a1 is under way
    registerClip('b1');
    await answer();
    await answerAll();
    expect(draws()).toEqual(['b1:0', 'a1:0', 'a2:0']);
  });

  it('a canvas that goes while it waits is not computed', async () => {
    const { orch, answer, asked, mockPool } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    orch.unregisterCanvas('b1-ch0-chunk0');
    await answer();
    expect(asked).toEqual([]);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
  });

  it('an FFT begun on screen stops when a move takes all of it off for another', async () => {
    const { orch, clips, aborts } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    const before = aborts();
    clips.a1.left = 5000; // nothing else is on screen
    orch.setViewport(showing());
    expect(aborts()).toBe(before);
    clips.b1.left = 0;
    orch.setViewport(showing());
    expect(aborts()).toBe(before + 1);
  });

  it('an FFT off screen whose canvas is gone stops for a canvas on screen', async () => {
    const { orch, clips, aborts, answerAll, draws } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    const before = aborts();
    orch.unregisterCanvas('a1-ch0-chunk0');
    clips.b1.left = 0;
    orch.setViewport(showing());
    expect(aborts()).toBe(before + 1);
    await settle();
    await answerAll();
    expect(draws()).toEqual(['b1:0']);
  });

  it('a clip that a move brings on screen does not wait for an idle page', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    const { orch, clips, answer, aborts, draws } = setup({
      a1: { left: 5000, chunks: 1 },
      a2: { left: 5000, chunks: 1 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    idle.shift()!();
    await settle();
    await answer(); // a1:0; the pass waits for an idle page to go on with a2
    const before = aborts();
    clips.b1.left = 0;
    orch.setViewport(showing());
    expect(aborts()).toBe(before); // nothing is computed that could be stopped
    await settle();
    await answer();
    expect(draws()).toEqual(['a1:0', 'b1:0']);
  });

  it('nor does a canvas that registers on screen, and one that is not on screen does', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    const { orch, registerCanvas, answer, asked, draws } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle();
    registerCanvas('b1', 3);
    await settle();
    expect(asked).toEqual([]);
    registerCanvas('b1', 0);
    await settle();
    await answer();
    expect(draws()).toEqual(['b1:0']);
  });

  it('canvases that register on screen stop the work off screen, once', async () => {
    const { orch, registerCanvas, answer, answerAll, aborts, draws } = setup({
      a1: { left: 0, chunks: 4 },
      b1: { left: 0, chunks: 0 },
      c1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle();
    await answer(); // a1:0; the FFT of the rest of a1 is under way
    const before = aborts();
    registerCanvas('b1', 3); // off screen: the FFT goes on
    await settle();
    expect(aborts()).toBe(before);
    registerCanvas('b1', 0);
    registerCanvas('c1', 0);
    await settle();
    expect(aborts()).toBe(before + 1);
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0', 'c1:0', 'a1:1 a1:2 a1:3', 'b1:3']);
  });

  it('a new look ends the pass, at whatever moment it comes', async () => {
    // Set by a listener of the event, between two draws.
    const first = setup({ a1: { left: 0, chunks: 1 }, b1: { left: 0, chunks: 1 } });
    let isLookNew = false;
    first.orch.addEventListener('viewport-ready', (e) => {
      if ((e as CustomEvent<{ trackId: string }>).detail.trackId !== 'a' || isLookNew) return;
      isLookNew = true;
      first.orch.setColorMap('magma');
    });
    first.orch.setViewport(showing());
    await settle();
    await first.answerAll();
    const { calls } = first.mockPool.computeFFT.mock;
    expect(
      calls.map(([{ clipId }, generation]) => [clipOfAudio(first.orch, clipId), generation])
    ).toEqual([
      ['a1', 1],
      ['a1', 2],
      ['b1', 2],
    ]);

    // Set a few microtasks after a draw: that draw is of the old look.
    for (let ticks = 0; ticks < 10; ticks++) {
      const { orch, asked, answerAll, draws } = setup({ a1: { left: 0, chunks: 1 } });
      orch.setViewport(showing());
      await settle();
      asked.shift()!.answer();
      for (let i = 0; i < ticks; i++) await Promise.resolve();
      const before = draws().length;
      orch.setColorMap('magma');
      await settle();
      await answerAll();
      expect(draws().length, `after ${ticks} microtasks`).toBe(before + 1);
    }
  });

  it('one clip that fails stops no other, of its own track or another', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, asked, answerAll, draws, events } = setup({
      a1: { left: 0, chunks: 3 },
      a2: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 1 },
    });
    orch.setViewport(showing(2000));
    await settle();
    asked.shift()!.fail(new Error('boom'));
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a2:0', 'b1:0']); // and the rest of a1 is not tried
    expect(events).toEqual(['error a', 'ready b']);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('several clips that fail are told of once per track, off screen by a warning alone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const far = { left: 9000, chunks: 1 };
    const { orch, asked, events } = setup({
      a1: { left: 0, chunks: 1 },
      a2: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 1 },
      a3: far,
      a4: far,
      b2: far,
    });
    const failAll = async () => {
      while (asked.length > 0) {
        asked.shift()!.fail(new Error('boom'));
        await settle();
      }
    };
    orch.setViewport(showing());
    await settle();
    await failAll();
    expect(events).toEqual(['error a', 'error b']);
    const texts = warn.mock.calls.map(([text]) => String(text));
    expect(texts.filter((text) => text.includes('remaining-tier'))).toHaveLength(2);
    expect(texts).toHaveLength(4);

    orch.setViewport(showing(1000, 100)); // the next pass tries them again
    await settle();
    await failAll();
    expect(events).toEqual(['error a', 'error b', 'error a', 'error b']);
  });
});

describe('SpectrogramOrchestrator: when a track is ready (#1031)', () => {
  it('once what is on screen of it is drawn, not the buffer', async () => {
    const { orch, answer, events } = setup({
      a1: { left: 0, chunks: 2 },
      a2: { left: 0, chunks: 2 },
      b1: { left: 0, chunks: 2 },
    });
    orch.setViewport(showing(2000));
    await settle();
    await answer();
    expect(events).toEqual([]);
    await answer();
    expect(events).toEqual(['ready a']);
    await answer();
    expect(events).toEqual(['ready a', 'ready b']);
    await answer(3);
    expect(events).toEqual(['ready a', 'ready b']);
  });

  it('with nothing on screen, once its buffer is drawn; with nothing there either, at once', async () => {
    const { orch, answer, events } = setup({
      a1: { left: 1000, chunks: 2 },
      b1: { left: 8000, chunks: 1 },
    });
    orch.setViewport(showing(2000));
    await settle();
    expect(events).toEqual(['ready b']);
    await answer();
    expect(events).toEqual(['ready b', 'ready a']);
  });

  it('a move does not make it ready again; a scroll does', async () => {
    const { orch, clips, answer, answerAll, events } = setup({
      a1: { left: 0, chunks: 3 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    await answer();
    expect(events).toEqual(['ready b', 'ready a']);
    clips.b1.left = 0;
    orch.setViewport(showing());
    await settle();
    await answerAll();
    expect(events).toEqual(['ready b', 'ready a']);
    orch.setViewport(showing(1000, 100));
    await settle();
    await answerAll();
    expect(events.slice(2).sort()).toEqual(['ready a', 'ready b']);
  });

  it('not while the worker has drawn it and the browser does not have it yet', async () => {
    const { orch, mockPool, registerClip, asked, answer, events } = setup({
      a1: { left: 0, chunks: 1 },
    });
    const shown: Array<() => void> = [];
    mockPool.renderChunks.mockImplementation(async (_params, _generation, onShown) => {
      shown.push(onShown);
    });
    orch.setViewport(showing());
    await settle();
    await answer();
    expect(events).toEqual([]);
    shown[0]();
    expect(events).toEqual(['ready a']);

    // What comes of the old look, or the old audio, says nothing of the new.
    orch.setColorMap('magma');
    await settle();
    await answer();
    orch.setColorMap('viridis');
    shown[1]();
    expect(events).toEqual(['ready a']);
    await settle();
    await answer();
    registerClip('a1');
    shown[2]();
    expect(events).toEqual(['ready a']);
    await settle();
    expect(asked).toHaveLength(1);
    await answer();
    shown[3]();
    expect(events).toEqual(['ready a', 'ready a']);
  });

  it.each([
    ['in the buffer', 2000],
    ['past it', 1000],
  ])('and nothing %s is computed before it does, for a while', async (_, bufferEnd) => {
    const { orch, mockPool, asked, answer, answerAll, draws } = setup({
      a1: { left: 0, chunks: 2 },
      b1: { left: 1000, chunks: 1 },
    });
    let shown = () => {};
    mockPool.renderChunks.mockImplementation(async (_params, _generation, onShown) => {
      shown = onShown;
    });
    const limits: Array<() => void> = [];
    const setTimer = globalThis.setTimeout;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((
      callback: () => void,
      ms?: number,
      ...rest: []
    ) =>
      ms === 100
        ? limits.push(callback)
        : setTimer(callback, ms, ...rest)) as unknown as typeof setTimeout);
    orch.setViewport(showing(bufferEnd));
    await settle();
    await answer();
    expect(asked).toHaveLength(0);
    shown(); // the browser has a1:0
    await settle();
    expect(asked).toHaveLength(1);
    await answer(); // a1:1, which is off screen: the next FFT does not wait for it
    expect(asked).toHaveLength(1);

    orch.setColorMap('magma'); // of a page that is hidden
    await settle();
    await answer();
    expect(draws()).toEqual(['a1:0', 'a1:1', 'a1:0']);
    expect(asked).toHaveLength(0);
    limits[limits.length - 1]();
    await settle();
    expect(asked).toHaveLength(1);

    orch.setColorMap('viridis');
    await settle();
    await answer();
    orch.setColorMap('magma'); // another look does not wait for it
    await settle();
    expect(asked).toHaveLength(1);
    await answerAll();
  });

  it('not when its audio is replaced, until that is drawn', async () => {
    const { orch, registerClip, answerAll, events } = setup({ a1: { left: 0, chunks: 1 } });
    orch.setViewport(showing());
    await settle();
    await answerAll();
    registerClip('a1');
    orch.setViewport(showing(1000, 10));
    await settle();
    expect(events).toEqual(['ready a']);
    await answerAll();
    expect(events).toEqual(['ready a', 'ready a']);
  });

  it('a listener that changes the look: the tracks are told of again, each once', async () => {
    const { orch, events } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.addEventListener('viewport-ready', () => {
      if (events.length !== 1) return;
      orch.setColorMap('magma');
      events.push('changed');
      queueMicrotask(() => events.push('later'));
    });
    orch.setViewport(showing());
    await settle();
    expect(events).toEqual(['ready a', 'changed', 'ready a', 'ready b', 'later']);
  });

  it('a listener that scrolls ends the round: each track is told of for the new view', async () => {
    const { orch, answerAll, events } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 1050, chunks: 1 },
      c1: { left: 5000, chunks: 1 },
    });
    let isScrolled = false;
    orch.addEventListener('viewport-ready', () => {
      if (isScrolled) return;
      isScrolled = true;
      orch.setViewport(showing(1000, 100)); // b1 and nothing else is on screen
    });
    orch.setViewport(showing());
    await settle();
    expect(events).toEqual(['ready a', 'ready a', 'ready c']);
    await answerAll();
    expect(events).toEqual(['ready a', 'ready a', 'ready c', 'ready b']);
  });

  it('a listener that registers a canvas does not lose the other tracks', async () => {
    const { orch, registerCanvas, events } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 0, chunks: 0 },
      c1: { left: 5000, chunks: 1 },
    });
    orch.addEventListener('viewport-ready', () => {
      if (events.length === 1) registerCanvas('b1', 0);
    });
    orch.setViewport(showing());
    await settle();
    expect(events).toEqual(['ready a', 'ready c']); // b1 is on screen and waits
  });
});

describe('SpectrogramOrchestrator: a scroll (#1031)', () => {
  it('draws nothing again, and tells of each track again', async () => {
    const { orch, answerAll, aborts, draws, events } = setup({
      a1: { left: 0, chunks: 3 },
      b1: { left: 0, chunks: 3 },
    });
    orch.setViewport(showing());
    await settle();
    await answerAll();
    const [before, drawn] = [aborts(), draws()];
    orch.setViewport(showing(1000, 1000));
    await settle();
    expect(draws()).toEqual(drawn);
    expect(aborts()).toBe(before);
    expect(events).toEqual(['ready a', 'ready b', 'ready a', 'ready b']);
  });

  it('goes on with an FFT that is of what is on screen, or while nothing there waits', async () => {
    const { orch, answer, aborts, draws } = setup({ a1: { left: 0, chunks: 4 } });
    const at = (from: number) => orch.setViewport({ ...showing(3000, from), bufferStartPx: 0 });
    at(0);
    await settle(); // the FFT of a1:0 is under way
    const before = aborts();
    at(600); // a1:1 is on screen too
    expect(aborts()).toBe(before);
    at(1000); // a1:0 is not any more
    expect(aborts()).toBe(before + 1);
    await settle();
    await answer();
    expect(draws()).toEqual(['a1:1']);
  });

  it('a scroll that goes on draws each chunk as it comes, once', async () => {
    const { orch, asked, answer, draws } = setup({ a1: { left: 0, chunks: 8 } });
    for (let from = 0; from < 6000; from += 250) {
      orch.setViewport(showing(2000, from));
      await settle();
      if (from % 500 === 0 && asked.length > 0) await answer(); // an FFT takes two steps
    }
    const drawn = draws().join(' ').split(' ');
    expect(new Set(drawn).size).toBe(drawn.length);
    expect(drawn).toEqual(expect.arrayContaining(['a1:0', 'a1:1', 'a1:2', 'a1:3', 'a1:4', 'a1:5']));
  });

  it.each([
    ['visibleStartPx', 10],
    ['visibleEndPx', 890],
    ['bufferStartPx', -10],
    ['bufferEndPx', 1100],
  ] as const)('is another range by its %s alone', async (bound, value) => {
    const { orch, answerAll, events } = setup({ a1: { left: 0, chunks: 1 } });
    orch.setViewport(showing());
    await settle();
    await answerAll();
    orch.setViewport(showing());
    await settle();
    expect(events).toEqual(['ready a']);
    orch.setViewport({ ...showing(), [bound]: value });
    await settle();
    expect(events).toEqual(['ready a', 'ready a']);
  });

  it('between two calls is followed by bounds that are getters', async () => {
    const { orch, answer, draws } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 1000, chunks: 1 },
      c1: { left: 2000, chunks: 1 },
    });
    let from = 0;
    orch.setViewport({
      ...showing(9000),
      get visibleStartPx() {
        return from;
      },
      get visibleEndPx() {
        return from + 900;
      },
    });
    await settle();
    await answer(); // the FFT of b1, beside the screen, is under way
    from = 2050;
    await answer(2);
    expect(draws()).toEqual(['a1:0', 'b1:0', 'c1:0']);
    orch.setColorMap('magma');
    await settle(); // the FFT of c1, on screen now
    from = 1050;
    await answer(2);
    expect(draws().slice(3)).toEqual(['c1:0', 'b1:0']);
  });

  it('or a move: a place that changes just after the call is the one that counts', async () => {
    const { orch, clips, answer, draws } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 1000, chunks: 1 },
      c1: { left: 1000, chunks: 1 },
    });
    orch.setViewport(showing(9000));
    await settle(); // the FFT of a1 is under way
    orch.setViewport(showing(9000));
    clips.c1.left = 0; // as an element that updates after the editor
    await answer(2);
    expect(draws()).toEqual(['a1:0', 'c1:0']);
  });

  it('is seen in the bounds of one object that is written over', async () => {
    const { orch, answerAll, events } = setup({ a1: { left: 0, chunks: 1 } });
    const view = { ...showing() };
    orch.setViewport(view);
    await settle();
    await answerAll();
    Object.assign(view, showing(1000, 200));
    orch.setViewport(view);
    await settle();
    expect(events).toEqual(['ready a', 'ready a']);
  });
});

it('a new look while the pass waits for an idle page is drawn without that wait', async () => {
  const idle: Array<() => void> = [];
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
  const { orch, registerCanvas, answer, draws } = setup({
    a1: { left: 0, chunks: 2 },
    b1: { left: 0, chunks: 0 },
  });
  orch.setViewport(showing());
  await settle();
  await answer(); // a1:0; the pass waits with a1:1
  orch.setColorMap('magma');
  await settle();
  await answer();
  expect(draws()).toEqual(['a1:0', 'a1:0']);
  // The page is idle for the old pass: the wait of this one can still be ended.
  idle[0]();
  registerCanvas('b1', 0);
  await settle();
  await answer();
  expect(draws()).toEqual(['a1:0', 'a1:0', 'b1:0']);
});

it('another pixel ratio while the pass waits for an idle page: the old pass asks for nothing', async () => {
  const idle: Array<() => void> = [];
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
  const { orch, mockPool } = setup({ a1: { left: 5000, chunks: 1 } });
  orch.setViewport(showing());
  await settle();
  orch.setDevicePixelRatio(3);
  idle.shift()!();
  await settle();
  idle.shift()!();
  await settle();
  vi.unstubAllGlobals();
  const generation = mockPool.abortGeneration.mock.lastCall![0];
  expect(mockPool.computeFFT.mock.calls.map(([, asked]) => asked)).toEqual([generation]);
});

it('a clip that failed is tried again by the pass that a new canvas brings', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const { orch, registerCanvas, asked, answer, answerAll, draws } = setup({
    a1: { left: 0, chunks: 1 },
    b1: { left: 0, chunks: 1 },
  });
  orch.setViewport(showing());
  await settle();
  asked.shift()!.fail(new Error('boom'));
  await settle();
  registerCanvas('b1', 1); // drawn by the pass under way
  await answer();
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'b1:1', 'a1:0']);
});

it('what is on screen is looked up once for each change, not for each draw (#1031)', async () => {
  let reads = 0;
  const ids = Array.from({ length: 40 }, (_, i) => `a${i}`);
  const { orch, answerAll, draws } = setup(
    Object.fromEntries(
      ids.map((id) => [
        id,
        {
          chunks: 1,
          get left() {
            reads += 1;
            return 0;
          },
        },
      ])
    )
  );
  orch.setViewport(showing());
  await settle();
  reads = 0;
  await answerAll();
  expect(draws()).toHaveLength(40);
  expect(reads).toBeLessThan(200); // 40 draws of 40 canvases
});

it('a scroll with nothing under way looks nothing up (#1031)', async () => {
  const idle: Array<() => void> = [];
  vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
  const { orch, answer } = setup({ a1: { left: 0, chunks: 2 } });
  let from = 0;
  const view: ViewportState = {
    ...showing(),
    get visibleStartPx() {
      return from;
    },
  };
  orch.setViewport(view);
  await settle();
  await answer(); // a1:0; then a1:1, for which the pass waits for an idle page
  idle.shift()!();
  await settle();
  await answer();
  const lookAround = vi.spyOn(orch as unknown as { lookAround(): unknown }, 'lookAround');
  from = 90;
  orch.setViewport(view);
  await settle();
  expect(lookAround).not.toHaveBeenCalled();
});

it.each<[Tier[], boolean, boolean]>([
  // where the draw under way is, whether another canvas waits on screen → stop
  [['viewport'], false, false],
  [['viewport', 'buffer'], true, false],
  [['viewport', 'remaining'], false, true],
  [['viewport', 'remaining'], true, true],
  [['buffer'], false, false],
  [['remaining'], false, false],
  [['buffer'], true, true],
  [['remaining'], true, true],
  [[], true, true], // its canvases are gone
])('drawing %s, another waits on screen %s: stops %s', (tiers, isScreenWaiting, isStopped) => {
  expect(holdsUpScreen(tiers, isScreenWaiting)).toBe(isStopped);
});

it.each(['visibleStartPx', 'visibleEndPx', 'bufferStartPx', 'bufferEndPx'] as const)(
  'bounds with another %s are others',
  (key) => {
    const bounds = { visibleStartPx: 1, visibleEndPx: 2, bufferStartPx: 3, bufferEndPx: 4 };
    expect(isSameBounds(bounds, { ...bounds })).toBe(true);
    expect(isSameBounds(bounds, { ...bounds, [key]: 9 })).toBe(false);
  }
);

it('a canvas that goes while it is drawn: its computation stops for what waits on screen', async () => {
  const { orch, aborts, answer, draws } = setup({
    a1: { left: 0, chunks: 1 },
    b1: { left: 0, chunks: 1 },
  });
  orch.setViewport(showing());
  await settle();
  const before = aborts();
  orch.unregisterCanvas('a1-ch0-chunk0');
  await settle();
  expect(aborts()).toBe(before + 1);
  await answer();
  expect(draws()).toEqual(['b1:0']);
});

it('what is handed over is not waited for once its canvas is gone', async () => {
  vi.useFakeTimers();
  const { orch, mockPool, asked } = setup({
    a1: { left: 0, chunks: 1 },
    b1: { left: 1050, chunks: 1 },
  });
  mockPool.renderChunks.mockResolvedValue(undefined); // drawn, and not handed over
  orch.setViewport(showing());
  await vi.advanceTimersByTimeAsync(1);
  asked.shift()!.answer();
  await vi.advanceTimersByTimeAsync(1);
  expect(asked).toHaveLength(0);
  orch.unregisterCanvas('a1-ch0-chunk0');
  await vi.advanceTimersByTimeAsync(1);
  expect(asked).toHaveLength(1);
  vi.useRealTimers();
});

it('a canvas that goes while it is drawn is not kept (#1031)', async () => {
  const { orch, answer } = setup({ a1: { left: 0, chunks: 1 }, b1: { left: 0, chunks: 1 } });
  orch.setViewport(showing());
  await settle();
  orch.unregisterCanvas('a1-ch0-chunk0');
  await answer();
  const { done, shown } = orch as unknown as {
    done: Map<{ canvasId: string }, unknown>;
    shown: Set<{ canvasId: string }>;
  };
  await answer();
  expect([...done.keys()].map(({ canvasId }) => canvasId)).toEqual(['b1-ch0-chunk0']);
  expect([...shown].map(({ canvasId }) => canvasId)).toEqual(['b1-ch0-chunk0']);
  orch.unregisterCanvas('b1-ch0-chunk0');
  expect(done.size + shown.size).toBe(0);
});

it('a viewport of getters is read for each chunk: a small scroll starts nothing (#1031)', async () => {
  const { orch, answer, answerAll, aborts, draws } = setup({
    a1: { left: 0, chunks: 1 },
    b1: { left: 1050, chunks: 1 },
    c1: { left: -2000, chunks: 1 },
  });
  let scrollLeft = 0;
  const live = (): ViewportState => ({
    ...showing(3000),
    get visibleStartPx() {
      return scrollLeft;
    },
    get visibleEndPx() {
      return scrollLeft + 1000;
    },
    bufferStartPx: -3000,
  });
  orch.setViewport(live());
  await settle();
  const before = aborts();
  scrollLeft = 99; // b1 is on screen now
  orch.setViewport(live());
  expect(aborts()).toBe(before);
  await answer();
  await answerAll();
  expect(draws()).toEqual(['a1:0', 'b1:0', 'c1:0']);
});
