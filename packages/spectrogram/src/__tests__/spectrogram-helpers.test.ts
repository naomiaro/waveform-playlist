import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  extractChunkNumber,
  presentChunkIndices,
  groupContiguousIndices,
  classifyChunkTiers,
  computeChunkSampleRange,
  resolveRenderMode,
  buildConfigKey,
  mapsDiffer,
  type ChannelChunkInfo,
} from '../spectrogram-helpers';
import type { SpectrogramConfig } from '@waveform-playlist/core';

// Build a ChannelChunkInfo from an array of chunk numbers, with a uniform
// (or per-chunk) canvas width. Canvas IDs follow `clip-ch0-chunk{n}`.
function channelInfo(chunkNumbers: number[], widths: number | number[] = 1000): ChannelChunkInfo {
  return {
    canvasIds: chunkNumbers.map((n) => `clip-ch0-chunk${n}`),
    canvasWidths: chunkNumbers.map((_, i) => (Array.isArray(widths) ? widths[i] : widths)),
  };
}

describe('extractChunkNumber', () => {
  it('extracts the trailing chunk number', () => {
    expect(extractChunkNumber('clip-ch0-chunk5')).toBe(5);
    expect(extractChunkNumber('a-b-c-ch1-chunk42')).toBe(42);
    expect(extractChunkNumber('clip-ch0-chunk0')).toBe(0);
  });

  it('returns 0 and warns on an unexpected format', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // A bare `chunk0` (no `-ch{N}-` segment) is not a valid canvas ID: the
    // canonical parser rejects it, so it warns and falls back to 0.
    expect(extractChunkNumber('not-a-valid-id')).toBe(0);
    expect(extractChunkNumber('chunk0')).toBe(0);
    expect(warn).toHaveBeenCalledTimes(2);
    warn.mockRestore();
  });
});

describe('groupContiguousIndices', () => {
  it('returns an empty array for no indices', () => {
    expect(groupContiguousIndices(channelInfo([0, 1, 2]), [])).toEqual([]);
  });

  it('keeps contiguous chunks in one group', () => {
    expect(groupContiguousIndices(channelInfo([0, 1, 2]), [0, 1, 2])).toEqual([[0, 1, 2]]);
  });

  it('splits at gaps in chunk numbers', () => {
    // indices [0,1,2,3] map to chunk numbers [0,1,4,5] → two groups
    expect(groupContiguousIndices(channelInfo([0, 1, 4, 5]), [0, 1, 2, 3])).toEqual([
      [0, 1],
      [2, 3],
    ]);
  });

  it('groups by chunk number, not index position', () => {
    // registry holds non-consecutive chunks [10,14,15]
    expect(groupContiguousIndices(channelInfo([10, 14, 15]), [0, 1, 2])).toEqual([[0], [1, 2]]);
  });
});

describe('classifyChunkTiers', () => {
  it('classifies against the initial window when there is no container', () => {
    // Ten chunks of 1000 px; the window is 1000 px wide, as the ruler's
    // initial range reads it: viewport [0, 1000), buffer 1.5 windows beyond.
    const original = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    try {
      const info = channelInfo([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
      expect(classifyChunkTiers(info, 0, null)).toEqual({
        viewportIndices: [0],
        bufferIndices: [1, 2],
        remainingIndices: [3, 4, 5, 6, 7, 8, 9],
      });
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: original, configurable: true });
    }
  });

  it('classifies into viewport / buffer / remaining tiers', () => {
    // chunks 0..3, width 1000 each, MAX_CANVAS_WIDTH=1000.
    // viewport: scrollLeft 0, width 1000. buffer overscan = 1.5 * 1000 = 1500.
    const info = channelInfo([0, 1, 2, 3]);
    const tiers = classifyChunkTiers(info, 0, { scrollLeft: 0, viewportWidth: 1000 });
    expect(tiers.viewportIndices).toEqual([0]); // [0,1000) intersects viewport
    expect(tiers.bufferIndices).toEqual([1, 2]); // left < bufferEnd (2500)
    expect(tiers.remainingIndices).toEqual([3]); // left 3000 > bufferEnd
  });

  it('shifts classification by the clip pixel offset', () => {
    // Same chunks, but the clip starts 1000px into the timeline.
    const info = channelInfo([0, 1, 2, 3]);
    const tiers = classifyChunkTiers(info, 1000, { scrollLeft: 1000, viewportWidth: 1000 });
    // chunk0 now spans [1000,2000) → intersects viewport at scrollLeft 1000
    expect(tiers.viewportIndices).toEqual([0]);
  });
});

