// `onDrawn` on a canvas registration: called once, when the worker has first
// drawn that canvas.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CanvasRegistration } from '../src/orchestrator/registrations';
import { makeOrchestratorWithMockPool, settle } from './helpers/orchestratorTestUtils';

const canvas = (more: Partial<CanvasRegistration> = {}): CanvasRegistration => ({
  canvasId: 'one',
  canvas: {} as OffscreenCanvas,
  clipId: 'c',
  trackId: 't',
  channelIndex: 0,
  chunkIndex: 0,
  globalPixelOffset: 0,
  widthPx: 100,
  heightPx: 50,
  ...more,
});

const clip = {
  clipId: 'c',
  trackId: 't',
  audio: {},
  channelData: [new Float32Array(48000)],
  sampleRate: 48000,
  offsetSamples: 0,
  durationSamples: 48000,
};

function setup(visibleEndPx = 500) {
  const { orch, mockPool } = makeOrchestratorWithMockPool({ fftSize: 256 });
  orch.registerClip(clip);
  orch.setViewport({
    visibleStartPx: 0,
    visibleEndPx,
    bufferStartPx: 0,
    bufferEndPx: visibleEndPx,
    samplesPerPixel: 100,
  });
  /** The draws the worker was asked for, each finished by the test: drawn, then shown. */
  const draws: Array<{ ids: string[]; done: () => void; show: () => void; finish: () => void }> =
    [];
  mockPool.renderChunks.mockImplementation(
    ({ canvasIds: ids }: { canvasIds: string[] }, _generation: number, show: () => void) =>
      new Promise<void>((done) => {
        const finish = () => {
          done();
          show();
        };
        draws.push({ ids, done, show, finish });
      })
  );
  return { orch, mockPool, draws };
}

