import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useRef,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import { ThemeProvider } from 'styled-components';
import { endTakes, type Arrangement, type EditorEngine } from '@waveform-playlist/engine';
import {
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
  isSelectionPlay,
  newSelectionPlayEnd,
  resumesAnnotationPlay,
  type Fade,
  type MidiNoteData,
} from '@waveform-playlist/core';
import { DevicePixelRatioProvider, type WaveformTheme } from '@waveform-playlist/ui-components';
import type { CreateAdapter } from './playout/createAdapter';
import type { TrackDragPreview } from './utils/trackOrderPreview';
import { reportAdapterError } from './utils/reportAdapterError';
import { reportRefusedPlay } from './utils/reportRefusedPlay';
import { drawnSamplesPerPixel } from './utils/samplesPerPixelProp';
import type { PanLaw, PeakData } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import {
  useTimeFormat,
  useZoomControls,
  useMasterVolume,
  useSelectionState,
  useLoopState,
  useSelectedTrack,
  useAnimationFrameLoop,
} from './hooks';
import { SelectionDragContext, useSelectionDragTarget } from './hooks/useSelectionDragTarget';
import { followAnnotations } from './providerInternals/followAnnotations';
import {
  useAnnotationState,
  type AnnotationListProp,
} from './providerInternals/useAnnotationState';
import { useFrameCallbacks, type FrameData } from './providerInternals/useFrameCallbacks';
import { centrePlayhead, useScrollFollow } from './providerInternals/useScrollFollow';
import { useMergedTheme } from './providerInternals/useMergedTheme';
import { useZoomAnchor } from './providerInternals/zoomAnchor';
import { useTrimPreview } from './providerInternals/useTrimPreview';
import { useEngineLifetime } from './providerInternals/useEngineLifetime';
import { useArrangementView } from './providerInternals/useArrangementView';
import { useReadyOnce } from './providerInternals/useReadyOnce';
import { useArrangementEditing } from './providerInternals/useArrangementEditing';
import { useRunningTake, type PlaybackOfProvider } from './providerInternals/useRunningTake';
import { usePlaybackPhase } from './providerInternals/usePlaybackPhase';
import { usePausedAnnotationMark } from './providerInternals/usePausedAnnotationMark';
import { createDragGuard } from './providerInternals/dragGuard';
import { useArrangementKey } from './providerInternals/arrangementIdentity';

// Types
/**
 * What one clip is drawn from.
 *
 * `isPlaceholder` is true for the record of a clip whose audio is still loading
 * (`placeholderPeaks`): it is drawn without drag or trim handles, and there is
 * NO clip for it in `useTimeline().tracks`, so look it up by `clipId`,
 * never by position. Every other record has it false.
 */
export interface ClipPeaks {
  clipId: string;
  /** The clip's own name (`AudioClip.name`), as given; the header shows it first. */
  clipName?: string;
  /**
   * The name of the clip's track, as given. A clip header shows the clip's
   * name, else this, else the untitled word (core's `shownClipName`).
   */
  trackName: string;
  peaks: PeakData;
  /**
   * Where the clip starts on the timeline, in samples at the provider's rate
   * (`useAudioSettings().sampleRate`): what the pixel math divides by
   * `samplesPerPixel`. The clip itself holds seconds (`start`).
   */
  startSample: number;
  /** How long the clip is on the timeline, in samples at the provider's rate. */
  durationSamples: number;
  fadeIn?: Fade;
  fadeOut?: Fade;
  midiNotes?: readonly MidiNoteData[];
  /**
   * The rate of the clip's source: its `AudioBuffer`'s, else its own
   * pre-computed peaks', else the provider's. `offsetSamples` and
   * `sourceSamples` are counted at it.
   */
  sampleRate?: number;
  /** Where in its source the clip starts playing, in samples at `sampleRate`. */
  offsetSamples?: number;
  /** How much of its source the clip plays, in samples at `sampleRate`. */
  sourceSamples?: number;
  /** The clip's linear gain — drawn into the waveform when
   *  `<WaveformTracks gainScaled />` is set. The clip's fades are drawn at
   *  it whether or not `gainScaled` is set (an exponential fade's shape
   *  depends on it). */
  gain?: number;
  isPlaceholder: boolean;
}

export type TrackClipPeaks = ClipPeaks[];

export type { TrackDragPreview };

export interface TrackState {
  name: string;
  /** The track's own mute, or true while a take is recording onto it (#843). */
  muted: boolean;
  soloed: boolean;
  volume: number;
  pan: number;
  /**
   * The track's pan law (#684): `'auto'` until its first decoded audio
   * decides it, then `'mono'` or `'stereo'`. Changed with `setTrackPanLaw`.
   */
  panLaw: PanLaw;
}

import {
  BLOCKED,
  ActiveAnnotationContext,
  AnnotationTabStopContext,
  ArrangementContext,
  AnnotationOptionsContext,
  AnnotationsContext,
  CurrentTimeContext,
  EditorControlsContext,
  EngineRefsContext,
  PlayoutAdapterContext,
  IsPlayingContext,
  PlaybackPhaseContext,
  LoopContext,
  MediaElementTrackContext,
  PlaybackControlsContext,
  PlaybackRateContext,
  PlaybackRefsContext,
  MixerContext,
  DisplaySettingsContext,
  TimelineContext,
  AudioSettingsContext,
  ZoomContext,
  SelectedTrackIdContext,
  SelectedRowContext,
  SelectionContext,
  TrackReorderPreviewContext,
  TrimPreviewContext,
  DragGuardContext,
  TrackUseContext,
  RecordingTrackContext,
  TrimPreviewPeaksContext,
  UndoRedoContext,
  type CurrentTimeContextValue,
  type EditorControlsContextValue,
  type EngineRefsContextValue,
  type IsPlayingContextValue,
  type PlaybackPhaseContextValue,
  type LoopContextValue,
  type PlaybackControlsContextValue,
  type PlaybackRefsContextValue,
  type MixerContextValue,
  type DisplaySettingsContextValue,
  type TimelineContextValue,
  type AudioSettingsContextValue,
  type ZoomContextValue,
  type SelectedTrackIdContextValue,
  type SelectionContextValue,
  type TrackReorderPreviewContextValue,
  type UndoRedoContextValue,
} from './contexts/providerContexts';

export interface WebAudioProviderProps {
  /**
   * What the provider plays and draws: the tracks, their mix, the undo
   * history and the loading of their audio (#812). Make it with
   * `useCreateArrangement` and change it through its methods (or
   * `useArrangement()` below the provider); the provider follows it. A new
   * object is a new playlist: everything below the provider mounts again.
   */
  arrangement: Arrangement;
  /**
   * Draw and analyse every track as one channel. A provider option, not a
   * view option: the provider computes the peaks with it.
   */
  mono?: boolean;
  /**
   * The zoom level the provider starts at, in samples per pixel (default
   * 1024). The initial value only: afterwards the provider owns the level,
   * which `useEditorControls().zoomIn()` / `zoomOut()` change. A later change
   * of this prop is not followed. A value that is not a finite number above 0
   * starts at 1024, with a warning.
   */
  samplesPerPixel?: number;
  zoomLevels?: number[]; // Array of zoom levels in samples per pixel (lower = more zoomed in)
  /**
   * Whether automatic scroll (the view keeps the playhead centred during
   * playback) starts on; default false. The initial value only: afterwards
   * the provider owns the setting, which
   * `usePlaybackControls().setAutomaticScroll` (or the
   * `AutomaticScrollCheckbox`) changes. A later change of this prop is not
   * followed.
   */
  automaticScroll?: boolean;
  theme?: Partial<WaveformTheme>;
  /**
   * The owner of the annotations (#867): make it with
   * `useCreateAnnotationStore` and change the annotations with its methods.
   * The provider publishes what it holds and writes nothing back. Without it
   * there are no annotations.
   */
  annotationStore?: AnnotationStore;
  /**
   * The three annotation options (`editable`, `linkEndpoints`,
   * `isContinuousPlay`); the annotations are `annotationStore`'s. The provider
   * follows the three: an option takes a new value of its field, and a setter
   * or checkbox changes it in between.
   */
  annotationList?: AnnotationListProp;
  /**
   * Called once per mount for each arrangement the provider plays, when an
   * engine is attached to it and it can play (its first ready,
   * `arrangement.canPlay`, #1203): again after a change of the `arrangement`
   * prop to one this mount has not announced, and on a mount on an
   * arrangement that was ready already. Read when it is called: a new
   * function identity builds nothing.
   */
  onReady?: () => void;
  /** Called when the engine or its adapter cannot be built (e.g. a missing
   *  optional peer, a throwing or rejecting `createAdapter`, or an invalid
   *  `zoomLevels`/`samplesPerPixel`), and when `onReady` throws. A source that
   *  fails to load is not reported here: see `useArrangementSources`. The
   *  provider already logs the error; use this to surface it in your UI. */
  onError?: (err: Error) => void;
  /** Called when the engine refuses to start a play: a `play()` or an
   *  annotation click; a seek or a `setSelection` during playback;
   *  continuous play switched on during playback; or a play resumed on a
   *  rebuilt engine. The cause is the audio context that cannot start
   *  (`init()` throws) or the adapter (its `play()`, `stop()`, `seek()` or
   *  `setPlayEnd()`). Receives the engine's error after the
   *  provider has ended the play in its own state: a `play()` from the
   *  callback starts a new play, and the `isPlaying` components read turns
   *  false with the next render. The cursor is where that play started; the
   *  playlist still works. `play()` itself resolves. Not called for a play
   *  that a newer request replaced. Read when called. */
  onPlayRefused?: (error: Error) => void;
  /** Called when the playout adapter throws on a change of the arrangement:
   *  an edit (a track or clip added, changed, moved, trimmed, split or
   *  removed, the mix, an undo or redo, a recorded take and its mute), or
   *  audio that arrives after its clip was added. The change stands and the
   *  editor goes on, but the sound may be out of step with it. Called once for each
   *  change the adapter threw on, in order, before the call that made it
   *  returns. The library's own controls, drags, shortcuts and hooks then
   *  return normally; an `arrangement` method the app calls itself also throws
   *  the error. A change made from inside a listener of the arrangement
   *  reaches the adapter after its call returned: that call does not throw, and the
   *  report comes before the outer call returns. A change the arrangement
   *  refuses (it throws and changes nothing) is not reported here. The provider already logs the error. Read when called: a
   *  new function identity builds nothing. */
  onAdapterError?: (error: Error) => void;
  /** The sample rate to draw with until the first adapter exists; from then on
   *  the provider uses the rate of the adapter's `AudioContext`. Pre-computed
   *  peaks (.dat files) are drawn at once when it matches their rate; peaks at
   *  another rate are drawn scaled to fill the clip. To ask the Tone.js engine
   *  for a rate, pass `sampleRate` to `useToneAdapter`. */
  sampleRate?: number;
  /** Makes the playout adapter of each engine, which the provider owns and
   *  disposes. It may return a promise. The provider loads no engine of its
   *  own: for the Tone.js engine pass `useToneAdapter()` from
   *  `@waveform-playlist/browser/tone-adapter`, which loads `tone` only when
   *  the engine is built. A new function builds a new engine, so keep it
   *  stable (`useCallback` around an arrow written in the component). */
  createAdapter: CreateAdapter;
  children: ReactNode;
}

