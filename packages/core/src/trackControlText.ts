/**
 * The English texts of a track's controls, the same in both editors (#1109):
 * what is spoken for each control, the spoken and shown values of the volume
 * and pan sliders, and the word for a track with an empty name. An app
 * replaces any of them through each editor's own strings (React's props,
 * dawcore's `editor.trackControlStrings`); these are the defaults.
 *
 * The spoken name of a mix control is its visible word, then the track's
 * name ({@link trackControlName}): `Mute, Vocals`. The word comes first, so
 * a voice-control user who says what they see ("click Mute") reaches it
 * (WCAG 2.5.3 Label in Name), and the track's name tells the twelve Mute
 * buttons of twelve tracks apart (WCAG 2.4.6).
 */

const percent = (value: number): string => `${Math.round(value * 100)}%`;
const panAmount = (pan: number): number => Math.round(Math.abs(pan) * 100);

export interface TrackControlText {
  /** Shown and spoken for a track with an empty name. */
  readonly untitledTrack: string;
  /** The mute button's spoken word (its English visible word too). */
  readonly mute: string;
  /** The solo button's spoken word. */
  readonly solo: string;
  /** The volume slider's spoken word. */
  readonly volume: string;
  /** The pan slider's spoken word. */
  readonly pan: string;
  /** The volume shown, 0 to 1: `100%`. */
  readonly formatVolume: (value: number) => string;
  /** The pan shown, -1 to 1: `L30`, `C`, `R30`. */
  readonly formatPan: (pan: number) => string;
  /** The volume spoken (`aria-valuetext`): `100%`. */
  readonly formatVolumeText: (value: number) => string;
  /** The pan spoken (`aria-valuetext`): `Left 30`, `Centre`, `Right 30`. */
  readonly formatPanText: (pan: number) => string;
  /** The remove button's name and tooltip: `Remove track Vocals`. */
  readonly removeTrack: (trackName: string) => string;
  /** The move-up button's name: `Move track up Vocals`. */
  readonly moveTrackUp: (trackName: string) => string;
  /** The move-down button's name: `Move track down Vocals`. */
  readonly moveTrackDown: (trackName: string) => string;
  /** The reorder grip's name and tooltip: `Drag to reorder track Vocals`. */
  readonly dragToReorder: (trackName: string) => string;
}

/** The English defaults of {@link TrackControlText}. */
export const DEFAULT_TRACK_CONTROL_TEXT: TrackControlText = Object.freeze({
  untitledTrack: 'Untitled',
  mute: 'Mute',
  solo: 'Solo',
  volume: 'Volume',
  pan: 'Pan',
  formatVolume: percent,
  formatPan: (pan: number) => {
    const n = panAmount(pan);
    if (n === 0) return 'C';
    return pan < 0 ? `L${n}` : `R${n}`;
  },
  formatVolumeText: percent,
  formatPanText: (pan: number) => {
    const n = panAmount(pan);
    if (n === 0) return 'Centre';
    return pan < 0 ? `Left ${n}` : `Right ${n}`;
  },
  removeTrack: (trackName: string) => `Remove track ${trackName}`,
  moveTrackUp: (trackName: string) => `Move track up ${trackName}`,
  moveTrackDown: (trackName: string) => `Move track down ${trackName}`,
  dragToReorder: (trackName: string) => `Drag to reorder track ${trackName}`,
});

/**
 * A text an app gave, trimmed, or `undefined` when it gives nothing to read:
 * empty, or only whitespace, which a screen reader skips as a name (a blank
 * `aria-label` falls back to the element's content). The caller uses its
 * default instead, as both editors do for every text of the track controls.
 */
export function readableText(text: string | undefined): string | undefined {
  const trimmed = text?.trim();
  return trimmed ? trimmed : undefined;
}

/**
 * The name drawn and spoken for a track: its name, trimmed, or `untitled`
 * when the name is empty or only whitespace (or, from plain JavaScript, not
 * a string).
 */
export function shownTrackName(name: unknown, untitled: string): string {
  return (typeof name === 'string' ? readableText(name) : undefined) ?? untitled;
}

/**
 * The name drawn in a clip's header, the same in both editors: the clip's
 * name, trimmed; else its track's name ({@link shownTrackName}); else
 * `untitled`. A clip name that is empty, only whitespace or (from plain
 * JavaScript) not a string is no name.
 */
export function shownClipName(clipName: unknown, trackName: unknown, untitled: string): string {
  return (
    (typeof clipName === 'string' ? readableText(clipName) : undefined) ??
    shownTrackName(trackName, untitled)
  );
}

/** The name a recorded take is saved with when the page names none, in both editors. */
export const DEFAULT_RECORDING_CLIP_NAME = 'Recording';

/** The header of a take's live preview when the page names none, in both editors. */
export const DEFAULT_RECORDING_PREVIEW_NAME = 'Recording…';

/**
 * The name a recorded take's clip is saved with, the same in both editors:
 * the page's `clipName` for the take, trimmed; else
 * {@link DEFAULT_RECORDING_CLIP_NAME}. A name that is empty, only whitespace
 * or (from plain JavaScript) not a string is no name.
 */
export function recordedClipName(clipName: unknown): string {
  return (
    (typeof clipName === 'string' ? readableText(clipName) : undefined) ??
    DEFAULT_RECORDING_CLIP_NAME
  );
}

/**
 * The header of a take's live preview, the same in both editors: the page's
 * `clipName` for the take, trimmed; else
 * {@link DEFAULT_RECORDING_PREVIEW_NAME}. A name that is empty, only
 * whitespace or not a string is no name.
 */
export function recordingPreviewName(clipName: unknown): string {
  return (
    (typeof clipName === 'string' ? readableText(clipName) : undefined) ??
    DEFAULT_RECORDING_PREVIEW_NAME
  );
}

/**
 * The spoken name of a mix control: its word, then the track's name
 * (`Mute, Vocals`); the word alone when `trackName` is empty (a control
 * linked to no track). Pass the untitled word for a track with an empty name.
 */
export function trackControlName(word: string, trackName: string): string {
  return trackName ? `${word}, ${trackName}` : word;
}

/**
 * Calls an app's text function (a label, a value format) as both editors do:
 * its string, or `undefined` when it throws or returns something that is not
 * a string, after telling `onProblem` what went wrong (`threw (…)`,
 * `returned number, not a string`). The caller falls back to its default.
 */
export function callTextFunction<A>(
  fn: (arg: A) => unknown,
  arg: A,
  onProblem: (detail: string) => void
): string | undefined {
  try {
    const out = fn(arg);
    if (typeof out === 'string') return out;
    onProblem('returned ' + typeof out + ', not a string');
  } catch (err) {
    onProblem('threw (' + String(err) + ')');
  }
  return undefined;
}
