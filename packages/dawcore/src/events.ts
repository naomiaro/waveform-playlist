import type { DawTrackElement } from './elements/daw-track';
import type { DawAudioClipElement } from './elements/daw-audio-clip';
import type { DawMidiClipElement } from './elements/daw-midi-clip';
import type { DawMidiFileElement } from './elements/daw-midi-file';
import type { MidiLoadResult } from '@dawcore/midi';
import type { TimeDisplayFormat } from './utils/time-display-format';
import type { AnnotationData, ClipId, TrackId } from '@waveform-playlist/core';

// ---------------------------------------------------------------------------
// Event detail types
// ---------------------------------------------------------------------------

export interface DawSelectionDetail {
  start: number;
  end: number;
}

export interface DawSeekDetail {
  time: number;
}

export interface DawTimeUpdateDetail {
  /** Current playback time in seconds (latency-compensated while playing). */
  time: number;
}

export interface DawTimeFormatChangeDetail {
  format: TimeDisplayFormat;
}

export interface DawTrackSelectDetail {
  trackId: TrackId;
}

/** `daw-clip-select`: a clip was selected, by the user or through `selectedClipId`. */
export interface DawClipSelectDetail {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
}

export interface DawTrackConnectedDetail {
  trackId: TrackId;
  element: DawTrackElement;
}

export interface DawTrackIdDetail {
  trackId: TrackId;
}

export interface DawTrackUpdateDetail {
  trackId: TrackId;
  /**
   * The `<daw-track>` properties this update changed, by property name
   * (`'volume'`, `'pan'`, `'panLaw'`, `'muted'`, `'soloed'`, `'src'`,
   * `'name'`, `'kind'`, `'renderMode'`, `'spectrogramConfig'`,
   * `'spectrogramColorMap'`). A
   * notification: the mix and the name are changed by the element's setters,
   * which ask the editor directly, and the editor writes them to the
   * arrangement (#848). The editor takes only `renderMode`,
   * `spectrogramConfig`, `spectrogramColorMap` and `src` from this event, each only when it is in
   * this list.
   */
  changed: readonly string[];
}

/**
 * `daw-track-error`: every clip of the track failed to load or was refused
 * for its kind. The track stays in the editor; `retryTrack` loads it again.
 */
export interface DawTrackErrorDetail {
  trackId: TrackId;
  error: unknown;
}

/** Internal: a `<daw-midi-file>` is in the page. */
export interface DawMidiFileConnectedDetail {
  element: DawMidiFileElement;
}

/** `daw-midi-file-error`: a `<daw-midi-file>` could not be loaded. Nothing of it is in the song; its `retry()` loads it again. */
export interface DawMidiFileErrorDetail {
  error: unknown;
}

export interface DawFilesLoadErrorDetail {
  file: File;
  error: unknown;
}

export interface DawErrorDetail {
  operation: string;
  error: unknown;
}

export interface DawRecordingStartDetail {
  trackId: TrackId;
  stream: MediaStream;
}

export interface DawRecordingCompleteDetail {
  trackId: TrackId;
  audioBuffer: AudioBuffer;
  /** Where the take starts on the timeline, in seconds. */
  start: number;
  /** How much of `audioBuffer` is the take, in seconds. */
  duration: number;
  /** Where in `audioBuffer` the take starts (the latency skipped), in seconds. */
  offset: number;
}

/** Follows `daw-recording-complete` once the take's clip is in the engine.
 *  The tempo can change from here on.
 *  NOT guaranteed after every complete — it is skipped when the consumer
 *  cancelled `daw-recording-complete`, when the arrangement refused the
 *  take or an Undo took its track meanwhile (`daw-recording-error` fires
 *  instead), and on a disconnected editor (also not once it is back). A
 *  take whose peaks fail is kept without a waveform, as any clip, and
 *  announced here when the editor is in the page.
 *  Don't await it without a fallback. */
export interface DawRecordingClipAddDetail {
  trackId: TrackId;
  /** Engine clip id — pass to `editor.updateClip()` / `removeClip()`. */
  clipId: ClipId;
}

