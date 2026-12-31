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
import {
  announceArrangement,
  endTakes,
  songTempoOf,
  type Arrangement,
  type EditorEngine,
} from '@waveform-playlist/engine';
import {
  DEFAULT_ZOOM_LEVELS,
  isPlayingOrStarting,
  type AnnouncementText,
  type Announcer,
  type Fade,
  type MidiNoteData,
  type PixelAtBeat,
  type TimelineAxisKind,
} from '@waveform-playlist/core';
import { DevicePixelRatioProvider, MusicalTimeContext, type WaveformTheme } from './ui/index';
import { useMusicalTime } from './hooks/useMusicalTime';
import type { CreateAdapter } from './playout/createAdapter';
import type { TrackDragPreview } from './utils/trackOrderPreview';
import { reportAdapterError } from './utils/reportAdapterError';
import { reportRefusedPlay } from './utils/reportRefusedPlay';
import { takeZoom } from './utils/axisSamples';
import { drawnSamplesPerPixel } from './utils/samplesPerPixelProp';
import { drawnAxisKind } from './utils/timelineAxisProp';
import type { PanLaw, PeakData, ClipId } from '@waveform-playlist/core';
import type { AnnotationStore } from '@waveform-playlist/core';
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
import {
  useAnnotationState,
  type AnnotationListProp,
} from './providerInternals/useAnnotationState';
import { useAnnotationSeconds } from './providerInternals/useAnnotationSeconds';
import { useFrameCallbacks } from './providerInternals/useFrameCallbacks';
import { useScrollFollow } from './providerInternals/useScrollFollow';
import { useMergedTheme } from './providerInternals/useMergedTheme';
import { useZoomAnchor } from './providerInternals/zoomAnchor';
import { useTrimPreview } from './providerInternals/useTrimPreview';
import { useEngineLifetime } from './providerInternals/useEngineLifetime';
import { useArrangementView } from './providerInternals/useArrangementView';
import { useReadyOnce } from './providerInternals/useReadyOnce';
import { useArrangementEditing } from './providerInternals/useArrangementEditing';
import { useClipEditing, type ClipEditingHandle } from './providerInternals/useClipEditing';
import { useRunningTake } from './providerInternals/useRunningTake';
import { AnnouncementRegions, useAnnouncer } from './providerInternals/useAnnouncer';
import { usePlayback, usePlayer } from './providerInternals/usePlayback';
import { createDragGuard } from './providerInternals/dragGuard';
import { useArrangementKey } from './providerInternals/arrangementIdentity';

// Types
/**
 * What one clip is drawn from.
 *
 * `isPlaceholder` is true for the record of a clip whose audio or notes are still loading
 * (`placeholderPeaks`): it is drawn without drag or trim handles, and there is
 * NO clip for it in `useTimeline().tracks`, so look it up by `clipId`,
 * never by position. Every other record has it false.
 */
