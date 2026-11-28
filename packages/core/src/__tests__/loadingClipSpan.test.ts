import { describe, it, expect } from 'vitest';
import { loadingClipSpan } from '../loadingClipSpan';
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

  it.each([
    ['a negative start', { start: -1 }],
    ['a NaN start', { start: Number.NaN }],
    ['a negative offset', { offset: -1 }],
    ['a zero duration', { duration: 0 }],
    ['an infinite duration', { duration: Number.POSITIVE_INFINITY }],
    ['an offset at the end of the peaks', { offset: 2, waveformData: peaks(2) }],
    ['a span shorter than one sample', { duration: 1e-9 }],
  ])('%s has no span', (_label, fields) => {
    expect(loadingClipSpan(loading(fields as Partial<LoadingClip>), RATE)).toBeNull();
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