describe('computeChunkSampleRange', () => {
  it('covers the chunk range without padding past the clip when far from edges', () => {
    const info = channelInfo([0, 1], 1000);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0, 1],
      fftSize: 2048,
      offsetSamples: 0,
      durationSamples: 1_000_000,
      samplesPerPixel: 256,
    });
    // startPx=0 → rangeStart 0 → padded max(0, -2048) = 0
    // endPx=2000 → rangeEnd ceil(2000*256)=512000 → padded +2048 = 514048
    expect(range).toEqual({ paddedStart: 0, paddedEnd: 514048 });
  });

  it('clamps padded range to the clip bounds', () => {
    const info = channelInfo([5], 500);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0],
      fftSize: 1024,
      offsetSamples: 10_000,
      durationSamples: 50_000, // clip ends at sample 60_000
      samplesPerPixel: 10,
    });
    // startPx=5000 → rangeStart 10000 + 50000 = 60000 (== clip end)
    // rangeEnd clamps to 60000; paddedStart = 60000-1024 = 58976; paddedEnd clamps to 60000
    expect(range).toEqual({ paddedStart: 58_976, paddedEnd: 60_000 });
  });

  it('scales pixel-derived samples when the buffer rate differs from the context rate', () => {
    const info = channelInfo([1], 1000);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0],
      fftSize: 1024,
      offsetSamples: 0,
      durationSamples: 10_000_000,
      samplesPerPixel: 480,
      bufferSampleRate: 44_100,
      contextSampleRate: 48_000,
    });
    // effective spp in buffer space = 480 * 44100/48000 = 441
    // startPx=1000 → startSample 441000 → paddedStart 441000 - 1024 = 439976
    // endPx=2000 → endSample 882000 → paddedEnd 882000 + 1024 = 883024
    expect(range).toEqual({ paddedStart: 439_976, paddedEnd: 883_024 });
  });

  it('does not scale when the buffer and context rates are equal', () => {
    const info = channelInfo([1], 1000);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0],
      fftSize: 1024,
      offsetSamples: 0,
      durationSamples: 10_000_000,
      samplesPerPixel: 480,
      bufferSampleRate: 48_000,
      contextSampleRate: 48_000,
    });
    // effective spp = 480 * 48000/48000 = 480 → unconverted range
    // startPx=1000 → startSample 480000 → paddedStart 480000 - 1024 = 478976
    // endPx=2000 → endSample 960000 → paddedEnd 960000 + 1024 = 961024
    expect(range).toEqual({ paddedStart: 478_976, paddedEnd: 961_024 });
  });

  it('does not scale when only the buffer rate is given', () => {
    const info = channelInfo([1], 1000);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0],
      fftSize: 1024,
      offsetSamples: 0,
      durationSamples: 10_000_000,
      samplesPerPixel: 480,
      bufferSampleRate: 44_100,
    });
    // contextSampleRate missing → effective spp = 480 → unconverted range
    // startPx=1000 → startSample 480000 → paddedStart 480000 - 1024 = 478976
    // endPx=2000 → endSample 960000 → paddedEnd 960000 + 1024 = 961024
    expect(range).toEqual({ paddedStart: 478_976, paddedEnd: 961_024 });
  });

  it('does not scale when only the context rate is given', () => {
    const info = channelInfo([1], 1000);
    const range = computeChunkSampleRange({
      channelInfo: info,
      indices: [0],
      fftSize: 1024,
      offsetSamples: 0,
      durationSamples: 10_000_000,
      samplesPerPixel: 480,
      contextSampleRate: 48_000,
    });
    // bufferSampleRate missing → effective spp = 480 → unconverted range
    // startPx=1000 → startSample 480000 → paddedStart 480000 - 1024 = 478976
    // endPx=2000 → endSample 960000 → paddedEnd 960000 + 1024 = 961024
    expect(range).toEqual({ paddedStart: 478_976, paddedEnd: 961_024 });
  });
});

