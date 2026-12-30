import { timeAxis, type TimelineAxis } from '@waveform-playlist/core';

/** An axis of evenly spaced time at one zoom. */
export const evenTime = (samplesPerPixel = 1000, sampleRate = 48000): TimelineAxis =>
  timeAxis.create({ tempos: [], sampleRate, samplesPerPixel });
