// Canvases and clips that come, go or change while others are drawn: the draw under way
// goes on unless it holds up the screen, each canvas is drawn once, and nothing is kept
// of one that is gone.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasEntry } from '../src/orchestrator/canvas-registry';
import { setup, showing } from './helpers/heldFfts';
import { settle } from './helpers/orchestratorTestUtils';

/** What it keeps of the canvases. */
const keptBy = (orch: unknown) => {
  type Kept = Pick<Set<CanvasEntry>, 'keys'>;
  const { done, shown, waiting, failed } = orch as Record<string, Kept>;
  const ids = (from: Kept) => [...from.keys()].map((c) => c.canvasId);
  return { done: ids(done), shown: ids(shown), waiting: ids(waiting), failed: ids(failed) };
};
const NOTHING = { done: [], shown: [], waiting: [], failed: [] };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('a canvas that registers', () => {
  it('off screen joins what waits: the FFT under way goes on, and none is drawn twice', async () => {
    const { orch, registerCanvas, answer, answerAll, draws, aborts } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 1000, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    await answer(); // a1:0; the FFT of b1:0, off screen, is under way
    const before = aborts();
    registerCanvas('a1', 1);
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0', 'a1:1']);
    expect(aborts()).toBe(before);
  });

  it('on screen leaves an FFT that is for the screen alone', async () => {
    const { orch, registerCanvas, answerAll, draws, aborts } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle();
    const before = aborts();
    registerCanvas('b1', 0);
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0']);
    expect(aborts()).toBe(before);
  });

  it('on screen does not wait for an idle page after a pass that ended in such a wait', async () => {
    const idle: Array<() => void> = [];
    vi.stubGlobal('requestIdleCallback', (callback: () => void) => idle.push(callback));
    const { orch, registerCanvas, answer, draws } = setup({
      a1: { left: 5000, chunks: 1 },
      b1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle();
    orch.setDevicePixelRatio(2);
    await settle();
    idle[0](); // of the pass that was stopped
    registerCanvas('b1', 0);
    await settle();
    await answer();
    expect(draws()).toEqual(['b1:0']);
  });

  it('after all is drawn is the only one drawn', async () => {
    const { orch, registerCanvas, answerAll, draws } = setup({
      a1: { left: 0, chunks: 2 },
      b1: { left: 0, chunks: 0 },
    });
    orch.setViewport(showing());
    await settle();
    await answerAll();
    registerCanvas('b1', 0);
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'a1:1', 'b1:0']);
  });

  it('under the id of one that waits takes its place: it is drawn once', async () => {
    const { orch, registerCanvas, answerAll, draws } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    registerCanvas('b1', 0); // while a1:0 is computed
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0']);
  });

  it('under the id of one that is drawn leaves nothing of that', async () => {
    const { orch, registerCanvas, answerAll } = setup({ a1: { left: 0, chunks: 1 } });
    orch.setViewport(showing());
    await settle();
    await answerAll();
    registerCanvas('a1', 0);
    await settle();
    await answerAll();
    const id = ['a1-ch0-chunk0'];
    expect(keptBy(orch)).toEqual({ ...NOTHING, done: id, shown: id });
  });
});

describe('a canvas that goes', () => {
  it('while its FFT runs is not drawn, and the others of that FFT are', async () => {
    const { orch, answerAll, draws, mockPool } = setup({ a1: { left: -500, chunks: 2 } });
    orch.setViewport(showing());
    await settle();
    orch.unregisterCanvas('a1-ch0-chunk0');
    await answerAll();
    expect(draws()).toEqual(['a1:1']);
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
  });

  it('as the only one of its FFT leaves nothing to draw with that', async () => {
    const { orch, answerAll, draws } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    orch.unregisterCanvas('a1-ch0-chunk0');
    await settle();
    await answerAll();
    expect(draws()).toEqual(['b1:0']);
  });

  it('leaves nothing behind: drawn, waiting, or failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, asked, answer } = setup({
      a1: { left: 0, chunks: 1 },
      b1: { left: 0, chunks: 2 },
      c1: { left: 0, chunks: 1 },
    });
    orch.setViewport(showing());
    await settle();
    await answer(); // a1:0
    asked.shift()!.fail(new Error('boom')); // b1, both
    await settle();
    const ids = ['a1-ch0-chunk0', 'b1-ch0-chunk0', 'b1-ch0-chunk1', 'c1-ch0-chunk0'];
    expect(keptBy(orch)).toEqual({
      ...{ done: [ids[0]], shown: [ids[0]], waiting: [] },
      failed: [ids[1], ids[2]],
    });
    for (const id of ids) orch.unregisterCanvas(id);
    await settle();
    expect(keptBy(orch)).toEqual(NOTHING);
  });

  it('leaves nothing behind when it was shown and the other channel failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, answer, mockPool } = setup({ a1: { left: 0, chunks: 1, channels: 2 } });
    mockPool.renderChunks.mockImplementation(async ({ channelIndex }, _generation, onShown) => {
      if (channelIndex === 1) throw new Error('boom');
      onShown();
    });
    orch.setViewport(showing());
    await settle();
    await answer();
    const ids = ['a1-ch0-chunk0', 'a1-ch1-chunk0'];
    expect(keptBy(orch)).toEqual({ ...NOTHING, shown: [ids[0]], failed: ids });
    for (const id of ids) orch.unregisterCanvas(id);
    expect(keptBy(orch)).toEqual(NOTHING);
  });
});

