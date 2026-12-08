import {
  callTextFunction,
  DEFAULT_TRACK_CONTROL_TEXT,
  readableText,
} from '@waveform-playlist/core';
import { warnOnce } from '../utils/transport-capability';

/**
 * The words the track controls draw and speak (#808, #910, #484): the
 * built-in strip and the eight elements linked to a track. An app supplies its own through
 * `editor.trackControlStrings`; every key it leaves out is the English
 * default below.
 */

/** Every word of the track controls; `editor.trackControlStrings` takes a partial one. */
export interface DawTrackControlStrings {
  /** The volume slider's visible word. */
  volume: string;
  /** The pan slider's visible word. */
  pan: string;
  /** The mute button's visible word. */
  mute: string;
  /** The solo button's visible word. */
  solo: string;
  /** The mute button's spoken name, from the track's name. Optional. */
  muteLabel?: (trackName: string) => string;
  /** The solo button's spoken name, from the track's name. Optional. */
  soloLabel?: (trackName: string) => string;
  /** The volume slider's spoken name, from the track's name. Optional. */
  volumeLabel?: (trackName: string) => string;
  /** The pan slider's spoken name, from the track's name. Optional. */
  panLabel?: (trackName: string) => string;
  /** The volume readout (0 to 1). */
  formatVolume: (value: number) => string;
  /** The pan readout (-1 to 1). */
  formatPan: (value: number) => string;
  /** The volume's spoken value (`aria-valuetext`). */
  formatVolumeText: (value: number) => string;
  /** The pan's spoken value (`aria-valuetext`). */
  formatPanText: (value: number) => string;
  /**
   * What is drawn and spoken for a track with an empty name (#484). An
   * empty or whitespace word keeps the default; it is not one of the
   * visible words of the spoken-name order.
   */
  untitledTrack: string;
  /** The remove button: its name and tooltip. */
  removeTrack: (trackName: string) => string;
  /** The move-up button. */
  moveTrackUp: (trackName: string) => string;
  /** The move-down button. */
  moveTrackDown: (trackName: string) => string;
  /** The reorder grip. */
  dragToReorder: (trackName: string) => string;
}

/** The four controls that have a visible word. */
export type TrackControlKey = 'mute' | 'solo' | 'volume' | 'pan';

/**
 * The app's strings over the defaults. `supplied` names the visible words
 * the app gave (step 4 of the spoken-name order).
 */
export type ResolvedTrackControlStrings = DawTrackControlStrings & {
  supplied: ReadonlySet<TrackControlKey>;
};

/**
 * The English defaults: core's texts (shared with the React editor), with
 * the strip's own visible words (`M` and `S` on its one-letter buttons).
 */
export const DEFAULT_TRACK_CONTROL_STRINGS: DawTrackControlStrings = {
  volume: DEFAULT_TRACK_CONTROL_TEXT.volume,
  pan: DEFAULT_TRACK_CONTROL_TEXT.pan,
  mute: 'M',
  solo: 'S',
  untitledTrack: DEFAULT_TRACK_CONTROL_TEXT.untitledTrack,
  formatVolume: DEFAULT_TRACK_CONTROL_TEXT.formatVolume,
  formatPan: DEFAULT_TRACK_CONTROL_TEXT.formatPan,
  formatVolumeText: DEFAULT_TRACK_CONTROL_TEXT.formatVolumeText,
  formatPanText: DEFAULT_TRACK_CONTROL_TEXT.formatPanText,
  removeTrack: DEFAULT_TRACK_CONTROL_TEXT.removeTrack,
  moveTrackUp: DEFAULT_TRACK_CONTROL_TEXT.moveTrackUp,
  moveTrackDown: DEFAULT_TRACK_CONTROL_TEXT.moveTrackDown,
  dragToReorder: DEFAULT_TRACK_CONTROL_TEXT.dragToReorder,
};

/** The defaults, resolved: nothing supplied. */
export const DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS: ResolvedTrackControlStrings = {
  ...DEFAULT_TRACK_CONTROL_STRINGS,
  supplied: new Set(),
};

const WORD_KEYS: readonly TrackControlKey[] = ['volume', 'pan', 'mute', 'solo'];
const LABEL_KEYS = ['muteLabel', 'soloLabel', 'volumeLabel', 'panLabel'] as const;
const FORMAT_KEYS = ['formatVolume', 'formatPan', 'formatVolumeText', 'formatPanText'] as const;
const BUTTON_KEYS = ['removeTrack', 'moveTrackUp', 'moveTrackDown', 'dragToReorder'] as const;
/** The readout formatter whose text twin it also is, when the app gives it alone. */
const TEXT_OF = { formatVolumeText: 'formatVolume', formatPanText: 'formatPan' } as const;

