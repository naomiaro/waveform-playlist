/**
 * The context objects, their value types and their hooks (#688).
 *
 * Both providers render the SAME context objects for the part they share, so
 * a control written against `useIsPlaying()` or `usePlaybackControls()` works
 * under either. What only one provider has is on its own context, and the
 * other provider blocks it (see `BLOCKED`), so that a hook never reaches
 * through one provider to an outer one of the other kind.
 *
 * This file imports no provider and no engine: a MediaElement-only bundle
 * must not pull in the WebAudio provider through it.
 */
import { createContext, use, useCallback, useSyncExternalStore } from 'react';
import type {
  AnnounceOptions,
  Announcer,
  ClipTrack,
  AnnotationData,
  AnnotationShortcutMap,
  AnnotationStore,
  DecidedPanLaw,
  SongTempo,
  TimelineAxis,
  TrackId,
  ClipId,
} from '@waveform-playlist/core';
import type {
  Arrangement,
  MixerChangeOptions,
  EditorEngine,
  PlayoutAdapter,
} from '@waveform-playlist/engine';
import type {
  MediaElementTrackContextValue,
  PlaybackRateContextValue,
} from './mediaElementContexts';
import type { ShownPhase } from '@waveform-playlist/core';
import type { TimeFormat } from '../ui/index';
import type { AnnotationPreviewHandle } from '../hooks/useAnnotationDragHandlers';
import type { FrameData } from '../providerInternals/useFrameCallbacks';
import type { TrackDragPreview } from '../utils/trackOrderPreview';
import type { TrimPreviewHandle, TrimPreviewPeaksValue } from '../providerInternals/useTrimPreview';
import type { DerivePeaksOptions } from '../utils/derivePeaks';
import type { DragGuard } from '../providerInternals/dragGuard';
import type { Hold } from '../providerInternals/hold';
import type { ClipEditingHandle } from '../providerInternals/useClipEditing';
import type { TrackUse } from '../hooks/useSelectedTrack';
import type { TrackClipPeaks, TrackState } from '../WebAudioProvider';

export type { FrameData };

const WEB_AUDIO = 'WebAudioProvider';
export const MEDIA_ELEMENT = 'MediaElementProvider';

/** The id of the one track of a MediaElement player (its row and its clip carry it). */
export const MEDIA_ELEMENT_TRACK_ID = 'media-element-track-0';

/**
 * What a provider puts in a context it does not serve. The hook then throws
 * and names the provider that is needed, instead of reading an outer provider
 * of the other kind.
 */
export const BLOCKED = Symbol('waveform-playlist.blocked-context');
type Blocked = typeof BLOCKED;
type Slot<T> = T | Blocked | null;

// ---------------------------------------------------------------------------
// Shared: rendered by both providers
// ---------------------------------------------------------------------------

/**
 * Whether playback is running, and whether a play would start. Its own
 * context (#768): it changes on play, pause and stop, and once more at the
 * first ready; a component that needs a ref or a frame callback
 * (`usePlaybackRefs`) must not re-render with it.
 */
export interface IsPlayingContextValue {
  /**
   * There is sound, or there was when a play that waits took its place. False
   * while a play from rest or from a pause waits (`isStarting`).
   */
  isPlaying: boolean;
  /**
   * A play was asked for and waits: for the audio context, which starts with
   * the first one, for a new engine or for the media player (#1341). `pause()`
   * and `stop()` cancel it.
   */
  isStarting: boolean;
  /**
   * A press of Play would play (#1203). Under `WebAudioProvider`, false until
   * the first ready (an engine attached and no source pending, the first
   * time), when a play does nothing, and true from then on, also while a
   * later engine is being built (a play then waits for it). Under
   * `MediaElementProvider` always true: an early play waits for the player.
   * `<PlayPauseButton />` is unavailable (`aria-disabled`) while it is false.
   */
  canPlay: boolean;
}

/**
 * INTERNAL (#726; not exported from the package): where playback is, which
 * `isPlaying` alone does not tell (paused and stopped are both "not
 * playing"). `<StopButton />` reads it: Stop is available while paused.
 */
export interface PlaybackPhaseContextValue {
  phase: ShownPhase;
  /** A take is starting or recording (#1294); always false under `MediaElementProvider`. */
  isTakeRunning: boolean;
}

/**
 * Refs and functions that keep their identity for the life of the provider
 * (#768). Reading this never causes a re-render: read a ref's `.current` in an
 * event handler, an effect or a frame callback, not during render.
 */
export interface PlaybackRefsContextValue {
  /**
   * The playback position, in seconds: the one to give to `play()` and `seekTo()`.
   * Advances during playback. The Tone.js adapter schedules ahead, so there it is about
   * 0.1 s plus the output latency in front of the sound: show `visualTimeRef`.
   */
  currentTimeRef: React.RefObject<number>;
  /**
   * The position to show: a playhead, a time readout. Under the WebAudio provider it is the audible
   * position (the raw time less output latency and lookahead while playing);
   * under the MediaElement provider it is `currentTimeRef` itself, because a
   * media element reports the audible position.
   */
  visualTimeRef: React.RefObject<number>;
  /** Register a per-frame callback driven by the provider's one animation loop. */
  registerFrameCallback: (id: string, cb: (data: FrameData) => void) => void;
  /** Unregister a per-frame callback. */
  unregisterFrameCallback: (id: string) => void;
}

/**
 * The selected time range, in seconds. Its own context because it changes on
 * every pointer move of a selection drag (#733). `selectionStart ===
 * selectionEnd` means nothing is selected.
 */