describe('a draw that ends after its pass was stopped', () => {
  /** The draw of `a1:0` is under way, and ends when `end` is called. */
  async function heldDraw() {
    const made = setup({ a1: { left: 0, chunks: 1 }, b1: { left: 9000, chunks: 1 } });
    let end = () => {};
    made.mockPool.renderChunks.mockImplementationOnce(
      (_params, _generation, onShown: () => void) =>
        new Promise<void>((resolve) => {
          end = () => {
            resolve();
            onShown();
          };
        })
    );
    made.orch.setViewport(showing());
    await settle();
    await made.answer();
    return { ...made, end: () => end() };
  }

  it.each([
    ['at once', false],
    ['while the next pass runs', true],
  ])('by a scroll, %s: what it drew is not drawn again', async (_, isLater) => {
    const { orch, answerAll, draws, aborts, end } = await heldDraw();
    const before = aborts();
    orch.setViewport(showing(1000, 9000));
    expect(aborts()).toBe(before + 1);
    if (isLater) await settle();
    end();
    await settle();
    await answerAll();
    expect(draws()).toEqual(['a1:0', 'b1:0']);
    const { done, shown } = keptBy(orch);
    expect(new Set(shown)).toEqual(new Set(done));
  });

  it('by a new look: it is not one of that look', async () => {
    const { orch, answerAll, draws, events, end } = await heldDraw();
    orch.setColorMap('magma');
    end();
    await settle();
    expect(events).not.toContain('ready a'); // its FFT for the new look is under way
    await answerAll();
    expect(events.filter((e) => e === 'ready a')).toHaveLength(1);
    expect(draws()).toEqual(['a1:0', 'a1:0', 'b1:0']);
  });

  it.each([
    [0, 1],
    [1, 0],
  ])(
    'by a look that is taken back, channel %i shown before that and channel %i after: the track is ready once, and not drawn again',
    async (first, second) => {
      const { orch, answer, answerAll, events, mockPool } = setup({
        a1: { left: 0, chunks: 1, channels: 2 },
      });
      const end: Array<() => void> = [];
      mockPool.renderChunks.mockImplementation(
        ({ channelIndex }, _generation, onShown) =>
          new Promise<void>((resolve) => {
            end[channelIndex] = () => {
              resolve();
              onShown();
            };
          })
      );
      orch.setViewport(showing());
      await settle();
      await answer();
      orch.setColorMap('magma');
      end[first]();
      await settle();
      orch.setColorMap('viridis');
      end[second]();
      await settle();
      await answerAll();
      expect(events).toEqual(['ready a']);
      expect(mockPool.renderChunks).toHaveBeenCalledTimes(2);
      const { done, shown, waiting } = keptBy(orch);
      expect(new Set(shown)).toEqual(new Set(['a1-ch0-chunk0', 'a1-ch1-chunk0']));
      expect(new Set(done)).toEqual(new Set(shown));
      expect(waiting).toEqual([]);
    }
  );
});

it('a clip that comes on a track of another look while it is drawn is drawn again with that', async () => {
  const audio = {};
  const { orch, clips, registerClip, answerAll, draws, mockPool } = setup({
    a1: { left: 0, chunks: 1 },
  });
  registerClip('a1', audio);
  orch.setTrackSettings('b', { colorMap: 'magma' });
  orch.setViewport(showing());
  await settle();
  clips.a1.track = 'b'; // the registration says so before the clip is registered again
  await answerAll();
  registerClip('a1', audio);
  await settle();
  await answerAll();
  expect(draws()).toEqual(['a1:0', 'a1:0']);
  const [before, after] = mockPool.renderChunks.mock.calls.map(([{ colorLUT }]) => colorLUT);
  expect(after).not.toEqual(before);
});

it("a clip's new audio leaves the FFT of another clip alone", async () => {
  const { orch, registerClip, answerAll, draws, aborts } = setup({
    a1: { left: 0, chunks: 1 },
    b1: { left: 0, chunks: 1 },
  });
  orch.setViewport(showing());
  await settle();
  const before = aborts();
  registerClip('b1'); // it waits
  await settle();
  expect(aborts()).toBe(before);
  await answerAll();
  expect(draws()).toEqual(['a1:0', 'b1:0']);
});

it('another zoom tells of a track again whose canvases were far off and not drawn yet', async () => {
  const { orch, events } = setup({ a1: { left: 9000, chunks: 1 } });
  orch.setViewport(showing());
  await settle();
  expect(events).toEqual(['ready a']);
  orch.setViewport({ ...showing(), samplesPerPixel: 20 });
  await settle();
  expect(events).toEqual(['ready a', 'ready a']);
});
