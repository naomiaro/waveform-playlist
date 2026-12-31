import { describe, it, expect } from 'vitest';
import { loadingClipSpan, waveformDataSeconds } from '../loadingClipSpan';
import { clipTimeUnits } from '../clipTime';
import type { LoadingAudioClip, WaveformDataObject } from '../types/clip';

function peaks(durationSeconds: number, sampleRate = 44100): WaveformDataObject {
  return {
    sample_rate: sampleRate,
    scale: 256,
    duration: durationSeconds,
  } as unknown as WaveformDataObject;
}

function loading(fields: Partial<LoadingAudioClip>): LoadingAudioClip {
  return { id: 'x', src: 'x.mp3', ...fields };
}

describe('waveformDataSeconds', () => {
  const peaks = (sample_rate: number, duration: number, scale: unknown = 256) =>
    ({ sample_rate, scale, duration }) as unknown as WaveformDataObject;

  it('is the duration of peaks with a usable rate and length', () => {
    expect(waveformDataSeconds(peaks(48000, 2.5))).toBe(2.5);
    expect(waveformDataSeconds(peaks(48000, 0))).toBe(0);
  });

  it.each([
    [0, 2],
    [-48000, 2],
    [Number.NaN, 2],
    [Infinity, 2],
    [48000, -1],
    [48000, Number.NaN],
    [48000, Infinity],
  ])('is undefined for a rate of %s and a duration of %s', (rate, duration) => {
    expect(waveformDataSeconds(peaks(rate, duration))).toBeUndefined();
  });

  it.each([0, -256, Number.NaN, Infinity, null, '256'])(
    'is undefined for a scale of %s',
    (scale) => {
      expect(waveformDataSeconds(peaks(48000, 2, scale))).toBeUndefined();
    }
  );

  it('is undefined for peaks with no scale', () => {
    const { scale: _none, ...rest } = peaks(48000, 2);
    expect(waveformDataSeconds(rest as WaveformDataObject)).toBeUndefined();
  });

  it('is undefined without peaks', () => {
    expect(waveformDataSeconds(undefined)).toBeUndefined();
  });
});

describe('loadingClipSpan', () => {
  it('a start at or past 2^22 s is not usable, and an end there is unknown (#1066)', () => {
    expect(loadingClipSpan(loading({ start: 2 ** 22, duration: 1 }))).toBeNull();
    expect(loadingClipSpan(loading({ start: 2 ** 22 - 1, duration: 1 }))).toEqual({
      start: 2 ** 22 - 1,
      end: null,
    });
    expect(loadingClipSpan(loading({ start: 2 ** 22 - 2, duration: 1 }))).toEqual({
      start: 2 ** 22 - 2,
      end: 2 ** 22 - 1,
    });
  });

  it('an offset, or an end in the source, at or past 2^22 s leaves the end unknown (#1066)', () => {
    const L = 2 ** 22;
    expect(loadingClipSpan(loading({ start: 0, offset: L, duration: 1 }))).toEqual({
      start: 0,
      end: null,
    });
    expect(loadingClipSpan(loading({ start: 0, offset: L - 1, duration: 1 }))).toEqual({
      start: 0,
      end: null,
    });
    expect(loadingClipSpan(loading({ start: 0, offset: L - 2, duration: 1 }))).toEqual({
      start: 0,
      end: 1,
    });
  });

  it('a duration gives the end', () => {
    expect(loadingClipSpan(loading({ start: 1.5, duration: 1 }))).toEqual({ start: 1.5, end: 2.5 });
  });

  it('without a duration or peaks the end is unknown', () => {
    expect(loadingClipSpan(loading({ start: 2 }))).toEqual({ start: 2, end: null });
  });

  it('peaks give the rest of the file after the offset', () => {
    expect(loadingClipSpan(loading({ start: 1, offset: 0.5, waveformData: peaks(3) }))).toEqual({
      start: 1,
      end: 3.5,
    });
  });

  it('a duration longer than the peaks is cut to them', () => {
    expect(loadingClipSpan(loading({ duration: 10, waveformData: peaks(2) }))).toEqual({
      start: 0,
      end: 2,
    });
  });

  it("the end is the start's units plus the duration's units, so clips that touch stay touching", () => {
    // As doubles 0.1 + 0.2 is past 0.3; on the grid the first clip ends where the second starts.
    const a = loadingClipSpan(loading({ start: 0.1, duration: 0.2 }));
    const b = loadingClipSpan(loading({ start: 0.3, duration: 1 }));
    expect(clipTimeUnits(a?.end ?? 0)).toBe(clipTimeUnits(b?.start ?? -1));
    expect(a?.end).toBe(0.3);
  });

  it('a null duration (plain JavaScript) is a duration not given', () => {
    const clip = loading({ start: 0 });
    (clip as { duration: unknown }).duration = null;
    expect(loadingClipSpan(clip)).toEqual({ start: 0, end: null });
  });

  // The engine makes the loaded clip with `start ?? 0` and `offset ?? 0`
  // (`resolveLoadingAudioClip`); the span is where that clip will lie.
  it('a null start or offset (plain JavaScript, JSON) is a time not given', () => {
    const noStart = loading({ duration: 1 });
    (noStart as { start: unknown }).start = null;
    expect(loadingClipSpan(noStart)).toEqual({ start: 0, end: 1 });
    const noOffset = loading({ start: 1, duration: 1, waveformData: peaks(3) });
    (noOffset as { offset: unknown }).offset = null;
    expect(loadingClipSpan(noOffset)).toEqual({ start: 1, end: 2 });
  });

  it.each([
    ['a negative start', { start: -1 }],
    ['a NaN start', { start: Number.NaN }],
  ])('%s has no span', (_label, fields) => {
    expect(loadingClipSpan(loading(fields as Partial<LoadingAudioClip>))).toBeNull();
  });

  // #859 review: with no span at all such a clip was invisible to the entry
  // check and to edits; with a usable start it holds that start.
  it.each([
    ['a negative offset', { start: 1, offset: -1 }],
    ['a zero duration', { start: 1, duration: 0 }],
    ['an infinite duration', { start: 1, duration: Number.POSITIVE_INFINITY }],
    ['an offset at the end of the peaks', { start: 1, offset: 2, waveformData: peaks(2) }],
    ['peaks shorter than the offset', { start: 1, offset: 2, waveformData: peaks(1) }],
    ['a span shorter than one unit of the grid', { start: 1, duration: 1e-9 }],
  ])('%s: the length is unknown, the start is held', (_label, fields) => {
    expect(loadingClipSpan(loading(fields as Partial<LoadingAudioClip>))).toEqual({
      start: 1,
      end: null,
    });
  });

  it.each([{ duration: Number.NaN }, { sample_rate: 0 }, { scale: 0 }, { scale: Number.NaN }])(
    'peaks that are not usable are ignored: %o',
    (change) => {
      const waveformData = { ...peaks(1), ...change } as WaveformDataObject;
      expect(loadingClipSpan(loading({ start: 1, waveformData }))).toEqual({ start: 1, end: null });
      // Neither do they cut the clip's own duration, or leave none after its offset.
      expect(loadingClipSpan(loading({ start: 1, duration: 2, offset: 3, waveformData }))).toEqual({
        start: 1,
        end: 3,
      });
    }
  );
});