export interface ClipPeaks {
  clipId: ClipId;
  /** The clip's own name (`TrackClip.name`), as given; the header shows it first. */
  clipName?: string;
  /**
   * The name of the clip's track, as given. A clip header shows the clip's
   * name, else this, else the untitled word (core's `shownClipName`).
   */
  trackName: string;
  peaks: PeakData;
  /**
   * Where the clip starts on the timeline, in samples at the provider's rate
   * (`useAudioSettings().sampleRate`). A whole number, but not with
   * `timelineAxis={beatsAxis}`, where a clip on a bar line is drawn on the line's
   * pixel. The clip itself holds seconds (`start`).
   */
  startSample: number;
  /** How long the clip is on the timeline, in samples at the provider's rate. */
  durationSamples: number;
  fadeIn?: Fade;
  fadeOut?: Fade;
  midiNotes?: readonly MidiNoteData[];
  /**
   * Where the beats of a MIDI clip are drawn: the pixel, from the clip's left
   * edge, of a beat counted from where its notes begin. Give it to `SmartChannel`
   * with `midiNotes`. The same function until the clip, the zoom or the tempo
   * changes.
   */
  pixelAtBeat?: PixelAtBeat;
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
  AnnouncerContext,
  AnnotationTabStopContext,
  ArrangementContext,
  AnnotationOptionsContext,
  AnnotationsContext,
  CurrentTimeContext,
  EditorControlsContext,
  EngineRefsContext,
  PlayoutAdapterContext,
  SongTempoContext,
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
  TimelineAxisContext,
  ZoomContext,
  SelectedTrackIdContext,
  SelectedRowContext,
  SelectionContext,
  TrackReorderPreviewContext,
  TrimPreviewContext,
  DragGuardContext,
  ScrollHoldContext,
  TrackUseContext,
  ClipListContext,
  SelectedClipIdContext,
  RecordingTrackContext,
  PeaksOptionsContext,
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
  type SelectedClipIdContextValue,
  type ClipListWiring,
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
   * view option: the provider computes the peaks with it. Bars average the
   * channels' lowest and highest values; the line at the closest zooms is
   * their true mix.
   */
  mono?: boolean;
  /**
   * Whether peaks are generated from the audio of a clip that was given some
   * (its `waveformData`). Off (the default), the clip is drawn only from those:
   * scaled to the clip when they are at another sample rate than the
   * AudioContext, and blank at a zoom finer than they reach. On, generated ones
   * replace peaks at another rate as soon as they are ready, and serve the zooms
   * that peaks at the context's rate do not reach. Can be changed at any time.
   */
  regeneratePeaks?: boolean;
  /**
   * The zoom level the provider starts at, in samples per pixel (default
   * 1024). The initial value only: afterwards the provider owns the level,
   * which `useEditorControls().zoomIn()` / `zoomOut()` change. A later change
   * of this prop is not followed. A value that is not a finite number above 0
   * starts at 1024, with a warning.
   */
  samplesPerPixel?: number;
  /**
   * What is spaced evenly along the timeline: time (core's `timeAxis`, the default),
   * or the bars, with `timelineAxis={beatsAxis}` from `@waveform-playlist/core`. With
   * even bars a clip is wider over a slower tempo, `samplesPerPixel` is the zoom at
   * 120 bpm, and the clips of an audio track without a `timebase` keep their beat
   * when the tempo changes. Anything else draws even time, with a warning.
   */
  timelineAxis?: TimelineAxisKind;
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
   * The provider publishes what it holds and keeps no copy; it writes one
   * thing, the seconds of beat-based annotations at the arrangement's tempo
   * (#1099). Without it there are no annotations.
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
   *  rebuilt engine. Also for a Stop, a Pause, a seek or a selection the
   *  engine throws on, playing or not, and for a `play()` after a later
   *  engine could not be built. A take that runs then has ended and is
   *  saved. The cause is the audio context that cannot start
   *  (`init()` throws) or the adapter (its `play()`, `stop()`, `seek()` or
   *  `setPlayEnd()`). Receives the engine's error after the
   *  provider has ended the play in its own state: a `play()` from the
   *  callback starts a new play, and the `isPlaying` components read turns
   *  false with the next render. The cursor is where the play was to
   *  start or go on; when the engine throws on a Pause, or on continuous play
   *  switched on, it is where playback was. The playlist still works. `play()`
   *  itself resolves. Not called for a play that a newer request replaced. Read when called. */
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
   *  the provider uses the rate of the adapter's `AudioContext`. Without it, the
   *  rate of the audio the tracks hold is assumed, else 48000. Pre-computed
   *  peaks (.dat files) are drawn at once when it matches their rate; peaks at
   *  another rate are drawn scaled to fill the clip. To ask the Tone.js engine
   *  for a rate, pass `sampleRate` to `useToneAdapter`. */
  sampleRate?: number;
  /** Makes the playout adapter of each engine, which the provider owns and
   *  disposes. It may return a promise. The provider loads no engine of its
   *  own: for the Tone.js engine pass `useToneAdapter()` from
   *  `@dawcore/react/tone-adapter`, which loads `tone` only when
   *  the engine is built. A new function builds a new engine, so keep it
   *  stable (`useCallback` around an arrow written in the component). */
  createAdapter: CreateAdapter;
  /**
   * The words announced to a screen reader when something happened that is not
   * where the focus is: an edit, an undo, a stop, a finished export, a failure
   * (core's `AnnouncementText`). A key left out is said in English; a function
   * that returns `''` silences its message. Read for each message. Announce
   * something of your own with `useAnnounce()`.
   */
  announcementText?: Partial<AnnouncementText>;
  children: ReactNode;
}

export const WebAudioProvider: React.FC<WebAudioProviderProps> = (props) => {
  // A new arrangement object is a new playlist: everything below mounts again.
  const key = useArrangementKey(props.arrangement);
  // The arrangements this mount has announced ready (#1203): kept above the
  // key, so a change back to one of them announces nothing, as <daw-editor>.
  const [announced] = useState(() => new WeakSet<Arrangement>());
  // The live regions stay in the page for another arrangement: what the app
  // announces as it hands that one in is said.
  const announcer = useAnnouncer(props.announcementText);
  return (
    <>
      <ProviderOnArrangement key={key} {...props} announced={announced} announcer={announcer} />
      <AnnouncementRegions announcer={announcer} />
    </>
  );
};

/** What a new engine is given and how the provider follows it; set after the hooks that own it. */
interface EngineFollowers {
  seed: (engine: EditorEngine) => void;
  follow: (engine: EditorEngine) => void;
}

interface ProviderOnArrangementProps extends WebAudioProviderProps {
  /** The arrangements announced ready by this provider's mount. */
  announced: WeakSet<Arrangement>;
  announcer: Announcer;
}

const ProviderOnArrangement: React.FC<ProviderOnArrangementProps> = (props) => {
  const {
    arrangement,
    mono = false,
    regeneratePeaks = false,
    samplesPerPixel: samplesPerPixelProp,
    timelineAxis: timelineAxisProp,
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
    announcer,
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
    scrollHold,
  } = useScrollFollow(automaticScroll);
  // Components register per-frame DOM updates here instead of running their
  // own rAF loops; the single loop below drives them all.
  const { registerFrameCallback, unregisterFrameCallback, runFrameCallbacks } = useFrameCallbacks();

  const { animationFrameRef, startAnimationFrameLoop, stopAnimationFrameLoop } =
    useAnimationFrameLoop();
  // What a screen reader is told follows the arrangement, so an engine that is
  // built again says nothing.
  useLayoutEffect(() => announceArrangement(arrangement, announcer), [arrangement, announcer]);

  // Asked by the frame loop, which is made before the clips' editing.
  const clipEditingRef = useRef<ClipEditingHandle | null>(null);
  const isClipHeld = useCallback(() => (clipEditingRef.current?.heldClipId ?? null) !== null, []);
  // Stopped, waiting to play, playing or paused, and where the cursor rests:
  // one owner (#1341). What it asks of the engine is `usePlayer`, below.
  const {
    playback,
    phase: playbackPhase,
    isPlaying,
    isStarting,
    currentTime,
    currentTimeRef,
    visualTimeRef,
    playerRef,
    drawDragCursor,
    dropDragCursor,
    takesChanged,
    play,
    playAnnotation,
    pause,
    stop,
    seekTo,
  } = usePlayback({
    scrollHold,
    isClipHeld,
    announcer,
    annotationStore,
    annotations,
    getAnnotations,
    annotationLookup,
    continuousPlay,
    continuousPlayRef,
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    setActiveAnnotationId,
    animationFrameRef,
    startAnimationFrameLoop,
    stopAnimationFrameLoop,
    runFrameCallbacks,
    isAutomaticScrollRef,
    getScrollContainers,
  });
  // Live track-reorder drag preview (view-level only; see the "Track
  // Reordering" section of packages/react/notes/track-controls-and-reorder.md).
  // Set by ClipInteractionProvider's onDragOver, cleared on drag end/cancel.
  // The committed order is untouched until drop.
  const [trackDragPreview, setTrackDragPreview] = useState<TrackDragPreview | null>(null);

  // Refs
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
  // The zoom outside render. `useZoomControls` owns it and is its only
  // writer; it is made here because the engine's lifetime, set up first,
  // builds each engine with it.
  // Read once: the prop is the level the provider starts at.
  const [initialSamplesPerPixel] = useState(() =>
    drawnSamplesPerPixel(samplesPerPixelProp, 'WebAudioProvider')
  );
  const zoomSamplesPerPixelRef = useRef(initialSamplesPerPixel);
  const axisKind = drawnAxisKind(timelineAxisProp, 'WebAudioProvider');
  // A play that ran, or waited for this engine, has failed: no engine is
  // coming, and nothing starts by itself after a later build (maintainer, D3).
  const onBuildFailure = useCallback(() => playback.send({ type: 'playerFailed' }), [playback]);
  // A rebuild, a hidden `<Activity>` or an unmount: what plays goes on in the next engine.
  const onEngineLeaves = useCallback(() => playback.send({ type: 'playerReplaced' }), [playback]);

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
    adapterSource,
    nextEngine,
    isEngineAttached,
    sampleRate,
    isSampleRateKnown,
  } = useEngineLifetime({
    arrangement,
    createAdapter,
    props,
    sampleRateProp,
    zoomLevels: stableZoomLevels,
    samplesPerPixelRef: zoomSamplesPerPixelRef,
    audioTimebase: axisKind.timebase,
    seedEngine,
    onEngine,
    onEngineLeaves,
    onErrorRef,
    onBuildFailure,
  });

