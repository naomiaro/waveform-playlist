import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { makeOrchestratorWithMockPool } from './helpers/orchestratorTestUtils';

/**
 * A render pass that has begun can reach the canvas of a clip that was removed
 * meanwhile. The canvas goes with its clip, so only one whose clip was never
 * registered is worth a warning.
 */

const WARNING = 'no clip audio';
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});
const warnings = () =>
  warn.mock.calls
    .map(([text]: unknown[]) => String(text))
    .filter((text: string) => text.includes(WARNING));

const canvas = (clipId: string) => ({
  canvasId: `${clipId}-ch0-chunk0`,
  canvas: {} as OffscreenCanvas,
  clipId,
  trackId: 't1',
  channelIndex: 0,
  chunkIndex: 0,
  globalPixelOffset: 0,
  widthPx: 1000,
  heightPx: 100,
});

/** Two clips; the pass waits in the computation of the first. */
async function passInFirstClip() {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  const answers: Array<() => void> = [];
  mockPool.computeFFT.mockImplementation(
    () => new Promise((resolve) => answers.push(() => resolve({ cacheKey: 'k' })))
  );
  for (const clipId of ['a', 'b']) {
    orch.registerClip({
      clipId,
      trackId: 't1',
      channelData: [new Float32Array(48000)],
      sampleRate: 48000,
      offsetSamples: 0,
      durationSamples: 48000,
    });
    orch.registerCanvas(canvas(clipId));
  }
  orch.setViewport({
    visibleStartPx: 0,
    visibleEndPx: 1000,
    bufferStartPx: 0,
    bufferEndPx: 1000,
    samplesPerPixel: 48,
    sampleRate: 48000,
  });
  await vi.waitFor(() => expect(answers).toHaveLength(1));
  return { orch, mockPool, answer: () => answers[0]() };
}
const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

it.each(['the clip first', 'its canvas first'])(
  'a removed clip gives no warning: %s',
  async (order) => {
    const { orch, mockPool, answer } = await passInFirstClip();
    if (order === 'its canvas first') orch.unregisterCanvas('b-ch0-chunk0');
    orch.unregisterClip('b');
    answer();
    await settled();
    expect(mockPool.renderChunks).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    orch.dispose();
  }
);

it.each(['b', 'never'])('a canvas registered without a clip gives one: %s', async (clipId) => {
  const { orch, mockPool, answer } = await passInFirstClip();
  mockPool.computeFFT.mockResolvedValue({ cacheKey: 'k' });
  if (clipId === 'b') {
    orch.unregisterClip('b');
    orch.unregisterCanvas('b-ch0-chunk0');
  }
  orch.registerCanvas(canvas(clipId));
  // Also when another clip is removed meanwhile.
  if (clipId !== 'b') orch.unregisterClip('b');
  answer();
  await vi.waitFor(() => expect(warnings()).toHaveLength(1));
  expect(warnings()[0]).toContain(`${clipId}-ch0-chunk0`);
  orch.dispose();
});
