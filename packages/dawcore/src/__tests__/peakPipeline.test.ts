import { describe, it, expect, vi } from 'vitest';

// Mock the worker
vi.mock('../workers/peaksWorker', () => ({
  createPeaksWorker: vi.fn(() => ({
    generate: vi.fn(() =>
      Promise.resolve({
        scale: 128,
        bits: 16,
        channels: 1,
        length: 100,
        duration: 1.0,
        sample_rate: 48000,
        channel: (_ch: number) => ({
          min_array: () => new Int16Array(100).fill(-100),
          max_array: () => new Int16Array(100).fill(100),
        }),
        resample: vi.fn(function (this: any, opts: any) {
          // Return a mock resampled WaveformData
          const ratio = opts.scale / this.scale;
          const newLength = Math.ceil(this.length / ratio);
          return {
            scale: opts.scale,
            bits: this.bits,
            channels: this.channels,
            length: newLength,
            duration: this.duration,
            sample_rate: this.sample_rate,
            channel: (_ch: number) => ({
              min_array: () => new Int16Array(newLength).fill(-100),
              max_array: () => new Int16Array(newLength).fill(100),
            }),
            resample: vi.fn(),
            slice: vi.fn(),
          };
        }),
        slice: vi.fn(function (this: any, start: number, end: number) {
          const sliceLen = end - start;
          return {
            ...this,
            length: sliceLen,
            channel: (_ch: number) => ({
              min_array: () => new Int16Array(sliceLen).fill(-100),
              max_array: () => new Int16Array(sliceLen).fill(100),
            }),
            resample: this.resample.bind({ ...this, length: sliceLen }),
          };
        }),
      })
    ),
    isTerminated: vi.fn(() => false),
    terminate: vi.fn(),
  })),
}));

import WaveformData from 'waveform-data';
import { PeakPipeline } from '../workers/peakPipeline';

/** Data as the worker leaves it in the pipeline. */
function generated(pipeline: PeakPipeline, buffer: AudioBuffer, data: unknown): void {
  (pipeline as unknown as { _cache: WeakMap<AudioBuffer, unknown> })._cache.set(buffer, data);
}

function makeBuffer(length = 48000): AudioBuffer {
  return {
    length,
    duration: length / 48000,
    sampleRate: 48000,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(length),
  } as any;
}

function makeWaveformData(scale: number, length = 50): any {
  return {
    scale,
    bits: 16,
    channels: 1,
    length,
    duration: 1.0,
    sample_rate: 48000,
    channel: (_ch: number) => ({
      min_array: () => new Int16Array(length).fill(-80),
      max_array: () => new Int16Array(length).fill(80),
    }),
    resample: vi.fn(function (this: any, opts: any) {
      const ratio = opts.scale / this.scale;
      const newLength = Math.ceil(this.length / ratio);
      return {
        scale: opts.scale,
        bits: this.bits,
        channels: this.channels,
        length: newLength,
        duration: this.duration,
        sample_rate: this.sample_rate,
        channel: (_ch: number) => ({
          min_array: () => new Int16Array(newLength).fill(-80),
          max_array: () => new Int16Array(newLength).fill(80),
        }),
        resample: vi.fn(),
        slice: vi.fn(),
      };
    }),
    slice: vi.fn(),
  };
}