describe('resolveRenderMode', () => {
  it('is the track render mode', () => {
    expect(resolveRenderMode('both')).toBe('both');
    expect(resolveRenderMode('spectrogram')).toBe('spectrogram');
  });

  it('defaults to waveform when nothing is set', () => {
    expect(resolveRenderMode(undefined)).toBe('waveform');
  });
});

describe('buildConfigKey', () => {
  it('produces a stable key for identical inputs', () => {
    const a = buildConfigKey({
      mode: 'spectrogram',
      cfg: { fftSize: 2048 },
      cm: 'viridis',
      mono: false,
    });
    const b = buildConfigKey({
      mode: 'spectrogram',
      cfg: { fftSize: 2048 },
      cm: 'viridis',
      mono: false,
    });
    expect(a).toBe(b);
  });

  it('changes with the colour map', () => {
    const base = {
      mode: 'spectrogram' as const,
      cfg: { fftSize: 2048 } as SpectrogramConfig,
      mono: false,
    };
    expect(buildConfigKey({ ...base, cm: 'viridis' })).not.toBe(
      buildConfigKey({ ...base, cm: 'magma' })
    );
  });
});

describe('mapsDiffer', () => {
  const map = (entries: [string, string][]) => new Map(entries);

  it('returns false for equal maps', () => {
    expect(mapsDiffer(map([['a', '1']]), map([['a', '1']]))).toBe(false);
  });

  it('returns true when sizes differ', () => {
    expect(
      mapsDiffer(
        map([['a', '1']]),
        map([
          ['a', '1'],
          ['b', '2'],
        ])
      )
    ).toBe(true);
  });

  it('returns true when a value differs', () => {
    expect(mapsDiffer(map([['a', '1']]), map([['a', '2']]))).toBe(true);
  });

  it('returns true when keys differ at equal size', () => {
    expect(mapsDiffer(map([['a', '1']]), map([['b', '1']]))).toBe(true);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe('presentChunkIndices (#562)', () => {
  it('keeps only indices whose canvas is registered for this channel', () => {
    // Channel 0 has chunks 0..3 registered; this channel only 0..1 so far —
    // reusing channel-0 indices must not index past the registry.
    const channelInfo = { canvasIds: ['clip-ch1-chunk0', 'clip-ch1-chunk1'] };
    expect(presentChunkIndices(channelInfo, [0, 1, 2, 3])).toEqual([0, 1]);
  });

  it('returns all indices when the channel registry is complete', () => {
    const channelInfo = {
      canvasIds: ['clip-ch0-chunk0', 'clip-ch0-chunk1', 'clip-ch0-chunk2'],
    };
    expect(presentChunkIndices(channelInfo, [0, 1, 2])).toEqual([0, 1, 2]);
  });
});

describe('computeChunkSampleRange for a clip drawn in stretches', () => {
  it('covers the samples its pixels hold, at any rate of the buffer', () => {
    // 10 samples to a pixel over the first chunk, 90 over the second.
    const segments = [
      { start: 0, end: 10_000, pixelStart: 0, pixelEnd: 1000 },
      { start: 10_000, end: 100_000, pixelStart: 1000, pixelEnd: 2000 },
    ];
    const range = (index: number) =>
      computeChunkSampleRange({
        channelInfo: channelInfo([0, 1]),
        indices: [index],
        fftSize: 100,
        offsetSamples: 5000,
        durationSamples: 100_000,
        samplesPerPixel: 50,
        bufferSampleRate: 44100,
        contextSampleRate: 48000,
        segments,
      });
    expect(range(0)).toEqual({ paddedStart: 5000, paddedEnd: 15_100 });
    expect(range(1)).toEqual({ paddedStart: 14_900, paddedEnd: 105_000 });
  });
});
