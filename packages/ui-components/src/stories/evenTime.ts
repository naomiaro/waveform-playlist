import { timeAxis } from '@waveform-playlist/core';

/** An axis of evenly spaced time, for a story at one tempo. */
export const evenTime = (samplesPerPixel: number, bpm = 120) =>
  timeAxis.create({ tempos: [{ beat: 0, bpm }], sampleRate: 48000, samplesPerPixel });