describe('PeakPipeline', () => {
  it('defaults baseScale to 128 and bits to 16', () => {
    const pipeline = new PeakPipeline();
    // Access private fields via any for testing
    expect((pipeline as any)._scaleFor(makeBuffer(), 1024)).toBe(128);
    expect((pipeline as any)._bits).toBe(16);
  });

  it('accepts custom baseScale and bits', () => {
    const pipeline = new PeakPipeline(256, 8);
    expect((pipeline as any)._scaleFor(makeBuffer(), 1024)).toBe(256);
    expect((pipeline as any)._bits).toBe(8);
  });

  it('generatePeaks returns PeakData with correct structure', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();
    const result = await pipeline.generatePeaks(buf, 1024, false);

    expect(result).toHaveProperty('data');
    expect(result).toHaveProperty('length');
    expect(result).toHaveProperty('bits');
    expect(result.data).toBeInstanceOf(Array);
    expect(result.data.length).toBeGreaterThan(0);
  });

  it('generatePeaks caches WaveformData for reuse', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    await pipeline.generatePeaks(buf, 1024, false);
    // Second call at different zoom should use cache (no new worker call)
    await pipeline.generatePeaks(buf, 2048, false);
  });

  it('reextractPeaks returns peaks for cached buffers', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    // First generate to populate cache
    await pipeline.generatePeaks(buf, 1024, false);

    // Re-extract at different zoom
    const clipBuffers = new Map([['clip-1', buf]]);
    const result = pipeline.reextractPeaks(clipBuffers, 2048, false);

    expect(result.size).toBe(1);
    expect(result.has('clip-1')).toBe(true);
    expect(result.get('clip-1')!.data.length).toBeGreaterThan(0);
  });

  it('reextractPeaks passes clip offsets to extractPeaks', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    await pipeline.generatePeaks(buf, 1024, false);

    const clipBuffers = new Map([['clip-1', buf]]);
    const clipOffsets = new Map([['clip-1', { offsetSamples: 4800, durationSamples: 24000 }]]);

    const result = pipeline.reextractPeaks(clipBuffers, 1024, false, clipOffsets);
    expect(result.size).toBe(1);
    // Peaks should be shorter than full buffer (offset + duration subset)
    const fullResult = pipeline.reextractPeaks(clipBuffers, 1024, false);
    expect(result.get('clip-1')!.length).toBeLessThanOrEqual(fullResult.get('clip-1')!.length);
  });

  it('reextractPeaks returns empty map for uncached buffers', () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();
    const clipBuffers = new Map([['clip-1', buf]]);

    const result = pipeline.reextractPeaks(clipBuffers, 1024, false);
    expect(result.size).toBe(0);
  });

  describe('a buffer at another rate than the view (#1263)', () => {
    it('fits a five-minute slice on generation and re-extraction (#1279)', async () => {
      const pipeline = new PeakPipeline(128, 16, () => 48000);
      const durationSamples = 300 * 44100;
      const buffer = { ...makeBuffer(durationSamples), sampleRate: 44100, duration: 300 };
      const length = Math.ceil(durationSamples / 128);
      pipeline.cacheWaveformData(
        buffer,
        WaveformData.create({
          version: 2,
          channels: 1,
          sample_rate: 44100,
          samples_per_pixel: 128,
          bits: 8,
          length,
          data: new Array(length * 2).fill(40),
        })
      );

      const slice = { offsetSamples: 0, durationSamples };
      const made = await pipeline.generatePeaks(buffer, 140, false, 0, durationSamples);
      const zoomed = pipeline
        .reextractPeaks(new Map([['clip', buffer]]), 1024, false, new Map([['clip', slice]]))
        .get('clip')!;
      expect(made.length).toBe(102858);
      expect(made.data[0]).toHaveLength(2 * 102858);
      expect(zoomed.length).toBe(14063);
      expect(zoomed.data[0]).toHaveLength(2 * 14063);
    });

    /** The mock worker's data is 48000 Hz at scale 128; the view is at `rate`. */
    async function cachedAt(rate: () => number) {
      const pipeline = new PeakPipeline(128, 16, rate);
      const buf = makeBuffer();
      const data = makeWaveformData(128);
      generated(pipeline, buf, data);
      return { pipeline, buf, data };
    }

    it('cuts the peaks at the zoom in the samples of the buffer', async () => {
      const { pipeline, buf, data } = await cachedAt(() => 96000);

      await pipeline.generatePeaks(buf, 1024, false);
      pipeline.reextractPeaks(new Map([['c', buf]]), 2048, false);

      expect(data.resample.mock.calls).toEqual([[{ scale: 512 }], [{ scale: 1024 }]]);
    });

    it('reads the rate at each call', async () => {
      let rate = 48000;
      const { pipeline, buf, data } = await cachedAt(() => rate);
      pipeline.reextractPeaks(new Map([['c', buf]]), 1024, false);
      rate = 96000;
      pipeline.reextractPeaks(new Map([['c', buf]]), 1024, false);

      expect(data.resample.mock.calls).toEqual([[{ scale: 1024 }], [{ scale: 512 }]]);
    });
  });

  /** A pipeline whose worker answers at the scale it is asked for, when told to. */
  async function askedPipeline(viewRate?: number) {
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    const scales: number[] = [];
    const answers: Array<(scale?: number) => void> = [];
    vi.mocked(createPeaksWorker).mockImplementationOnce(
      () =>
        ({
          generate: ({ scale }: { scale: number }) => {
            scales.push(scale);
            return new Promise((resolve) =>
              answers.push((at = scale) => resolve(makeWaveformData(at)))
            );
          },
          isTerminated: () => false,
          terminate: () => {},
        }) as unknown as ReturnType<typeof createPeaksWorker>
    );
    return { pipeline: new PeakPipeline(128, 16, () => viewRate), scales, answers };
  }

  it.each([
    [1024, 48000, 128],
    [128, 48000, 128],
    [127, 48000, 64],
    [100, 48000, 64],
    [3, 48000, 2],
    [2, 48000, 1],
    [2, 96000, 1],
    [1, 48000, 1],
    [0.5, 48000, 1],
    [256, 96000, 128],
    [255, 96000, 64],
  ])('a zoom of %d at %d Hz asks the worker for scale %d', async (zoom, viewRate, scale) => {
    const { pipeline, scales } = await askedPipeline(viewRate);
    void pipeline.generatePeaks(makeBuffer(), zoom, false);
    expect(scales).toEqual([scale]);
  });

  it('a finer zoom makes a new job once, and is blank until it is there', async () => {
    const { pipeline, scales, answers } = await askedPipeline(48000);
    const buf = makeBuffer();
    const first = pipeline.generatePeaks(buf, 1024, false);
    const finer = pipeline.generatePeaks(buf, 64, false);
    expect(scales).toEqual([128]); // one job at a time
    answers[0]();
    await first;
    expect(pipeline.needsGeneration(buf, 128)).toBe(false);
    expect(pipeline.needsGeneration(buf, 64)).toBe(true);
    expect(pipeline.reextractPeaks(new Map([['c', buf]]), 64, false).get('c')!.length).toBe(0);
    // Its zoom may be gone by now: the caller asks again when it is not.
    expect((await finer).length).toBe(0);
    expect(scales).toEqual([128]);
    const again = pipeline.generatePeaks(buf, 64, false);
    answers[1]();
    expect((await again).length).toBeGreaterThan(0);
    expect(scales).toEqual([128, 64]);
    expect(pipeline.needsGeneration(buf, 64)).toBe(false);
    await pipeline.generatePeaks(buf, 1024, false);
    expect(scales).toHaveLength(2);
  });

  it('given peaks that reach the zoom leave nothing to generate', () => {
    const pipeline = new PeakPipeline(
      128,
      16,
      () => 48000,
      () => true
    );
    const buf = makeBuffer();
    pipeline.cacheWaveformData(buf, makeWaveformData(256));
    expect(pipeline.needsGeneration(buf, 256)).toBe(false);
    expect(pipeline.needsGeneration(buf, 255)).toBe(true);
  });

  it('finer peaks are not kept for a source its given peaks serve', () => {
    let regenerate = true;
    const pipeline = new PeakPipeline(
      128,
      16,
      () => 48000,
      () => regenerate
    );
    const buf = makeBuffer();
    pipeline.cacheWaveformData(buf, makeWaveformData(256));
    generated(pipeline, buf, makeWaveformData(64));
    const release = () => {
      pipeline.releaseFinePeaks(
        () => [buf],
        () => 64
      );
      pipeline.releaseFinePeaksNow();
    };
    release();
    expect(pipeline.needsGeneration(buf, 64)).toBe(false);
    regenerate = false;
    release();
    regenerate = true;
    expect(pipeline.needsGeneration(buf, 64)).toBe(true);
  });

  it('an answer coarser than asked is not asked for again', async () => {
    const { pipeline, scales, answers } = await askedPipeline(48000);
    const buf = makeBuffer();
    const asked = pipeline.generatePeaks(buf, 32, false);
    answers[0](128);
    expect((await asked).length).toBe(0);
    expect(pipeline.needsGeneration(buf, 32)).toBe(false);
    await pipeline.generatePeaks(buf, 32, false);
    expect(scales).toEqual([32]);
  });

  it('a source with no audio never wants the worker', () => {
    const pipeline = new PeakPipeline(
      128,
      16,
      () => 44100,
      () => true
    );
    const own = { waveformData: makeWaveformData(256) };
    expect(pipeline.needsWorker(own, 1024)).toBe(false);
    expect(pipeline.needsWorker({ ...own, audioBuffer: makeBuffer() }, 1024)).toBe(true);
  });

  it('peaks asked for with the option on are blank when it is off by the time they are there', async () => {
    let regenerate = true;
    const pipeline = new PeakPipeline(128, 16, undefined, () => regenerate);
    const buf = makeBuffer();
    pipeline.cacheWaveformData(buf, makeWaveformData(512));
    const asked = pipeline.generatePeaks(buf, 256, false);
    regenerate = false;
    expect(await asked).toEqual({ length: 0, data: [], bits: 16 });
  });

  it('cacheWaveformData skips the worker for a file at the base scale', async () => {
    const pipeline = new PeakPipeline(256);
    const buf = makeBuffer();

    pipeline.cacheWaveformData(buf, makeWaveformData(256));

    // generatePeaks should use cached data without creating a worker
    const result = await pipeline.generatePeaks(buf, 1024, false);
    expect(result.data.length).toBeGreaterThan(0);
    // Worker should NOT have been created
    expect((pipeline as any)._worker).toBeNull();
  });

  it('cacheWaveformData allows reextractPeaks at coarser zoom', () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    pipeline.cacheWaveformData(buf, makeWaveformData(256));

    const clipBuffers = new Map([['clip-1', buf]]);
    // Coarser than 256 — should work without warning
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = pipeline.reextractPeaks(clipBuffers, 1024, false);
    expect(result.size).toBe(1);
    expect(warnSpy).not.toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  describe('the closest zooms: a line through the samples', () => {
    const file = (scale: number, rate = 48000, length = 48000) =>
      WaveformData.create({
        version: 2,
        channels: 1,
        sample_rate: rate,
        samples_per_pixel: scale,
        bits: 16,
        length,
        data: Array.from({ length: 2 * length }, (_, i) => (i >> 1) % 100),
      });
    /** A cut of 101 samples from the 10th, as `<daw-editor>` asks for it. */
    function cut(data: WaveformData, zoom: number, exactZoom?: () => number, timeline?: object) {
      const pipeline = new PeakPipeline(
        128,
        16,
        () => 48000,
        undefined,
        () => 40,
        undefined,
        exactZoom
      );
      const buffer = makeBuffer();
      pipeline.cacheWaveformData(buffer, data);
      const slice = { offsetSamples: 10, durationSamples: 101, timeline } as never;
      return pipeline
        .reextractPeaks(new Map([['clip', buffer]]), zoom, false, new Map([['clip', slice]]))
        .get('clip')!;
    }

    it.each([
      [2, 51],
      [1.5, 68],
      [1, 101],
      [0.5, 202],
    ])('keeps every sample and the next at %d per pixel, on %i pixels', (zoom, width) => {
      const peaks = cut(file(1), zoom);
      expect(peaks.lineSamplesPerPixel).toBe(zoom);
      expect(peaks.length).toBe(width);
      expect(peaks.data[0]).toHaveLength(2 * 102);
      expect(peaks.data[0][1]).toBe(10);
    });

    it('draws bars farther out, and from peaks of 2 samples each', () => {
      expect(cut(file(1), 4).lineSamplesPerPixel).toBeUndefined();
      expect(cut(file(1), 4)).toEqual(cut(file(1).resample({ scale: 2 }), 4));
      expect(cut(file(2), 2).lineSamplesPerPixel).toBeUndefined();
      expect(cut(file(2), 2).length).toBe(51);
    });

    it('counts the samples of a file at another rate', () => {
      expect(cut(file(1, 44100), 2).lineSamplesPerPixel).toBeCloseTo(1.8375, 10);
      // No wider than the clip's box, 40 px here; 55 px of samples.
      const timeline = { start: 0, offset: 10 / 44100, duration: 101 / 44100 };
      expect(cut(file(1, 44100), 2, undefined, timeline).length).toBe(40);
      expect(cut(file(1, 96000), 2).lineSamplesPerPixel).toBeUndefined();
    });

    it('takes the zoom as it is before it was rounded up to whole samples', () => {
      expect(cut(file(1), 2, () => 1.25).lineSamplesPerPixel).toBe(1.25);
      // The page is at another zoom by now: the one asked for counts.
      expect(cut(file(1), 1, () => 1.25).lineSamplesPerPixel).toBe(1);
    });

    it('fits bars to the zoom before it was rounded up, from bins finer than a pixel', () => {
      const bars = cut(file(1), 4, () => 3.25);
      expect(bars.length).toBe(Math.ceil(101 / 3.25));
      // A sample's peak is its number. A pixel takes in the bins it overlaps: at
      // a scale of 1, 4.25 samples on average; cut at 4 first, 7.25.
      const taken = Array.from({ length: 24 }, (_, x) => {
        const [min, max] = bars.data[0].slice(2 * x, 2 * x + 2);
        expect(min).toBeLessThanOrEqual(10 + (101 / bars.length) * x);
        expect(max).toBeGreaterThanOrEqual(Math.floor(8 + (101 / bars.length) * (x + 1)));
        return max - min + 1;
      });
      expect(taken.reduce((sum, count) => sum + count) / 24).toBeLessThan(4.5);
      expect(cut(file(1), 4, () => 4)).toEqual(cut(file(1), 4));
      // Farther out from whole groups of bins: of 2 at 23.
      const pairs = file(1).resample({ scale: 2 });
      expect(cut(file(1), 23, () => 22.6)).toEqual(cut(pairs, 23, () => 22.6));
    });
  });

  describe('the channels a clip is drawn with (#1281)', () => {
    function buffer(channels: number): AudioBuffer {
      return { ...makeBuffer(), numberOfChannels: channels } as AudioBuffer;
    }
    /** A real peaks file of scale 128: channel 0 at 100, channel 1 at 300. */
    function file(channels: number): WaveformData {
      const length = 375;
      const data: number[] = [];
      for (let i = 0; i < length; i++) {
        for (let c = 0; c < channels; c++) data.push(-(100 + 200 * c), 100 + 200 * c);
      }
      return WaveformData.create({
        version: 2,
        channels,
        sample_rate: 48000,
        samples_per_pixel: 128,
        bits: 16,
        length,
        data,
      });
    }

    it("is the audio's count, or one for a mono view, before any peaks", () => {
      const pipeline = new PeakPipeline();
      expect(pipeline.drawnChannels(buffer(2), false)).toBe(2);
      expect(pipeline.drawnChannels(buffer(2), true)).toBe(1);
      expect(pipeline.drawnChannels(buffer(1), false)).toBe(1);
    });

    it('is one for stereo audio with a mono peaks file', () => {
      const buf = buffer(2);
      const pipeline = new PeakPipeline();
      pipeline.cacheWaveformData(buf, file(1));
      expect(pipeline.drawnChannels(buf, false)).toBe(1);
    });

    it('mono audio with a stereo peaks file is cut as the mix of the file, at every call', async () => {
      const buf = buffer(1);
      const pipeline = new PeakPipeline();
      pipeline.cacheWaveformData(buf, file(2));
      expect(pipeline.drawnChannels(buf, false)).toBe(1);

      const generated = await pipeline.generatePeaks(buf, 1024, false);
      const [reextracted] = pipeline.reextractPeaks(new Map([['c', buf]]), 1024, false).values();
      const base = pipeline.getBaseScalePeaks(buf, 1024, false)!.peaks;
      for (const peaks of [generated, reextracted, base]) {
        expect(peaks.data).toHaveLength(1);
        expect(peaks.data[0][1]).toBe(200);
      }
    });

    it('stereo audio with a stereo peaks file keeps both channels', async () => {
      const buf = buffer(2);
      const pipeline = new PeakPipeline();
      pipeline.cacheWaveformData(buf, file(2));
      const peaks = await pipeline.generatePeaks(buf, 1024, false);
      expect(peaks.data.map((ch) => ch[1])).toEqual([100, 300]);
    });
  });

  it('terminate cleans up worker', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();
    await pipeline.generatePeaks(buf, 1024, false); // Creates worker
    pipeline.terminate();
    expect((pipeline as any)._worker).toBeNull();
  });

  it('recreates the worker after a crash instead of rejecting forever', async () => {
    // A crashed worker (onerror) marks itself terminated; the pipeline must
    // not keep reusing it — that poisons every later generatePeaks for the
    // lifetime of the editor.
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    const crashedWorker = {
      generate: vi.fn(() => Promise.reject(new Error('Worker terminated'))),
      isTerminated: vi.fn(() => true),
      terminate: vi.fn(),
    };
    vi.mocked(createPeaksWorker).mockImplementationOnce(() => crashedWorker as any);
    const pipeline = new PeakPipeline();

    await expect(pipeline.generatePeaks(makeBuffer(), 512, true)).rejects.toThrow();

    // Next call gets a FRESH worker (the default mock) and succeeds
    const peaks = await pipeline.generatePeaks(makeBuffer(), 512, true);
    expect(peaks.length).toBeGreaterThan(0);
    expect(crashedWorker.generate).toHaveBeenCalledTimes(1);
  });

  it('a request its own terminate() ends is an AbortError, and not a failure of the buffer', async () => {
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    let rejectRunning: (reason: unknown) => void = () => {};
    const held = {
      generate: vi.fn(() => new Promise((_, reject) => (rejectRunning = reject))),
      isTerminated: vi.fn(() => false),
      terminate: vi.fn(() => rejectRunning(new Error('Peaks worker terminated'))),
    };
    vi.mocked(createPeaksWorker).mockImplementationOnce(
      () => held as unknown as ReturnType<typeof createPeaksWorker>
    );
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    const running = pipeline.generatePeaks(buf, 512, true);
    pipeline.terminate(); // the editor left the page
    await expect(running).rejects.toMatchObject({ name: 'AbortError' });
    expect(pipeline.failedAttempts(buf)).toBe(0);
  });

  it('after terminate(), a request for a buffer that was being made goes to a new worker', async () => {
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    let rejectRunning: (reason: unknown) => void = () => {};
    const ended = {
      generate: vi.fn(() => new Promise((_, reject) => (rejectRunning = reject))),
      isTerminated: vi.fn(() => false),
      terminate: vi.fn(),
    };
    vi.mocked(createPeaksWorker).mockImplementationOnce(
      () => ended as unknown as ReturnType<typeof createPeaksWorker>
    );
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    const first = pipeline.generatePeaks(buf, 512, true);
    pipeline.terminate(); // the editor left the page; it comes back at once
    const second = pipeline.generatePeaks(buf, 512, true);
    rejectRunning(new Error('Peaks worker terminated')); // the ended worker's answer lands late

    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    await expect(second).resolves.toBeDefined();
  });

  it("an ended worker's late answer does not drop the request made since: a third request joins it", async () => {
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    let rejectEnded: (reason: unknown) => void = () => {};
    const ended = {
      generate: vi.fn(() => new Promise((_, reject) => (rejectEnded = reject))),
      isTerminated: vi.fn(() => false),
      terminate: vi.fn(),
    };
    let resolveNext: (value: unknown) => void = () => {};
    const next = {
      generate: vi.fn(() => new Promise((resolve) => (resolveNext = resolve))),
      isTerminated: vi.fn(() => false),
      terminate: vi.fn(),
    };
    vi.mocked(createPeaksWorker)
      .mockImplementationOnce(() => ended as unknown as ReturnType<typeof createPeaksWorker>)
      .mockImplementationOnce(() => next as unknown as ReturnType<typeof createPeaksWorker>);
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    const first = pipeline.generatePeaks(buf, 512, true);
    pipeline.terminate();
    const second = pipeline.generatePeaks(buf, 512, true);
    rejectEnded(new Error('Peaks worker terminated'));
    await expect(first).rejects.toMatchObject({ name: 'AbortError' });
    const third = pipeline.generatePeaks(buf, 512, true);
    resolveNext({
      scale: 512,
      length: 1,
      channels: 1,
      channel: () => ({ min_array: () => [0], max_array: () => [0] }),
      resample: () => ({}),
    });

    await Promise.allSettled([second, third]);
    expect(ended.generate).toHaveBeenCalledTimes(1);
    expect(next.generate).toHaveBeenCalledTimes(1);
  });

  it('counts the failed requests of each buffer, and leaves the warning to its caller', async () => {
    const { createPeaksWorker } = await import('../workers/peaksWorker');
    const failing = {
      generate: vi.fn(() => Promise.reject(new Error('worker error'))),
      isTerminated: vi.fn(() => false),
      terminate: vi.fn(),
    };
    vi.mocked(createPeaksWorker).mockImplementationOnce(
      () => failing as unknown as ReturnType<typeof createPeaksWorker>
    );
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();
    const other = makeBuffer();

    expect(pipeline.failedAttempts(buf)).toBe(0);
    await expect(pipeline.generatePeaks(buf, 512, true)).rejects.toThrow('worker error');
    await expect(pipeline.generatePeaks(buf, 512, true)).rejects.toThrow('worker error');

    expect(pipeline.failedAttempts(buf)).toBe(2);
    expect(pipeline.failedAttempts(other)).toBe(0);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