type Fn = (arg: never) => string;

function problem(key: string, detail: string): string {
  return '[dawcore] trackControlStrings.' + key + ' ' + detail + '; the default is used';
}

/**
 * Wrap an app function so a throw or a value that is not a string gives
 * `fallback(arg)` instead, with one warning per wrapped function (the first
 * problem's text; a drag would otherwise warn at every value). An empty or
 * blank text gives `fallback(arg)` too, with no warning (core's
 * `readableText`), as in the React editor (#1109).
 */
function guarded<A>(
  key: string,
  fn: (arg: A) => string,
  fallback: (arg: A) => string,
  warnTarget: Element
): (arg: A) => string {
  let warned = false;
  const warn = (detail: string) => {
    if (warned) return;
    warned = true;
    warnOnce(warnTarget, problem(key, detail));
  };
  return (arg: A) => readableText(callTextFunction(fn, arg, warn)) ?? fallback(arg);
}

/**
 * The app's object over the defaults. Each function is wrapped to fall back
 * to its default (one warning on `warnTarget`) when it throws or returns no
 * string, and (no warning) when it returns an empty or blank one; a label function (`muteLabel`, ...) falls back to `''`, which the
 * spoken-name order reads as "not supplied". Records which visible words the
 * app supplied, and bakes in the spoken-value rule: a readout formatter
 * given without its text formatter is spoken as well.
 */
export function resolveTrackControlStrings(
  partial: Partial<DawTrackControlStrings> | undefined,
  warnTarget: Element
): ResolvedTrackControlStrings {
  const given = partial ?? {};
  const resolved: DawTrackControlStrings = { ...DEFAULT_TRACK_CONTROL_STRINGS };
  const supplied = new Set<TrackControlKey>();
  for (const key of WORD_KEYS) {
    const word = given[key];
    // `null` is "not given", as everywhere (and in the React editor).
    if (word == null) continue;
    if (typeof word === 'string') {
      // Trimmed; an empty word is no word: the default stays, and nothing is supplied.
      const readable = readableText(word);
      if (readable === undefined) continue;
      resolved[key] = readable;
      supplied.add(key);
    } else warnOnce(warnTarget, problem(key, 'is not a string'));
  }
  const untitled = given.untitledTrack;
  if (untitled != null) {
    if (typeof untitled === 'string') {
      // Trimmed; an empty word is no word: the default stays.
      const readable = readableText(untitled);
      if (readable !== undefined) resolved.untitledTrack = readable;
    } else warnOnce(warnTarget, problem('untitledTrack', 'is not a string'));
  }
  const fnOf = (key: string): Fn | undefined => {
    const value = (given as Record<string, unknown>)[key];
    if (value == null) return undefined;
    if (typeof value === 'function') return value as Fn;
    warnOnce(warnTarget, problem(key, 'is not a function'));
    return undefined;
  };
  for (const key of LABEL_KEYS) {
    const fn = fnOf(key) as ((name: string) => string) | undefined;
    if (fn) resolved[key] = guarded(key, fn, () => '', warnTarget);
  }
  for (const key of [...FORMAT_KEYS, ...BUTTON_KEYS]) {
    const fn = fnOf(key) as ((arg: never) => string) | undefined;
    if (!fn) continue;
    const fallback = DEFAULT_TRACK_CONTROL_STRINGS[key] as (arg: never) => string;
    (resolved as unknown as Record<string, unknown>)[key] = guarded(key, fn, fallback, warnTarget);
  }
  for (const [textKey, readoutKey] of Object.entries(TEXT_OF) as [
    keyof typeof TEXT_OF,
    (typeof TEXT_OF)[keyof typeof TEXT_OF],
  ][]) {
    if (fnOf(readoutKey) && !fnOf(textKey)) {
      // The guarded readout falls back to the English readout; spoken, the
      // English text says it better (an abbreviation is read as letters).
      const readout = fnOf(readoutKey) as (v: number) => string;
      resolved[textKey] = guarded(
        readoutKey,
        readout,
        DEFAULT_TRACK_CONTROL_STRINGS[textKey],
        warnTarget
      );
    }
  }
  return { ...resolved, supplied };
}
