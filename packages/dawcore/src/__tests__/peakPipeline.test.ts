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
    expect((pipeline as any)._baseScale).toBe(128);
    expect((pipeline as any)._bits).toBe(16);
  });

  it('accepts custom baseScale and bits', () => {
    const pipeline = new PeakPipeline(256, 8);
    expect((pipeline as any)._baseScale).toBe(256);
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

    it('one warning for several buffers names the finest zoom that all of them reach', () => {
      const pipeline = new PeakPipeline(128, 16, () => 96000);
      const [slow, fast] = [makeBuffer(), makeBuffer()];
      generated(pipeline, slow, makeWaveformData(128)); // 48000 Hz: 256 spp
      generated(pipeline, fast, { ...makeWaveformData(128), sample_rate: 96000 }); // 128 spp
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      pipeline.reextractPeaks(
        new Map([
          ['a', slow],
          ['b', fast],
        ]),
        64,
        false
      );

      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('(256 spp)');
      warn.mockRestore();
    });

    it('gives the finest zoom in samples of the view, and draws at it without a warning', async () => {
      const { pipeline, buf } = await cachedAt(() => 96000);
      const clips = new Map([['c', buf]]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

      expect(pipeline.getCachedScale(buf)).toBe(256);
      expect(pipeline.getMaxCachedScale(clips)).toBe(256);
      pipeline.reextractPeaks(clips, 256, false);
      expect(warn).not.toHaveBeenCalled();
      pipeline.reextractPeaks(clips, 255, false);
      expect(warn).toHaveBeenCalledTimes(1); // The finer whole scale is 127.
      warn.mockClear();
      pipeline.reextractPeaks(clips, 250, false);
      expect(warn).toHaveBeenCalledTimes(1);
      // Both numbers are zooms of the view, the one asked for and the finest.
      expect(warn.mock.calls[0][0]).toContain('zoom 250 spp');
      expect(warn.mock.calls[0][0]).toContain('(256 spp)');
      await pipeline.generatePeaks(buf, 250, false);
      expect(warn.mock.calls[1][0]).toContain('zoom 250 spp');
      expect(warn.mock.calls[1][0]).toContain('(256 spp)');
      warn.mockRestore();
    });
  });

  it('reextractPeaks clamps to cached scale when requested scale is finer', async () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();

    await pipeline.generatePeaks(buf, 1024, false);
    // Mock returns scale: 128. Requesting 64 (finer) should clamp to 128 and warn.
    const clipBuffers = new Map([['clip-1', buf]]);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = pipeline.reextractPeaks(clipBuffers, 64, false);
    expect(result.size).toBe(1);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('finer than the peaks generated from the audio')
    );
    warnSpy.mockRestore();
  });

  it('reextractPeaks logs single summary warning for multiple clamped clips', async () => {
    const pipeline = new PeakPipeline();
    const buf1 = makeBuffer();
    const buf2 = makeBuffer(24000);

    await pipeline.generatePeaks(buf1, 1024, false);
    await pipeline.generatePeaks(buf2, 1024, false);

    const clipBuffers = new Map([
      ['clip-1', buf1],
      ['clip-2', buf2],
    ]);
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    pipeline.reextractPeaks(clipBuffers, 64, false);
    // Should log exactly once with count, not once per clip
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('2 clip(s)'));
    warnSpy.mockRestore();
  });

  it('generatePeaks clamps a zoom finer than both the file and the worker can reach', async () => {
    const pipeline = new PeakPipeline(256, 16, undefined, () => true);
    const buf = makeBuffer();

    // Inject .dat-style cache at scale 256
    pipeline.cacheWaveformData(buf, makeWaveformData(256));

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // The mocked worker answers at 128: a zoom of 100 is drawn at that, with a warning.
    const result = await pipeline.generatePeaks(buf, 100, false);
    expect(result.data.length).toBeGreaterThan(0);
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining('finer than the peaks generated from the audio')
    );
    warnSpy.mockRestore();
  });

  it('getMaxCachedScale returns coarsest scale from cached entries', () => {
    const pipeline = new PeakPipeline();
    const buf1 = makeBuffer();
    const buf2 = makeBuffer(24000);

    generated(pipeline, buf1, makeWaveformData(256));
    generated(pipeline, buf2, makeWaveformData(512));

    const clipBuffers = new Map([
      ['clip-1', buf1],
      ['clip-2', buf2],
    ]);
    expect(pipeline.getMaxCachedScale(clipBuffers)).toBe(512);
  });

  it('given peaks limit no zoom, alone or beside generated ones they stand in for', () => {
    let regenerate = false;
    const pipeline = new PeakPipeline(128, 16, undefined, () => regenerate);
    const buf = makeBuffer();
    pipeline.cacheWaveformData(buf, makeWaveformData(256));
    expect(pipeline.getCachedScale(buf)).toBe(0);
    generated(pipeline, buf, makeWaveformData(128));
    expect(pipeline.getCachedScale(buf)).toBe(0);
    regenerate = true;
    expect(pipeline.getCachedScale(buf)).toBe(128);
    // A file finer than the worker's peaks still reaches past them.
    pipeline.cacheWaveformData(buf, makeWaveformData(64));
    expect(pipeline.getCachedScale(buf)).toBe(64);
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

  it('getMaxCachedScale returns 0 when nothing is cached', () => {
    const pipeline = new PeakPipeline();
    const buf = makeBuffer();
    const clipBuffers = new Map([['clip-1', buf]]);
    expect(pipeline.getMaxCachedScale(clipBuffers)).toBe(0);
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