export const WebAudioProvider: React.FC<WebAudioProviderProps> = (props) => {
  // A new arrangement object is a new playlist: everything below mounts again.
  const key = useArrangementKey(props.arrangement);
  // The arrangements this mount has announced ready (#1203): kept above the
  // key, so a change back to one of them announces nothing, as <daw-editor>.
  const [announced] = useState(() => new WeakSet<Arrangement>());
  return <ProviderOnArrangement key={key} {...props} announced={announced} />;
};

// Resting (non-playing) cursor positions display the raw time unchanged.
// Latency compensation (outputLatency + lookAhead) models the gap between
// the Transport's scheduling position and audible output — a property of
// *playing*, not of position. A seeked/paused/stopped cursor has no audible
// counterpart; the commanded position is the truth. During playback the
// animation loop uses engine.getAudibleTime() instead.
function toVisualTime(rawTime: number): number {
  return Number.isFinite(rawTime) ? Math.max(0, rawTime) : 0;
}

/** A play that waits for the audio context to resume. */
interface StartingPlay {
  /** The `playRequestIdRef` it was given: a later one makes this play obsolete. */
  readonly requestId: number;
  position: number;
  endTime: number | undefined;
}

/** What a new engine is given and how the provider follows it; set after the hooks that own it. */
interface EngineFollowers {
  seed: (engine: EditorEngine) => void;
  follow: (engine: EditorEngine) => void;
}

interface ProviderOnArrangementProps extends WebAudioProviderProps {
  /** The arrangements announced ready by this provider's mount. */
  announced: WeakSet<Arrangement>;
}

/** Until the provider's first commit. */
const NO_PLAYBACK: PlaybackOfProvider = {
  isPlayingOrWaiting: () => false,
  position: () => 0,
  sampleRate: () => DEFAULT_SAMPLE_RATE,
  samplesPerPixel: () => DEFAULT_SAMPLES_PER_PIXEL,
  stop: () => {},
  restAtCursor: () => {},
};