export interface SelectionContextValue {
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Where the cursor rests, in seconds: the position playback starts from. It
 * changes on a play (to where it starts), a seek, a pause, a stop (including a play with an end reaching it) and
 * a selection whose start moves; it does NOT advance during playback (for that
 * read `visualTimeRef` to show it, `currentTimeRef` to act on it, or register a
 * frame callback). Apart from the other values so that a component reading
 * `isPlaying` or a ref is not re-rendered by every seek, nor by every pointer
 * move of a leftward selection drag (#740).
 */
export interface CurrentTimeContextValue {
  currentTime: number;
}

/**
 * The selected annotation and the playing one: two values, each with one
 * writer. Their own context because the playing one changes at every
 * annotation boundary during playback (#740).
 */
export interface ActiveAnnotationContextValue {
  /**
   * The selection: the annotation the user chose (a click, a selection key)
   * or the app set (`setActiveAnnotationId`). Playback never changes it, and
   * neither does Stop. It names an annotation the store holds: `null` once
   * that annotation leaves the store, and the new id after the store's
   * `rename` (#1083). The same meaning as `activeAnnotationId` of
   * `<daw-annotation-track>`.
   */
  activeAnnotationId: string | null;
  /**
   * The annotation the playhead is in while playing (`start <= time < end`),
   * `null` in a gap. On pause it follows the cursor, `null` once playback
   * stops. Read-only: the provider is its only writer.
   */
  playingAnnotationId: string | null;
}

/**
 * The annotations. Changes on an annotation edit; an edge drag changes it
 * once, on release (its moves go through the preview source).
 */
export interface AnnotationsContextValue {
  /** The annotation store's list: never write to it (frozen in development). */
  annotations: readonly AnnotationData[];
}

/**
 * The three annotation options, under both providers (#686): whether
 * annotations can be edited, whether an edge takes the edge it touches along,
 * and whether playback runs on past the end of an annotation. They follow the
 * provider's `annotationList` prop (when a field's value changes, the option
 * takes it) and are set with `setAnnotationsEditable`, `setLinkEndpoints` and
 * `setContinuousPlay` of `usePlaybackControls()`.
 */
export interface AnnotationOptionsContextValue {
  editable: boolean;
  linkEndpoints: boolean;
  continuousPlay: boolean;
  /** The `annotationList.shortcuts` remap of the lane's and the list's keys; `null` for the defaults. */
  shortcuts: AnnotationShortcutMap | null;
}

/**
 * The actions both providers have (#688). The value changes only when the
 * provider's `annotationStore` prop does, so reading it does not re-render on
 * playback, edits or option changes.
 */
export interface PlaybackControlsContextValue {
  /**
   * Starts playback at `startTime` (default: the cursor). With `playDuration`
   * it stops by itself after that many seconds of audio, and the cursor
   * returns to where the play began (the selection's start for the
   * selection), under both providers. Without it, playback
   * under WebAudioProvider runs until it is stopped or paused, past the end of
   * the audio too (the timeline has no end); under MediaElementProvider it
   * stops at the end of the audio. A start that is not a finite number, or a
   * `playDuration` that leaves the end NaN, plays nothing.
   * While a take runs (`useIntegratedRecording`) this is how an overdub's
   * playback starts: from the cursor or not at all, and a second one does
   * nothing.
   * The promise resolves when no play waits any more: it has started, was
   * cancelled or was refused, or the provider is unmounted or hidden. A play
   * that takes its place is waited for too. It never rejects: see
   * `onPlayRefused`.
   */
  play: (startTime?: number, playDuration?: number) => Promise<void>;
  /**
   * Pauses playback. A take cannot be paused: while one runs this ends and
   * saves it and stops playback, as `stop()` does.
   */
  pause: () => void;
  /**
   * Ends playback and returns the cursor to where playback started; after a
   * cursor move while paused (`seekTo`, a click), it leaves the cursor where
   * it was moved. A running take ends and is saved, one that is still starting
   * is cancelled, and the cursor returns to where the take began.
   */
  stop: () => void;
  /** Moves the cursor. Under WebAudioProvider the timeline has no end: any finite time
   *  from 0 on is kept, past the end of the audio included, and a time that is not a
   *  finite number (NaN, an infinity) changes nothing. Under MediaElementProvider it is
   *  held between 0 and the length of the audio (`Infinity` is its end), and NaN and
   *  `-Infinity` change nothing. During playback, playback goes on from there. While a take runs it does
   *  nothing. */
  seekTo: (time: number) => void;
  /** Sets the selected range and moves the cursor to its start. The two times may come in
   *  either order (the smaller is the start), and each is held at 0 or later; under
   *  MediaElementProvider also at the length of the audio. A call is ignored with a
   *  warning unless both times are finite numbers. During playback it is
   *  what plays from then on: a range is played start to end (open-ended under WebAudioProvider with
   *  looping on), a collapsed one carries on from there. While a take runs it does
   *  nothing. */
  setSelection: (start: number, end: number) => void;

  setTimeFormat: (format: TimeFormat) => void;

  setAutomaticScroll: (enabled: boolean) => void;
  /**
   * The scrolling element of every view under the provider, in the order they
   * registered (a view hidden in an `<Activity>` and shown again, or removed
   * and mounted again, goes last). One view: `getScrollContainers()[0]`. A
   * frozen array, the same one until a view joins or leaves. Stable identity.
   */
  getScrollContainers: () => readonly HTMLElement[];
  /**
   * Adds a view's scrolling element and returns the function that removes it;
   * `null` returns `undefined`. It is a React 19 ref callback, so a view built
   * from parts passes it, or a callback that returns its result, as the scroll
   * element's ref (`WaveformFrame` of `@dawcore/react/ui` takes one as
   * `scrollContainerRef`). Every registered view follows playback and keeps
   * its zoom anchor on its own. A removal takes the element out of the list at
   * once and is settled a microtask later: an element registered again before
   * then (an inline callback's next render, StrictMode) keeps its place. Each
   * registration's removal acts once, and only while it is the element's
   * latest registration. The library's views register themselves. Stable
   * identity.
   */
  registerScrollContainer: (element: HTMLElement | null) => (() => void) | undefined;
  /**
   * The number the provider gave an element when it first registered (1, 2,
   * …; never reused, kept for the element's life), or `undefined` for `null`
   * and an element never registered here. A spectrogram canvas carries its
   * view's number (`SpectrogramChannel`'s `getViewNumber`). Stable identity.
   */
  getViewNumber: (element: HTMLElement | null) => number | undefined;

  setContinuousPlay: (enabled: boolean) => void;
  setAnnotationsEditable: (enabled: boolean) => void;
  setLinkEndpoints: (enabled: boolean) => void;
  /**
   * Where an annotation edge drag shows its moves while it is in progress.
   * Pass it to `useAnnotationDragHandlers({ preview })`; read it in a custom
   * annotation renderer with `useAnnotationsWithPreview`. Stable identity.
   */
  annotationPreview: AnnotationPreviewHandle;
  /**
   * The provider's `annotationStore` prop, or `undefined` without one: the
   * owner of the annotations. Change them with its `set`, `update` and `rename`. Its
   * identity changes only when the prop does.
   */
  annotationStore: AnnotationStore | undefined;
  /**
   * Select an annotation, or `null` for none. Judged when the provider
   * renders: a call in the same batch as the `set` (or the new
   * `annotationStore`) that adds the id works, and an id the store does not
   * hold then is ignored, as if the call had not been made (a warning in
   * development), as `<daw-annotation-track>` does.
   */
  setActiveAnnotationId: (id: string | null) => void;
  /**
   * What a click on an annotation does (its box, or its row in the list): the
   * annotation becomes the selected one and is played from its start. Call it
   * from a box or a row of your own. With continuous play off, playback ends
   * where the annotation ends, also when the play is paused and resumed with
   * `play()`: this is the only play an annotation's end cuts. The end is the
   * one the annotation has then: moved during the play, playback ends at the
   * new end (an edge drag counts at its release), at once when that is at the
   * playhead or behind it. An annotation removed during its play leaves the
   * play its last end. Continuous play switched on lets the play run on. A
   * Stop, a seek or a cursor move ends the play of the annotation, and what
   * plays after it is not cut. The same under both providers. A start that
   * fails is logged as a warning.
   */
  playAnnotation: (annotation: AnnotationData) => void;
}

/**
 * What the provider was configured with that a view also reads (#768, #689).
 * Changes on a prop change (and once when the real sample rate is known; until
 * then the assumed one follows the audio in the tracks),
 * never during an interaction.
 *
 * The options that only affect how a view draws (row height, bar style,
 * playhead width) are not here: they are
 * `<WaveformViewOptions>`, and what is drawn reads them from `@dawcore/react/ui`'s
 * `useWaveformViewInfo()` inside a root.
 */
export interface AudioSettingsContextValue {
  sampleRate: number;
  /**
   * Whether tracks are drawn and analysed as one channel. On the provider
   * because the provider computes the peaks with it. Always false under the
   * MediaElement provider.
   */
  mono: boolean;
}

/**
 * The two settings a user toggles (#768). Apart from the audio settings value because
 * every clip overlay and the visualization shell read that one: a toggle here
 * renders only the components that show the setting.
 */
export interface DisplaySettingsContextValue {
  timeFormat: TimeFormat;
  isAutomaticScroll: boolean;
}

/**
 * The zoom level (#768). Changes on a zoom. Under the MediaElement provider
 * the level is its `samplesPerPixel` prop (followed, no finer than the
 * waveform data); `canZoomIn` and `canZoomOut` are always false.
 */
export interface ZoomContextValue {
  samplesPerPixel: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
}

// ---------------------------------------------------------------------------
// WebAudioProvider only
// ---------------------------------------------------------------------------

/**
 * The actions only the multitrack editor has (#688). The value changes only
 * when the values of the provider's `zoomLevels` prop do (`zoomIn` and
 * `zoomOut` step through them; leaving the prop out and passing the default
 * list count as different values).
 */
export interface EditorControlsContextValue {
  // Track mixer, by track id (#687; by index until then). An id no track has
  // is ignored. They change the arrangement's mix, also while no engine is
  // attached (#812). Each call is an undo step of the arrangement (#843);
  // `options` (the engine's `MixerChangeOptions`) makes calls with one
  // `gesture` id one step, or a value with `undoable: false` no step. Inside
  // a track's control panel, `useTrack()` has the same actions already bound
  // to that track.
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  /** Finite, from -1 to 1. A non-number or a non-finite value throws a TypeError, one outside the range a RangeError, before anything changes. */
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  /**
   * Set a track's pan law (#684): `'mono'` (equal power, −3 dB per side at
   * centre) or `'stereo'` (unity at centre, panning folds one channel into
   * the other). A track takes its law from the first decoded audio it holds
   * and keeps it, whatever clips follow; this changes it. Any other value,
   * `'auto'` included, throws a `TypeError`. A MIDI track has no law to set.
   */
  setTrackPanLaw: (trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions) => void;

  /** Move a track to a new index in the vertical track order. Purely
   *  organizational — playback is not interrupted. An undo step of the
   *  arrangement (#812). `toIndex` is an integer: one outside the order is
   *  the first or the last place, anything else throws a `TypeError`. */
  reorderTrack: (trackId: TrackId, toIndex: number) => void;

  /** INTERNAL wiring: the reorder handle publishes the live track-reorder drag
   *  preview, and ClipInteractionProvider clears it with the drop. Custom drag
   *  integrations may call it, but most consumers only ever READ trackDragPreview
   *  from useTrackReorderPreview(). */
  setTrackDragPreview: React.Dispatch<React.SetStateAction<TrackDragPreview | null>>;

  setSelectedTrackId: (trackId: TrackId | null) => void;

  /**
   * Select a clip, and its track with it; `null` selects none and leaves the
   * track (#1113). A clip still loading can be selected; an id that no track
   * holds is ignored, with a development warning.
   */
  setSelectedClipId: (clipId: ClipId | null) => void;

  // Zoom
  zoomIn: () => void;
  zoomOut: () => void;

  // Master volume
  /** Finite and 0 or more (above 1 boosts). A non-number or a non-finite value throws a TypeError, a negative one a RangeError, before anything changes. */
  setMasterVolume: (volume: number) => void;

  // Loop controls
  setLoopEnabled: (enabled: boolean) => void;
  setLoopRegion: (start: number, end: number) => void;
  setLoopRegionFromSelection: () => void;
  clearLoopRegion: () => void;

  // Undo/redo: the arrangement's history, engine or not (#812). Both do nothing
  // while a clip move, a clip trim or a track-reorder drag is in progress (#848).
  undo: () => void;
  redo: () => void;
}

/**
 * Refs and functions of the multitrack engine (#688). Like
 * `usePlaybackRefs()`, the value never changes.
 */
export interface EngineRefsContextValue {
  // Refs for direct time calculation in animated components (avoids timing drift)
  playbackStartTimeRef: React.RefObject<number>; // context.currentTime when playback started
  audioStartPositionRef: React.RefObject<number>; // Audio position when playback started
  /** Returns raw playback time from engine (auto-wraps at loop boundaries). */
  getPlaybackTime: () => number;
  /** Current time of the adapter's AudioContext, in seconds. */
  getAudioContextTime: () => number;
  /**
   * Returns the current adapter scheduler lookahead (Tone ~0.1s, native 0).
   * Use this for any audible-latency calculation that must match the playhead.
   */
  getLookAhead: () => number;
  /**
   * Returns the engine's output latency in seconds: the value you gave the
   * adapter, else what the browser reports (0 until shortly after the context
   * has started). Read it here: `adapter.audioContext.outputLatency` is
   * `undefined` with Tone.js. While playing, `visualTimeRef` has it taken off.
   */
  getOutputLatency: () => number;
  /**
   * The engine. `current` is null until the first build and during a rebuild.
   * The provider owns the selection, the loop, the zoom, the selected track
   * and the master volume and gives them to the engine: change them with the
   * setters of `usePlaybackControls()` and `useEditorControls()`. A call on
   * the engine for one of them is not followed by the view. Its own `play()`,
   * `pause()` and `stop()` are: the provider then plays, is paused or stopped.
   */
  playoutRef: React.RefObject<EditorEngine | null>;
}

/** Loop region in seconds (separate from selection). It stays on its beats:
 *  a tempo change on the engine moves loopStart and loopEnd, as it moves clips placed by beats. */
export interface LoopContextValue {
  isLoopEnabled: boolean;
  loopStart: number;
  loopEnd: number;
}

/** The track selected for editing operations (#768). */
export interface SelectedTrackIdContextValue {
  selectedTrackId: TrackId | null;
}

/** The selected clip, a clip of the selected track (#1113). */
export interface SelectedClipIdContextValue {
  selectedClipId: ClipId | null;
}

/** Whether undo and redo are available (#768). Changes after an edit. */
export interface UndoRedoContextValue {
  canUndo: boolean;
  canRedo: boolean;
}

/**
 * What is on the timeline (#768). Changes on every clip operation (a trim
 * once, on release: its moves are a preview only the dragged clip follows,
 * #812) and on a zoom (the peaks are computed per zoom level), so call
 * `useTimeline()` only in a component
 * that draws tracks or needs the timeline length during render.
 */
export interface TimelineContextValue {
  /**
   * The arrangement's tracks without the clips that are still loading
   * (#812): derived from the arrangement, never written back. Change them
   * through `useArrangement()`.
   */
  tracks: readonly ClipTrack[];
  /**
   * One row per track, in the order of `tracks`. A row also holds the
   * placeholder record (`isPlaceholder: true`) of each clip still loading,
   * which `tracks` does not have: find a record by `clipId`, never by position.
   */
  peaksDataArray: TrackClipPeaks[];
  /** The end, in seconds, of the loaded audio. */
  duration: number;
  /**
   * False until an engine is attached and the first sources have settled;
   * then false while a later engine is being built.
   */
  isReady: boolean;
}

/** Mixer state (#768). Changes on every mute, solo, volume or pan change. */
export interface MixerContextValue {
  trackStates: TrackState[];
  masterVolume: number;
}

/** The live track-reorder drag (#768). Changes with each new drop place. */
export interface TrackReorderPreviewContextValue {
  /** Non-null while a track-reorder drag is live: the dragged track and the
   *  index it would drop at. Both playlist columns derive their display
   *  layout from it; a track's panel can read it to mirror the preview in
   *  its own UI. */
  trackDragPreview: TrackDragPreview | null;
}

/**
 * INTERNAL (the context and its hook are not exported from the package,
 * #812): the track a take is being recorded onto, read from the
 * arrangement's `recordingTrackIds` (#843; the first id, or null: React
 * records onto one track at a time). Changes when
 * a take starts and ends and when the take's track changes. The track
 * controls read it and give each track's panel `isRecording`.
 */
export interface RecordingTrackContextValue {
  recordingTrackId: TrackId | null;
}

// ---------------------------------------------------------------------------
// MediaElementProvider only
// ---------------------------------------------------------------------------

// Their value types are in `mediaElementContexts.ts`, which names the player's
// package: its declarations stay out of the chunk the other entries share (#892).

// ---------------------------------------------------------------------------
// The contexts. Each holds fields that change together (#733, #740, #768).
// ---------------------------------------------------------------------------

const slot = <T>() => createContext<Slot<T>>(null);

// Shared
export const IsPlayingContext = slot<IsPlayingContextValue>();
export const PlaybackRefsContext = slot<PlaybackRefsContextValue>();
export const SelectionContext = slot<SelectionContextValue>();
export const CurrentTimeContext = slot<CurrentTimeContextValue>();
export const ActiveAnnotationContext = slot<ActiveAnnotationContextValue>();
export const AnnotationsContext = slot<AnnotationsContextValue>();
export const AnnotationOptionsContext = slot<AnnotationOptionsContextValue>();
export const PlaybackControlsContext = slot<PlaybackControlsContextValue>();
export const AudioSettingsContext = slot<AudioSettingsContextValue>();
export const DisplaySettingsContext = slot<DisplaySettingsContextValue>();
export const ZoomContext = slot<ZoomContextValue>();
export const TimelineAxisContext = slot<TimelineAxis>();
/**
 * INTERNAL (the context and its hook are not exported from the package): which
 * row the view draws as selected. Both providers serve it, so the tracks part
 * of the view needs no provider-specific hook: the multitrack provider gives
 * the value of `useSelectedTrackId()` (the same object), the MediaElement
 * provider its one track, always.
 */
export const SelectedRowContext = slot<SelectedTrackIdContextValue>();

// WebAudioProvider only
/** The arrangement the provider was given (#812). Never changes for a mount. */
export const ArrangementContext = slot<Arrangement>();
export const EditorControlsContext = slot<EditorControlsContextValue>();
/** INTERNAL: what `PlayoutAdapterContext` holds. */
export interface PlayoutAdapterSource {
  /**
   * The adapter in place; while an engine is being built, the one it brings.
   * `null` when the build failed: none is coming.
   */
  next(): Promise<PlayoutAdapter | null>;
  /**
   * Be told when the engine in place is about to be disposed: a rebuild, a
   * hidden `<Activity>`, an unmount. A drag of an annotation edge is cancelled
   * then, as in `<daw-editor>` (#1099). Returns the function that unsubscribes.
   */
  onLeaves(listener: () => void): () => void;
}
export const EngineRefsContext = slot<EngineRefsContextValue>();
/**
 * INTERNAL (not exported from the package, #759): the playout adapter of the
 * current engine, `null` while there is none, and the end of the build that
 * makes it. The WAV export asks the adapter for the MIDI, and an annotation edge
 * drag listens for its leaving. Never changes for a mount.
 */
export const PlayoutAdapterContext = slot<PlayoutAdapterSource>();
/**
 * INTERNAL: the tempos of the song as they are now, which an edit of a
 * beat-based annotation counts with. `WebAudioProvider` gives one function for a
 * mount, over its arrangement; `MediaElementProvider` another for each content
 * of its `musicalTime`, and `null` without one. Both serve it, so neither blocks it.
 */
export const SongTempoContext = createContext<(() => SongTempo) | null>(null);
/** INTERNAL: the provider's announcer. An app announces through `useAnnounce`. */
export const AnnouncerContext = slot<Announcer>();
export const LoopContext = slot<LoopContextValue>();
export const SelectedTrackIdContext = slot<SelectedTrackIdContextValue>();
export const SelectedClipIdContext = slot<SelectedClipIdContextValue>();
export const UndoRedoContext = slot<UndoRedoContextValue>();
export const TimelineContext = slot<TimelineContextValue>();
export const MixerContext = slot<MixerContextValue>();
export const TrackReorderPreviewContext = slot<TrackReorderPreviewContextValue>();
/**
 * INTERNAL (neither context is exported from the package, #812): a clip trim
 * drag in progress. The first holds the preview source, which the drag
 * handlers write on every pointer move and clear on release and on cancel;
 * the second the stable function that draws the previewed clip. Both values
 * keep their identity for the life of the provider; only the dragged clip's
 * view and the root (for the width) subscribe to the source.
 */
export const TrimPreviewContext = slot<TrimPreviewHandle>();
export const TrimPreviewPeaksContext = slot<TrimPreviewPeaksValue>();
/**
 * INTERNAL (not exported from the package): the zoom and what else the clips' peaks
 * are cut for. The dragged clip's view passes it to `peaksFor`: it is what this render
 * draws, while a zoom that has not committed yet is at another. It changes only with
 * what changes every clip.
 */
export const PeaksOptionsContext = slot<DerivePeaksOptions>();
/**
 * INTERNAL (#848; not exported from the package): the drags in progress,
 * during which undo and redo do nothing. The provider owns it; the clip drag handlers and
 * `ClipInteractionProvider`'s track reorder write it.
 */
export const DragGuardContext = slot<DragGuard>();
/**
 * INTERNAL (not exported from the package): held by `useDragSensors` from the
 * press on a trim handle or an annotation's edge to its end. Automatic scroll
 * waits meanwhile. Both providers serve it; it never changes for a mount.
 */
export const ScrollHoldContext = slot<Hold>();
/**
 * INTERNAL (#1116; not exported from the package): how the use of a control
 * in a track's slot selects the track. Never changes for a mount.
 */
export const TrackUseContext = slot<TrackUse>();
/**
 * INTERNAL (#1113; not exported from the package): what the list of clips and
 * the clip panel edit with, and the clip selected last, for the list's Tab
 * stop. Never changes for a mount.
 */
export interface ClipListWiring {
  readonly editing: ClipEditingHandle;
  readonly lastSelectedClipIdRef: React.RefObject<ClipId | null>;
}
export const ClipListContext = slot<ClipListWiring>();
/**
 * INTERNAL (#723; not exported from the package): where the annotation
 * widgets' Tab stop goes when nothing is selected: the annotation selected
 * last, or the one focus moved to when the focused annotation was removed.
 * Both providers own it, so the lane and the list (and one mounted later)
 * agree, as dawcore's track does.
 */
export interface AnnotationTabStopContextValue {
  lastId: string | null;
  setLastId: (id: string | null) => void;
}
export const AnnotationTabStopContext = slot<AnnotationTabStopContextValue>();
/** INTERNAL (#726): see {@link PlaybackPhaseContextValue}. Both providers serve it. */
export const PlaybackPhaseContext = slot<PlaybackPhaseContextValue>();
/** INTERNAL (#812): see {@link RecordingTrackContextValue}. */
export const RecordingTrackContext = slot<RecordingTrackContextValue>();

// MediaElementProvider only
export const PlaybackRateContext = slot<PlaybackRateContextValue>();
export const MediaElementTrackContext = slot<MediaElementTrackContextValue>();

// ---------------------------------------------------------------------------
// One hook per context. A component re-renders only when the value of a
// context it reads changes, so read the smallest group that has the field.
// ---------------------------------------------------------------------------

export function useSlot<T>(context: React.Context<Slot<T>>, hookName: string, needs: string): T {
  const value = use(context);
  if (value === BLOCKED) {
    const nearest = needs === WEB_AUDIO ? MEDIA_ELEMENT : WEB_AUDIO;
    throw new Error(
      `${hookName} needs ${needs}, and the nearest playlist provider here is ${nearest}, ` +
        'which does not provide it'
    );
  }
  if (!value) {
    throw new Error(`${hookName} must be used within ${needs}`);
  }
  return value;
}

const EITHER = `${WEB_AUDIO} or ${MEDIA_ELEMENT}`;

/** `{ isPlaying }`. Re-renders on play, pause and stop. */
export const useIsPlaying = () => useSlot(IsPlayingContext, 'useIsPlaying', EITHER);

/** INTERNAL (#726; not exported from the package): for the playback buttons and shortcuts. */
export const usePlaybackPhaseContext = () =>
  useSlot(PlaybackPhaseContext, 'The playback controls', EITHER);

/**
 * Refs and functions that never change identity: `currentTimeRef`,
 * `visualTimeRef`, `registerFrameCallback`, `unregisterFrameCallback`. Calling
 * this never re-renders the component. Read `.current` in a handler, an effect
 * or a frame callback; to re-render when the value behind a ref changes, also
 * call the hook that carries it (`useCurrentTime()`, `useIsPlaying()`).
 */
export const usePlaybackRefs = () => useSlot(PlaybackRefsContext, 'usePlaybackRefs', EITHER);

/**
 * The selected time range. A component that calls this re-renders on every
 * pointer move of a selection drag, so call it in the smallest component that
 * shows the selection.
 */
export const useSelection = () => useSlot(SelectionContext, 'useSelection', EITHER);

/**
 * Where the cursor rests, in seconds. A component that calls this re-renders
 * on every seek, pause and stop, and on every pointer move of a selection drag
 * to the left. The value does not advance during playback: for a live position
 * read `visualTimeRef` (to show it) or `currentTimeRef` (to act on it) from
 * `usePlaybackRefs()`, or register a frame callback there.
 */
export const useCurrentTime = () => useSlot(CurrentTimeContext, 'useCurrentTime', EITHER);

/**
 * `{ activeAnnotationId, playingAnnotationId }`: the annotation the user (or
 * the app) selected, and the one the playhead is in while playing, or the
 * cursor while paused. A component that calls this re-renders at every annotation boundary during
 * playback, so call it in the smallest component that shows either.
 */
export const useActiveAnnotation = () =>
  useSlot(ActiveAnnotationContext, 'useActiveAnnotation', EITHER);

/** `{ annotations }`. Re-renders on an annotation edit. */
export const useAnnotations = () => useSlot(AnnotationsContext, 'useAnnotations', EITHER);

/**
 * `{ editable, linkEndpoints, continuousPlay }`: the one home of the three
 * annotation options, under both providers. Re-renders when one is toggled.
 */
export const useAnnotationOptions = () =>
  useSlot(AnnotationOptionsContext, 'useAnnotationOptions', EITHER);

/**
 * The actions both providers have: `play`, `pause`, `stop`, `seekTo`,
 * `setSelection`, the annotation store, and the annotation, scroll and
 * time-format setters. The value changes only when the provider's
 * `annotationStore` prop does.
 */
export const usePlaybackControls = () =>
  useSlot(PlaybackControlsContext, 'usePlaybackControls', EITHER);

/**
 * A function that says a message to a screen reader through the provider's
 * live regions: `announce('Mix saved')`. With `{ assertive: true }` it
 * interrupts what is being read: for failures only. It keeps its identity.
 */
export const useAnnounce = (): ((message: string, options?: AnnounceOptions) => void) =>
  useSlot(AnnouncerContext, 'useAnnounce', EITHER).announce;

/**
 * INTERNAL (not exported from the package): the provider's announcer, or null
 * outside one: `useExportWav` works without a provider.
 */
export const useOptionalAnnouncer = (): Announcer | null => {
  const announcer = use(AnnouncerContext);
  return !announcer || announcer === BLOCKED ? null : announcer;
};

/**
 * `{ sampleRate, mono }`: what the provider was
 * configured with that a view also reads. Re-renders on a prop change, and
 * when the sample rate changes (`AudioSettingsContextValue`).
 */
export const useAudioSettings = () => useSlot(AudioSettingsContext, 'useAudioSettings', EITHER);

/** `{ timeFormat, isAutomaticScroll }`. Re-renders when the user changes either. */
export const useDisplaySettings = () =>
  useSlot(DisplaySettingsContext, 'useDisplaySettings', EITHER);

/** `{ samplesPerPixel, canZoomIn, canZoomOut }`. Re-renders on a zoom. */
export const useZoom = () => useSlot(ZoomContext, 'useZoom', EITHER);

/**
 * Where times and beats are drawn (core's `TimelineAxis`): `pixelAtSeconds`,
 * `secondsAtPixel`, `pixelAtBeat`, `beatAtPixel`. Even time, or even bars with the
 * provider's `timelineAxis={beatsAxis}`. Re-renders on a zoom, on a tempo change
 * and when the sample rate changes.
 */
export const useTimelineAxis = () => useSlot(TimelineAxisContext, 'useTimelineAxis', EITHER);

/**
 * The arrangement of the nearest WebAudioProvider: the owner of the
 * tracks, the mix, the undo history and the loading (#812). Change the tracks
 * through it; the provider and the engine follow. The value never changes,
 * so calling this never re-renders.
 */
export const useArrangement = () => useSlot(ArrangementContext, 'useArrangement', WEB_AUDIO);

/**
 * The multitrack editor's actions: the cursor without playback, track mixer
 * and order, the selected track, zoom, master volume, loop, undo, recording.
 * WebAudioProvider only. The value changes only when the values of the
 * provider's `zoomLevels` prop do (leaving the prop out and passing the
 * default list count as different values).
 */
export const useEditorControls = () =>
  useSlot(EditorControlsContext, 'useEditorControls', WEB_AUDIO);

/**
 * The multitrack engine's refs and clock functions (`playoutRef`,
 * `getPlaybackTime`, `getLookAhead`, …). WebAudioProvider only. The
 * value never changes.
 */
export const useEngineRefs = () => useSlot(EngineRefsContext, 'useEngineRefs', WEB_AUDIO);

/** `{ isLoopEnabled, loopStart, loopEnd }`. Re-renders on a loop change. */
export const useLoop = () => useSlot(LoopContext, 'useLoop', WEB_AUDIO);

/** `{ selectedTrackId }`. Re-renders when another track is selected. */
export const useSelectedTrackId = () =>
  useSlot(SelectedTrackIdContext, 'useSelectedTrackId', WEB_AUDIO);

/**
 * `{ selectedClipId }`: the clip the keys and the clip panel edit (#1113), or
 * `null`. Re-renders when another clip is selected.
 */
export const useSelectedClipId = () =>
  useSlot(SelectedClipIdContext, 'useSelectedClipId', WEB_AUDIO);

/**
 * INTERNAL (not exported from the package): `{ selectedTrackId }` for the row
 * the view draws as selected, under either provider. Consumers use
 * `useSelectedTrackId()`, which only the multitrack provider serves.
 */
export const useSelectedRow = () => useSlot(SelectedRowContext, 'The tracks of the view', EITHER);

/** `{ canUndo, canRedo }`. Re-renders after an edit. */
export const useUndoRedo = () => useSlot(UndoRedoContext, 'useUndoRedo', WEB_AUDIO);

/**
 * `{ tracks, peaksDataArray, duration, isReady }`. A component that calls this
 * re-renders on every clip operation (a trim once, on release), on a zoom and
 * when audio arrives for a clip.
 */
export const useTimeline = () => useSlot(TimelineContext, 'useTimeline', WEB_AUDIO);

/**
 * `{ trackStates, masterVolume }`. A component that calls this re-renders on
 * every mute, solo, volume or pan change (each step of a slider drag).
 */
export const useMixer = () => useSlot(MixerContext, 'useMixer', WEB_AUDIO);

/**
 * `{ trackDragPreview }`. A component that calls this
 * re-renders with each new drop place of a track reorder.
 */
export const useTrackReorderPreview = () =>
  useSlot(TrackReorderPreviewContext, 'useTrackReorderPreview', WEB_AUDIO);

/**
 * INTERNAL (not exported from the package, #812): `{ recordingTrackId }`, the
 * track a take is being recorded onto. Re-renders when a take starts or ends.
 */
export const useRecordingTrack = () =>
  useSlot(RecordingTrackContext, 'useRecordingTrack', WEB_AUDIO);

/**
 * INTERNAL (not exported from the package): the end of the loaded audio
 * under either provider (`useTimeline().duration` or
 * `useMediaElementTrack().duration`), 0 with no provider above. Where Fast
 * Forward goes.
 */
export const useAudioEnd = (): number => {
  const timeline = use(TimelineContext);
  const track = use(MediaElementTrackContext);
  if (timeline && timeline !== BLOCKED) return timeline.duration;
  if (track && track !== BLOCKED) return track.duration;
  return 0;
};

/**
 * INTERNAL (not exported from the package): whether the nearest provider is
 * `MediaElementProvider`, which blocks the engine refs slot (`BLOCKED`).
 * Read from that slot and not from the player's track value: the engine refs
 * never change under either provider, while the track value changes with
 * loading (`isReady`, the peaks), and the tracks part that reads this would
 * render with it.
 */
export const useUnderMediaElementProvider = (): boolean => use(EngineRefsContext) === BLOCKED;

/**
 * INTERNAL (not exported from the package): the playout adapter under
 * `WebAudioProvider`, `null` outside it or inside a `MediaElementProvider`.
 */
export const usePlayoutAdapterSource = (): PlayoutAdapterSource | null => {
  const source = use(PlayoutAdapterContext);
  return source === BLOCKED ? null : source;
};

/** INTERNAL (not exported from the package): gives the tempos of the song, `null` where there are none. */
export const useSongTempoSource = (): (() => SongTempo) | null => use(SongTempoContext);

/**
 * INTERNAL (not exported from the package): how far an annotation's end may
 * be moved, in seconds, under either provider: the end of the player's audio
 * under `MediaElementProvider`, no end under `WebAudioProvider` (the
 * multitrack timeline has none, #851) or outside a provider. The roots' edge
 * drag and both annotation widgets' keys read it.
 */
export const useAnnotationEdgeEnd = (): number => {
  const track = use(MediaElementTrackContext);
  if (track && track !== BLOCKED) return track.duration;
  return Infinity;
};

/**
 * INTERNAL (not exported from the package): the loop state, or `null` where
 * there is none (under the MediaElement provider). For the one hook that
 * starts playback under both providers.
 */
export const useLoopOptional = (): LoopContextValue | null => {
  const value = use(LoopContext);
  return value === BLOCKED ? null : value;
};
const NO_TRACKS: ReadonlySet<TrackId> = new Set();
const noSubscription = () => () => {};

/**
 * INTERNAL (not exported from the package): the tracks that a take keeps in
 * the arrangement (`arrangement.takeTrackIds`), none where there is no
 * arrangement (under `MediaElementProvider`). What cannot remove them reads it.
 */
export const useTakeTrackIds = (): ReadonlySet<TrackId> => {
  const value = use(ArrangementContext);
  const arrangement = value === BLOCKED ? null : value;
  const subscribe = useCallback(
    (listener: () => void) => arrangement?.subscribe(listener) ?? noSubscription(),
    [arrangement]
  );
  const read = () => arrangement?.takeTrackIds ?? NO_TRACKS;
  return useSyncExternalStore(subscribe, read, read);
};
const orNull = <T>(value: T | typeof BLOCKED | null): T | null =>
  value === BLOCKED ? null : value;

/**
 * INTERNAL (not exported from the package): like {@link useAudioSettings} and
 * {@link useZoom} but `null` when there is no provider above. For a
 * hook that may also be called outside one with explicit options.
 */
export const useZoomOptional = () => orNull(use(ZoomContext));
export const useTimelineAxisOptional = () => orNull(use(TimelineAxisContext));
export const useAnnotationOptionsOptional = () => orNull(use(AnnotationOptionsContext));

/**
 * INTERNAL (not exported from the package): the trim preview source and the
 * previewed clip's drawing, or `null` under the MediaElement provider (which
 * blocks both) and outside a provider. The clip rows are shared by both
 * views, so their reads mean "no preview" there instead of throwing.
 */
export const useTrimPreviewOptional = () => orNull(use(TrimPreviewContext));
export const useTrimPreviewPeaksOptional = () => orNull(use(TrimPreviewPeaksContext));
export const usePeaksOptionsOptional = () => orNull(use(PeaksOptionsContext));
/** The arrangement, the selected clip and the clip editing; null where clips are not edited. */
export const useArrangementOptional = () => orNull(use(ArrangementContext));
export const useSelectedClipIdOptional = () => orNull(use(SelectedClipIdContext));
export const useClipListWiringOptional = () => orNull(use(ClipListContext));
export const useClipListWiring = () => useSlot(ClipListContext, '<ClipControls>', WEB_AUDIO);
/** The provider's drag guard; null outside a `WebAudioProvider`. */
export const useDragGuardOptional = () => orNull(use(DragGuardContext));
/** What makes automatic scroll wait; null outside a provider. */
export const useScrollHoldOptional = () => orNull(use(ScrollHoldContext));
/** INTERNAL (not exported from the package): for the slots of the controls column. */
export const useTrackUse = () => useSlot(TrackUseContext, 'useTrackUse', WEB_AUDIO);
/**
 * INTERNAL (not exported from the package): the editing actions, or `null`
 * under the MediaElement provider and outside a provider. For
 * `<KeyboardShortcuts>`, whose playback keys work under both providers and
 * whose splitting and undo keys need the multitrack editor.
 */
export const useEditorControlsOptional = () => orNull(use(EditorControlsContext));
/**
 * INTERNAL: the object that names this editor in core's shortcuts-first
 * registry (`registerShortcutsFirst`, `takenByShortcutsFirst`; #1170), or
 * `null` outside a provider: the nearest provider's `currentTimeRef`, which it
 * owns and keeps for its whole life. Never causes a render.
 */
export const useShortcutsEditor = (): object | null =>
  orNull(use(PlaybackRefsContext))?.currentTimeRef ?? null;
/** INTERNAL: the Tab stop memory of the provider, or `null` outside one. */
export const useAnnotationTabStopOptional = () => orNull(use(AnnotationTabStopContext));
