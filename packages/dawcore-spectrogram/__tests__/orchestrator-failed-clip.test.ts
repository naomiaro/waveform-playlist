// A clip whose draw failed: what tries it again, and what does not.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setup, showing } from './helpers/heldFfts';
import { settle } from './helpers/orchestratorTestUtils';

const AUDIO = { a1: {}, b1: {} };
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** The first of the two chunks of `a1` has failed, and `b1` is under way. */
async function failFirst() {
  const made = setup({ a1: { left: 0, chunks: 2 }, b1: { left: 0, chunks: 1 } });
  made.registerClip('a1', AUDIO.a1);
  made.registerClip('b1', AUDIO.b1);
  made.orch.setTrackSettings('b', { colorMap: 'magma' });
  made.orch.setViewport(showing());
  await settle();
  made.asked.shift()!.fail(new Error('boom'));
  await settle();
  return made;
}

it('leaves its rest, and nothing tries it again by itself', async () => {
  const { orch, registerClip, answerAll, draws, mockPool } = await failFirst();
  await answerAll();
  // As both editors do at each change of the tracks.
  for (let i = 0; i < 3; i++) {
    registerClip('a1', AUDIO.a1);
    registerClip('b1', AUDIO.b1);
    orch.setViewport(showing());
    await settle();
  }
  expect(draws()).toEqual(['b1:0']);
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(2);
  expect(warn).toHaveBeenCalledTimes(1);
});

it('with new audio is next again, before what is off screen', async () => {
  const { registerCanvas, registerClip, answerAll, draws } = await failFirst();
  registerCanvas('b1', 1);
  registerClip('a1', {});
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'a1:0', 'b1:1', 'a1:1']);
});

it('with new audio is drawn also when all else was done', async () => {
  const { registerClip, answerAll, draws } = await failFirst();
  await answerAll();
  registerClip('a1', {});
  await settle();
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'a1:0', 'a1:1']);
});

it('on a track of another look is drawn with that', async () => {
  const { clips, registerClip, answerAll, draws, mockPool } = await failFirst();
  await answerAll();
  clips.a1.track = 'b';
  registerClip('a1', AUDIO.a1);
  await settle();
  await answerAll();
  const luts = mockPool.renderChunks.mock.calls.map(([{ colorLUT }]) => colorLUT);
  expect(draws()).toEqual(['b1:0', 'a1:0', 'a1:1']);
  expect(luts[1]).toEqual(luts[0]);
});

it('that fails with its new audio too is left again', async () => {
  const { registerClip, asked, answerAll, mockPool } = await failFirst();
  await answerAll();
  mockPool.computeFFT.mockClear();
  registerClip('a1', {});
  await settle();
  for (let i = 0; i < 10 && asked.length > 0; i++) {
    asked.shift()!.fail(new Error('boom'));
    await settle();
  }
  expect(asked).toEqual([]);
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
});

it('is tried again, all of it, by a canvas that registers when the others are drawn', async () => {
  const { registerCanvas, answerAll, draws } = await failFirst();
  await answerAll();
  registerCanvas('b1', 1);
  await settle();
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'a1:0', 'a1:1', 'b1:1']);
});

it('is tried again once by the pass that a canvas brings, and left when it fails again', async () => {
  const { registerCanvas, asked, answer, mockPool } = await failFirst();
  registerCanvas('b1', 1);
  await answer(2);
  asked.shift()!.fail(new Error('boom'));
  await settle();
  expect(asked).toEqual([]);
  expect(mockPool.computeFFT).toHaveBeenCalledTimes(4);
  expect(warn).toHaveBeenCalledTimes(2);
});

it('that is tried again for new audio is drawn once', async () => {
  const { registerClip, answer, answerAll, draws } = await failFirst();
  const audio = {};
  registerClip('a1', audio);
  await answer(); // b1; the first chunk of a1 is under way
  registerClip('a1', audio);
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'a1:0', 'a1:1']);
});

it('that is tried again for a new look is drawn once', async () => {
  const { orch, registerClip, answerAll, draws } = await failFirst();
  await answerAll();
  orch.setTrackSettings('a', { colorMap: 'grayscale' });
  await settle(); // the first chunk of a1 is under way
  registerClip('a1', AUDIO.a1);
  await answerAll();
  expect(draws()).toEqual(['b1:0', 'a1:0', 'a1:1']);
});
