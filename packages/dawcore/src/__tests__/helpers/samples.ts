/**
 * Tests count in whole samples; clips hold seconds. These build a clip from
 * sample counts at a stated rate and read its times back as samples. A whole
 * sample at a rate that divides the clip-time grid (44100, 48000) is a whole
 * unit of the grid, so the numbers come back exactly.
 */
import { createClipFromSeconds, createMidiClip } from '@waveform-playlist/core';
import type {
  AudioClip,
  CreateClipOptionsSeconds,
  CreateMidiClipOptions,
  NewMidiClip,
} from '@waveform-playlist/core';

export const TEST_RATE = 48000;

type PassedThrough = Omit<
  CreateClipOptionsSeconds,
  'start' | 'duration' | 'offset' | 'sourceDuration'
>;

export interface SampleClipOptions extends PassedThrough {
  startSample: number;
  durationSamples?: number;
  offsetSamples?: number;
  sourceDurationSamples?: number;
  /** The rate the counts are in. Default: the buffer's, the peaks', else TEST_RATE. */
  sampleRate?: number;
}

const maybe = (samples: number | undefined, rate: number): number | undefined =>
  samples === undefined ? undefined : samples / rate;

/** An `AudioClip` whose times are the given sample counts at `sampleRate`. */
export function sampleClip(options: SampleClipOptions): AudioClip {
  const {
    startSample,
    durationSamples,
    offsetSamples,
    sourceDurationSamples,
    sampleRate,
    ...rest
  } = options;
  const rate =
    rest.audioBuffer?.sampleRate ?? sampleRate ?? rest.waveformData?.sample_rate ?? TEST_RATE;
  return createClipFromSeconds({
    ...rest,
    start: startSample / rate,
    duration: maybe(durationSamples, rate),
    offset: maybe(offsetSamples, rate),
    sourceDuration: maybe(sourceDurationSamples, rate),
  });
}

type SampleMidiClipOptions = Omit<CreateMidiClipOptions, 'start' | 'duration' | 'offset'> &
  Pick<SampleClipOptions, 'startSample' | 'durationSamples' | 'offsetSamples' | 'sampleRate'>;

/** A `MidiClip` whose times are the given sample counts at `sampleRate`. */
export function sampleMidiClip(options: SampleMidiClipOptions): NewMidiClip {
  const { startSample, durationSamples, offsetSamples, sampleRate = TEST_RATE, ...rest } = options;
  return createMidiClip({
    ...rest,
    start: startSample / sampleRate,
    duration: maybe(durationSamples, sampleRate),
    offset: maybe(offsetSamples, sampleRate),
  });
}

/** Seconds as a sample count at `rate`; NaN for a time that is not there. */
export function toSamples(seconds: number | undefined, rate = TEST_RATE): number {
  return seconds === undefined ? NaN : Math.round(seconds * rate);
}
