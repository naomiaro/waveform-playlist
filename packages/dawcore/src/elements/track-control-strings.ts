/**
 * The words the track controls draw and speak (#808, #910): the built-in
 * strip and the four control elements. An app supplies its own through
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
  /** The strip's remove button: its name and tooltip. */
  removeTrack: (trackName: string) => string;
  /** The strip's move-up button. */
  moveTrackUp: (trackName: string) => string;
  /** The strip's move-down button. */
  moveTrackDown: (trackName: string) => string;
  /** The strip's reorder grip. */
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

const percent = (value: number) => `${Math.round(value * 100)}%`;
const panAmount = (pan: number) => Math.round(Math.abs(pan) * 100);

/** The English defaults. */
export const DEFAULT_TRACK_CONTROL_STRINGS: DawTrackControlStrings = {
  volume: 'Volume',
  pan: 'Pan',
  mute: 'M',
  solo: 'S',
  formatVolume: percent,
  formatPan: (pan) => {
    const n = panAmount(pan);
    if (n === 0) return 'C';
    return pan < 0 ? `L${n}` : `R${n}`;
  },
  formatVolumeText: percent,
  formatPanText: (pan) => {
    const n = panAmount(pan);
    if (n === 0) return 'Centre';
    return pan < 0 ? `Left ${n}` : `Right ${n}`;
  },
  removeTrack: (name) => `Remove track ${name}`,
  moveTrackUp: (name) => `Move track up ${name}`,
  moveTrackDown: (name) => `Move track down ${name}`,
  dragToReorder: (name) => `Drag to reorder track ${name}`,
};

/** The defaults, resolved: nothing supplied. */
export const DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS: ResolvedTrackControlStrings = {
  ...DEFAULT_TRACK_CONTROL_STRINGS,
  supplied: new Set(),
};