  // Zoom, master volume, selection, loop and the selected track: each hook
  // owns its value, engine or not, and hands it to the engine there is (#826).
  const { timeFormat, setTimeFormat } = useTimeFormat();
  const zoom = useZoomControls({
    engineRef,
    samplesPerPixelRef: zoomSamplesPerPixelRef,
    zoomLevels: stableZoomLevels,
  });
  const { samplesPerPixel } = zoom;
  // Where everything is drawn: made for the tempos of the song that is.
  const musicalTime = useMusicalTime(arrangement);
  const { tempos } = musicalTime;
  const axis = useMemo(
    () => axisKind.create({ tempos, sampleRate, samplesPerPixel }),
    [axisKind, tempos, sampleRate, samplesPerPixel]
  );
  const { masterVolume, setMasterVolume, masterVolumeRef } = useMasterVolume({
    engineRef,
    initialVolume: 1.0,
  });
  const {
    selectionStart,
    selectionEnd,
    setSelection: setSelectionEngine,
    holdSelection,
    followTempo: followTempoWithSelection,
    selectionStartRef,
    selectionEndRef,
  } = useSelectionState({ engineRef });
  // The committed axis for the animation loop. A zoom change keeps a
  // point of the view in place: the hovering pointer, else the selection,
  // else the cursor, else the centre (#828; `zoomAnchorX`).
  const getZoomAnchorTimes = useCallback(
    () => ({
      selectionStart: selectionStartRef.current,
      selectionEnd: selectionEndRef.current,
      cursorTime: visualTimeRef.current,
    }),
    [selectionStartRef, selectionEndRef, visualTimeRef]
  );
  const axisRef = useZoomAnchor({
    getScrollContainers,
    containerDocuments,
    axis,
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
    seedLoop,
  } = useLoopState({ engineRef, arrangement });
  const [songTempo, onTempoChange] = useMemo(
    () =>
      [
        () => songTempoOf(arrangement),
        (listener: () => void) =>
          arrangement.subscribe((change) => {
            if (change?.type === 'recompute') listener();
          }),
      ] as const,
    [arrangement]
  );
  useAnnotationSeconds({ annotationStore, tempo: songTempo, onTempoChange });
  const {
    selectedTrackId,
    setSelectedTrackId: setSelectedTrackIdControl,
    selectedTrackIdRef,
    selectedClipId,
    setSelectedClipId,
    lastSelectedClipIdRef,
    trackUse,
  } = useSelectedTrack({ engineRef, arrangement });

  // Everything the provider publishes about the tracks, derived from the
  // arrangement during render and never written back (#812).
  const view = useArrangementView(arrangement, {
    axis,
    mono,
    regeneratePeaks,
    isRateKnown: isSampleRateKnown,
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
    peaksCacheRef: view.peaksCacheRef,
  });

  // The mixer setters, reorder, undo and redo: all
  // through the arrangement, engine or not.
  const [dragGuard] = useState(() => createDragGuard(zoomSamplesPerPixelRef));
  const editing = useArrangementEditing(arrangement, dragGuard);
  // Moves and trims without a drag (#1113), drawn as a drag's preview is.
  const clipEditing = useClipEditing({
    arrangement,
    preview: trimPreview,
    dragGuard,
    announcer,
    axis,
  });
  useLayoutEffect(() => {
    clipEditingRef.current = clipEditing;
  }, [clipEditing]);
  const clipListWiring = useMemo<ClipListWiring>(
    () => ({ editing: clipEditing, lastSelectedClipIdRef }),
    [clipEditing, lastSelectedClipIdRef]
  );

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

  // Read the engine's scheduler lookahead (Tone adapter ~0.1s, native 0).
  // Exposed through EngineRefsContextValue so consumers (e.g., recording
  // live preview) compute audible-latency from the same source as the playhead.
  const getLookAhead = useCallback((): number => {
    return engineRef.current?.lookAhead ?? 0;
  }, [engineRef]);

  const getOutputLatency = useCallback((): number => {
    return engineRef.current?.outputLatency ?? 0;
  }, [engineRef]);

  // A running take (#1294): what pauses or stops playback ends it, and nothing
  // moves the playhead while there is one.
  const { holdsPlayhead, isTakeRunning } = useRunningTake(arrangement, {
    isPlayingOrStarting: () => isPlayingOrStarting(playback.getSnapshot()),
    subscribe: playback.subscribe,
    position: () =>
      playback.getSnapshot().kind === 'playing' ? getPlaybackTime() : currentTimeRef.current,
    sampleRate,
    samplesPerPixel: takeZoom(axis, view.peaksOptions.zoom),
    audioTimebase: axis.timebase,
    takesChanged,
    followTempo(moved) {
      followTempoWithSelection(moved);
      playback.send({ type: 'tempoChanged', moved });
    },
  });

  // What a selection drag draws while nothing plays; its release is a
  // `setSelection`.
  const { target: selectionDragTarget, endHold: endDragHold } = useSelectionDragTarget({
    isPlayheadHeld: holdsPlayhead,
    drawSelection: (start, end) => setSelectionEngine(start, end)?.start ?? null,
    holdSelection,
    drawCursor: drawDragCursor,
    dropCursor: dropDragCursor,
  });

  // The engines whose `init()` has finished. A running audio context does not
  // say it: Tone's adapter throws on a play before its own `init()`.
  const [initialised] = useState(() => new WeakSet<EditorEngine>());
  /** When and where what plays was started, for a custom readout or playhead. */
  const noteStart = (from: number) => {
    playbackStartTimeRef.current = getAudioContextTime();
    audioStartPositionRef.current = from;
  };
  /** Not when the app has played the engine again meanwhile: that play stays where it began. */
  const place = (at: number) => {
    const engine = engineRef.current;
    if (engine && !engine.getState().isPlaying) engine.seek(at);
  };
  usePlayer(playerRef, {
    position: () => engineRef.current?.getCurrentTime() ?? null,
    facts() {
      const engine = engineRef.current;
      return {
        isReady:
          engine !== null &&
          initialised.has(engine) &&
          adapterRef.current?.audioContext.state === 'running',
        canPlay: arrangement.canPlay,
        isTakeRunning: holdsPlayhead(),
        isLooping: isLoopEnabledRef.current,
        selection: { start: selectionStartRef.current, end: selectionEndRef.current },
      };
    },
    refusesPlay: refusePlayBeforeFirstReady,
    async prepare() {
      const engine = await nextEngine();
      // Resumes the audio context, which needs a user's gesture (Tone's adapter
      // does that once: its later `init()` does nothing).
      await engine.init();
      initialised.add(engine);
    },
    start: (from, end) => engineRef.current?.play(from, end),
    move(to, end) {
      engineRef.current?.seek(to);
      engineRef.current?.setPlayEnd(end);
      noteStart(to);
    },
    setEnd: (end) => engineRef.current?.setPlayEnd(end),
    pause: () => engineRef.current?.pause(),
    silence(at) {
      try {
        engineRef.current?.stop();
      } finally {
        place(at);
      }
    },
    place,
    endTakes: () => endTakes(arrangement),
    readFrame() {
      // The engine's time wraps at the loop's end. `getAudibleTime()` is what
      // is heard: it holds at the start of a play until the first sound.
      const time = getPlaybackTime();
      const audible = engineRef.current?.getAudibleTime() ?? time;
      return {
        time,
        visualTime: Number.isFinite(audible) ? Math.max(0, audible) : 0,
        axis: axisRef.current,
      };
    },
    refused(error) {
      console.warn('[waveform-playlist] Playback failed:', error);
      reportRefusedPlay(onPlayRefusedRef.current, error);
    },
  });

  // What a new engine is given and how the provider follows it. The hooks
  // own selection, loop, selected track, zoom and master volume (#826); an
  // engine is given them when it is built (the zoom in its constructor) and
  // on every change after that, and none is read back from it.
  useLayoutEffect(() => {
    followersRef.current = {
      seed: (engine) => {
        engine.setSelection(selectionStartRef.current, selectionEndRef.current);
        seedLoop(engine);
        engine.setMasterVolume(masterVolumeRef.current);
        if (selectedTrackIdRef.current) engine.selectTrack(selectedTrackIdRef.current);
        // A new engine is at 0: its own play starts at the cursor.
        const { cursor } = playback.getSnapshot();
        if (cursor !== 0) engine.seek(cursor);
      },
      follow: (engine) => {
        // What the app does with the engine itself (#1297), and the engine's own
        // end of a play. A disposed engine says nothing.
        engine.on('stop', (how) => playback.send({ type: 'engineStopped', ...how }));
        engine.on('pause', () => playback.send({ type: 'enginePaused' }));
        engine.on('play', () => {
          // Exactly where it starts: the adapter's clock may have moved on.
          const from = engine.getState().currentTime;
          noteStart(from);
          playback.send({ type: 'enginePlayed', from });
        });
        engine.on('adaptererror', (error) => reportAdapterError(onAdapterErrorRef.current, error));
      },
    };
  });

  const setSelection = useCallback(
    (requestedStart: number, requestedEnd: number) => {
      // The cursor goes to a new selection, so there is none during a take.
      if (holdsPlayhead()) return;
      // The pair as it was stored (in order, each 0 or later), never the
      // arguments: what plays agrees with the highlight (#825). A refused pair
      // changes nothing.
      const stored = setSelectionEngine(requestedStart, requestedEnd);
      if (stored === null) return;
      endDragHold();
      playback.send({ type: 'select', ...stored });
      dropDragCursor();
    },
    [holdsPlayhead, setSelectionEngine, endDragHold, playback, dropDragCursor]
  );

  // Context values, grouped by how often their fields change (#768). A
  // subscription is to a whole value, so a field belongs with the fields that
  // change when it does: a component that reads `sampleRate` must not render
  // on every step of a volume slider.

  // Changes when a play is asked for, on play, pause and stop, and at the first ready (`canPlay`). Not
  // on a seek: the resting cursor position has its own context (#740).
  const isPlayingValue: IsPlayingContextValue = useMemo(
    () => ({ isPlaying, isStarting, canPlay }),
    [isPlaying, isStarting, canPlay]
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

  const selectedClipIdValue: SelectedClipIdContextValue = useMemo(
    () => ({ selectedClipId }),
    [selectedClipId]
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
      // Track controls (the arrangement's mix and order)
      setTrackMute: editing.setTrackMute,
      setTrackSolo: editing.setTrackSolo,
      setTrackVolume: editing.setTrackVolume,
      setTrackPan: editing.setTrackPan,
      setTrackPanLaw: editing.setTrackPanLaw,
      reorderTrack: editing.reorderTrack,
      setTrackDragPreview,
      setSelectedTrackId: setSelectedTrackIdControl,
      setSelectedClipId,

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
      editing.setTrackMute,
      editing.setTrackSolo,
      editing.setTrackVolume,
      editing.setTrackPan,
      editing.setTrackPanLaw,
      editing.reorderTrack,
      setTrackDragPreview,
      setSelectedTrackIdControl,
      setSelectedClipId,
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
            <MusicalTimeContext value={musicalTime}>
              <SongTempoContext value={songTempo}>
                <ArrangementContext value={arrangement}>
                  <AnnouncerContext value={announcer}>
                    <PlaybackRefsContext value={refsValue}>
                      <EngineRefsContext value={engineRefsValue}>
                        <PlayoutAdapterContext value={adapterSource}>
                          <SelectionDragContext value={selectionDragTarget}>
                            <DragGuardContext value={dragGuard}>
                              <ScrollHoldContext value={scrollHold}>
                                <TrackUseContext value={trackUse}>
                                  <ClipListContext value={clipListWiring}>
                                    <TrimPreviewContext value={trimPreview}>
                                      <TrimPreviewPeaksContext value={trimPreviewPeaks}>
                                        <PeaksOptionsContext value={view.peaksOptions}>
                                          <PlaybackControlsContext value={controlsValue}>
                                            <EditorControlsContext value={editorControlsValue}>
                                              <AudioSettingsContext value={viewValue}>
                                                <DisplaySettingsContext value={settingsValue}>
                                                  <ZoomContext value={zoomValue}>
                                                    <TimelineAxisContext value={axis}>
                                                      <UndoRedoContext value={undoRedoValue}>
                                                        <SelectedTrackIdContext
                                                          value={selectedTrackIdValue}
                                                        >
                                                          <SelectedClipIdContext
                                                            value={selectedClipIdValue}
                                                          >
                                                            <SelectedRowContext
                                                              value={selectedTrackIdValue}
                                                            >
                                                              <LoopContext value={loopValue}>
                                                                <AnnotationOptionsContext
                                                                  value={annotationOptionsValue}
                                                                >
                                                                  <AnnotationsContext
                                                                    value={annotationsValue}
                                                                  >
                                                                    <IsPlayingContext
                                                                      value={isPlayingValue}
                                                                    >
                                                                      <PlaybackPhaseContext
                                                                        value={playbackPhaseValue}
                                                                      >
                                                                        <ActiveAnnotationContext
                                                                          value={
                                                                            activeAnnotationValue
                                                                          }
                                                                        >
                                                                          <AnnotationTabStopContext
                                                                            value={
                                                                              annotationTabStopValue
                                                                            }
                                                                          >
                                                                            <CurrentTimeContext
                                                                              value={
                                                                                currentTimeValue
                                                                              }
                                                                            >
                                                                              <SelectionContext
                                                                                value={
                                                                                  selectionValue
                                                                                }
                                                                              >
                                                                                <TrackReorderPreviewContext
                                                                                  value={
                                                                                    reorderPreviewValue
                                                                                  }
                                                                                >
                                                                                  <MixerContext
                                                                                    value={
                                                                                      mixerValue
                                                                                    }
                                                                                  >
                                                                                    <TimelineContext
                                                                                      value={
                                                                                        timelineValue
                                                                                      }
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
                                                          </SelectedClipIdContext>
                                                        </SelectedTrackIdContext>
                                                      </UndoRedoContext>
                                                    </TimelineAxisContext>
                                                  </ZoomContext>
                                                </DisplaySettingsContext>
                                              </AudioSettingsContext>
                                            </EditorControlsContext>
                                          </PlaybackControlsContext>
                                        </PeaksOptionsContext>
                                      </TrimPreviewPeaksContext>
                                    </TrimPreviewContext>
                                  </ClipListContext>
                                </TrackUseContext>
                              </ScrollHoldContext>
                            </DragGuardContext>
                          </SelectionDragContext>
                        </PlayoutAdapterContext>
                      </EngineRefsContext>
                    </PlaybackRefsContext>
                  </AnnouncerContext>
                </ArrangementContext>
              </SongTempoContext>
            </MusicalTimeContext>
          </MediaElementTrackContext>
        </PlaybackRateContext>
      </DevicePixelRatioProvider>
    </ThemeProvider>
  );
};
