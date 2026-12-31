/**
 * #934: a loading clip's `start: null` or `offset: null` (plain JavaScript,
 * JSON) is a time that was not given. The engine makes the loaded clip at 0
 * (`resolveLoadingClip`), so the placeholder is drawn there too.
 */
import { describe, it, expect } from 'vitest';
import type { LoadingClip } from '@waveform-playlist/core';
import { placeholderPeaks } from '../utils/placeholderPeaks';
import { drawnAt } from './helpers/evenTime';

const OPTIONS = {
  ...drawnAt(1024),
  mono: false,
  regeneratePeaks: false,
};

function loading(fields: Record<string, unknown>): LoadingClip {
  return { id: 'c', src: 'a.mp3', duration: 2, ...fields } as unknown as LoadingClip;
}

describe('placeholderPeaks with a time of null', () => {
  it('draws a clip with start: null at 0', () => {
    const record = placeholderPeaks(loading({ start: null }), 'Track', OPTIONS);
    expect(record).toMatchObject({ startSample: 0, durationSamples: 96000, offsetSamples: 0 });
  });

  it('draws a clip with offset: null from the start of its file', () => {
    const record = placeholderPeaks(loading({ start: 1, offset: null }), 'Track', OPTIONS);
    expect(record).toMatchObject({ startSample: 48000, durationSamples: 96000, offsetSamples: 0 });
  });

  it('still draws nothing for a time that is not a number', () => {
    expect(placeholderPeaks(loading({ start: NaN }), 'Track', OPTIONS)).toBeNull();
    expect(placeholderPeaks(loading({ offset: '1' }), 'Track', OPTIONS)).toBeNull();
  });
});

describe('placeholderPeaks with waveformData whose numbers cannot be used', () => {
  // Its `duration` places it, and its channels are not the drawing's (core's `usableWaveformData`).
  // The data's own `duration`, 1 s, does not cut the clip's 2 s.
  it.each([{ scale: 0 }, { sample_rate: NaN }])('is a blank box of one lane: %o', (change) => {
    const waveformData = { sample_rate: 48000, scale: 256, duration: 1, channels: 2, ...change };
    const record = placeholderPeaks(loading({ waveformData }), 'Track', OPTIONS);
    expect(record).toMatchObject({ startSample: 0, durationSamples: 96000 });
    expect(record?.peaks.length).toBe(0);
    expect(record?.peaks.data).toHaveLength(1);
  });
});
