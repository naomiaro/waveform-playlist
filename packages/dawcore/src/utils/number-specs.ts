/**
 * The number rules of a track's and a clip's data values (#980), shared by
 * `<daw-track>` / the clip elements and the editor's `addTrack`, `updateTrack`,
 * `addClip` and `updateClip`, so a value is taken or refused the same way
 * whichever path it comes by.
 */
import {
  STRICT_NON_NEGATIVE,
  requestedNumber,
  strictIntegerFrom,
  type DataNumberSpec,
} from './html-numbers';
import type { NumberRule } from '@waveform-playlist/core';

const spec = (
  element: string,
  attribute: string,
  fallback: number | null,
  rule: NumberRule = STRICT_NON_NEGATIVE
): DataNumberSpec => ({ element, attribute, fallback, rule });

/** `<daw-track>`'s numbers, by property name. */
export const TRACK_NUMBERS = {
  volume: spec('daw-track', 'volume', 1),
  pan: spec('daw-track', 'pan', 0, {
    kind: 'float',
    strict: true,
    isValid: (n) => n >= -1 && n <= 1,
  }),
} as const satisfies Record<string, DataNumberSpec>;

const clipTimes = (element: string) => ({
  start: spec(element, 'start', 0),
  duration: spec(element, 'duration', 0),
  offset: spec(element, 'offset', 0),
});

/** The numbers both clip elements have. */
export type ClipTimeNumbers = ReturnType<typeof clipTimes>;

/** An audio clip's numbers, by property name: `<daw-audio-clip>`'s and a config's. */
export const AUDIO_CLIP_NUMBERS = {
  ...clipTimes('daw-audio-clip'),
  gain: spec('daw-audio-clip', 'gain', 1),
  fadeIn: spec('daw-audio-clip', 'fade-in', 0),
  fadeOut: spec('daw-audio-clip', 'fade-out', 0),
} as const satisfies Record<string, DataNumberSpec>;

/** A MIDI clip's numbers, by property name: `<daw-midi-clip>`'s and a config's. */
export const MIDI_CLIP_NUMBERS = {
  ...clipTimes('daw-midi-clip'),
  midiChannel: spec('daw-midi-clip', 'midi-channel', null, strictIntegerFrom(0, 15)),
  midiProgram: spec('daw-midi-clip', 'midi-program', null, strictIntegerFrom(0, 127)),
  midiTrack: spec('daw-midi-clip', 'midi-track', null, strictIntegerFrom(0)),
} as const satisfies Record<string, DataNumberSpec>;

/** `<daw-midi-file>`'s numbers, by property name. */
export const MIDI_FILE_NUMBERS = {
  start: spec('daw-midi-file', 'start', 0),
} as const satisfies Record<string, DataNumberSpec>;

/**
 * The config or partial with each number field the rules refuse left out,
 * with a warning that names the call (`editor.updateTrack volume "abc" is
 * invalid — ignored`); a field that is `undefined` is not given and is left
 * as it is. A string is read as the attribute is (`"0.5"` is 0.5), `null`
 * asks for the default. What is left out is not changed by an update, and
 * takes its default in an add. `values` is a plain object (a config): a
 * refused field makes a copy of its own enumerable fields.
 */
export function withValidNumbers<T extends object>(
  values: T,
  specs: Readonly<Record<string, DataNumberSpec>>,
  call: string
): T {
  let checked: Record<string, unknown> | null = null;
  for (const [key, numberSpec] of Object.entries(specs)) {
    const given = (values as Record<string, unknown>)[key];
    if (given === undefined) continue;
    const value = requestedNumber(given, numberSpec, call + ' ' + key);
    // Object.is: -0 is given back as 0, as the element does.
    if (Object.is(value, given)) continue;
    checked ??= { ...(values as Record<string, unknown>) };
    if (value === undefined) delete checked[key];
    else checked[key] = value;
  }
  return (checked ?? values) as T;
}