/**
 * A take that did not start, or was not saved. The audio (`audioBuffer`,
 * `start`, `duration`, `offset`, all four or none) is there when the take was
 * recorded and is on no track: an Undo, a Redo or an abort took its track away
 * and it was not back at the end, or the arrangement refused it.
 */
export interface DawRecordingErrorDetail
  extends Partial<Omit<DawRecordingCompleteDetail, 'trackId'>> {
  /** The track of the take. `null`: the start was refused because no track is
   *  selected (and `startRecording()` named none). */
  trackId: TrackId | null;
  error: unknown;
}

export interface DawClipConnectedDetail {
  clipId: ClipId;
  element: DawAudioClipElement | DawMidiClipElement;
}

export interface DawClipIdDetail {
  trackId: TrackId;
  clipId: ClipId;
}

export interface DawClipUpdateDetail {
  trackId: TrackId;
  clipId: ClipId;
}

export interface DawClipErrorDetail {
  trackId: TrackId;
  clipId: ClipId;
  error: unknown;
}

export interface DawClipMoveDetail {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  /** The move that was applied, in seconds. */
  readonly delta: number;
}

export interface DawClipTrimDetail {
  readonly trackId: TrackId;
  readonly clipId: ClipId;
  readonly boundary: 'left' | 'right';
  /** Constrained cumulative delta applied by the engine, in seconds. Already
   *  clamped by collision and boundary constraints during drag. */
  readonly delta: number;
}

export interface DawClipSplitDetail {
  readonly trackId: TrackId;
  readonly originalClipId: ClipId;
  readonly leftClipId: ClipId;
  readonly rightClipId: ClipId;
}

export interface DawSpectrogramReadyDetail {
  trackId: TrackId;
  generation: number;
}

export interface DawSpectrogramErrorDetail {
  trackId: TrackId;
  generation: number;
  error: Error;
}

export interface DawEffectAddDetail {
  effectId: string;
  kind: string;
  type: string;
  params: Record<string, number>;
  index: number;
  /** Plugin source URL (kind 'wam', url-loaded). */
  url?: string;
  /** Faust DSP source (kind 'wam', compiled in-browser via @dawcore/faust). */
  source?: { faust: string };
}

export interface DawEffectRemoveDetail {
  effectId: string;
}

export interface DawEffectChangeDetail {
  effectId: string;
  params: Record<string, number>;
}

export interface DawEffectBypassDetail {
  effectId: string;
  bypassed: boolean;
}

export interface DawEffectReorderDetail {
  effectId: string;
  fromIndex: number;
  toIndex: number;
}

export interface DawEffectErrorDetail {
  effectId: string;
  /** Plugin source URL (absent for Faust entries, which have no URL). */
  url?: string;
  /** Faust DSP source of the failed entry, when applicable. */
  source?: { faust: string };
  /** Native effect type of the failed entry (restore of an unregistered
   *  custom type), when applicable. */
  type?: string;
  message: string;
}

export interface DawAnnotationConnectedDetail {
  annotationId: string;
  element: HTMLElement;
}

export interface DawAnnotationUpdateDetail {
  annotationId: string;
}

export interface DawAnnotationSelectDetail {
  annotation: AnnotationData | null;
}

export interface DawAnnotationTrackConnectedDetail {
  element: HTMLElement;
}

// ---------------------------------------------------------------------------
// Event map — augments HTMLElementEventMap for typed addEventListener
// ---------------------------------------------------------------------------

