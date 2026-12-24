import type {
  FadeType,
  MidiNoteData,
  PanLaw,
  RenderMode,
  SpectrogramConfig,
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
  /** How an audio track is drawn. A MIDI track is drawn as a piano roll from
   *  its `kind`; its `renderMode` is always `'waveform'` and means nothing. */
  renderMode: TrackRenderMode;
  spectrogramConfig?: SpectrogramConfig | null;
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
};

/**
 * The fade types of a clip as declared, before it enters (internal, not
 * exported from the package): `null` is "no fade type given" (#489).
 * `editor.tracks` lists `DEFAULT_FADE_TYPE` for it.
 */
interface DeclaredFadeTypes {
  fadeInType: FadeType | null;
  fadeOutType: FadeType | null;
}
type FadeTypeField = keyof DeclaredFadeTypes;
/** A `DomClipDescriptor` as declared (internal). */
export type DeclaredDomClipDescriptor = Omit<DomClipDescriptor, FadeTypeField> & DeclaredFadeTypes;
/** A `DropClipDescriptor` as declared (internal). */
export type DeclaredDropClipDescriptor = Omit<DropClipDescriptor, FadeTypeField> &
  DeclaredFadeTypes;
/** A clip as declared, before it enters (internal). */
export type DeclaredClipDescriptor = DeclaredDomClipDescriptor | DeclaredDropClipDescriptor;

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
  /** The `<daw-track src>` shorthand as declared ('' when none). */
  src: string;
  /** A clip's `peaks-src`, by clip id. */
  peaksSrc: ReadonlyMap<string, string>;
}

/** A `TrackDescriptor` plus its `trackId` — the shape returned by `editor.tracks`
 *  so consumers can map a track's name to the `trackId` the per-track APIs
 *  (`addTrackEffect`, `removeTrack`, `updateTrack`, …) are keyed by. */
export type TrackWithId = TrackDescriptor & { trackId: TrackId };

/**
 * Common fields shared by all clip descriptors regardless of source.
 */
interface BaseClipDescriptor {
  src: string;
  peaksSrc: string;
  start: number;
  duration: number;
  offset: number;
  gain: number;
  name: string;
  fadeIn: number;
  fadeOut: number;
  /** The fade-in's curve type; core's `DEFAULT_FADE_TYPE` (logarithmic) when it has none or there is no fade-in. */
  fadeInType: FadeType;
  /** The fade-out's curve type, as `fadeInType`. */
  fadeOutType: FadeType;
  midiNotes: readonly MidiNoteData[] | null;
  midiChannel: number | null;
  midiProgram: number | null;
}

/**
 * A clip descriptor sourced from a `<daw-clip>` DOM element. `clipId` is
 * always set — `<daw-clip>.clipId` is an id generated (core's `createClipId`) at
 * construction. The arrangement clip's id is this id (`buildArrangementTrack`,
 * `_loadAndAppendClip`), so the DOM and the arrangement name the same clip.
 */
export interface DomClipDescriptor extends BaseClipDescriptor {
  kind: 'dom';
  clipId: ClipId;
}

/**
 * A clip descriptor synthesized from a non-DOM source — file drops, the
 * `<daw-track src>` shorthand fallback, or recording-clip insertion. There
 * is no DOM element to align with.
 *
 * `clipId` is the arrangement clip's id: set at creation for a recorded take
 * (#659), and written in when a dropped file or the shorthand enters the
 * arrangement (#848). Pass it to `editor.updateClip()` / `removeClip()` to
 * address the clip.
 */
export interface DropClipDescriptor extends BaseClipDescriptor {
  kind: 'drop';
  clipId?: ClipId;
  /** A dropped file the clip loads (`src` is then ''): a File cannot be an attribute (#848). */
  file?: File;
}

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
   * Every clip must be of this kind: a clip of the other kind is not added and
   * is reported through `daw-clip-error`. Creation-only: ignored by `updateTrack`.
   */
  kind?: TrackKind;
  /** How an audio track is drawn. Ignored for a MIDI track (a piano roll). */
  renderMode?: TrackRenderMode;
  spectrogramConfig?: SpectrogramConfig | null;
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

/**
 * Public input shape for clips passed via `TrackConfig.clips` or
 * `editor.addClip(trackId, config)`. `src` is optional to support MIDI clips
 * with no audio source. Other fields default to the matching `<daw-clip>`
 * attribute defaults.
 */
export interface ClipConfig {
  src?: string;
  peaksSrc?: string;
  start?: number;
  duration?: number;
  offset?: number;
  gain?: number;
  name?: string;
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
  midiNotes?: readonly MidiNoteData[];
  midiChannel?: number;
  midiProgram?: number;
}
