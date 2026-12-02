import { describe, it, expect, vi, beforeAll, afterAll } from 'vitest';

/**
 * #998: a canvas's size in device pixels is a whole number, rounded. The
 * worker sizes each canvas it draws to `canvasWidth × devicePixelRatio`; a
 * fraction assigned to `width` is truncated (1 × 1.5 = 1.5 became 1, and
 * 101 × 1.5 = 151.5 became 151), so the worker rounds it.
 *
 * Driven through the real worker module, as in worker-render-mapping.test.ts.
 */

const posted: Array<{ id: string; type: string; cacheKey?: string }> = [];
let handler: (e: { data: unknown }) => void;

class FakeOffscreenCanvas {
  constructor(
    public width: number,
    public height: number
  ) {}
  getContext() {
    return { putImageData: vi.fn() };
  }
}

beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
  (self as unknown as { postMessage: (msg: unknown) => void }).postMessage = (msg: unknown) => {
    posted.push(msg as (typeof posted)[number]);
  };
  await import('../src/worker/spectrogram.worker');
  handler = self.onmessage as unknown as (e: { data: unknown }) => void;
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe('spectrogram worker: canvas size in device pixels (#998)', () => {
  it('rounds width and height at a fractional ratio', async () => {
    const sampleRate = 8000;
    const channel = new Float32Array(4000);
    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-1',
        generation: 0,
        clipId: 'clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples: 0,
        durationSamples: 4000,
        mono: false,
        sampleRange: { start: 0, end: 4000 },
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    const cacheKey = posted.find((m) => m.id === 'fft-1')!.cacheKey!;

    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        resetTransform: vi.fn(),
        clearRect: vi.fn(),
        imageSmoothingEnabled: false,
        createImageData: (w: number, h: number) => ({
          data: new Uint8ClampedArray(w * h * 4),
          width: w,
          height: h,
        }),
        putImageData: vi.fn(),
        drawImage: vi.fn(),
      }),
    };
    handler({ data: { type: 'register-canvas', canvasId: 'clip-ch0-chunk1', canvas } });

    handler({
      data: {
        type: 'render-chunks',
        id: 'render-1',
        generation: 0,
        cacheKey,
        canvasIds: ['clip-ch0-chunk1'],
        canvasWidths: [1],
        globalPixelOffsets: [0],
        canvasHeight: 101,
        devicePixelRatio: 1.5,
        samplesPerPixel: 400,
        colorLUT: new Uint8Array(256 * 3),
        frequencyScale: 'linear',
        minFrequency: 0,
        maxFrequency: 0,
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });

    expect(posted.find((m) => m.id === 'render-1')?.type).toBe('done');
    expect([canvas.width, canvas.height]).toEqual([2, 152]);
  });
});
