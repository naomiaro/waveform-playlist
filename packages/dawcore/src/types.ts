import type {
  FadeType,
  MidiNoteData,
  PanLaw,
  RenderMode,
  ColorMapValue,
  SpectrogramConfig,
  Timebase,
  TrackKind,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';

// dawcore's name for core's `RenderMode` (the same type).
export type TrackRenderMode = RenderMode;

export interface TrackDescriptor {
  name: string;
  src: string;
  volume: number;
  pan: number;
  /** The pan law: `'auto'` until the track's first decoded audio decides it (#684). */
  panLaw: PanLaw;
  muted: boolean;
  soloed: boolean;
  /** What the track holds: audio clips or MIDI clips, never both (#756). */
  kind: TrackKind;
  /** What places its clips, `'seconds'` or `'beats'`; `null` when the track does not say. */
  timebase: Timebase | null;
  /** How an audio track is drawn. A MIDI track is drawn as a piano roll from
   *  its `kind`; its `renderMode` is always `'waveform'` and means nothing. */
  renderMode: TrackRenderMode;
  spectrogramConfig?: SpectrogramConfig | null;
  spectrogramColorMap?: ColorMapValue | null;
  clips: ClipDescriptor[];
}

/**
 * A render mode from untyped input (an attribute string, a config object from
 * JavaScript). A missing value is `'waveform'`. Anything that is not a render
 * mode is `'waveform'` with a warning; the former `'piano-roll'` gets a hint.
 */
export function normalizeRenderMode(value: unknown): TrackRenderMode {
  if (value === null || value === undefined) return 'waveform';
  if (value === 'waveform' || value === 'spectrogram' || value === 'both') return value;
  console.warn(
    '[dawcore] render-mode="' +
      String(value) +
      '" is not a render mode (waveform or spectrogram); using waveform.' +
      (value === 'piano-roll'
        ? ' A piano roll is how a MIDI track is drawn: set kind="midi" on the track.'
        : '')
  );
  return 'waveform';
}

/**
 * The warning for `'both'` on an audio track: dawcore does not draw both yet
 * (#491) and draws the spectrogram. Given once, where the track's kind is
 * known and the mode is set: `addTrack`, `updateTrack`, a `<daw-track>`
 * entering with it, an entered `<daw-track>` set to it.
 */
export function warnBothDrawnAsSpectrogram(): void {
  console.warn(
    '[dawcore] render-mode="both" is not yet supported; falling back to \'spectrogram\''
  );
}

/**
 * The render mode a track is drawn with, from untyped input given to
 * `addTrack` or `updateTrack`: `normalizeRenderMode`, then
 * `trackDescriptorRenderMode`, with the warning for `'both'` on an audio
 * track. A MIDI track gets no warning: it is drawn as its piano roll.
 */
export function drawnRenderMode(value: unknown, kind: TrackKind = 'audio'): TrackRenderMode {
  const mode = normalizeRenderMode(value);
  if (kind !== 'midi' && mode === 'both') warnBothDrawnAsSpectrogram();
  return trackDescriptorRenderMode(kind, mode);
}

/**
 * The render mode a track is drawn with, given its kind, with no warning (it
 * is read again on every listing of a waiting `<daw-track>`). A MIDI track is
 * drawn as `'waveform'`, its piano roll, so that a `render-mode` left on it
 * does not start the spectrogram pipeline for a track with no audio. `'both'`
 * is drawn as `'spectrogram'` until #491; a `<daw-track>` keeps `'both'` as
 * the page set it.
 */
export function trackDescriptorRenderMode(
  kind: TrackKind,
  requested: TrackRenderMode
): TrackRenderMode {
  if (kind === 'midi') return 'waveform';
  return requested === 'both' ? 'spectrogram' : requested;
}

/** The mixer fields of a `TrackDescriptor`. */
export type TrackMixFields = 'volume' | 'pan' | 'muted' | 'soloed' | 'panLaw';

/**
 * What `<daw-editor>` stores per track (internal, not exported from the
 * package): a `TrackDescriptor` without its mix. The mix is the arrangement's
 * (#843); `editor.tracks` fills the mix fields in from it.
 */
export type StoredTrackDescriptor = Omit<TrackDescriptor, TrackMixFields | 'clips'> & {
  clips: DeclaredClipDescriptor[];
  /**
   * Clips of an `addTrack` config refused for a field of the other kind:
   * reported with `daw-clip-error` when the track enters, never listed.
   */
  refusedClips?: readonly RefusedClip[];
};

/** A declared clip that does not enter: for its kind, an overlap, or its times (internal). */
export interface RefusedClip {
  clipId: ClipId;
  error: Error;
}

/**
 * The fade types of a clip as declared, before it enters (internal, not
 * exported from the package): `null` is "no fade type given" (#489).
 * `editor.tracks` lists `DEFAULT_FADE_TYPE` for it.
 */
interface DeclaredFadeTypes {
  fadeInType: FadeType | null;
  fadeOutType: FadeType | null;
}
/** A descriptor as declared: an audio clip's with the fade types it was given. */
type Declared<T> = T extends { fadeInType: FadeType; fadeOutType: FadeType }
  ? Omit<T, keyof DeclaredFadeTypes> & DeclaredFadeTypes
  : T;
/** A `DomClipDescriptor` as declared (internal). */
export type DeclaredDomClipDescriptor = Declared<DomClipDescriptor>;
/** A `DropClipDescriptor` as declared (internal). */
export type DeclaredDropClipDescriptor = Declared<DropClipDescriptor>;
/** A clip as declared, before it enters (internal). */
export type DeclaredClipDescriptor = DeclaredDomClipDescriptor | DeclaredDropClipDescriptor;
/** An audio clip as declared (internal). */
export type DeclaredAudioClipDescriptor = Exclude<DeclaredClipDescriptor, MidiClipFields>;
/** A MIDI clip as declared (internal). */
export type DeclaredMidiClipDescriptor = Extract<DeclaredClipDescriptor, MidiClipFields>;

/**
 * What `<daw-editor>` keeps per track that the arrangement has no field for
 * (internal, #848): how the track is drawn, the `<daw-track src>` shorthand
 * as declared, and each clip's `peaks-src`. Names, times, gains and the mix
 * are read from the arrangement; nothing here is written back to it.
 */
export interface TrackExtras {
  kind: TrackKind;
  renderMode: TrackRenderMode;
  spectrogramConfig?: SpectrogramConfig | null;
  spectrogramColorMap?: ColorMapValue | null;
  /** The `<daw-track src>` shorthand as declared ('' when none). */
  src: string;
  /** A clip's `peaks-src`, by clip id. */
  peaksSrc: ReadonlyMap<string, string>;
}

/** A `TrackDescriptor` plus its `trackId` — the shape returned by `editor.tracks`
 *  so consumers can map a track's name to the `trackId` the per-track APIs
 *  (`addTrackEffect`, `removeTrack`, `updateTrack`, …) are keyed by. */
export type TrackWithId = TrackDescriptor & { trackId: TrackId };

/** What the descriptors of both kinds of clip have. */
interface BaseClipFields {
  start: number;
  duration: number;
  offset: number;
  name: string;
}

/** What an audio clip's descriptor has. `midiNotes` tells the two kinds apart, as for a clip. */
interface AudioClipFields extends BaseClipFields {
  src: string;
  peaksSrc: string;
  gain: number;
  fadeIn: number;
  fadeOut: number;
  /** The fade-in's curve type; core's `DEFAULT_FADE_TYPE` (logarithmic) when it has none or there is no fade-in. */
  fadeInType: FadeType;
  /** The fade-out's curve type, as `fadeInType`. */
  fadeOutType: FadeType;
  midiNotes?: undefined;
  midiChannel?: undefined;
  midiProgram?: undefined;
  midiTrack?: undefined;
}

/** What a MIDI clip's descriptor has: its notes or the file they are loaded from, and no gain or fades. */
interface MidiClipFields extends BaseClipFields {
  /** Empty for a clip with no notes yet, one that is still loading too. */
  midiNotes: readonly MidiNoteData[];
  midiChannel: number | null;
  midiProgram: number | null;
  /** The MIDI file, until its notes are loaded. */
  src?: string;
  /** Which track of `src`, `null` when the clip does not say. */
  midiTrack?: number | null;
  peaksSrc?: undefined;
  gain?: undefined;
  fadeIn?: undefined;
  fadeOut?: undefined;
  fadeInType?: undefined;
  fadeOutType?: undefined;
}

/** A clip declared by an element of the page. */
interface DomClipOrigin {
  kind: 'dom';
  clipId: ClipId;
}

/** A clip with no element of its own. */
interface DropClipOrigin {
  kind: 'drop';
  clipId?: ClipId;
}

/**
 * A clip descriptor sourced from a `<daw-audio-clip>` or `<daw-midi-clip>`
 * element. `clipId` is always set: the element generates its id (core's
 * `createClipId`) at construction. The arrangement clip's id is this id
 * (`buildArrangementTrack`, `_loadAndAppendClip`), so the DOM and the
 * arrangement name the same clip.
 */
export type DomClipDescriptor = DomClipOrigin & (AudioClipFields | MidiClipFields);

/**
 * A clip descriptor synthesized from a non-DOM source: file drops, the
 * `<daw-track src>` shorthand, `addTrack` and `addClip` configs, or a
 * recorded take. There is no DOM element to align with.
 *
 * `clipId` is the arrangement clip's id: set at creation for a recorded take
 * (#659), and written in when a dropped file or the shorthand enters the
 * arrangement (#848). Pass it to `editor.updateClip()` / `removeClip()` to
 * address the clip.
 */
export type DropClipDescriptor = DropClipOrigin &
  (
    | (AudioClipFields & {
        /** A dropped file the clip loads (`src` is then ''): a File cannot be an attribute (#848). */
        file?: File;
      })
    | MidiClipFields
  );

/** A clip as `editor.tracks` lists it: `midiNotes != null` is a MIDI clip, anything else an audio clip. */
export type ClipDescriptor = DomClipDescriptor | DropClipDescriptor;

/**
 * Type predicate for the `'dom'` discriminator. Use to narrow a
 * `ClipDescriptor` to `DomClipDescriptor` (which has `clipId`) without
 * inline `c.kind === 'dom'` repetition.
 */
export function isDomClip<T extends { kind: 'dom' | 'drop' }>(
  desc: T
): desc is Extract<T, { kind: 'dom' }> {
  return desc.kind === 'dom';
}

/**
 * Options of `addTrack`, `addClip` and `loadFiles` (#848). `signal` cancels
 * the call: it rejects with the signal's `reason`, and what it added is
 * taken out for good (see each method), with no undo step left. A Redo list
 * an undoable call cleared stays cleared, as after any edit. A signal
 * already aborted rejects at once and adds nothing. A signal passed where the
 * options go (`addTrack(config, signal)`) rejects with a `TypeError` and adds
 * nothing (#1074).
 */
export interface EditorCallOptions {
  signal?: AbortSignal;
  /**
   * Whether the call is one undo step (#994). `addTrack` and `addClip`:
   * left out, no step (what the page's script adds is its content, like
   * markup); `true` for a user's own edit (an "Add track" button). An
   * `addClip` on a track still waiting to enter joins what the track enters
   * with: it has no step of its own either way.
   * `loadFiles`: left out, one step for all its files (a user's drop or
   * pick); `false` for content the page loads itself.
   */
  undoable?: boolean;
}

/** Options of `editor.updateTrack(trackId, partial, options)`. */
export interface UpdateTrackOptions {
  /**
   * The mixer fields of the calls that share this id are one undo step (a
   * slider drag, #843; make one with core's `createMixerGesture()`). A
   * rename in the same call stays its own step. Changes nothing for a
   * track still waiting for the adapter (a pending change is no undo step).
   */
  gesture?: string;
}

/**
 * Public input shape for `editor.addTrack(config)`. All fields optional —
 * defaults match the declarative `<daw-track>` defaults.
 */
export interface TrackConfig {
  name?: string;
  volume?: number;
  pan?: number;
  /**
   * The pan law (#684): `'mono'` or `'stereo'`. In `addTrack` it is the law
   * the track enters with (default: decided by its first decoded audio); in
   * `updateTrack` it sets the law of an entered track. `'auto'` there, or a
   * value that is not a law, changes nothing.
   */
  panLaw?: PanLaw;
  muted?: boolean;
  soloed?: boolean;
  /**
   * What the track holds. Default `'audio'`, or `'midi'` when `midi` is given.
   * Every clip must be of this kind: a config with a field of the other kind
   * is not added and is reported through `daw-clip-error`. Creation-only: ignored by `updateTrack`.
   */
  kind?: TrackKind;
  /**
   * What places its clips: in `'seconds'` they stay where they are when the
   * tempo changes, in `'beats'` they stay on their beats. `null`, or left out
   * in `addTrack`: beats for a MIDI track, and for an audio track beats in
   * `timeline-axis="beats"`, once imported, else seconds. A MIDI track takes no `'seconds'`:
   * that, and any other value, is ignored with a warning.
   */
  timebase?: Timebase | null;
  /** How an audio track is drawn. Ignored for a MIDI track (a piano roll). */
  renderMode?: TrackRenderMode;
  spectrogramConfig?: SpectrogramConfig | null;
  spectrogramColorMap?: ColorMapValue | null;
  clips?: ClipConfig[];
  /**
   * Convenience: adds a clip holding these notes after any `clips`, and makes
   * the track a MIDI track unless `kind` says otherwise; no element is created
   * (#848). Alone, equivalent to passing
   * `{ kind: 'midi', clips: [{ midiNotes, midiChannel, midiProgram }] }`.
   *
   * Creation-only — ignored by `updateTrack`. To modify notes after the
   * track is built, use `editor.updateClip(clipId, { midiNotes })`
   * (the clip's id is in `editor.tracks`).
   */
  midi?: {
    notes: readonly MidiNoteData[];
    channel?: number;
    program?: number;
  };
}

/** What the configs of both kinds of clip take. */
interface BaseClipConfig {
  start?: number;
  duration?: number;
  offset?: number;
  name?: string;
}

/**
 * An audio clip for `addTrack({ clips })` or `editor.addClip()`. The fields
 * left out default as `<daw-audio-clip>`'s attributes do.
 */
export interface AudioClipConfig extends BaseClipConfig {
  /** The audio to load. */
  src: string;
  peaksSrc?: string;
  gain?: number;
  fadeIn?: number;
  fadeOut?: number;
  /**
   * The fade-in's curve type, one of core's `FADE_TYPES`; `null` takes the
   * type off, any type is stored as asked. It needs a fade-in: a type other
   * than core's `DEFAULT_FADE_TYPE` (what a clip with no fade-in reads) given
   * where the fade-in has no length (with none in the same config) is
   * refused with a warning.
   */
  fadeInType?: FadeType | null;
  /** The fade-out's curve type, as `fadeInType`. */
  fadeOutType?: FadeType | null;
  midiNotes?: never;
  midiChannel?: never;
  midiProgram?: never;
  midiTrack?: never;
}

/**
 * A MIDI clip for `addTrack({ kind: 'midi', clips })` or `editor.addClip()`
 * on a MIDI track. The fields left out default as `<daw-midi-clip>`'s
 * attributes do. Its loudness is the track's volume and its notes'
 * velocities: it has no gain and no fades.
 */
export interface MidiClipConfig extends BaseClipConfig {
  /**
   * Its notes. Left out: those of `src`, or a clip with no notes yet
   * (`updateClip` gives it some). They count before `src`.
   */
  midiNotes?: readonly MidiNoteData[];
  /** A MIDI file to load the notes from, with `@dawcore/midi`. */
  src?: string;
  /**
   * Which track of `src`, from 0, in the order `loadMidi()` adds them: the
   * tracks that have notes. Left out: the first, with a warning that lists them
   * when the file has several.
   */
  midiTrack?: number;
  /** Left out: the channel of the track of `src`. */
  midiChannel?: number;
  /** Left out: the program of the track of `src`. */
  midiProgram?: number;
  peaksSrc?: never;
  gain?: never;
  fadeIn?: never;
  fadeOut?: never;
  fadeInType?: never;
  fadeOutType?: never;
}

/**
 * A clip for `TrackConfig.clips`, `editor.addClip()` or (in part)
 * `editor.updateClip()`. The track decides which of the two it is; one with a
 * field of the other kind is refused.
 */
export type ClipConfig = AudioClipConfig | MidiClipConfig;
