import { describe, it, expect, vi } from 'vitest';
import { syncPeaksForChangedClips } from '../interactions/clip-peak-sync';
import type { ClipPeakSyncHost } from '../interactions/clip-peak-sync';
import type { ClipTrack, PeakData } from '@waveform-playlist/core';
import { MAX_PEAK_GENERATION_ATTEMPTS } from '@waveform-playlist/worklets';
import { makePipelineStub } from './helpers/editor-harness';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeClip(
  id: string,
  offsetSamples: number,
  durationSamples: number,
  audioBuffer?: AudioBuffer
) {
  return {
    id,
    // The counts are at 48000, the rate of the test buffer.
    offset: offsetSamples / 48000,
    duration: durationSamples / 48000,
    start: 0,
    sourceDuration: 2,
    audioBuffer,
  } as unknown as import('@waveform-playlist/core').AudioClip;
}

function makeTrack(id: string, clips: ReturnType<typeof makeClip>[]): ClipTrack {
  return {
    id,
    clips,
    gain: 1,
    stereoPan: 0,
    muted: false,
    soloed: false,
  } as unknown as ClipTrack;
}

function makePeakData(): PeakData {
  return { data: [new Int16Array(10)], length: 10, bits: 16 };
}

function makeAudioBuffer(): AudioBuffer {
  return { length: 96000, duration: 2, sampleRate: 48000 } as unknown as AudioBuffer;
}

/**
 * The tests' pipeline stub, cutting with one channel (makePeakData's), with
 * the test's own methods.
 */
function pipelineOf(
  overrides: Parameters<typeof makePipelineStub>[0] = {}
): ClipPeakSyncHost['_peakPipeline'] {
  return makePipelineStub({
    // The channels of makePeakData's cuts.
    drawnChannels: vi.fn(() => 1),
    ...overrides,
  }) as unknown as ClipPeakSyncHost['_peakPipeline'];
}