export interface DawEventMap {
  'daw-selection': CustomEvent<DawSelectionDetail>;
  'daw-seek': CustomEvent<DawSeekDetail>;
  'daw-timeupdate': CustomEvent<DawTimeUpdateDetail>;
  'daw-time-format-change': CustomEvent<DawTimeFormatChangeDetail>;
  'daw-track-select': CustomEvent<DawTrackSelectDetail>;
  'daw-track-connected': CustomEvent<DawTrackConnectedDetail>;
  'daw-track-update': CustomEvent<DawTrackUpdateDetail>;
  'daw-track-ready': CustomEvent<DawTrackIdDetail>;
  'daw-track-removed': CustomEvent<DawTrackIdDetail>;
  'daw-track-error': CustomEvent<DawTrackErrorDetail>;
  'daw-midi-file-connected': CustomEvent<DawMidiFileConnectedDetail>;
  'daw-midi-file-ready': CustomEvent<MidiLoadResult>;
  'daw-midi-file-error': CustomEvent<DawMidiFileErrorDetail>;
  'daw-files-load-error': CustomEvent<DawFilesLoadErrorDetail>;
  'daw-ready': CustomEvent<void>;
  'daw-arrangement-change': CustomEvent<void>;
  'daw-ended': CustomEvent<void>;
  /**
   * A play was asked for and waits for the audio context. `daw-play` follows
   * when it sounds; `daw-stop` when it is stopped or refused, or paused from
   * rest; `daw-pause` when it is paused and took the place of a running or
   * paused play.
   */
  'daw-starting': CustomEvent<void>;
  'daw-play': CustomEvent<void>;
  'daw-pause': CustomEvent<void>;
  'daw-stop': CustomEvent<void>;
  'daw-error': CustomEvent<DawErrorDetail>;
  'daw-recording-start': CustomEvent<DawRecordingStartDetail>;
  'daw-recording-complete': CustomEvent<DawRecordingCompleteDetail>;
  'daw-recording-clip-add': CustomEvent<DawRecordingClipAddDetail>;
  'daw-recording-error': CustomEvent<DawRecordingErrorDetail>;
  'daw-clip-connected': CustomEvent<DawClipConnectedDetail>;
  'daw-clip-update': CustomEvent<DawClipUpdateDetail>;
  'daw-clip-ready': CustomEvent<DawClipIdDetail>;
  'daw-clip-error': CustomEvent<DawClipErrorDetail>;
  'daw-clip-select': CustomEvent<DawClipSelectDetail>;
  'daw-clip-move': CustomEvent<DawClipMoveDetail>;
  'daw-clip-trim': CustomEvent<DawClipTrimDetail>;
  'daw-clip-split': CustomEvent<DawClipSplitDetail>;
  'daw-spectrogram-ready': CustomEvent<DawSpectrogramReadyDetail>;
  'daw-spectrogram-error': CustomEvent<DawSpectrogramErrorDetail>;
  'daw-effect-add': CustomEvent<DawEffectAddDetail>;
  'daw-effect-remove': CustomEvent<DawEffectRemoveDetail>;
  'daw-effect-change': CustomEvent<DawEffectChangeDetail>;
  'daw-effect-bypass': CustomEvent<DawEffectBypassDetail>;
  'daw-effect-reorder': CustomEvent<DawEffectReorderDetail>;
  'daw-effect-error': CustomEvent<DawEffectErrorDetail>;
  'daw-annotation-connected': CustomEvent<DawAnnotationConnectedDetail>;
  'daw-annotation-update': CustomEvent<DawAnnotationUpdateDetail>;
  'daw-annotation-select': CustomEvent<DawAnnotationSelectDetail>;
  'daw-annotation-track-connected': CustomEvent<DawAnnotationTrackConnectedDetail>;
  // Not listed, internal: 'daw-annotation-track-drawn-change', a plain Event
  // (not bubbling) a <daw-annotation-track> dispatches on itself when its
  // `editable` or `name` changes, for the <daw-annotation-list> views of that
  // track; and 'daw-annotation-track-drag-end', one the editor dispatches on it
  // when an edge drag has ended, for the playing mark of those views.
}

// Helper type for creating typed custom events
export type DawEvent<K extends keyof DawEventMap> = DawEventMap[K];

// ---------------------------------------------------------------------------
// API result types
// ---------------------------------------------------------------------------

export interface LoadFilesResult {
  loaded: TrackId[];
  failed: Array<{ file: File; error: unknown }>;
}