const ProviderOnArrangement: React.FC<ProviderOnArrangementProps> = (props) => {
  const {
    arrangement,
    mono = false,
    samplesPerPixel: samplesPerPixelProp,
    zoomLevels,
    automaticScroll = false,
    theme: userThemeProp,
    annotationStore,
    annotationList,
    onReady,
    onError,
    onPlayRefused,
    onAdapterError,
    sampleRate: sampleRateProp,
    createAdapter,
    children,
  } = props;
  const mergedTheme = useMergedTheme(userThemeProp);

  // Content-stable: an inline array is new on every render. The engine's
  // lifetime compares the levels by content too.
  const stableZoomLevels = useMemo(
    () => zoomLevels ?? DEFAULT_ZOOM_LEVELS,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoomLevels?.join(',')]
  );

  // The annotations are the annotation store's (#867); the provider derives
  // what it publishes from it. Shared with the MediaElement provider (#769).
  const {
    annotations,
    getAnnotations,
    annotationLookup,
    annotationPreview,
    setActiveAnnotationId,
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    playEndsWithAnnotationRef,
    annotationPlayPausedRef,
    annotationPlaybackStopped,
    playedAnnotationEnd,
    activeAnnotationValue,
    annotationTabStopValue,
    continuousPlay,
    continuousPlayRef,
    setContinuousPlay,
    setAnnotationsEditable,
    setLinkEndpoints,
    annotationsValue,
    annotationOptionsValue,
  } = useAnnotationState({
    annotationStore,
    annotationList,
  });
  const {
    getScrollContainers,
    registerScrollContainer,
    getViewNumber,
    containerDocuments,
    isAutomaticScroll,
    isAutomaticScrollRef,
    setAutomaticScroll,
  } = useScrollFollow(automaticScroll);
  // Components register per-frame DOM updates here instead of running their
  // own rAF loops; the single loop below drives them all.
  const { registerFrameCallback, unregisterFrameCallback, runFrameCallbacks } = useFrameCallbacks();

  // State
  // Stopped, playing or paused (#726): `isPlaying` is derived, and Stop reads the phase.
  const {
    phase: playbackPhase,
    isPlaying,
    isPlayingRef,
    setIsPlaying,
    markPaused,
  } = usePlaybackPhase();
  const [currentTime, setCurrentTime] = useState(0);
  usePausedAnnotationMark({
    phase: playbackPhase,
    currentTime,
    annotations,
    lookup: annotationLookup,
    setPlayingAnnotationId,
  });
  // Live track-reorder drag preview (view-level only; see the "Track
  // Reordering" section of packages/browser/notes/track-controls-and-reorder.md).
  // Set by ClipInteractionProvider's onDragOver, cleared on drag end/cancel.
  // The committed order is untouched until drop.
  const [trackDragPreview, setTrackDragPreview] = useState<TrackDragPreview | null>(null);

  // Refs
  const playStartPositionRef = useRef<number>(0);
  const currentTimeRef = useRef<number>(0);
  // Visually-aligned playback time (see toVisualTime / getAudibleTime). The
  // animation loop updates this per frame. Pause/seek/stop paths sync it
  // explicitly so the static playhead reflects the commanded resting position.
  const visualTimeRef = useRef<number>(0);
  // The latest committed callbacks (QG): read when they are called, so a new
  // identity builds nothing.
  const onReadyRef = useRef(onReady);
  const onErrorRef = useRef(onError);
  const onPlayRefusedRef = useRef(onPlayRefused);
  const onAdapterErrorRef = useRef(onAdapterError);
  useLayoutEffect(() => {
    onReadyRef.current = onReady;
    onErrorRef.current = onError;
    onPlayRefusedRef.current = onPlayRefused;
    onAdapterErrorRef.current = onAdapterError;
  });
  const playbackStartTimeRef = useRef<number>(0); // context.currentTime when playback started
  const audioStartPositionRef = useRef<number>(0); // Audio position when playback started
  const playbackEndTimeRef = useRef<number | null>(null); // Audio position where playback should stop (for selections)
  // Suppresses the engine 'stop' mirror (below) around provider-initiated
  // engine.stop() calls that immediately seek/restart playback in the same
  // synchronous block (play()), or that end a refused change of the running
  // play (seekTo, setSelection, a moved end). Without
  // this, the mirror's ref writes would race the restart's own writes and
  // briefly show the pre-restart position/isPlaying=false. Stop paths that
  // don't restart afterward don't need suppression — see the mirror's own
  // comment for why.
  const suppressEngineStopMirrorRef = useRef(false);
  // Set around the provider's own engine.play() calls: see `playEngine`.
  const isOwnEnginePlayRef = useRef(false);
  // The zoom outside render. `useZoomControls` owns it and is its only
  // writer; it is made here because the engine's lifetime, set up first,
  // builds each engine with it.
  // Read once: the prop is the level the provider starts at.
  const [initialSamplesPerPixel] = useState(() =>
    drawnSamplesPerPixel(samplesPerPixelProp, 'WebAudioProvider')
  );
  const zoomSamplesPerPixelRef = useRef(initialSamplesPerPixel);
  // True while the bounded play in progress is the highlighted selection itself
  // (its start and end are the selection's). Set by play(). Selection playback
  // ignores continuous play; anything else, including an annotation clicked
  // while a selection is highlighted elsewhere, follows it.
  const isSelectionPlayRef = useRef(false);
  // Incremented by every play(), stop() and pause(). A play() that has been
  // waiting on engine.init() compares it afterwards: if it moved, the user has
  // since asked for something else and the older play must not start.
  const playRequestIdRef = useRef(0);
  // The play waiting on engine.init(), which setSelection and seekTo can still
  // move. It counts only while its `requestId` is the current one.
  const startingPlayRef = useRef<StartingPlay | null>(null);

  const { animationFrameRef, startAnimationFrameLoop, stopAnimationFrameLoop } =
    useAnimationFrameLoop();

  // What this provider's playback does without a take, for a running one
  // (`useRunningTake`); written below.
  const playbackRef = useRef<PlaybackOfProvider>(NO_PLAYBACK);

  // A build that fails while playback shows as running (a rebuild began
  // during playback and queued its resume, which the failure dropped): no
  // engine is coming, so playback shows stopped where it was. Nothing starts
  // by itself after a later build (maintainer, D3).
  // During a take the playback that ran with it, or waited for this engine,
  // has failed: the take ends and is saved (maintainer, #1294).
  const onBuildFailure = useCallback(() => {
    if (arrangement.takes.length > 0 && playbackRef.current.isPlayingOrWaiting()) {
      playbackRef.current.stop();
      endTakes(arrangement);
      return;
    }
    if (!isPlayingRef.current) return;
    setIsPlaying(false);
    stopAnimationFrameLoop();
    annotationPlaybackStopped();
    visualTimeRef.current = toVisualTime(currentTimeRef.current);
    setCurrentTime(currentTimeRef.current);
  }, [arrangement, isPlayingRef, setIsPlaying, stopAnimationFrameLoop, annotationPlaybackStopped]);

  // What a new engine is given comes from the hooks below, which need the
  // engine ref first; these two reach them through a ref set after them.
  const followersRef = useRef<EngineFollowers | null>(null);
  const seedEngine = useCallback((engine: EditorEngine) => followersRef.current?.seed(engine), []);
  const onEngine = useCallback((engine: EditorEngine) => followersRef.current?.follow(engine), []);

  // The engine around the arrangement: built on mount and when `createAdapter`
  // or the zoom levels change, disposed in every cleanup (#812). A track edit
  // builds nothing.
  const {
    engineRef,
    adapterRef,
    engineEpoch,
    bumpEngineEpoch,
    isEngineAttached,
    engineBuildInFlightRef,
    pendingResumeRef,
    audioInitializedRef,
    sampleRate,
    isSampleRateKnown,
  } = useEngineLifetime({
    arrangement,
    createAdapter,
    props,
    sampleRateProp,
    zoomLevels: stableZoomLevels,
    samplesPerPixelRef: zoomSamplesPerPixelRef,
    playbackEndTimeRef,
    seedEngine,
    onEngine,
    stopAnimationFrameLoop,
    onErrorRef,
    onBuildFailure,
  });
  // For the animation loop, which runs outside render.
  const sampleRateRef = useRef(sampleRate);
  sampleRateRef.current = sampleRate;

  // Zoom, master volume, selection, loop and the selected track: each hook
  // owns its value, engine or not, and hands it to the engine there is (#826).
  const { timeFormat, setTimeFormat } = useTimeFormat();
  const zoom = useZoomControls({
    engineRef,
    samplesPerPixelRef: zoomSamplesPerPixelRef,
    zoomLevels: stableZoomLevels,
  });
  const { samplesPerPixel } = zoom;
  const { masterVolume, setMasterVolume, masterVolumeRef } = useMasterVolume({
    engineRef,
    initialVolume: 1.0,
  });
  const {
    selectionStart,
    selectionEnd,
    setSelection: setSelectionEngine,
    selectionStartRef,
    selectionEndRef,
  } = useSelectionState({ engineRef });
  // The committed zoom level for the animation loop. A zoom change keeps a
  // point of the view in place: the hovering pointer, else the selection,
  // else the cursor, else the centre (#828; `zoomAnchorX`).
  const getZoomAnchorTimes = useCallback(
    () => ({
      selectionStart: selectionStartRef.current,
      selectionEnd: selectionEndRef.current,
      cursorTime: visualTimeRef.current,
    }),
    [selectionStartRef, selectionEndRef]
  );
  const samplesPerPixelRef = useZoomAnchor({
    getScrollContainers,
    containerDocuments,
    samplesPerPixel,
    sampleRate,
    getTimes: getZoomAnchorTimes,
  });
  const {
    isLoopEnabled,
    loopStart,
    loopEnd,
    setLoopEnabled,
    setLoopRegion,
    clearLoopRegion,
    isLoopEnabledRef,
    loopStartRef,
    loopEndRef,
  } = useLoopState({ engineRef });
  const {
    selectedTrackId,
    setSelectedTrackId: setSelectedTrackIdControl,
    selectedTrackIdRef,
    trackUse,
  } = useSelectedTrack({ engineRef, arrangement });

  // Everything the provider publishes about the tracks, derived from the
  // arrangement during render and never written back (#812).
  const baseScale = useMemo(() => Math.min(...stableZoomLevels), [stableZoomLevels]);
  const view = useArrangementView(arrangement, {
    samplesPerPixel,
    sampleRate,
    mono,
    baseScale,
    placeholderSampleRate: isSampleRateKnown ? sampleRate : null,
  });
  const { tracks, duration } = view;
  const { isReady, canPlay, refusePlayBeforeFirstReady } = useReadyOnce({
    isEngineAttached,
    arrangement,
    announced: props.announced,
    onReadyRef,
    onErrorRef,
    trackCount: tracks.length,
    duration,
  });

  // A trim drag in progress (#812): moves go to this source, and only the
  // dragged clip's view follows them. The tracks change once, on release.
  const { trimPreview, trimPreviewPeaks } = useTrimPreview({
    tracks,
    peaksOptions: view.peaksOptions,
    peaksCacheRef: view.peaksCacheRef,
  });

  // The mixer setters, reorder, undo and redo: all
  // through the arrangement, engine or not.
  const [dragGuard] = useState(createDragGuard);
  const editing = useArrangementEditing(arrangement, dragGuard);

  // Cross-hook concern: reads selection refs to set loop region
  const setLoopRegionFromSelection = useCallback(() => {
    const start = selectionStartRef.current;
    const end = selectionEndRef.current;
    if (start !== end && end > start) {
      setLoopRegion(start, end);
    }
  }, [setLoopRegion, selectionStartRef, selectionEndRef]);

  // A loaded clip with nothing to draw from is almost always a wiring
  // mistake. A clip still loading is not in `tracks`, so it is never reported.
  useEffect(() => {
    for (const track of tracks) {
      for (const clip of track.clips) {
        if (!clip.audioBuffer && !clip.waveformData && !clip.midiNotes) {
          console.warn(`[waveform-playlist] Clip "${clip.id}" has no audio data or waveform data`);
        }
      }
    }
  }, [tracks]);

  // Audio clock from the adapter's own AudioContext (#510 — replaces tone's
  // getContext()). Stable; reads a ref so identity never changes.
  const getAudioContextTime = useCallback(
    () => adapterRef.current?.audioContext.currentTime ?? 0,
    [adapterRef]
  );

  // Returns current playback time from engine (auto-wraps at loop boundaries).
  // Falls back to manual calculation when engine is unavailable.
  const getPlaybackTimeFallbackWarnedRef = useRef(false);
  const getPlaybackTime = useCallback(() => {
    if (engineRef.current) {
      return engineRef.current.getCurrentTime();
    }
    // Fallback: manual calculation (does not handle loop wrapping)
    if (!getPlaybackTimeFallbackWarnedRef.current) {
      getPlaybackTimeFallbackWarnedRef.current = true;
      console.warn(
        '[waveform-playlist] getPlaybackTime called without engine. ' +
          'Falling back to manual elapsed time (loop wrapping will not work).'
      );
    }
    const elapsed = getAudioContextTime() - playbackStartTimeRef.current;
    return audioStartPositionRef.current + elapsed;
  }, [getAudioContextTime, engineRef]);

  // Pair-write helper for the dual-ref pattern. Storage stays raw on
  // `currentTimeRef`; display gets the guard-clamped raw version on `visualTimeRef`
  // (compensation happens in the animation loop via engine.getAudibleTime() while playing).
  // Use this at every pause/seek/stop/loop site — never assign one ref alone
  // (packages/browser/notes/playback-and-engine.md, "Playhead outputLatency
  // Compensation": "Display uses visualTimeRef").
  const setCurrentTimeRefs = useCallback((rawTime: number) => {
    currentTimeRef.current = rawTime;
    visualTimeRef.current = toVisualTime(rawTime);
  }, []);

  // Read the engine's scheduler lookahead (Tone adapter ~0.1s, native 0).
  // Exposed through EngineRefsContextValue so consumers (e.g., recording
  // live preview) compute audible-latency from the same source as the playhead.
  const getLookAhead = useCallback((): number => {
    return engineRef.current?.lookAhead ?? 0;
  }, [engineRef]);

  const getOutputLatency = useCallback((): number => {
    const audioCtx = adapterRef.current?.audioContext;
    return audioCtx && 'outputLatency' in audioCtx ? (audioCtx as AudioContext).outputLatency : 0;
  }, [adapterRef]);

  // A running take (#1294): what pauses or stops playback ends it, and nothing
  // moves the playhead while there is one.
  const { holdsPlayhead, isTakeRunning } = useRunningTake(arrangement, playbackRef);

  /**
   * Nothing is playing: a Stop leaves the cursor at `position`, and whatever
   * play ended earlier no longer says anything about it. Without this, Stop
   * (Escape) pressed while stopped sent the cursor back to an old play's
   * start. A paused play of an annotation is over too: the next Play is plain.
   */
  const restAtPosition = useCallback(
    (position: number) => {
      isSelectionPlayRef.current = false;
      playStartPositionRef.current = position;
      annotationPlayPausedRef.current = false;
    },
    [annotationPlayPausedRef]
  );

  // What a selection drag draws while nothing plays; its release is a
  // `setSelection`.
  const {
    target: selectionDragTarget,
    releaseCursor: releaseDragCursor,
    settleCursor: settleDragCursor,
    endHold: endDragHold,
  } = useSelectionDragTarget({
    isPlaying,
    isPlayheadHeld: holdsPlayhead,
    draw: (start, end) => {
      const stored = setSelectionEngine(start, end);
      if (stored === null) return;
      setCurrentTimeRefs(stored.start);
      setCurrentTime(stored.start);
    },
    holdSelection: () => {
      const start = selectionStartRef.current;
      const end = selectionEndRef.current;
      return () => setSelectionEngine(start, end);
    },
    holdCursor: () => {
      const cursor = currentTimeRef.current;
      return () => {
        setCurrentTimeRefs(cursor);
        setCurrentTime(cursor);
      };
    },
    restAtCursor: () => restAtPosition(currentTimeRef.current),
  });

  // Engine-initiated stop mirror (final-review CRITICAL 1, #608 follow-up).
  // EditorEngine self-stops when a bounded play(start, end) completes on
  // an adapter that reports onPlaybackEnded (Tone) — see engine CLAUDE.md
  // "onPlaybackEnded hook". That self-stop rewinds the engine's own current
  // time to its playStartPosition BEFORE the rAF loop's own end-of-playback
  // checks (below) can observe it, so the loop's `time >= playbackEndTimeRef`
  // comparison never fires — React isPlaying would stay true and the loop
  // spin forever at the rewound position. Mirroring the engine's 'stop'
  // event makes React follow ANY engine-initiated stop, closing that race.
  // The mirror rests the cursor at `playStartPositionRef`, where the play
  // began, and seeks the engine there: the engine rewound to where ITS play
  // began, which for a play resumed part-way (the selection, an annotation
  // paused and resumed) is the resume point (#851).
  //
  // Suppressed via suppressEngineStopMirrorRef around provider-initiated
  // engine.stop() calls that immediately seek/restart playback (play()) and
  // around a change of the running play (`changeRunningPlay`) — those set the
  // correct target position themselves; an unguarded mirror would clobber it mid-transition
  // with the pre-restart position. Stop paths that terminate playback
  // (stop(), the rAF loop's own annotation-end and bounded-end branches)
  // don't need suppression: they either write the identical value the
  // mirror would (all read playStartPositionRef), or run their own
  // setCurrentTimeRefs call synchronously right after this listener, which —
  // as plain refs, not batched state — simply overwrites the mirror's write
  // with no other code observing the transient value in between.
  const mirrorEngineStop = useCallback(
    (engine: EditorEngine) => {
      if (suppressEngineStopMirrorRef.current) return;
      setIsPlaying(false);
      stopAnimationFrameLoop();
      // A play that ends by itself returns the cursor to where it began, as
      // the loop's own end does (#851). Not the engine's position: the engine
      // rewound to where ITS play began, which for a play resumed part-way
      // (the selection, an annotation paused and resumed) is the resume
      // point, so the engine is moved to the same place.
      const stoppedAt = playStartPositionRef.current;
      engine.seek(stoppedAt);
      setCurrentTimeRefs(stoppedAt);
      setCurrentTime(stoppedAt);
      // A drag that is cancelled after this leaves the cursor here.
      releaseDragCursor();
      annotationPlaybackStopped();
      // A play that reached its end, or that the app stopped on the engine,
      // ends the take as `stop()` does (#1294).
      endTakes(arrangement);
    },
    [
      arrangement,
      setIsPlaying,
      stopAnimationFrameLoop,
      setCurrentTimeRefs,
      releaseDragCursor,
      annotationPlaybackStopped,
    ]
  );

  // The same for a pause: the app can pause the engine itself
  // (`useEngineRefs().playoutRef`), not only through `pause()`, and the
  // provider is paused then too, with the cursor where the engine paused
  // (#1297). `pause()` reaches this as well, and writes its own position after.
  const mirrorEnginePause = useCallback(
    (engine: EditorEngine) => {
      // Only a play that runs is paused; while nothing plays the cursor stays
      // (see `pause()`).
      if (!isPlayingRef.current) return;
      // A take cannot be paused: it ends, and playback stops (#1294).
      if (holdsPlayhead()) {
        playbackRef.current.stop();
        return;
      }
      // Play from the cursor carries on with a play of an annotation.
      if (playEndsWithAnnotationRef.current !== null) annotationPlayPausedRef.current = true;
      markPaused();
      stopAnimationFrameLoop();
      const pausedAt = engine.getCurrentTime();
      setCurrentTimeRefs(pausedAt);
      setCurrentTime(pausedAt);
    },
    [
      holdsPlayhead,
      isPlayingRef,
      playEndsWithAnnotationRef,
      annotationPlayPausedRef,
      markPaused,
      stopAnimationFrameLoop,
      setCurrentTimeRefs,
    ]
  );

  // What a new engine is given and how the provider follows it. The hooks
  // own selection, loop, selected track, zoom and master volume (#826); an
  // engine is given them when it is built (the zoom in its constructor) and
  // on every change after that, and none is read back from it.
  useLayoutEffect(() => {
    followersRef.current = {
      seed: (engine) => {
        engine.setSelection(selectionStartRef.current, selectionEndRef.current);
        engine.setLoopRegion(loopStartRef.current, loopEndRef.current);
        if (isLoopEnabledRef.current) engine.setLoopEnabled(true);
        engine.setMasterVolume(masterVolumeRef.current);
        if (selectedTrackIdRef.current) engine.selectTrack(selectedTrackIdRef.current);
        // A new engine is at 0: its own play starts at the cursor shown.
        if (currentTimeRef.current !== 0) engine.seek(currentTimeRef.current);
      },
      follow: (engine) => {
        engine.on('stop', () => mirrorEngineStop(engine));
        engine.on('pause', () => mirrorEnginePause(engine));
        engine.on('play', () => mirrorEnginePlayRef.current(engine));
        engine.on('adaptererror', (error) => reportAdapterError(onAdapterErrorRef.current, error));
      },
    };
  });

  // Animation loop
  const startAnimationLoop = useCallback(() => {
    const updateTime = () => {
      // Get current time from engine (auto-wraps at loop boundaries via Transport.seconds)
      const time = getPlaybackTime();
      currentTimeRef.current = time;

      // Compute visual time once — all visual consumers use this same value.
      // engine.getAudibleTime() subtracts outputLatency (hardware DAC delay)
      // and adapter.lookAhead (Tone.js Transport runs ~100ms ahead of audible),
      // holding at the play-start position during the pre-roll window. Native
      // adapters report lookAhead 0, so this is a near no-op there.
      const visualRaw = engineRef.current ? engineRef.current.getAudibleTime() : time;
      const visualTime = Number.isFinite(visualRaw) ? Math.max(0, visualRaw) : 0;
      visualTimeRef.current = visualTime;

      // Drive registered per-frame callbacks BEFORE stop checks so the
      // final frame renders at the correct stop position (not one frame behind).
      const sr = sampleRateRef.current;
      const spp = samplesPerPixelRef.current;
      const frameData: FrameData = {
        time,
        visualTime,
        sampleRate: sr,
        samplesPerPixel: spp,
      };
      const frame = animationFrameRef.current;
      runFrameCallbacks(frameData);
      // A callback paused, stopped or started playback: `time` is not where it
      // is any more, and the loop has ended or runs on in a new frame.
      if (animationFrameRef.current !== frame) return;

      // Annotations. The playing highlight follows the playhead; the
      // selection is the user's and is not written here (#1080). Only a play
      // of an annotation (`playAnnotation`) with continuous play off ends at
      // an annotation's end: any other play is not cut at annotation
      // boundaries. Continuous play switched on takes that end away (the effect
      // below).
      const playedAnnotationEnded = followAnnotations({
        annotations: getAnnotations(),
        lookup: annotationLookup,
        time,
        visualTime,
        playingId: playingAnnotationIdRef.current,
        endsAt: playEndsWithAnnotationRef.current === null ? null : playbackEndTimeRef.current,
        setPlayingAnnotationId,
      });
      if (playedAnnotationEnded) {
        // Stop at the end of the annotation that was played and return the
        // cursor to where playback started.
        if (engineRef.current) {
          engineRef.current.stop();
        }
        setIsPlaying(false);
        setCurrentTimeRefs(playStartPositionRef.current);
        setCurrentTime(playStartPositionRef.current);
        annotationPlaybackStopped();
        return;
      }

      // Automatic scroll: the shared visual time, so it lines up with the
      // playhead. Also on an empty timeline (a first take): the view is drawn
      // ahead of the playhead whatever the audio's length (#851).
      if (isAutomaticScrollRef.current) {
        // The cached list: an index loop makes nothing per frame.
        const views = getScrollContainers();
        for (let i = 0; i < views.length; i++) centrePlayhead(views[i], visualTime, sr, spp);
      }

      // Check if we've reached the playback end time (for selection playback)
      if (playbackEndTimeRef.current !== null && time >= playbackEndTimeRef.current) {
        // Stop playback at selection end (selection playback is separate from looping)
        if (engineRef.current) {
          engineRef.current.stop();
        }
        setIsPlaying(false);
        // A play that ends by itself returns the cursor to where it began (the
        // selection's start for the selection), the same as when the engine
        // ends the play itself (see the stop mirror): which of the two notices
        // the end first is a race on the Tone path, and they must not disagree.
        const endCursor = playStartPositionRef.current;
        setCurrentTimeRefs(endCursor);
        setCurrentTime(endCursor);
        playbackEndTimeRef.current = null; // Clear the end time
        annotationPlaybackStopped();
        return;
      }

      // Loop is handled natively by Tone.js Transport (Transport.loop/loopStart/loopEnd).
      // Transport.seconds auto-wraps at loop boundaries, so getPlaybackTime() returns
      // the correct position without manual detection here.

      // No stop at the end of the audio: playback rolls on until Stop (#851).
      startAnimationFrameLoop(updateTime);
    };
    startAnimationFrameLoop(updateTime);
  }, [
    setIsPlaying,
    samplesPerPixelRef,
    animationFrameRef,
    startAnimationFrameLoop,
    getPlaybackTime,
    setCurrentTimeRefs,
    annotationLookup,
    // Refs and stable functions from the shared provider hooks: they never
    // change, and are listed because the linter cannot see that.
    getAnnotations,
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    playEndsWithAnnotationRef,
    annotationPlaybackStopped,
    isAutomaticScrollRef,
    getScrollContainers,
    runFrameCallbacks,
    engineRef,
  ]);

  const stopAnimationLoop = stopAnimationFrameLoop;

  // Stops the engine for an immediate restart, without the stop mirror
  // (`mirrorEngineStop`). The flag is reset in `finally`: a stop that throws
  // (an adapter's stop or seek) would otherwise leave the mirror off for
  // every later stop. The throw goes on to the caller, which ends the play as
  // a refused one (`endRefusedPlay`).
  const stopEngineForRestart = useCallback((engine: EditorEngine) => {
    suppressEngineStopMirrorRef.current = true;
    try {
      engine.stop();
    } finally {
      suppressEngineStopMirrorRef.current = false;
    }
  }, []);

  // A play of the provider's own, without the play mirror (`mirrorEnginePlay`):
  // the caller writes the provider's state itself.
  const playEngine = useCallback((engine: EditorEngine, start: number, end?: number) => {
    isOwnEnginePlayRef.current = true;
    try {
      engine.play(start, end);
    } finally {
      isOwnEnginePlayRef.current = false;
    }
  }, []);

  // A play the engine refused to start (its adapter threw): nothing plays,
  // so nothing may still say it does. The transport shows stopped at once
  // (also to a second call in the same tick), the cursor state agrees with the time refs
  // the play already moved, and no end or annotation of that play is kept
  // (#827, #870). A take it ran with, or was to run with, ends as on a stop,
  // with the cursor where the play began (maintainer, #1294). The warning and
  // `onPlayRefused` come last, so a play the app starts from that callback is
  // not ended by this one. `stoppedQuietly`: the engine was stopped by the play,
  // the change or the stop it refused, without the stop mirror.
  const endRefusedPlay = useCallback(
    (err: unknown, refusedAt: number, stoppedQuietly = false) => {
      const isTake = holdsPlayhead();
      const position = isTake ? playStartPositionRef.current : refusedAt;
      const engine = engineRef.current;
      // Also after a quiet stop: one that threw left the adapter playing, with
      // the engine already reading as stopped.
      if (engine && (stoppedQuietly || engine.getState().isPlaying)) {
        try {
          stopEngineForRestart(engine);
        } catch (stopErr) {
          console.warn('[waveform-playlist] The engine could not be stopped: ' + String(stopErr));
        }
      }
      setIsPlaying(false);
      stopAnimationLoop();
      playbackEndTimeRef.current = null;
      isSelectionPlayRef.current = false;
      // The cursor rests here, and a Stop pressed now leaves it here.
      playStartPositionRef.current = position;
      setCurrentTimeRefs(position);
      setCurrentTime(position);
      // The engine went back to where the ended play began: it is moved to the
      // cursor, where a play of the app's on it starts (#1297). An adapter that failed can fail
      // here too; the first error is the one reported.
      try {
        engine?.seek(position);
      } catch (seekErr) {
        console.warn(
          '[waveform-playlist] The engine could not be moved to the cursor: ' + String(seekErr)
        );
      }
      annotationPlaybackStopped();
      if (isTake) endTakes(arrangement);
      console.warn('[waveform-playlist] Playback failed to start:', err);
      reportRefusedPlay(onPlayRefusedRef.current, err);
    },
    [
      arrangement,
      engineRef,
      holdsPlayhead,
      stopEngineForRestart,
      setIsPlaying,
      stopAnimationLoop,
      setCurrentTimeRefs,
      annotationPlaybackStopped,
    ]
  );

  // The end a play starts with, read when the engine starts and not when the
  // play was asked for: between the two, a play waits for the audio context or
  // for an engine being built, and continuous play switched on meanwhile takes
  // the end of a play of an annotation away, as it does during playback
  // (#1271). Any other bounded play keeps its end, the selection's included:
  // continuous play has no effect on it (see the effect below). A play of
  // an annotation ends where the annotation ends now, which may have been
  // edited meanwhile (#1295).
  const endAtStart = useCallback(
    (position: number, endTime: number | undefined): number | undefined => {
      if (endTime === undefined || playEndsWithAnnotationRef.current === null) return endTime;
      if (continuousPlayRef.current && !isSelectionPlayRef.current) {
        playEndsWithAnnotationRef.current = null;
        playbackEndTimeRef.current = null;
        return undefined;
      }
      const end = playedAnnotationEnd(endTime, position)?.end ?? endTime;
      playbackEndTimeRef.current = end;
      return end;
    },
    [continuousPlayRef, playEndsWithAnnotationRef, playedAnnotationEnd]
  );

  // Starts the engine for a play that was asked for. Returns false when its
  // annotation was moved ahead of its start while it waited: the play is over
  // before it began, and the cursor rests where it was to start.
  const startEngine = useCallback(
    (engine: EditorEngine, position: number, endTime: number | undefined): boolean => {
      const end = endAtStart(position, endTime);
      if (end !== endTime && end !== undefined && position >= end) {
        playbackEndTimeRef.current = null;
        engine.stop(); // the stop mirror ends the play
        return false;
      }
      playEngine(engine, position, end);
      return true;
    },
    [endAtStart, playEngine]
  );

  // A change of the play that runs, not a new one: the engine sends no 'play'
  // and no 'stop' for it, and the transport does not count in. One the engine
  // refused has stopped it, without the stop mirror, and ends as a refused play
  // at `position` (#870). Returns whether it plays on.
  const changeRunningPlay = useCallback(
    (change: () => void, position: number): boolean => {
      suppressEngineStopMirrorRef.current = true;
      try {
        change();
      } catch (err) {
        endRefusedPlay(err, position, true);
        return false;
      } finally {
        suppressEngineStopMirrorRef.current = false;
      }
      return true;
    },
    [endRefusedPlay]
  );

  // The running play goes on with another end, or none.
  const movePlayEnd = useCallback(
    (engine: EditorEngine, end: number | undefined): boolean => {
      playbackEndTimeRef.current = end ?? null;
      // The engine's time, not the last frame's: a tab in the background
      // draws no frames.
      return changeRunningPlay(() => engine.setPlayEnd(end), getPlaybackTime());
    },
    [changeRunningPlay, getPlaybackTime]
  );

  // Two jobs, during playback only:
  //  - restart the animation loop when playback starts and if its closure
  //    changes, so the running loop always has current values (its
  //    dependencies are stable today);
  //  - when continuous play is switched ON during a play of an annotation,
  //    take the end of the audio away, so it runs past the annotation. Any
  //    other play is left alone, as in `<daw-editor>`. Tied to that false ->
  //    true transition, not to the current value: this effect also runs when
  //    playback starts and when the loop is rebuilt.
  //
  // While the selection is what is playing, continuous play has no effect at
  // all: the loop does not cut playback at annotation boundaries (see the
  // loop), and the end stays.
  const prevContinuousPlayRef = useRef(continuousPlay);
  useEffect(() => {
    const dropsAnnotationEnd =
      continuousPlay &&
      !prevContinuousPlayRef.current &&
      !isSelectionPlayRef.current &&
      playEndsWithAnnotationRef.current !== null;
    prevContinuousPlayRef.current = continuousPlay;

    const engine = engineRef.current;
    if (!isPlaying || !animationFrameRef.current || !engine) return;
    // (A play that still waits has no frame: it reads the toggle when it
    // starts, `endAtStart`.)
    if (dropsAnnotationEnd) {
      // The ref says whether this is a play of an annotation: the
      // annotation may have been moved or removed since, and its end is
      // dropped all the same (and the loop's own end check with it, for
      // the rest of this play).
      playEndsWithAnnotationRef.current = null;
      if (!movePlayEnd(engine, undefined)) return;
    }
    stopAnimationLoop();
    startAnimationLoop();
  }, [
    continuousPlay,
    isPlaying,
    startAnimationLoop,
    stopAnimationLoop,
    animationFrameRef,
    playEndsWithAnnotationRef,
    engineRef,
    movePlayEnd,
  ]);

  // A play of an annotation ends where the annotation ends now (#1295): an
  // edit of its end during the play (an edge moved, a linked neighbour, an
  // Undo) moves the end of the audio too, and one that puts it at the playhead
  // or behind it stops playback. A play that still waits reads the end when it
  // starts (`endAtStart`), a paused one when it is carried on (`planPlay`).
  useEffect(() => {
    const engine = engineRef.current;
    const heldEnd = playbackEndTimeRef.current;
    if (!isPlayingRef.current || !engine || heldEnd === null) return;
    // It still waits for this engine.
    if (!engine.getState().isPlaying) return;
    const next = playedAnnotationEnd(heldEnd, getPlaybackTime());
    if (next === null || next.end === heldEnd) return;
    if (!next.isOver) {
      movePlayEnd(engine, next.end);
      return;
    }
    playbackEndTimeRef.current = null;
    try {
      engine.stop(); // the stop mirror ends the play, as at its end
    } catch (err) {
      endRefusedPlay(err, playStartPositionRef.current, true);
    }
  }, [
    annotations,
    engineRef,
    isPlayingRef,
    getPlaybackTime,
    playedAnnotationEnd,
    movePlayEnd,
    endRefusedPlay,
  ]);

  // Start a play that waited for an engine: playback a rebuild interrupted, or a
  // play() asked for while one was being built (#675). Runs when a freshly
  // built engine is assigned (and when play() asks for another run).
  useEffect(() => {
    // engineRef is null while a rebuild is in flight — the pending play
    // stays queued until the run triggered by engineEpoch.
    const engine = engineRef.current;
    const request = pendingResumeRef.current;
    if (!request || !engine) return;
    // Set once the request is taken off the slot, just before engine.play().
    let started = false;

    const resumePlayback = async () => {
      if (!audioInitializedRef.current) {
        // The request STAYS in the slot across this await, so whatever
        // happens meanwhile is unambiguous: stop()/pause()/a newer play()
        // replace or clear it, and if the engine is replaced, the new
        // engine's own run of this effect finds it still waiting.
        await engine.init();
        if (engineRef.current !== engine || pendingResumeRef.current !== request) {
          return;
        }
        audioInitializedRef.current = true;
      }

      // Read the request only now: setSelection may have re-pointed it (in
      // place, keeping its identity) while init() was pending.
      const { position, endTime } = request;
      playbackStartTimeRef.current = getAudioContextTime();
      audioStartPositionRef.current = position;

      pendingResumeRef.current = null;
      started = true;
      if (!startEngine(engine, position, endTime)) return;
      setIsPlaying(true);
      startAnimationLoop();
    };

    resumePlayback().catch((err) => {
      // A refusal is this request's only while it is still the one waiting
      // (or was just started) on the current engine: after a Stop, a newer
      // play or a newer engine took over, the refusal changes nothing.
      const ours =
        engineRef.current === engine && (started || pendingResumeRef.current === request);
      if (!ours) {
        console.warn('[waveform-playlist] Playback failed to start on a replaced request:', err);
        return;
      }
      // Ended as a refused play (#870), and taken off the slot: left there,
      // the next rebuild would start it with no Play pressed.
      pendingResumeRef.current = null;
      endRefusedPlay(err, request.position);
    });
  }, [
    startEngine,
    setIsPlaying,
    engineEpoch,
    startAnimationLoop,
    getAudioContextTime,
    engineRef,
    pendingResumeRef,
    audioInitializedRef,
    endRefusedPlay,
  ]);

  // What a play from `start` is: a play of an annotation carried on, the
  // selection's, or a plain one. Writes which annotation it ends with and
  // whether it is the selection's; returns its end, and where a Stop returns.
  const planPlay = useCallback(
    (start: number, playDuration: number | undefined, endsWithAnnotationId: string | null) => {
      // An open-ended play from the cursor (the Play button, Space, `play()`)
      // while a play of an annotation is paused carries on with that play:
      // it still ends at the annotation's end (maintainer, #1080). A Stop, a
      // seek or a cursor move has cleared the flag, and a play from another
      // position or with a length of its own is a plain play. The rule is
      // core's `resumesAnnotationPlay`, `<daw-editor>`'s too (#1082). A take
      // that begins has ended it (`restAtPosition`): an overdub is a plain
      // play (maintainer, #1082).
      settleDragCursor();
      const wasPaused = annotationPlayPausedRef.current;
      annotationPlayPausedRef.current = false;
      const pausedId = wasPaused ? playEndsWithAnnotationRef.current : null;
      const pausedAnnotation =
        pausedId !== null ? annotationLookup.byId(getAnnotations(), pausedId) : undefined;
      const resumesAnnotation =
        pausedAnnotation !== undefined &&
        resumesAnnotationPlay({
          pausedAnnotation,
          start: start,
          cursor: currentTimeRef.current,
          hasEnd: playDuration !== undefined,
          continuousPlay: continuousPlayRef.current,
        });
      playEndsWithAnnotationRef.current = resumesAnnotation ? pausedId : endsWithAnnotationId;
      const endTime = resumesAnnotation
        ? pausedAnnotation.end
        : playDuration !== undefined
          ? start + playDuration
          : undefined;

      // Is this the highlighted selection being played? (core's rule,
      // `<daw-editor>`'s too) During a take it is a plain play: a Stop returns
      // to where the take began (maintainer, #1294).
      const selectionStartNow = selectionStartRef.current;
      isSelectionPlayRef.current =
        !resumesAnnotation &&
        !holdsPlayhead() &&
        isSelectionPlay({
          start: start,
          end: endTime,
          selectionStart: selectionStartNow,
          selectionEnd: selectionEndRef.current,
        });
      // Where a Stop (or the play finishing) returns the cursor. For the
      // selection that is its start even when this play resumed part-way in:
      // otherwise the cursor would land back inside the selection and every
      // later Play would repeat only the tail.
      // A resumed play of an annotation is the same play: where it began stays.
      const playStartPosition = isSelectionPlayRef.current
        ? selectionStartNow
        : resumesAnnotation
          ? playStartPositionRef.current
          : start;
      return { endTime, playStartPosition };
    },
    [
      holdsPlayhead,
      settleDragCursor,
      playEndsWithAnnotationRef,
      annotationPlayPausedRef,
      continuousPlayRef,
      annotationLookup,
      getAnnotations,
      selectionStartRef,
      selectionEndRef,
    ]
  );

  // The app can start the engine itself (`useEngineRefs().playoutRef`), after
  // its own pause for example: the provider plays then too, as after `play()`
  // from there (#1297). An end given to the engine is the engine's to keep: its
  // stop is mirrored.
  const mirrorEnginePlay = (engine: EditorEngine) => {
    if (isOwnEnginePlayRef.current) return;
    // Exactly where it starts: the adapter's clock may have moved on.
    const start = engine.getState().currentTime;
    const { endTime, playStartPosition } = planPlay(start, undefined, null);
    // A play that waits for an engine or the audio context is replaced.
    ++playRequestIdRef.current;
    pendingResumeRef.current = null;
    playStartPositionRef.current = playStartPosition;
    playbackEndTimeRef.current = endTime ?? null;
    setCurrentTimeRefs(start);
    playbackStartTimeRef.current = getAudioContextTime();
    audioStartPositionRef.current = start;
    setIsPlaying(true);
    startAnimationLoop();
  };
  // Read by the engine's listener, which outlives the render that added it.
  const mirrorEnginePlayRef = useRef(mirrorEnginePlay);
  useLayoutEffect(() => {
    mirrorEnginePlayRef.current = mirrorEnginePlay;
  });

  // Playback controls
  // `endsWithAnnotationId`: the annotation this play is a play OF, which
  // only `playAnnotation` passes.
  const startPlay = useCallback(
    async (
      startTime: number | undefined,
      playDuration: number | undefined,
      endsWithAnnotationId: string | null
    ) => {
      // Before the first ready of this mount nothing plays and nothing is
      // queued (#812): no ref, no request id, no pending resume is touched.
      if (refusePlayBeforeFirstReady()) return;
      const actualStartTime = startTime ?? currentTimeRef.current;
      // A start that is not a finite time, or a length that leaves the end
      // NaN, plays nothing and changes nothing (#954). The computed values
      // are tested: from plain JavaScript an argument can be anything.
      if (!Number.isFinite(actualStartTime)) return;
      if (playDuration !== undefined && Number.isNaN(actualStartTime + playDuration)) return;
      const { endTime, playStartPosition } = planPlay(
        actualStartTime,
        playDuration,
        endsWithAnnotationId
      );
      const requestId = ++playRequestIdRef.current;

      const engine = engineRef.current;
      if (!engine) {
        // The engine is being built. Queue the play: the
        // resume effect starts it when the new engine is assigned. isPlaying
        // stays false until audio actually starts (#675).
        if (engineBuildInFlightRef.current) {
          playStartPositionRef.current = playStartPosition;
          setCurrentTimeRefs(actualStartTime);
          playbackEndTimeRef.current = endTime ?? null;
          pendingResumeRef.current = { position: actualStartTime, endTime };
        } else if (holdsPlayhead()) {
          // The last build failed and was reported then. An overdub without its
          // playback is not recorded on.
          endRefusedPlay(new Error('There is no playback engine to play with.'), actualStartTime);
        }
        return;
      }
      // A direct play supersedes anything queued for a rebuild.
      pendingResumeRef.current = null;

      playStartPositionRef.current = playStartPosition;

      // Update currentTimeRef to match the actual start position
      // This ensures the animation loop starts from the correct position
      setCurrentTimeRefs(actualStartTime);

      // Stop existing playback and animation loop before restarting.
      // engine.stop() resets engine._currentTime to _playStartPosition (could be 0)
      // and sets _isPlaying=false. AnimatedPlayhead's RAF may fire during this
      // window and call engine.getCurrentTime() which would return 0.
      // The seek() immediately sets _currentTime to the intended start position,
      // preventing the cursor flash.
      // Suppressed: seek()+play() below immediately re-establish the correct
      // position — see suppressEngineStopMirrorRef declaration.
      try {
        stopEngineForRestart(engine);
        engine.seek(actualStartTime);
      } catch (err) {
        endRefusedPlay(err, actualStartTime, true);
        return;
      }
      stopAnimationLoop();

      // Record timing for accurate position tracking using the adapter's AudioContext
      const startTimeNow = getAudioContextTime();
      playbackStartTimeRef.current = startTimeNow;
      audioStartPositionRef.current = actualStartTime;

      // Set playback end time if playing with duration (e.g., selection playback)
      playbackEndTimeRef.current = endTime ?? null;

      // Don't set up playback complete callback for annotations
      // The animation loop handles stopping at annotation boundaries
      // This avoids callback timing issues when switching between annotations

      // What is started below. setSelection and seekTo change it IN PLACE while
      // the play waits for the audio context, as they do a play queued for an
      // engine.
      const starting: StartingPlay = { requestId, position: actualStartTime, endTime };

      // Ensure AudioContext is resumed (requires user gesture, no-op after first call).
      // Guarded by ref so subsequent plays skip the await entirely.
      if (!audioInitializedRef.current) {
        // A refused init() is judged as a finished one is, below: an obsolete
        // request ends with a warning only, one whose engine was replaced goes to
        // the replacement (a disposed engine may refuse for that reason
        // alone), and only then is it this play's refusal.
        let initError: { cause: unknown } | null = null;
        startingPlayRef.current = starting;
        try {
          await engine.init();
        } catch (err) {
          initError = { cause: err };
        }
        // A newer request that is starting has its own object there.
        if (startingPlayRef.current === starting) startingPlayRef.current = null;
        if (playRequestIdRef.current !== requestId) {
          // stop(), pause() or a newer play() happened while init() was
          // pending. This request is obsolete — starting it now would play
          // after the user's Stop, or over their newer request.
          if (initError) {
            console.warn(
              '[waveform-playlist] Playback failed to start on a replaced request:',
              initError.cause
            );
          }
          return;
        }
        if (engineRef.current !== engine) {
          // A rebuild disposed this engine while init() was pending. Hand the
          // play to its replacement instead of starting a dead engine — if
          // there is one: after a failed build nothing is coming, and a
          // stranded request would fire on some later, unrelated rebuild.
          if (engineRef.current) {
            pendingResumeRef.current = { position: starting.position, endTime: starting.endTime };
            // Already assigned, so its epoch run has passed — ask for another.
            bumpEngineEpoch();
          } else if (engineBuildInFlightRef.current) {
            pendingResumeRef.current = { position: starting.position, endTime: starting.endTime };
          }
          return;
        }
        if (initError) {
          endRefusedPlay(initError.cause, starting.position);
          return;
        }
        audioInitializedRef.current = true;
        // Where it starts now: setSelection or seekTo may have moved it.
        audioStartPositionRef.current = starting.position;
      }

      try {
        if (!startEngine(engine, starting.position, starting.endTime)) return;
      } catch (err) {
        // The engine.stop() above is suppressed (the mirror would otherwise
        // clear the flag before the seek that follows it), so nothing else
        // turns isPlaying off on this path: a restart that throws — a seek
        // or an annotation click while playing — would leave the transport
        // showing playback that is not running (#827).
        endRefusedPlay(err, starting.position);
        return;
      }
      setIsPlaying(true);
      startAnimationLoop();
    },
    [
      planPlay,
      holdsPlayhead,
      startEngine,
      setIsPlaying,
      stopEngineForRestart,
      startAnimationLoop,
      stopAnimationLoop,
      setCurrentTimeRefs,
      getAudioContextTime,
      engineRef,
      engineBuildInFlightRef,
      pendingResumeRef,
      audioInitializedRef,
      bumpEngineEpoch,
      refusePlayBeforeFirstReady,
      endRefusedPlay,
    ]
  );

  const play = useCallback(
    async (startTime?: number, playDuration?: number) => {
      if (holdsPlayhead()) {
        // During a take this is the play an overdub starts with: from the
        // cursor or not at all, and once (maintainer, #1294).
        if (startTime !== undefined && startTime !== currentTimeRef.current) return;
        if (playbackRef.current.isPlayingOrWaiting()) return;
      }
      await startPlay(startTime, playDuration, null);
    },
    [startPlay, holdsPlayhead]
  );

  const pausePlayback = useCallback(() => {
    // Cancels a play queued behind an engine rebuild or parked in init().
    pendingResumeRef.current = null;
    playRequestIdRef.current += 1;

    // With no engine (a rebuild is in flight) there is nothing to pause, but
    // the UI state must still change: playback that was running when the
    // rebuild began leaves isPlaying true until its resume, which was just
    // cancelled. Hold the cursor where it is.
    const engine = engineRef.current;
    // While the engine plays, its clock is the position (it wraps at loop
    // boundaries). Otherwise the cursor is: a click or a seekTo while stopped
    // moves only the cursor, and every path that stops, pauses or seeks the
    // engine writes the cursor too (#1086).
    const pauseTime = engine?.getState().isPlaying ? getPlaybackTime() : currentTimeRef.current;

    // A play of an annotation that is running is paused here: Play from the
    // cursor carries on with it. A pause while already paused changes nothing.
    if (isPlayingRef.current && playEndsWithAnnotationRef.current !== null) {
      annotationPlayPausedRef.current = true;
    }

    const wasPlaying = engine?.getState().isPlaying;
    engine?.pause();
    // A play that was still waiting has moved the cursor, not the engine.
    if (!wasPlaying) engine?.seek(pauseTime);
    markPaused();
    stopAnimationLoop();

    // Update to the calculated pause position
    setCurrentTimeRefs(pauseTime);
    setCurrentTime(pauseTime);
  }, [
    isPlayingRef,
    markPaused,
    stopAnimationLoop,
    getPlaybackTime,
    setCurrentTimeRefs,
    engineRef,
    pendingResumeRef,
    annotationPlayPausedRef,
    playEndsWithAnnotationRef,
  ]);

  const stopPlayback = useCallback(() => {
    settleDragCursor();
    // Cancels a play queued behind an engine rebuild or parked in init().
    pendingResumeRef.current = null;
    playRequestIdRef.current += 1;

    // No engine while a rebuild is in flight — the UI state still resets
    // (see pause()).
    // The engine's 'stop' reaches the stop mirror, which moves the engine to
    // where the play began (the engine itself rewinds to where ITS play
    // began: the resume point for a play resumed part-way).
    engineRef.current?.stop();
    setIsPlaying(false);
    stopAnimationLoop();

    // Return cursor to where playback started (Audacity-style)
    setCurrentTimeRefs(playStartPositionRef.current);
    setCurrentTime(playStartPositionRef.current);
    // The selection stays: it is the user's (#1080).
    annotationPlaybackStopped();
  }, [
    setIsPlaying,
    stopAnimationLoop,
    annotationPlaybackStopped,
    setCurrentTimeRefs,
    engineRef,
    pendingResumeRef,
    settleDragCursor,
  ]);

  // An engine that throws on the stop has failed: what it played is over.
  const stopPlaybackOfTake = useCallback(() => {
    try {
      stopPlayback();
    } catch (err) {
      endRefusedPlay(err, playStartPositionRef.current, true);
    }
  }, [stopPlayback, endRefusedPlay]);

  useLayoutEffect(() => {
    playbackRef.current = {
      isPlayingOrWaiting: () =>
        isPlayingRef.current ||
        pendingResumeRef.current !== null ||
        startingPlayRef.current?.requestId === playRequestIdRef.current,
      position: () => (isPlayingRef.current ? getPlaybackTime() : currentTimeRef.current),
      sampleRate: () => sampleRateRef.current,
      samplesPerPixel: () => samplesPerPixel,
      stop: stopPlaybackOfTake,
      restAtCursor: () => {
        settleDragCursor();
        restAtPosition(currentTimeRef.current);
      },
    };
  });
  const stop = useCallback(() => {
    // Not one the app starts from `onPlayRefused`, when this stop fails.
    const { takes } = arrangement;
    if (holdsPlayhead()) stopPlaybackOfTake();
    else stopPlayback();
    endTakes(arrangement, takes);
  }, [holdsPlayhead, stopPlaybackOfTake, stopPlayback, arrangement]);
  // A take cannot be paused: a pause ends it, as a stop does (maintainer, #1294).
  const pause = useCallback(() => {
    if (holdsPlayhead()) stop();
    else pausePlayback();
  }, [holdsPlayhead, stop, pausePlayback]);

  /**
   * The play that is running or waiting is, from here on, one that starts at
   * `position` and ends at `endTime`. Whatever bounded play it was (a
   * selection, an annotation) is over, so nothing of it may outlive it: its
   * end stopped playback at once when the new position was past it, the
   * annotation it ended with did the same through the loop's
   * stop-at-annotation-end, and its play-start position is where a later Stop
   * would have returned the cursor.
   */
  const replaceBoundedPlay = useCallback(
    (position: number, endTime: number | undefined) => {
      playbackEndTimeRef.current = endTime ?? null;
      isSelectionPlayRef.current = endTime !== undefined;
      playStartPositionRef.current = position;
      playEndsWithAnnotationRef.current = null;
    },
    [playEndsWithAnnotationRef]
  );

  /**
   * A play that has been asked for and has not started, behind an engine
   * rebuild or waiting for the audio context (the first one), starts at
   * `position` instead. The request is changed IN PLACE: a resume parked in
   * init() recognises its request by identity, and a new object would strand
   * it (#675, rule 4). The caller does not touch the engine then, which would
   * start the play twice. Returns whether there was one.
   */
  const redirectWaitingPlay = useCallback(
    (position: number, endTime: number | undefined): boolean => {
      const starting = startingPlayRef.current;
      const waiting =
        pendingResumeRef.current ??
        (starting?.requestId === playRequestIdRef.current ? starting : null);
      if (!waiting) return false;
      waiting.position = position;
      waiting.endTime = endTime;
      replaceBoundedPlay(position, endTime);
      return true;
    },
    [pendingResumeRef, replaceBoundedPlay]
  );

  // The running play goes on from `position`, as a plain one ending at `end`:
  // the audio is scheduled anew there, and it is no new play (no count-in).
  const movePlay = useCallback(
    (engine: EditorEngine, position: number, end: number | undefined) => {
      // Its start first: a refused one ends it, and a later Stop returns to
      // where it began, not to the play it replaced.
      replaceBoundedPlay(position, end);
      const goesOn = changeRunningPlay(() => {
        engine.seek(position);
        engine.setPlayEnd(end);
      }, position);
      if (!goesOn) return;
      // When and where it started, as `play()` says it: `useEngineRefs()`
      // hands these two to consumers (a custom readout or playhead).
      playbackStartTimeRef.current = getAudioContextTime();
      audioStartPositionRef.current = position;
      // The loop from here: a frame callback may have moved the play, and the
      // time of its frame says nothing about it now.
      startAnimationLoop();
    },
    [replaceBoundedPlay, changeRunningPlay, getAudioContextTime, startAnimationLoop]
  );

  // Seek to a specific time - works whether playing or stopped
  const seekTo = useCallback(
    (time: number) => {
      // The timeline has no end (#851): any finite time from 0 on is a
      // position, past the audio included. A time that is not a finite
      // number (NaN, an infinity, or `undefined` from plain JavaScript)
      // changes nothing, as `<daw-editor>.seekTo` (#954).
      if (!Number.isFinite(time) || holdsPlayhead()) return;
      releaseDragCursor();
      const clampedTime = Math.max(0, time);

      // Update the current time state
      setCurrentTimeRefs(clampedTime);
      setCurrentTime(clampedTime);
      // A seek ends a paused play of an annotation (a running one goes on
      // below as a plain play).
      annotationPlayPausedRef.current = false;

      // A play that has not started yet starts there, with no end, as a
      // running one goes on from there.
      if (redirectWaitingPlay(clampedTime, undefined)) return;
      const engine = engineRef.current;
      if (isPlayingRef.current && engine) {
        movePlay(engine, clampedTime, undefined);
      } else {
        // Stopped or paused: the cursor was moved here, so a later Stop
        // leaves it here (#726), as a click does (setSelection). The engine
        // is moved too: a play() of the app's on it starts there (#1297).
        playStartPositionRef.current = clampedTime;
        engine?.seek(clampedTime);
      }
    },
    [
      holdsPlayhead,
      movePlay,
      engineRef,
      isPlayingRef,
      setCurrentTimeRefs,
      annotationPlayPausedRef,
      redirectWaitingPlay,
      releaseDragCursor,
    ]
  );

  // Selection — wraps hook setter with playback side-effects (provider concern).
  const setSelection = useCallback(
    (requestedStart: number, requestedEnd: number) => {
      // The pair as the selection state stored it: in order, each 0 or
      // later. The cursor, the play-start position and what plays are taken
      // from it, never from the arguments, so they agree with the highlight
      // also for a reversed pair (a start typed after the end, #825). A
      // refused pair (a time that is not finite) changes nothing, playback
      // included.
      // The cursor goes to a new selection, so there is none during a take.
      if (holdsPlayhead()) return;
      const stored = setSelectionEngine(requestedStart, requestedEnd);
      if (stored === null) return;
      endDragHold();
      const { start } = stored;
      setCurrentTimeRefs(start);
      setCurrentTime(start);

      // What playback does from here, if it is running or queued. A new
      // highlighted range is played start to end, as the Play button would
      // (looping on: open-ended, the transport's loop handles the bounds). A
      // plain cursor move carries on open-ended from the new position. Core's
      // rule, `<daw-editor>`'s too.
      const endTime = newSelectionPlayEnd(stored, isLoopEnabledRef.current);

      // A play that has not started yet follows the selection too. The
      // selected annotation is not part of a play and stays.
      if (redirectWaitingPlay(start, endTime)) return;

      if (!isPlayingRef.current) {
        restAtPosition(start);
        engineRef.current?.seek(start); // as in seekTo
        return;
      }

      if (engineRef.current) movePlay(engineRef.current, start, endTime);
    },
    [
      holdsPlayhead,
      movePlay,
      isPlayingRef,
      setSelectionEngine,
      setCurrentTimeRefs,
      isLoopEnabledRef,
      redirectWaitingPlay,
      restAtPosition,
      endDragHold,
      engineRef,
    ]
  );

  // Context values, grouped by how often their fields change (#768). A
  // subscription is to a whole value, so a field belongs with the fields that
  // change when it does: a component that reads `sampleRate` must not render
  // on every step of a volume slider.

  // Changes on play, pause and stop, and at the first ready (`canPlay`). Not
  // on a seek: the resting cursor position has its own context (#740).
  const isPlayingValue: IsPlayingContextValue = useMemo(
    () => ({ isPlaying, canPlay }),
    [isPlaying, canPlay]
  );
  const playbackPhaseValue: PlaybackPhaseContextValue = useMemo(
    () => ({ phase: playbackPhase, isTakeRunning }),
    [playbackPhase, isTakeRunning]
  );

  // Refs and stable functions: these two values never change. The first is
  // the part the MediaElement provider has too (#688).
  const refsValue: PlaybackRefsContextValue = useMemo(
    () => ({
      currentTimeRef,
      visualTimeRef,
      registerFrameCallback,
      unregisterFrameCallback,
    }),
    [currentTimeRef, visualTimeRef, registerFrameCallback, unregisterFrameCallback]
  );

  const engineRefsValue: EngineRefsContextValue = useMemo(
    () => ({
      playbackStartTimeRef,
      audioStartPositionRef,
      getPlaybackTime,
      getAudioContextTime,
      getLookAhead,
      getOutputLatency,
      playoutRef: engineRef,
    }),
    [
      playbackStartTimeRef,
      audioStartPositionRef,
      getPlaybackTime,
      getAudioContextTime,
      getLookAhead,
      getOutputLatency,
      engineRef,
    ]
  );

  const loopValue: LoopContextValue = useMemo(
    () => ({ isLoopEnabled, loopStart, loopEnd }),
    [isLoopEnabled, loopStart, loopEnd]
  );

  const selectedTrackIdValue: SelectedTrackIdContextValue = useMemo(
    () => ({ selectedTrackId }),
    [selectedTrackId]
  );

  const { canUndo, canRedo } = view;
  const undoRedoValue: UndoRedoContextValue = useMemo(
    () => ({ canUndo, canRedo }),
    [canUndo, canRedo]
  );

  // Its own context: these two change on every pointer move of a selection
  // drag (#733).
  const selectionValue: SelectionContextValue = useMemo(
    () => ({ selectionStart, selectionEnd }),
    [selectionStart, selectionEnd]
  );

  // Their own contexts too (#740): the resting cursor position changes on
  // every seek and on every pointer move of a leftward selection drag; the
  // playing annotation changes at every annotation boundary during playback.
  const currentTimeValue: CurrentTimeContextValue = useMemo(() => ({ currentTime }), [currentTime]);

  const setCurrentTimeControl = useCallback(
    (time: number) => {
      if (holdsPlayhead()) return;
      releaseDragCursor();
      // A cursor move ends a paused play of an annotation.
      annotationPlayPausedRef.current = false;
      setCurrentTimeRefs(time);
      setCurrentTime(time);
    },
    [holdsPlayhead, setCurrentTimeRefs, annotationPlayPausedRef, releaseDragCursor]
  );

  // What a click on an annotation does (#686). A play of the annotation's
  // length, so the audio ends on the sample; with continuous play on, an
  // open-ended one. Continuous play is read when the click happens, so the
  // function never changes.
  const playAnnotation = useCallback(
    (annotation: AnnotationData) => {
      // Before the first ready the click does nothing, highlight included.
      if (refusePlayBeforeFirstReady()) return;
      // Nor during a take: it would move the playhead (#1294).
      if (holdsPlayhead()) return;
      setActiveAnnotationId(annotation.id);
      const endsWithAnnotation = !continuousPlayRef.current;
      const playDuration = endsWithAnnotation ? annotation.end - annotation.start : undefined;
      const started = startPlay(
        annotation.start,
        playDuration,
        endsWithAnnotation ? annotation.id : null
      );
      started.catch((err) => {
        console.warn(
          '[waveform-playlist] Failed to start playback for annotation ' +
            annotation.id +
            ': ' +
            String(err)
        );
      });
    },
    [startPlay, setActiveAnnotationId, continuousPlayRef, refusePlayBeforeFirstReady, holdsPlayhead]
  );

  // The actions both providers have (#688). Changes only with the
  // `annotationStore` prop.
  const controlsValue: PlaybackControlsContextValue = useMemo(
    () => ({
      play,
      pause,
      stop,
      seekTo,
      setSelection,
      setTimeFormat,
      setAutomaticScroll,
      getScrollContainers,
      registerScrollContainer,
      getViewNumber,
      setContinuousPlay,
      setAnnotationsEditable,
      setLinkEndpoints,
      annotationPreview,
      annotationStore,
      setActiveAnnotationId,
      playAnnotation,
    }),
    [
      play,
      pause,
      stop,
      seekTo,
      setSelection,
      setTimeFormat,
      setAutomaticScroll,
      getScrollContainers,
      registerScrollContainer,
      getViewNumber,
      setContinuousPlay,
      setAnnotationsEditable,
      setLinkEndpoints,
      annotationPreview,
      annotationStore,
      setActiveAnnotationId,
      playAnnotation,
    ]
  );

  // The actions only the multitrack editor has. Changes only with the values
  // of the `zoomLevels` prop (`zoom.zoomIn` and `zoom.zoomOut` read them).
  const editorControlsValue: EditorControlsContextValue = useMemo(
    () => ({
      setCurrentTime: setCurrentTimeControl,

      // Track controls (the arrangement's mix and order)
      setTrackMute: editing.setTrackMute,
      setTrackSolo: editing.setTrackSolo,
      setTrackVolume: editing.setTrackVolume,
      setTrackPan: editing.setTrackPan,
      setTrackPanLaw: editing.setTrackPanLaw,
      reorderTrack: editing.reorderTrack,
      setTrackDragPreview,
      setSelectedTrackId: setSelectedTrackIdControl,

      // Zoom
      zoomIn: zoom.zoomIn,
      zoomOut: zoom.zoomOut,

      // Master volume
      setMasterVolume,

      // Loop controls
      setLoopEnabled,
      setLoopRegion,
      setLoopRegionFromSelection,
      clearLoopRegion,

      // Undo/redo (the arrangement's history)
      undo: editing.undo,
      redo: editing.redo,
    }),
    [
      setCurrentTimeControl,
      editing.setTrackMute,
      editing.setTrackSolo,
      editing.setTrackVolume,
      editing.setTrackPan,
      editing.setTrackPanLaw,
      editing.reorderTrack,
      setTrackDragPreview,
      setSelectedTrackIdControl,
      zoom.zoomIn,
      zoom.zoomOut,
      setMasterVolume,
      setLoopEnabled,
      setLoopRegion,
      setLoopRegionFromSelection,
      clearLoopRegion,
      editing.undo,
      editing.redo,
    ]
  );

  const viewValue: AudioSettingsContextValue = useMemo(
    () => ({
      sampleRate,
      mono,
    }),
    [sampleRate, mono]
  );

  const settingsValue: DisplaySettingsContextValue = useMemo(
    () => ({ timeFormat, isAutomaticScroll }),
    [timeFormat, isAutomaticScroll]
  );

  const zoomValue: ZoomContextValue = useMemo(
    () => ({ samplesPerPixel, canZoomIn: zoom.canZoomIn, canZoomOut: zoom.canZoomOut }),
    [samplesPerPixel, zoom.canZoomIn, zoom.canZoomOut]
  );

  // Changes on every clip operation (a trim once, on release: its moves are
  // the trim preview, #812), on a zoom (the peaks are computed per zoom
  // level) and when audio arrives for a clip.
  const { peaksDataArray, trackStates } = view;
  const timelineValue: TimelineContextValue = useMemo(
    () => ({ tracks, peaksDataArray, duration, isReady }),
    [tracks, peaksDataArray, duration, isReady]
  );

  // Changes on every mute, solo, volume or pan change.
  const mixerValue: MixerContextValue = useMemo(
    () => ({ trackStates, masterVolume }),
    [trackStates, masterVolume]
  );

  // Changes on every drag-over of a track reorder.
  const reorderPreviewValue: TrackReorderPreviewContextValue = useMemo(
    () => ({ trackDragPreview }),
    [trackDragPreview]
  );

  // Outermost: the values that change least. The order has no effect on
  // behaviour (every value is committed together); it is for reading.
  // The two MediaElement-only contexts are blocked: inside this provider
  // `usePlaybackRate()` must not reach a MediaElement provider further out.
  return (
    <ThemeProvider theme={mergedTheme}>
      {/* One device pixel ratio for the whole app under this provider: the view
          and SpectrogramProvider read it, and follow its changes (#998). */}
      <DevicePixelRatioProvider>
        <PlaybackRateContext value={BLOCKED}>
          <MediaElementTrackContext value={BLOCKED}>
            <ArrangementContext value={arrangement}>
              <PlaybackRefsContext value={refsValue}>
                <EngineRefsContext value={engineRefsValue}>
                  <PlayoutAdapterContext value={adapterRef}>
                    <SelectionDragContext value={selectionDragTarget}>
                      <DragGuardContext value={dragGuard}>
                        <TrackUseContext value={trackUse}>
                          <TrimPreviewContext value={trimPreview}>
                            <TrimPreviewPeaksContext value={trimPreviewPeaks}>
                              <PlaybackControlsContext value={controlsValue}>
                                <EditorControlsContext value={editorControlsValue}>
                                  <AudioSettingsContext value={viewValue}>
                                    <DisplaySettingsContext value={settingsValue}>
                                      <ZoomContext value={zoomValue}>
                                        <UndoRedoContext value={undoRedoValue}>
                                          <SelectedTrackIdContext value={selectedTrackIdValue}>
                                            <SelectedRowContext value={selectedTrackIdValue}>
                                              <LoopContext value={loopValue}>
                                                <AnnotationOptionsContext
                                                  value={annotationOptionsValue}
                                                >
                                                  <AnnotationsContext value={annotationsValue}>
                                                    <IsPlayingContext value={isPlayingValue}>
                                                      <PlaybackPhaseContext
                                                        value={playbackPhaseValue}
                                                      >
                                                        <ActiveAnnotationContext
                                                          value={activeAnnotationValue}
                                                        >
                                                          <AnnotationTabStopContext
                                                            value={annotationTabStopValue}
                                                          >
                                                            <CurrentTimeContext
                                                              value={currentTimeValue}
                                                            >
                                                              <SelectionContext
                                                                value={selectionValue}
                                                              >
                                                                <TrackReorderPreviewContext
                                                                  value={reorderPreviewValue}
                                                                >
                                                                  <MixerContext value={mixerValue}>
                                                                    <TimelineContext
                                                                      value={timelineValue}
                                                                    >
                                                                      <RecordingTrackContext
                                                                        value={
                                                                          editing.recordingTrack
                                                                        }
                                                                      >
                                                                        {children}
                                                                      </RecordingTrackContext>
                                                                    </TimelineContext>
                                                                  </MixerContext>
                                                                </TrackReorderPreviewContext>
                                                              </SelectionContext>
                                                            </CurrentTimeContext>
                                                          </AnnotationTabStopContext>
                                                        </ActiveAnnotationContext>
                                                      </PlaybackPhaseContext>
                                                    </IsPlayingContext>
                                                  </AnnotationsContext>
                                                </AnnotationOptionsContext>
                                              </LoopContext>
                                            </SelectedRowContext>
                                          </SelectedTrackIdContext>
                                        </UndoRedoContext>
                                      </ZoomContext>
                                    </DisplaySettingsContext>
                                  </AudioSettingsContext>
                                </EditorControlsContext>
                              </PlaybackControlsContext>
                            </TrimPreviewPeaksContext>
                          </TrimPreviewContext>
                        </TrackUseContext>
                      </DragGuardContext>
                    </SelectionDragContext>
                  </PlayoutAdapterContext>
                </EngineRefsContext>
              </PlaybackRefsContext>
            </ArrangementContext>
          </MediaElementTrackContext>
        </PlaybackRateContext>
      </DevicePixelRatioProvider>
    </ThemeProvider>
  );
};