function createMockHost(overrides: Partial<ClipPeakSyncHost> = {}): ClipPeakSyncHost {
  return {
    _inPage: true,
    renderSamplesPerPixel: 1024,
    _exactSpp: 1024,
    effectiveSampleRate: 48000,
    mono: false,
    _clipSources: new Map(),
    _clipOffsets: new Map(),
    _peaksData: new Map(),
    _peaksFiles: {
      hasPreview: () => false,
      hold: vi.fn(),
      awaitedAudio: () => new Set<AudioBuffer>(),
      setPreview: vi.fn(),
    },
    _peakPipeline: pipelineOf({ generatePeaks: vi.fn().mockResolvedValue(makePeakData()) }),
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('syncPeaksForChangedClips', () => {
  describe('new clips (split)', () => {
    it('generates peaks for clip IDs not in _peaksData', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('new-clip', 0, 48000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost();

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).toHaveBeenCalledWith(buf, 1024, false, 0, 48000, {
        start: 0,
        offset: 0,
        duration: 1,
      });
    });

    it('stores AudioBuffer and offsets for new clips', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('new-clip', 1000, 40000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost();

      syncPeaksForChangedClips(host, [track]);

      expect(host._clipSources.get('new-clip')).toBe(buf);
      expect(host._clipOffsets.get('new-clip')).toEqual({
        offsetSamples: 1000,
        durationSamples: 40000,
        timeline: { start: 0, offset: 1000 / 48000, duration: 40000 / 48000 },
      });
    });
  });

  describe('changed clips (trim)', () => {
    it('regenerates peaks when offsetSamples changes', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('clip-1', 5000, 40000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost({
        _peaksData: new Map([['clip-1', makePeakData()]]),
        _clipOffsets: new Map([['clip-1', { offsetSamples: 0, durationSamples: 40000 }]]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).toHaveBeenCalledWith(buf, 1024, false, 5000, 40000, {
        start: 0,
        offset: 5000 / 48000,
        duration: 40000 / 48000,
      });
    });

    it("compares the cached part in the buffer's own samples, whatever the editor's rate", () => {
      // One second of a 44100 Hz buffer is 44100 of its samples.
      const buf = { length: 88200, duration: 2, sampleRate: 44100 } as unknown as AudioBuffer;
      const clip = makeClip('clip-1', 0, 48000, buf);
      const track = makeTrack('track-1', [clip]);
      const host = createMockHost({
        _clipSources: new Map([['clip-1', buf]]),
        _peaksData: new Map([['clip-1', makePeakData()]]),
        _clipOffsets: new Map([
          [
            'clip-1',
            {
              offsetSamples: 0,
              durationSamples: 44100,
              timeline: { start: 0, offset: 0, duration: 1 },
            },
          ],
        ]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).not.toHaveBeenCalled();
    });

    it('regenerates peaks when durationSamples changes', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('clip-1', 0, 30000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost({
        _peaksData: new Map([['clip-1', makePeakData()]]),
        _clipOffsets: new Map([['clip-1', { offsetSamples: 0, durationSamples: 48000 }]]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).toHaveBeenCalled();
    });
  });

  describe('unchanged clips', () => {
    it('skips clips with matching peaksData and offsets', () => {
      const clip = makeClip('clip-1', 0, 48000);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost({
        _peaksData: new Map([['clip-1', makePeakData()]]),
        _clipOffsets: new Map([['clip-1', { offsetSamples: 0, durationSamples: 48000 }]]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).not.toHaveBeenCalled();
    });
  });

  describe('a clip without audio beside a clip with audio', () => {
    it("draws no waveform from the other clip's buffer", () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const buf = makeAudioBuffer();
      const siblingClip = makeClip('sibling', 0, 48000);
      const bareClip = makeClip('bare', 48000, 48000); // no audioBuffer
      const track = makeTrack('t1', [siblingClip, bareClip]);
      const host = createMockHost({
        _clipSources: new Map([['sibling', buf]]),
        _peaksData: new Map([['sibling', makePeakData()]]),
        _clipOffsets: new Map([['sibling', { offsetSamples: 0, durationSamples: 48000 }]]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).not.toHaveBeenCalled();
      expect(host._clipSources.has('bare')).toBe(false);
      warnSpy.mockRestore();
    });
  });

  describe('nothing to draw from', () => {
    it('warns and skips a clip with neither audio nor waveformData', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const clip = makeClip('no-buffer', 0, 48000); // no audioBuffer
      const track = makeTrack('t1', [clip]);
      const host = createMockHost();

      syncPeaksForChangedClips(host, [track]);

      expect(host._peakPipeline.generatePeaks).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('no audio data or waveform data for clip no-buffer')
      );
      warnSpy.mockRestore();
    });

    it('warns once for a clip, also when it is edited, and again once it lost its audio (#827)', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const host = createMockHost();
      const told = () => warnSpy.mock.calls.map(([message]) => String(message).split(' ')[10]);
      const sync = (...clips: ReturnType<typeof makeClip>[]) =>
        syncPeaksForChangedClips(host, [makeTrack('t1', clips)]);

      sync(makeClip('a', 0, 48000));
      sync(makeClip('a', 0, 24000));
      expect(told()).toEqual(['a']);
      sync(makeClip('a', 0, 24000), makeClip('b', 0, 48000));
      expect(told()).toEqual(['a', 'b']);
      sync(makeClip('a', 0, 24000, makeAudioBuffer()), makeClip('b', 0, 48000));
      sync(makeClip('a', 0, 24000), makeClip('b', 0, 48000));
      expect(told()).toEqual(['a', 'b', 'a']);
      // Another editor tells its own page.
      syncPeaksForChangedClips(createMockHost(), [makeTrack('t1', [makeClip('b', 0, 48000)])]);
      expect(told()).toEqual(['a', 'b', 'a', 'b']);
      warnSpy.mockRestore();
    });
  });

  describe('orphan cleanup', () => {
    it('removes entries for clip IDs no longer in any track', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('kept', 0, 48000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost({
        _clipSources: new Map([
          ['kept', buf],
          ['orphaned', buf],
        ]),
        _clipOffsets: new Map([
          ['kept', { offsetSamples: 0, durationSamples: 48000 }],
          ['orphaned', { offsetSamples: 0, durationSamples: 48000 }],
        ]),
        _peaksData: new Map([
          ['kept', makePeakData()],
          ['orphaned', makePeakData()],
        ]),
      });

      syncPeaksForChangedClips(host, [track]);

      expect(host._clipSources.has('orphaned')).toBe(false);
      expect(host._clipOffsets.has('orphaned')).toBe(false);
      expect(host._peaksData.has('orphaned')).toBe(false);
      // Kept entries remain
      expect(host._clipSources.has('kept')).toBe(true);
      expect(host._clipOffsets.has('kept')).toBe(true);
      expect(host._peaksData.has('kept')).toBe(true);
    });

    it('creates new Map references after cleanup for Lit reactivity', () => {
      const buf = makeAudioBuffer();
      const host = createMockHost({
        _clipSources: new Map([['orphaned', buf]]),
        _clipOffsets: new Map([['orphaned', { offsetSamples: 0, durationSamples: 48000 }]]),
        _peaksData: new Map([['orphaned', makePeakData()]]),
      });
      const originalBuffers = host._clipSources;
      const originalOffsets = host._clipOffsets;
      const originalPeaks = host._peaksData;

      syncPeaksForChangedClips(host, []);

      // All Maps should be new references (not same object)
      expect(host._clipSources).not.toBe(originalBuffers);
      expect(host._clipOffsets).not.toBe(originalOffsets);
      expect(host._peaksData).not.toBe(originalPeaks);
    });

    it('does not create new Map references when no orphans exist', () => {
      const buf = makeAudioBuffer();
      const clip = makeClip('clip-1', 0, 48000, buf);
      const track = makeTrack('t1', [clip]);
      const host = createMockHost({
        _clipSources: new Map([['clip-1', buf]]),
        _clipOffsets: new Map([['clip-1', { offsetSamples: 0, durationSamples: 48000 }]]),
        _peaksData: new Map([['clip-1', makePeakData()]]),
      });
      const originalBuffers = host._clipSources;
      const originalPeaks = host._peaksData;

      syncPeaksForChangedClips(host, [track]);

      // No orphans — Maps should keep same reference
      expect(host._clipSources).toBe(originalBuffers);
      expect(host._peaksData).toBe(originalPeaks);
    });
  });
});

describe('syncPeaksForChangedClips: peaks in progress (#1010)', () => {
  function heldPipeline() {
    const releases: Array<(peaks: PeakData) => void> = [];
    const generatePeaks = vi.fn(() => new Promise<PeakData>((resolve) => releases.push(resolve)));
    return { generatePeaks, releases };
  }

  it('a second sync before the result does not make the same peaks again', () => {
    const buf = makeAudioBuffer();
    const { generatePeaks } = heldPipeline();
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });
    const tracks = [makeTrack('t', [makeClip('c', 0, 48000, buf)])];

    syncPeaksForChangedClips(host, tracks);
    syncPeaksForChangedClips(host, tracks);

    expect(generatePeaks).toHaveBeenCalledTimes(1);
  });

  it('the same part of another buffer makes its peaks', () => {
    const { generatePeaks } = heldPipeline();
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, makeAudioBuffer())])]);
    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, makeAudioBuffer())])]);

    expect(generatePeaks).toHaveBeenCalledTimes(2);
  });

  it('the result for the buffer the clip had before is dropped', async () => {
    const { generatePeaks, releases } = heldPipeline();
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });
    const early = makePeakData();
    const late = makePeakData();

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, makeAudioBuffer())])]);
    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, makeAudioBuffer())])]);
    releases[1](late);
    releases[0](early);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(host._peaksData.get('c')).toBe(late);
  });

  it.each([
    [44100, 1024, 2], // another rate than the audio's
    [48000, 1023.5, 2],
    [48000, 2, 2], // a line
    [48000, 1024, 1], // bars that do not follow the box
  ])(
    'moved while a job runs, at %i Hz and %d samples per pixel: %i requests',
    async (effectiveSampleRate, zoom, requests) => {
      const buf = makeAudioBuffer();
      const { generatePeaks, releases } = heldPipeline();
      const host = createMockHost({
        effectiveSampleRate,
        _exactSpp: zoom,
        renderSamplesPerPixel: Math.ceil(zoom),
        _peakPipeline: pipelineOf({ generatePeaks }),
      });
      const clip = makeClip('c', 0, 24000, buf);
      syncPeaksForChangedClips(host, [makeTrack('t', [clip])]);
      syncPeaksForChangedClips(host, [makeTrack('t', [{ ...clip, start: 0.01 }])]);
      expect(generatePeaks).toHaveBeenCalledTimes(requests);
      const cuts = releases.map(() => makePeakData());
      releases.forEach((release, i) => release(cuts[i]));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(host._peaksData.get('c')).toBe(cuts[requests - 1]);
    }
  );

  it('a part that starts elsewhere, of the same length, makes its peaks', () => {
    const buf = makeAudioBuffer();
    const { generatePeaks } = heldPipeline();
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 24000, buf)])]);
    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 24000, 24000, buf)])]);

    expect(generatePeaks).toHaveBeenCalledTimes(2);
  });

  it('a changed part makes its peaks, and the earlier result is dropped', async () => {
    const buf = makeAudioBuffer();
    const { generatePeaks, releases } = heldPipeline();
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });
    const early = makePeakData();
    const late = makePeakData();

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, buf)])]);
    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 24000, buf)])]);
    releases[1](late);
    releases[0](early);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(generatePeaks).toHaveBeenCalledTimes(2);
    expect(host._peaksData.get('c')).toBe(late);
  });

  it('a generation that failed is tried again by the next sync', async () => {
    const buf = makeAudioBuffer();
    const generatePeaks = vi
      .fn()
      .mockRejectedValueOnce(new Error('worker gone'))
      .mockResolvedValue(makePeakData());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });
    const tracks = [makeTrack('t', [makeClip('c', 0, 48000, buf)])];

    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));
    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(generatePeaks).toHaveBeenCalledTimes(2);
    expect(host._peaksData.has('c')).toBe(true);
    warn.mockRestore();
  });

  it("a buffer that failed worklets' limit of times is not asked for again; each failure is warned once", async () => {
    const buf = makeAudioBuffer();
    let failures = 0;
    const generatePeaks = vi.fn(() => {
      failures++;
      return Promise.reject(new Error('worker error'));
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
        failedAttempts: () => failures,
      }),
    });
    const tracks = [makeTrack('t', [makeClip('c', 0, 48000, buf)])];

    for (let i = 0; i < MAX_PEAK_GENERATION_ATTEMPTS + 2; i++) {
      syncPeaksForChangedClips(host, tracks);
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    expect(generatePeaks).toHaveBeenCalledTimes(MAX_PEAK_GENERATION_ATTEMPTS);
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages).toEqual([
      '[dawcore] Worker peak generation failed: Error: worker error',
      '[dawcore] Worker peak generation failed: Error: worker error',
      '[dawcore] Worker peak generation failed 3 times, giving up on this audio buffer: Error: worker error',
    ]);
    warn.mockRestore();
  });

  it('clips that share a buffer share its request: one failure is warned once, as in React', async () => {
    const buf = makeAudioBuffer();
    const failure = new Error('worker error');
    const generatePeaks = vi.fn(() => Promise.reject(failure));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
        failedAttempts: () => 1,
      }),
    });
    const tracks = [
      makeTrack('t', [makeClip('a', 0, 24000, buf), makeClip('b', 24000, 24000, buf)]),
    ];

    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(generatePeaks).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      '[dawcore] Worker peak generation failed: Error: worker error',
    ]);
    warn.mockRestore();
  });

  it('one crash that rejects the requests of two buffers is warned once for each buffer', async () => {
    const bufA = makeAudioBuffer();
    const bufB = makeAudioBuffer();
    // A worker that fails rejects every request it holds with one reason.
    const crash = new Error('worker crashed');
    // The third request of each buffer: the crash counts it, and the warning says it gives up.
    const attempts = new Map<AudioBuffer, number>([
      [bufA, 2],
      [bufB, 2],
    ]);
    const generatePeaks = vi.fn((buffer: AudioBuffer) => {
      attempts.set(buffer, attempts.get(buffer)! + 1);
      return Promise.reject(crash);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
        failedAttempts: (buffer: AudioBuffer) => attempts.get(buffer)!,
      }),
    });
    const tracks = [makeTrack('t', [makeClip('a', 0, 24000, bufA), makeClip('b', 0, 24000, bufB)])];

    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));

    const giveUp =
      '[dawcore] Worker peak generation failed 3 times, giving up on this audio buffer: Error: worker crashed';
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([giveUp, giveUp]);
    warn.mockRestore();
  });

  it('a generation the editor cancelled (its worker ended) is not warned, and is made again', async () => {
    const buf = makeAudioBuffer();
    const generatePeaks = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('cancelled', 'AbortError'))
      .mockResolvedValue(makePeakData());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
      }),
    });
    const tracks = [makeTrack('t', [makeClip('c', 0, 48000, buf)])];

    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(warn).not.toHaveBeenCalled();
    syncPeaksForChangedClips(host, tracks);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(generatePeaks).toHaveBeenCalledTimes(2);
    expect(host._peaksData.has('c')).toBe(true);
    warn.mockRestore();
  });

  // The real pipeline caches the data before a generation resolves, so this
  // needs a pipeline that keeps none: such a result is a failed generation.
  it('a trim the zoom passed, with no data to cut it again, keeps the old peaks and is made again', async () => {
    const buf = makeAudioBuffer();
    const { generatePeaks, releases } = heldPipeline();
    const reextractPeaks = vi.fn(() => new Map());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
        reextractPeaks,
      }),
    });
    const whole = makePeakData();
    const trimmed = [makeTrack('t', [makeClip('c', 0, 24000, buf)])];

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, buf)])]);
    releases[0](whole);
    await new Promise((resolve) => setTimeout(resolve, 0));
    syncPeaksForChangedClips(host, trimmed);
    (host as { renderSamplesPerPixel: number }).renderSamplesPerPixel = 2048;
    releases[1](makePeakData());
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reextractPeaks).toHaveBeenCalledTimes(1);
    expect(host._peaksData.get('c')).toBe(whole);
    expect(warn).toHaveBeenCalledTimes(1);
    syncPeaksForChangedClips(host, trimmed);
    expect(generatePeaks).toHaveBeenCalledTimes(3);
    warn.mockRestore();
  });
});

