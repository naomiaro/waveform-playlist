import {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  timeAxis,
  type MusicalTime,
} from '@waveform-playlist/core';

/** A song with no tempo and no time signature: 120 bpm in 4/4. */
export const NO_MUSICAL_TIME: MusicalTime = Object.freeze({
  tempos: Object.freeze([]),
  meters: Object.freeze([]),
});

/** What a ruler or a grid outside an editor is drawn on until it is given one. */
export const DEFAULT_AXIS = timeAxis.create({
  tempos: NO_MUSICAL_TIME.tempos,
  sampleRate: DEFAULT_SAMPLE_RATE,
  samplesPerPixel: DEFAULT_SAMPLES_PER_PIXEL,
});