describe('SpectrogramOrchestrator: onDrawn', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is called when the draw is done, and not again for a later one', async () => {
    const { orch, draws } = setup();
    const onDrawn = vi.fn();
    orch.registerCanvas(canvas({ onDrawn }));
    await settle();
    expect(draws).toHaveLength(1);
    expect(onDrawn).not.toHaveBeenCalled();
    draws[0].finish();
    await settle();
    expect(onDrawn).toHaveBeenCalledTimes(1);

    orch.setColorMap('magma');
    await settle();
    draws[1].finish();
    await settle();
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });

  it('waits until the browser has the drawing; the next draw does not', async () => {
    const { orch, draws } = setup(3000);
    const onDrawn = vi.fn();
    orch.registerCanvas(canvas({ onDrawn }));
    orch.registerCanvas(canvas({ canvasId: 'other', chunkIndex: 2, globalPixelOffset: 2000 }));
    await settle();
    draws[0].done();
    await settle();
    expect(draws).toHaveLength(2);
    expect(onDrawn).not.toHaveBeenCalled();
    draws[0].show();
    expect(onDrawn).toHaveBeenCalledTimes(1);
  });

  it('the channels of a clip are drawn at once, and called when the last is shown', async () => {
    const { orch, mockPool, draws } = setup();
    const calls: string[] = [];
    const stereo = [new Float32Array(48000), new Float32Array(48000)];
    orch.registerClip({ ...clip, audio: {}, channelData: stereo });
    for (const channelIndex of [0, 1]) {
      const canvasId = `ch${channelIndex}`;
      orch.registerCanvas(canvas({ canvasId, channelIndex, onDrawn: () => calls.push(canvasId) }));
    }
    await settle();
    expect(mockPool.computeFFT).toHaveBeenCalledTimes(1);
    expect(draws.map(({ ids }) => ids)).toEqual([['ch0'], ['ch1']]);
    draws[1].finish();
    await settle();
    expect(calls).toEqual([]);
    draws[0].finish();
    expect(calls).toEqual(['ch0', 'ch1']);
  });

  it('is not called for a canvas unregistered before the draw was done', async () => {
    const { orch, draws } = setup();
    const onDrawn = vi.fn();
    orch.registerCanvas(canvas({ onDrawn }));
    await settle();
    orch.unregisterCanvas('one');
    draws[0].finish();
    await settle();
    expect(onDrawn).not.toHaveBeenCalled();
  });

  it('is not called when the draw failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, mockPool } = setup();
    mockPool.renderChunks.mockRejectedValue(new Error('no'));
    const onDrawn = vi.fn();
    orch.registerCanvas(canvas({ onDrawn }));
    await settle();
    expect(mockPool.renderChunks).toHaveBeenCalled();
    expect(onDrawn).not.toHaveBeenCalled();
  });

  it('a canvas registered under the same id is not drawn with the part of the old one', async () => {
    const { orch, mockPool, draws } = setup();
    let computed = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (computed = () => resolve({ cacheKey: 'old' })))
    );
    const [first, second] = [vi.fn(), vi.fn()];
    orch.registerCanvas(canvas({ onDrawn: first }));
    await settle();
    // Replaced while the old one's FFT runs: the worker would draw the new
    // canvas, which has the id now, with the old part.
    orch.unregisterCanvas('one');
    orch.registerClip({ ...clip, offsetSamples: 4000, durationSamples: 44000 });
    orch.registerCanvas(canvas({ onDrawn: second }));
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ready);
    computed();
    await settle();
    expect(mockPool.renderChunks.mock.calls.map(([{ cacheKey }]) => cacheKey)).toEqual(['k']);
    expect(ready).not.toHaveBeenCalled(); // nothing is drawn yet
    draws[0].finish();
    await settle();
    expect(ready).toHaveBeenCalledTimes(1);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });

  it('a track is not ready while canvases that replaced the drawn ones wait', async () => {
    const { orch, mockPool, draws } = setup(1500);
    let computed = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (computed = () => resolve({ cacheKey: 'old' })))
    );
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ready);
    const two = { canvasId: 'two', chunkIndex: 1, globalPixelOffset: 1000 };
    orch.registerCanvas(canvas({ widthPx: 1000 }));
    orch.registerCanvas(canvas(two));
    await settle();
    // One of the two canvases is another one by the time the FFT is there.
    orch.unregisterCanvas('two');
    orch.registerCanvas(canvas(two));
    computed();
    await settle();
    draws[0].finish();
    await settle();
    expect(draws.map(({ ids }) => ids)).toEqual([['one'], ['two']]);
    expect(ready).not.toHaveBeenCalled();
    draws[1].finish();
    await settle();
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('a track is ready without a canvas that is gone when nothing replaces it', async () => {
    const { orch, mockPool, draws } = setup(1500);
    let computed = () => {};
    mockPool.computeFFT.mockImplementationOnce(
      () => new Promise((resolve) => (computed = () => resolve({ cacheKey: 'k' })))
    );
    const ready = vi.fn();
    orch.addEventListener('viewport-ready', ready);
    orch.registerCanvas(canvas({ widthPx: 1000 }));
    orch.registerCanvas(canvas({ canvasId: 'two', chunkIndex: 1, globalPixelOffset: 1000 }));
    await settle();
    orch.unregisterCanvas('two');
    computed();
    await settle();
    draws[0].finish();
    await settle();
    expect(draws.map(({ ids }) => ids)).toEqual([['one']]);
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('one that throws stops neither the other canvases nor the draw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { orch, draws } = setup();
    const errors = vi.fn();
    orch.addEventListener('viewport-error', errors);
    const onDrawn = vi.fn();
    orch.registerCanvas(
      canvas({
        widthPx: 1000,
        onDrawn: () => {
          throw new Error('the page');
        },
      })
    );
    orch.registerCanvas(
      canvas({ canvasId: 'two', chunkIndex: 1, globalPixelOffset: 1000, onDrawn })
    );
    // Until the second canvas is drawn: how many ticks that takes is the machine's.
    await vi.waitFor(() => {
      draws.forEach((draw) => draw.finish());
      expect(onDrawn).toHaveBeenCalled();
    });
    await settle();
    expect(onDrawn).toHaveBeenCalledTimes(1);
    expect(errors).not.toHaveBeenCalled();
    expect(warn.mock.calls.flat().join()).toContain('onDrawn');
  });
});