describe('syncPeaksForChangedClips: a buffer replaced under the same id draws only its own peaks (#1003)', () => {
  type Pipeline = ClipPeakSyncHost['_peakPipeline'];
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  /** A host that drew clip `c` from buffer `a`. */
  function drawnFrom(a: AudioBuffer, pipeline: Partial<Pipeline>) {
    const host = createMockHost({ _peakPipeline: pipelineOf(pipeline) });
    host._clipSources = new Map([['c', a]]);
    host._clipOffsets = new Map([['c', { offsetSamples: 0, durationSamples: 48000 }]]);
    host._peaksData = new Map([['c', makePeakData()]]);
    return host;
  }

  it('is blank from the replacement, as in React, and stays blank when the new peaks fail', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = makeAudioBuffer();
    const b = makeAudioBuffer();
    const host = drawnFrom(a, {
      generatePeaks: vi.fn().mockRejectedValue(new Error('worker gone')),
      failedAttempts: () => 1,
    });

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, b)])]);
    expect(host._peaksData.has('c')).toBe(false);
    await flush();

    expect(host._peaksData.has('c')).toBe(false);
    warn.mockRestore();
  });

  it("a new buffer that failed too often draws no peaks: the old buffer's are dropped", () => {
    const a = makeAudioBuffer();
    const b = makeAudioBuffer();
    const generatePeaks = vi.fn().mockResolvedValue(makePeakData());
    const host = drawnFrom(a, {
      generatePeaks,
      failedAttempts: (buffer: AudioBuffer) => (buffer === b ? MAX_PEAK_GENERATION_ATTEMPTS : 0),
    });

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, b)])]);

    expect(generatePeaks).not.toHaveBeenCalled();
    expect(host._peaksData.has('c')).toBe(false);
    expect(host._clipSources.get('c')).toBe(b);
  });

  it("the old buffer's result, landing after a replacement whose buffer failed too often, is dropped", async () => {
    const a = makeAudioBuffer();
    const b = makeAudioBuffer();
    const releases: Array<(peaks: PeakData) => void> = [];
    const generatePeaks = vi.fn(() => new Promise<PeakData>((resolve) => releases.push(resolve)));
    const host = createMockHost({
      _peakPipeline: pipelineOf({
        generatePeaks,
        failedAttempts: (buffer: AudioBuffer) => (buffer === b ? MAX_PEAK_GENERATION_ATTEMPTS : 0),
      }),
    });

    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, a)])]);
    syncPeaksForChangedClips(host, [makeTrack('t', [makeClip('c', 0, 48000, b)])]);
    releases[0](makePeakData());
    await flush();

    expect(generatePeaks).toHaveBeenCalledTimes(1);
    expect(host._peaksData.has('c')).toBe(false);
  });
});
