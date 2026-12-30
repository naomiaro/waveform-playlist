import { timeAxis, type TimelineAxis } from '@waveform-playlist/core';

const made = new Map<string, TimelineAxis>();

/** An axis of even time: the same object for the same zoom and rate, as a provider's memo gives. */
export function evenTime(samplesPerPixel: number, sampleRate = 48000): TimelineAxis {
  const key = `${samplesPerPixel} ${sampleRate}`;
  const axis = made.get(key) ?? timeAxis.create({ tempos: [], sampleRate, samplesPerPixel });
  made.set(key, axis);
  return axis;
}
