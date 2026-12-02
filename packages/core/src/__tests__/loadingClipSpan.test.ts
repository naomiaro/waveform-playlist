import { describe, it, expect } from 'vitest';
import { loadingClipSpan } from '../loadingClipSpan';
import { durationSamplesFromSeconds } from '../utils/conversions';
import type { LoadingClip, WaveformDataObject } from '../types/clip';

const RATE = 48000;

function peaks(durationSeconds: number, sampleRate = 44100): WaveformDataObject {
  return { sample_rate: sampleRate, duration: durationSeconds } as unknown as WaveformDataObject;
}

function loading(fields: Partial<LoadingClip>): LoadingClip {
  return { id: 'x', src: 'x.mp3', ...fields };
}

describe('loadingClipSpan', () => {
  it('a duration gives the end', () => {
    expect(loadingClipSpan(loading({ start: 1.5, duration: 1 }), RATE)).toEqual({
      startSample: 72000,
      endSample: 120000,
    });
  });

  it('without a duration or peaks the end is unknown', () => {
    expect(loadingClipSpan(loading({ start: 2 }), RATE)).toEqual({
      startSample: 96000,
      endSample: null,
    });
  });

  it('peaks give the rest of the file after the offset', () => {
    expect(
      loadingClipSpan(loading({ start: 1, offset: 0.5, waveformData: peaks(3) }), RATE)
    ).toEqual({ startSample: 48000, endSample: 48000 + 2.5 * RATE });
  });

  it('a duration longer than the peaks is cut to them', () => {
    expect(loadingClipSpan(loading({ duration: 10, waveformData: peaks(2) }), RATE)).toEqual({
      startSample: 0,
      endSample: 2 * RATE,
    });
  });

  it('the end is the rounded END time, so clips that touch in seconds touch in samples', () => {
    // At 10 Hz: start 0.06 s and duration 0.16 s, rounded apart, are 1 + 2 = 3
    // samples, past the next clip's start at 0.22 s (sample 2); the end time
    // 0.22 s rounds to 2.
    const a = loadingClipSpan(loading({ start: 0.06, duration: 0.16 }), 10);
    const b = loadingClipSpan(loading({ start: 0.22, duration: 1 }), 10);
    expect(a).toEqual({ startSample: 1, endSample: 2 });
    expect(b?.startSample).toBe(2);
  });

  it('a null duration (plain JavaScript) is a duration not given', () => {
    const clip = loading({ start: 0 });
    (clip as { duration: unknown }).duration = null;
    expect(loadingClipSpan(clip, RATE)).toEqual({ startSample: 0, endSample: null });
  });

  // The engine makes the loaded clip with `start ?? 0` and `offset ?? 0`
  // (`resolveLoadingClip`); the span is where that clip will lie.
  it('a null start or offset (plain JavaScript, JSON) is a time not given', () => {
    const noStart = loading({ duration: 1 });
    (noStart as { start: unknown }).start = null;
    expect(loadingClipSpan(noStart, RATE)).toEqual({ startSample: 0, endSample: RATE });
    const noOffset = loading({ start: 1, duration: 1, waveformData: peaks(3) });
    (noOffset as { offset: unknown }).offset = null;
    expect(loadingClipSpan(noOffset, RATE)).toEqual({ startSample: RATE, endSample: 2 * RATE });
  });

  it.each([
    ['a negative start', { start: -1 }],
    ['a NaN start', { start: Number.NaN }],
  ])('%s has no span', (_label, fields) => {
    expect(loadingClipSpan(loading(fields as Partial<LoadingClip>), RATE)).toBeNull();
  });

  // #859 review: with no span at all such a clip was invisible to the entry
  // check and to edits; with a usable start it holds that start.
  it.each([
    ['a negative offset', { start: 1, offset: -1 }],
    ['a zero duration', { start: 1, duration: 0 }],
    ['an infinite duration', { start: 1, duration: Number.POSITIVE_INFINITY }],
    ['an offset at the end of the peaks', { start: 1, offset: 2, waveformData: peaks(2) }],
    ['peaks shorter than the offset', { start: 1, offset: 2, waveformData: peaks(1) }],
    ['a span shorter than one sample', { start: 1, duration: 1e-9 }],
  ])('%s: the length is unknown, the start is held', (_label, fields) => {
    expect(loadingClipSpan(loading(fields as Partial<LoadingClip>), RATE)).toEqual({
      startSample: 48000,
      endSample: null,
    });
  });

  it('peaks that are not usable are ignored', () => {
    expect(loadingClipSpan(loading({ start: 1, waveformData: peaks(Number.NaN) }), RATE)).toEqual({
      startSample: 48000,
      endSample: null,
    });
  });

  it.each([0, -1, Number.NaN])('a sample rate of %s gives no span', (rate) => {
    expect(loadingClipSpan(loading({ duration: 1 }), rate)).toBeNull();
  });
});

describe('durationSamplesFromSeconds: clips that touch in seconds touch in samples (#859)', () => {
  it('is the rounded end minus the rounded start', () => {
    // Rounded apart, 0.06 s + 0.16 s at 10 Hz would be 1 + 2 = 3 samples, one
    // past a clip at 0.22 s (sample 2).
    expect(durationSamplesFromSeconds(0.06, 0.16, 10)).toBe(1);
    expect(Math.round(0.06 * 10) + durationSamplesFromSeconds(0.06, 0.16, 10)).toBe(
      Math.round(0.22 * 10)
    );
  });

  it('a duration that rounds to a sample or more is never 0 samples long (#962 review)', () => {
    // Start and end both round to sample 1001.
    expect(durationSamplesFromSeconds(1000.6 / 48000, 0.6 / 48000, 48000)).toBe(1);
    // A duration that rounds to nothing stays nothing.
    expect(durationSamplesFromSeconds(1000.6 / 48000, 0.2 / 48000, 48000)).toBe(0);
  });

  it('a whole number of samples is that number', () => {
    expect(durationSamplesFromSeconds(1.5, 0.5, 48000)).toBe(24000);
  });

  it('back-to-back clips never overlap or leave a gap, at any boundary', () => {
    for (let i = 0; i < 20000; i++) {
      const start = Math.random() * 100;
      const duration = Math.random() * 10 + 0.001;
      const end = Math.round(start * 48000) + durationSamplesFromSeconds(start, duration, 48000);
      expect(end).toBe(Math.round((start + duration) * 48000));
    }
  });
});
