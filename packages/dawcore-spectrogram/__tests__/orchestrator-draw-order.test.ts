// #1031: what is on screen is drawn first, over all the clips of all tracks, and
// what comes on screen while a pass runs is next. The worker pool is a fake whose
// FFTs the test answers one by one.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ViewportState } from '../src/orchestrator/SpectrogramOrchestrator';
import { SpectrogramAbortError } from '../src/worker';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

const settle = () => new Promise((resolve) => setTimeout(resolve, 15));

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
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  const asked: Array<{ clipId: string; answer(): void; fail(err: Error): void }> = [];
  mockPool.computeFFT.mockImplementation(
    ({ clipId }: { clipId: string }) =>
      new Promise((resolve, reject) =>
        asked.push({ clipId, answer: () => resolve({ cacheKey: 'k' }), fail: reject })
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
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a2:0']);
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
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a2:0']);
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

  it('an FFT begun on screen goes on when a move takes it off', async () => {
    const { orch, clips, aborts } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 5000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    const before = aborts();
    [clips.a1.left, clips.b1.left] = [5000, 0];
    orch.setViewport(showing());
    expect(aborts()).toBe(before);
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

  it('a clip that a move brings on screen while the page is not idle is next', async () => {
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
    idle.shift()!();
    await settle();
    await answer();
    expect(draws()).toEqual(['a1:0', 'b1:0']);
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
    expect(calls.map(([{ clipId }, generation]) => [clipId, generation])).toEqual([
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
