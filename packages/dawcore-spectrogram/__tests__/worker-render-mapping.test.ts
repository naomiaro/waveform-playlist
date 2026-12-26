import { describe, it, expect, vi, beforeAll } from 'vitest';

/**
 * End-to-end pixel→audio mapping through the real worker module (#554).
 *
 * Scenario: an audio file whose first half is silence and second half is
 * full-scale noise. The clip is trimmed to the loud second half
 * (offsetSamples = 4000). Rendering the clip must show the LOUD region —
 * the file sample displayed at clip pixel x is offsetSamples + x·spp.
 *
 * The worker module registers `self.onmessage` at import time; we drive it
 * by invoking that handler directly and capturing `self.postMessage`.
 */

interface CapturedImage {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

const posted: Array<{ id: string; type: string; cacheKey?: string; error?: string }> = [];
let handler: (e: { data: unknown }) => void;

function makeMockCanvas(captured: { img: CapturedImage | null }): unknown {
  const ctx = {
    resetTransform: vi.fn(),
    clearRect: vi.fn(),
    imageSmoothingEnabled: false,
    createImageData: (w: number, h: number): CapturedImage => ({
      data: new Uint8ClampedArray(w * h * 4),
      width: w,
      height: h,
    }),
    putImageData: (img: CapturedImage) => {
      captured.img = img;
    },
    drawImage: vi.fn(),
  };
  return {
    width: 0,
    height: 0,
    getContext: () => ctx,
  };
}

function grayscaleIdentityLUT(): Uint8Array {
  const lut = new Uint8Array(256 * 3);
  for (let i = 0; i < 256; i++) {
    lut[i * 3] = lut[i * 3 + 1] = lut[i * 3 + 2] = i;
  }
  return lut;
}

beforeAll(async () => {
  (self as unknown as { postMessage: (msg: unknown) => void }).postMessage = (msg: unknown) => {
    posted.push(msg as (typeof posted)[number]);
  };
  await import('../src/worker/spectrogram.worker');
  handler = self.onmessage as unknown as (e: { data: unknown }) => void;
  expect(typeof handler).toBe('function');
});

describe('spectrogram worker — render mapping honors clip offsetSamples (#554)', () => {
  it('a clip trimmed to the loud half of a file renders loud columns, not the silent half', async () => {
    const sampleRate = 8000;
    const fileLength = 8000;
    const offsetSamples = 4000;
    const durationSamples = 4000;

    // Deterministic full-scale "noise" in the second half only.
    const channel = new Float32Array(fileLength);
    for (let i = offsetSamples; i < fileLength; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }

    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-1',
        generation: 0,
        clipId: 'trimmed-clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples,
        durationSamples,
        mono: false,
        sampleRange: { start: offsetSamples, end: offsetSamples + durationSamples },
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    const fftResponse = posted.find((m) => m.id === 'fft-1');
    expect(fftResponse?.type).toBe('cache-key');
    const cacheKey = fftResponse!.cacheKey!;

    const captured: { img: CapturedImage | null } = { img: null };
    handler({
      data: {
        type: 'register-canvas',
        canvasId: 'trimmed-clip-ch0-chunk0',
        canvas: makeMockCanvas(captured),
      },
    });

    handler({
      data: {
        type: 'render-chunks',
        id: 'render-1',
        generation: 0,
        cacheKey,
        canvasIds: ['trimmed-clip-ch0-chunk0'],
        canvasWidths: [10],
        globalPixelOffsets: [0], // clip-relative: chunk 0 starts at clip pixel 0
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 400, // 10 px cover the full 4000-sample clip
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'mel',
        minFrequency: 0,
        maxFrequency: 0, // 0 → sampleRate / 2
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });

    const renderResponse = posted.find((m) => m.id === 'render-1');
    expect(renderResponse?.type).toBe('done');
    expect(captured.img).not.toBeNull();

    const { data, width, height } = captured.img!;
    // Every pixel column displays part of the loud region → at least one
    // bright pixel per column. Under the pre-fix mapping (pixel·spp −
    // fftStartSample, ignoring offsetSamples) every column computes a
    // negative frame index and the whole canvas stays black.
    for (let x = 0; x < width; x++) {
      let maxRed = 0;
      for (let y = 0; y < height; y++) {
        maxRed = Math.max(maxRed, data[(y * width + x) * 4]);
      }
      expect(maxRed, 'column ' + x + ' should show the loud trimmed region').toBeGreaterThan(100);
    }
  });
});

describe('spectrogram worker — render mapping scales samplesPerPixel by context rate (#1263)', () => {
  it('converts samplesPerPixel once: silent half black, loud half bright', async () => {
    const sampleRate = 8000;
    const fileLength = 8000;
    const offsetSamples = 0;
    const durationSamples = 8000;

    // First half silence (zeros), second half full-scale deterministic noise.
    // For i >= 4000: Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9
    const channel = new Float32Array(fileLength);
    for (let i = 4000; i < fileLength; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }

    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-transition',
        generation: 0,
        clipId: 'transition-clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples,
        durationSamples,
        mono: false,
        sampleRange: { start: 0, end: 8000 },
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    const fftResponse = posted.find((m) => m.id === 'fft-transition');
    expect(fftResponse?.type).toBe('cache-key');
    const cacheKey = fftResponse!.cacheKey!;

    const captured: { img: CapturedImage | null } = { img: null };
    handler({
      data: {
        type: 'register-canvas',
        canvasId: 'transition-clip-ch0-chunk0',
        canvas: makeMockCanvas(captured),
      },
    });

    handler({
      data: {
        type: 'render-chunks',
        id: 'render-transition',
        generation: 0,
        cacheKey,
        canvasIds: ['transition-clip-ch0-chunk0'],
        canvasWidths: [20],
        globalPixelOffsets: [0],
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 800, // 800 context(16000 Hz) samples/px → 400 buffer(8000 Hz) samples/px
        contextSampleRate: 16000,
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'mel',
        minFrequency: 0,
        maxFrequency: 0, // 0 → sampleRate / 2
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });

    const renderResponse = posted.find((m) => m.id === 'render-transition');
    expect(renderResponse?.type).toBe('done');
    expect(captured.img).not.toBeNull();

    const { data, width, height } = captured.img!;
    // effective spp = 800 * 8000/16000 = 400 buffer samples/px, so column x
    // shows file sample 400x: columns 0-9 land in the silent first half
    // (samples 0-3999), columns 10-19 in the loud second half. With no
    // conversion (800/px) column 7 would already show loud sample 5600 and
    // columns >= 10 would run past the clip end and stay black; with the
    // conversion applied twice (200/px) columns 10-19 would still show
    // samples 2000-3800 and stay black. Only the single correct conversion
    // produces black-then-loud at column 10.
    for (let x = 0; x < width; x++) {
      let maxRed = 0;
      for (let y = 0; y < height; y++) {
        maxRed = Math.max(maxRed, data[(y * width + x) * 4]);
      }
      if (x < 10) {
        expect(maxRed, 'column ' + x + ' should be black (silent half)').toBe(0);
      } else {
        expect(maxRed, 'column ' + x + ' should show the loud half').toBeGreaterThan(100);
      }
    }
  });

  it('stays black past the clip end when contextSampleRate is absent', async () => {
    const sampleRate = 8000;
    const fileLength = 8000;
    const offsetSamples = 4000;
    const durationSamples = 4000;

    // Deterministic full-scale "noise" in the second half only.
    const channel = new Float32Array(fileLength);
    for (let i = offsetSamples; i < fileLength; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }

    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-mixed-control',
        generation: 0,
        clipId: 'mixed-rate-control-clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples,
        durationSamples,
        mono: false,
        sampleRange: { start: offsetSamples, end: offsetSamples + durationSamples },
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    const fftResponse = posted.find((m) => m.id === 'fft-mixed-control');
    expect(fftResponse?.type).toBe('cache-key');
    const cacheKey = fftResponse!.cacheKey!;

    const captured: { img: CapturedImage | null } = { img: null };
    handler({
      data: {
        type: 'register-canvas',
        canvasId: 'mixed-rate-control-clip-ch0-chunk0',
        canvas: makeMockCanvas(captured),
      },
    });

    handler({
      data: {
        type: 'render-chunks',
        id: 'render-mixed-control',
        generation: 0,
        cacheKey,
        canvasIds: ['mixed-rate-control-clip-ch0-chunk0'],
        canvasWidths: [10],
        globalPixelOffsets: [0],
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 800, // unconverted: no contextSampleRate → 800 buffer samples/px
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'mel',
        minFrequency: 0,
        maxFrequency: 0,
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });

    const renderResponse = posted.find((m) => m.id === 'render-mixed-control');
    expect(renderResponse?.type).toBe('done');
    expect(captured.img).not.toBeNull();

    const { data, width, height } = captured.img!;
    // Unconverted 800 spp: 10 px span 8000 samples, twice the 4000-sample loud
    // clip. Columns past the clip map to frames >= frameCount and the worker
    // skips them, so the last column stays black.
    let lastMaxRed = 0;
    for (let y = 0; y < height; y++) {
      lastMaxRed = Math.max(lastMaxRed, data[(y * width + (width - 1)) * 4]);
    }
    expect(lastMaxRed, 'last column should be black (past end of FFT data)').toBe(0);
  });
});

describe('spectrogram worker — columnSamples (a clip under a changing tempo)', () => {
  it('each column shows the sample it names, on every canvas', async () => {
    // Silence, loud from sample 4000 on; the FFT covers it from sample 1000.
    const channel = new Float32Array(8000);
    for (let i = 4000; i < channel.length; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }
    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-columns',
        generation: 0,
        clipId: 'columns-clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate: 8000,
        offsetSamples: 1000,
        durationSamples: 7000,
        mono: false,
        sampleRange: { start: 1000, end: 8000 },
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    const { cacheKey } = posted.find((m) => m.id === 'fft-columns')!;
    const canvasIds = ['columns-clip-ch0-chunk0', 'columns-clip-ch0-chunk1'];
    const images = canvasIds.map((canvasId) => {
      const captured: { img: CapturedImage | null } = { img: null };
      handler({ data: { type: 'register-canvas', canvasId, canvas: makeMockCanvas(captured) } });
      return captured;
    });
    handler({
      data: {
        type: 'render-chunks',
        id: 'render-columns',
        generation: 0,
        cacheKey,
        canvasIds,
        canvasWidths: [4, 3],
        globalPixelOffsets: [0, 1000],
        columnSamples: [
          new Float64Array([1000, 2000, 4500, 6000]),
          new Float64Array([5000, 1500.5, 7000]),
        ],
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 400, // not read: at one zoom column 1 of the second is past the end
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'mel',
        minFrequency: 0,
        maxFrequency: 0,
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });
    expect(posted.find((m) => m.id === 'render-columns')?.type).toBe('done');
    const isLoud = ({ img }: { img: CapturedImage | null }) =>
      Array.from({ length: img!.width }, (_, x) =>
        Array.from({ length: img!.height }, (_, y) => img!.data[(y * img!.width + x) * 4])
      ).map((column) => Math.max(...column) > 100);
    expect(images.map(isLoud)).toEqual([
      [false, false, true, true],
      [true, false, true],
    ]);
  });
});

describe('spectrogram worker — linear frequency scale (#557)', () => {
  it('paints the full canvas including the top row (no transparent stripe)', async () => {
    const sampleRate = 8000;
    const channel = new Float32Array(4000);
    for (let i = 0; i < channel.length; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }

    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-linear',
        generation: 0,
        clipId: 'linear-clip',
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples: 0,
        durationSamples: 4000,
        mono: false,
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    const fftResponse = posted.find((m) => m.id === 'fft-linear');
    expect(fftResponse?.type).toBe('cache-key');

    const captured: { img: CapturedImage | null } = { img: null };
    handler({
      data: {
        type: 'register-canvas',
        canvasId: 'linear-clip-ch0-chunk0',
        canvas: makeMockCanvas(captured),
      },
    });

    handler({
      data: {
        type: 'render-chunks',
        id: 'render-linear',
        generation: 0,
        cacheKey: fftResponse!.cacheKey!,
        canvasIds: ['linear-clip-ch0-chunk0'],
        canvasWidths: [10],
        globalPixelOffsets: [0],
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 400,
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'linear',
        minFrequency: 0,
        maxFrequency: 0,
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });

    expect(posted.find((m) => m.id === 'render-linear')?.type).toBe('done');
    const { data, width } = captured.img!;
    // Top row (y = 0) must be opaque — pre-fix, normalizedY = 1 mapped to
    // bin === frequencyBinCount, was skipped, and the row stayed transparent.
    for (let x = 0; x < width; x++) {
      expect(data[x * 4 + 3], 'top-row alpha at column ' + x).toBe(255);
    }
  });
});

describe('spectrogram worker — frequency band sanitation (review findings on #557)', () => {
  async function renderWithBand(
    tag: string,
    minFrequency: number,
    maxFrequency: number
  ): Promise<Uint8ClampedArray> {
    const sampleRate = 8000;
    const channel = new Float32Array(4000);
    for (let i = 0; i < channel.length; i++) {
      channel[i] = Math.sin(i * 1.234) * Math.sin(i * 0.517) > 0 ? 0.9 : -0.9;
    }

    const fftId = 'fft-band-' + tag;
    handler({
      data: {
        type: 'compute-fft',
        id: fftId,
        generation: 0,
        clipId: 'band-clip-' + tag,
        channelDataArrays: [channel],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate,
        offsetSamples: 0,
        durationSamples: 4000,
        mono: false,
      },
    });
    await new Promise((r) => setTimeout(r, 20));
    const fftResponse = posted.find((m) => m.id === fftId);
    expect(fftResponse?.type).toBe('cache-key');

    const canvasId = 'band-clip-' + tag + '-ch0-chunk0';
    const captured: { img: CapturedImage | null } = { img: null };
    handler({
      data: { type: 'register-canvas', canvasId, canvas: makeMockCanvas(captured) },
    });

    const renderId = 'render-band-' + tag;
    handler({
      data: {
        type: 'render-chunks',
        id: renderId,
        generation: 0,
        cacheKey: fftResponse!.cacheKey!,
        canvasIds: [canvasId],
        canvasWidths: [10],
        globalPixelOffsets: [0],
        canvasHeight: 8,
        devicePixelRatio: 1,
        samplesPerPixel: 400,
        colorLUT: grayscaleIdentityLUT(),
        frequencyScale: 'linear',
        minFrequency,
        maxFrequency,
        gainDb: 20,
        rangeDb: 80,
        channelIndex: 0,
      },
    });
    expect(posted.find((m) => m.id === renderId)?.type).toBe('done');
    return captured.img!.data;
  }

  it('NaN minFrequency renders identically to minFrequency 0 instead of smearing bin 0', async () => {
    const sane = await renderWithBand('sane', 0, 0);
    const nan = await renderWithBand('nan', Number.NaN, 0);
    expect(Array.from(nan)).toEqual(Array.from(sane));
  });

  it('an inverted band (min > max) falls back to the full band instead of flipping the axis', async () => {
    const sane = await renderWithBand('full', 0, 0);
    const inverted = await renderWithBand('inverted', 3000, 1000);
    expect(Array.from(inverted)).toEqual(Array.from(sane));
  });
});

describe('spectrogram worker — input validation (#558)', () => {
  it('compute-fft with no usable channel data returns a typed error, not a NaN spectrogram', async () => {
    handler({
      data: {
        type: 'compute-fft',
        id: 'fft-empty',
        generation: 0,
        clipId: 'never-registered-clip',
        channelDataArrays: [],
        config: { fftSize: 256, zeroPaddingFactor: 1 },
        sampleRate: 8000,
        offsetSamples: 0,
        durationSamples: 4000,
        mono: true,
      },
    });
    await new Promise((r) => setTimeout(r, 20));

    const response = posted.find((m) => m.id === 'fft-empty');
    expect(response?.type).toBe('error');
    expect(response?.error).toMatch(/no channel data/i);
  });
});
