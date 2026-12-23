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
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { resolveMediaElementPlayout } from './playout/resolveMediaElementPlayout';
import type {
  MediaElementTrackContextValue,
  PlaybackRateContextValue,
} from './contexts/mediaElementContexts';
import {
  fadeProblem,
  isSelectionPlay,
  newSelectionPlayEnd,
  resumesAnnotationPlay,
  type WaveformDataObject,
} from '@waveform-playlist/core';
import { DevicePixelRatioProvider, type WaveformTheme } from '@waveform-playlist/ui-components';
import type { AnnotationData, AnnotationStore } from '@waveform-playlist/core';
import { extractPeaksFromWaveformData } from './waveformDataLoader';
import type WaveformData from 'waveform-data';
import type { FadeConfig, PeakData } from '@waveform-playlist/core';
import type { ClipPeaks, TrackClipPeaks } from './WebAudioProvider';
import { useAnimationFrameLoop } from './hooks/useAnimationFrameLoop';
import { drawnSamplesPerPixel } from './utils/samplesPerPixelProp';
import { reportRefusedPlay } from './utils/reportRefusedPlay';
import { requestedSelection } from './utils/requestedSelection';
import { callReadyCallback } from './providerInternals/callReadyCallback';
import { playableRate } from './utils/playbackRateProp';
import { followAnnotations } from './providerInternals/followAnnotations';
import {
  useAnnotationState,
  type AnnotationListProp,
} from './providerInternals/useAnnotationState';
import { useFrameCallbacks } from './providerInternals/useFrameCallbacks';
import { centrePlayhead, useScrollFollow } from './providerInternals/useScrollFollow';
import { useZoomAnchor } from './providerInternals/zoomAnchor';
import { useMergedTheme } from './providerInternals/useMergedTheme';
import { usePlaybackPhase } from './providerInternals/usePlaybackPhase';
import { usePausedAnnotationMark } from './providerInternals/usePausedAnnotationMark';
import { SelectionDragContext, useSelectionDragTarget } from './hooks/useSelectionDragTarget';
import { useTimeFormat } from './hooks/useTimeFormat';
import { useShallowStable } from './hooks/useShallowStable';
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
  MEDIA_ELEMENT_TRACK_ID,
  SelectionContext,
  TrackReorderPreviewContext,
  TrimPreviewContext,
  RecordingTrackContext,
  DragGuardContext,
  TrackUseContext,
  TrimPreviewPeaksContext,
  UndoRedoContext,
  type CurrentTimeContextValue,
  type IsPlayingContextValue,
  type PlaybackPhaseContextValue,
  type PlaybackControlsContextValue,
  type PlaybackRefsContextValue,
  type DisplaySettingsContextValue,
  type AudioSettingsContextValue,
  type ZoomContextValue,
  type SelectionContextValue,
} from './contexts/providerContexts';
import {
  PLAYBACK_RATE_RULE,
  isPositiveFinite,
  numberUnder,
  shownValue,
} from '@waveform-playlist/core';

/** Nothing is selected: a mount, and new audio (#1298). */
const NO_SELECTION: SelectionContextValue = { selectionStart: 0, selectionEnd: 0 };
// The one row of the view is always drawn as selected. One object, so the
// context value never changes.
const ONLY_ROW_SELECTED = { selectedTrackId: MEDIA_ELEMENT_TRACK_ID };

// Configuration for a single media element track
export interface MediaElementTrackConfig {
  /** Audio source URL or Blob URL */
  source: string;
  /** Pre-computed waveform data (required for visualization) */
  waveformData: WaveformDataObject;
  /** Track name for display */
  name?: string;
  /** Fade in configuration (requires audioContext on provider); its duration is seconds of the media, at any playback rate */
  fadeIn?: FadeConfig;
  /** Fade out configuration (requires audioContext on provider); its duration is seconds of the media, at any playback rate */
  fadeOut?: FadeConfig;
}

export interface MediaElementProviderProps {
  /** Single track configuration with source URL and waveform data */
  track: MediaElementTrackConfig;
  /** Samples per pixel (the zoom level; default 1024). Followed: a new value
   *  redraws the waveform at it, keeping one point of the view in place: a
   *  pointer hovering over the timeline, else a selected range on screen that
   *  does not fill the view, else the cursor on screen, else the centre. A value
   *  finer than the waveform data (its `scale`) is drawn at the data's own
   *  resolution, which `useZoom().samplesPerPixel` reports. A value that is
   *  not a finite number above 0 is drawn as 1024, with a warning. There is
   *  no zoom control under this provider, so the prop is the only place the
   *  level is set. */
  samplesPerPixel?: number;
  /** Playback rate (default 1). Any finite number (text read by HTML's float
   *  rules, as `<daw-player playback-rate>` reads it) is handed to the audio
   *  element, which decides which rates it plays (`HTMLMediaElement.playbackRate`):
   *  a rate it refuses plays at the rate it had, with a warning, and
   *  `usePlaybackRate()` reports the rate that plays. A value that is not a
   *  finite number plays at 1, with a warning. The user's `setPlaybackRate`
   *  overrides it; a later change of this prop overrides that, until they
   *  choose again. */
  playbackRate?: number;
  /** Whether to preserve pitch when changing playback rate (default: true).
   *  Set to false when using an external pitch processor like SoundTouch. */
  preservesPitch?: boolean;
  /** Whether automatic scroll (the view keeps the playhead centred during
   *  playback) starts on; default false. The initial value only: afterwards
   *  the provider owns the setting, which `usePlaybackControls().setAutomaticScroll`
   *  (or the `AutomaticScrollCheckbox`) changes. A later change of this prop
   *  is not followed. */
  automaticScroll?: boolean;
  /** Theme configuration */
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
   * AudioContext for Web Audio routing (fades, effects).
   * When provided, audio routes through Web Audio nodes:
   *   HTMLAudioElement → MediaElementSourceNode → fadeGain → volumeGain → destination
   *
   * Without this, playback uses HTMLAudioElement directly (no fades or effects).
   * Each provider instance should use its own AudioContext or share one —
   * createMediaElementSource() is called once per audio element.
   */
  audioContext?: AudioContext;
  /** Called when the media element has loaded its metadata (it knows its
   *  length and can be played and seeked), once per player. */
  onReady?: () => void;
  /** Called when playout initialization fails (e.g. a missing optional peer,
   *  a throwing `createPlayout`, or an `addTrack` error) and when the media
   *  element reports an error (a source that cannot be loaded or decoded),
   *  and when `onReady` throws (the player is ready all the same). The
   *  provider already logs the error; use this to surface it in your UI. */
  onError?: (err: Error) => void;
  /** Called when the browser refuses to start a play (most often a play
   *  without a user gesture). Receives the browser's error after the provider
   *  has ended the play in its own state: a `play()` from the callback starts
   *  a new play, and the `isPlaying` components read turns false with the
   *  next render. The cursor stays where it was. Read when called: a new
   *  function identity does not recreate the player. */
  onPlayRefused?: (error: Error) => void;
  /** Factory for a custom MediaElement playout. When omitted, the bundled engine
   *  (@waveform-playlist/media-element-playout) is dynamically imported. A
   *  custom playout must implement `on()` and emit `loadedmetadata`: the
   *  provider is not ready until it does. */
  createPlayout?: () => MediaElementPlayout;
  children: ReactNode;
}

/**
 * MediaElementProvider
 *
 * A simplified playlist provider for single-track playback using HTMLAudioElement.
 * Key features:
 * - Pitch-preserving playback rate (any rate the audio element plays)
 * - Pre-computed peaks visualization (no AudioBuffer needed)
 * - Simpler API than full WebAudioProvider
 *
 * Use this for:
 * - Language learning apps (speed control)
 * - Podcast players
 * - Single-track audio viewers
 *
 * For multi-track editing, use WebAudioProvider instead.
 */
/**
 * The waveform data's own samples per pixel, the finest zoom its peaks can be
 * drawn at; 0 (no limit) when it cannot be read. The peak extraction reads
 * the same data, warns that it failed and draws an empty row, so the error is
 * reported there and not twice.
 */
function dataSamplesPerPixel(data: WaveformDataObject): number {
  try {
    const scale = data.scale;
    return isPositiveFinite(scale) ? scale : 0;
  } catch {
    return 0;
  }
}

export const MediaElementProvider: React.FC<MediaElementProviderProps> = ({
  track,
  samplesPerPixel: samplesPerPixelProp,
  playbackRate: playbackRateProp,
  preservesPitch = true,
  automaticScroll = false,
  theme: userThemeProp,
  annotationStore,
  annotationList,
  audioContext,
  onReady,
  onError,
  onPlayRefused,
  createPlayout,
  children,
}) => {
  const mergedTheme = useMergedTheme(userThemeProp);
  // The speed the prop asks for, or 1 for one that cannot be played (#954).
  const initialPlaybackRate = playableRate(playbackRateProp);

  // State
  // Stopped, playing or paused (#726): `isPlaying` is derived, and Stop reads the phase.
  const {
    phase: playbackPhase,
    isPlaying,
    isPlayingRef,
    setIsPlaying,
    markPaused: pausePlayback,
    endPlayKeepingPause,
  } = usePlaybackPhase();
  // The latest committed callback, read when a refusal arrives: not a
  // dependency of the init effect, so a new identity does not recreate the
  // player (as `onReady` and `onError` do).
  const onPlayRefusedRef = useRef(onPlayRefused);
  useLayoutEffect(() => {
    onPlayRefusedRef.current = onPlayRefused;
  });
  const [currentTime, setCurrentTime] = useState(0);
  const [isReady, setIsReady] = useState(false);
  const [playbackRate, setPlaybackRateState] = useState(initialPlaybackRate);
  // The latest instruction wins: the `playbackRate` prop when it changes, or
  // what the user chose with `setPlaybackRate` since. A changed prop becomes
  // the state here, during render (the "derive state from a prop" pattern),
  // so the speed select never shows a speed other than the one playing.
  const [ratePropSeen, setRatePropSeen] = useState(initialPlaybackRate);
  if (!Object.is(ratePropSeen, initialPlaybackRate)) {
    setRatePropSeen(initialPlaybackRate);
    setPlaybackRateState(initialPlaybackRate);
  }
  // The same speed for a player that arrives later (see the init effect).
  // Written by `setPlaybackRate`, and by the layout effect below for a prop
  // VALUE it has not applied yet. Not on every run: the effect also runs
  // again with the same prop (a StrictMode remount, a revealed `<Activity>`),
  // and it runs after a child's layout effect of the same commit; none of
  // those is a new instruction, and each would put the prop's speed back
  // over one that was chosen since. A layout effect, for two reasons: a
  // render React discards leaves nothing here that never committed, and it
  // runs before any child's passive effect of the same commit, so a child
  // that sets a speed in answer to a prop change (restoring a saved one) is
  // the later instruction and wins.
  const playbackRateRef = useRef(initialPlaybackRate);
  const ratePropAppliedRef = useRef(initialPlaybackRate);
  useLayoutEffect(() => {
    if (Object.is(ratePropAppliedRef.current, initialPlaybackRate)) return;
    ratePropAppliedRef.current = initialPlaybackRate;
    playbackRateRef.current = initialPlaybackRate;
  }, [initialPlaybackRate]);
  // The annotations are the annotation store's (#867); the provider derives
  // what it publishes from it. Shared with the WebAudio provider (#769).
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
  usePausedAnnotationMark({
    phase: playbackPhase,
    currentTime,
    annotations,
    lookup: annotationLookup,
    setPlayingAnnotationId,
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
  // The playhead, the progress overlay and `AudioPosition` register here; the
  // one loop below draws them.
  const { registerFrameCallback, unregisterFrameCallback, runFrameCallbacks } = useFrameCallbacks();

  // The time selection. Setting it moves the cursor to its start, and Play
  // plays it (see `setSelection` and `play` below), as under the WebAudio
  // provider (#688).
  const [selection, setSelectionState] = useState<SelectionContextValue>(NO_SELECTION);
  const selectionRef = useRef(selection);

  const { timeFormat, setTimeFormat } = useTimeFormat();

  // Refs
  const playoutRef = useRef<MediaElementPlayout | null>(null);
  const currentTimeRef = useRef<number>(0);
  // The zoom level follows the prop (#828), no finer than the waveform data:
  // peaks cannot be drawn below the data's own samples per pixel.
  // A value that cannot be drawn at is the default, with one warning.
  const samplesPerPixel = Math.max(
    drawnSamplesPerPixel(samplesPerPixelProp, 'MediaElementProvider'),
    dataSamplesPerPixel(track.waveformData)
  );
  const { animationFrameRef, startAnimationFrameLoop, stopAnimationFrameLoop } =
    useAnimationFrameLoop();

  // What the play that is running (or queued) is, in the WebAudio provider's
  // terms (#688):
  //  - where Stop, the end of the audio and the end of an annotation return
  //    the cursor (for the selection: its start, even when resumed part-way);
  //  - where a bounded play ends (null: it runs on);
  //  - whether it is the highlighted selection that is playing. Then
  //    continuous play is out of the picture: annotation ends do not stop it.
  const playStartPositionRef = useRef(0);
  const playbackEndTimeRef = useRef<number | null>(null);
  const isSelectionPlayRef = useRef(false);
  // Where a queued play ends is `playbackEndTimeRef`, as for a running one.
  // A play asked for while there is no player (the first one is loading, or
  // one is being replaced). Started by the init effect when the player
  // arrives; cleared by Stop, Pause, new audio and a failed init.
  const pendingPlayRef = useRef<{ position: number } | null>(null);
  // False only after an init failed: otherwise there is a player, or one on
  // its way, for a play to start on or wait for. It starts true: a child's
  // mount effect runs before this provider's init effect, and a `play()`
  // there must be queued like any other. The init's cleanup sets it true
  // again for the same reason (cleanups run before any effect of the commit).
  const playoutInFlightRef = useRef(true);

  // Get sample rate from waveform data
  const sampleRate = track.waveformData.sample_rate;
  // The committed level for the animation loop. A change keeps a point of the
  // view in place, as under the WebAudio provider: the hovering pointer, else
  // the selection, else the cursor, else the centre (#828; `zoomAnchorX`).
  const getZoomAnchorTimes = useCallback(
    () => ({ ...selectionRef.current, cursorTime: currentTimeRef.current }),
    []
  );
  const samplesPerPixelRef = useZoomAnchor({
    getScrollContainers,
    containerDocuments,
    samplesPerPixel,
    sampleRate,
    getTimes: getZoomAnchorTimes,
  });
  // The length of the audio is known from the waveform data: it does not wait
  // for the player (#688). "The player can be used" is `isReady`.
  const duration = track.waveformData.duration;

  // Peaks are derived during render, so the waveform is drawn on first paint.
  const trackName = track.name;
  const trackWaveformData = track.waveformData;
  // The peaks alone first: a new name or new fades must not extract them again.
  const trackPeaks = useMemo<{ peaks: PeakData; durationSamples: number } | null>(() => {
    try {
      const durationSamples = Math.ceil(trackWaveformData.duration * sampleRate);
      const extractedPeaks = extractPeaksFromWaveformData(
        trackWaveformData as WaveformData,
        samplesPerPixel,
        0, // channel index
        0, // offset
        durationSamples
      );
      return {
        peaks: {
          length: extractedPeaks.length,
          data: [extractedPeaks.data],
          bits: extractedPeaks.bits,
        } as PeakData,
        durationSamples,
      };
    } catch (err) {
      console.warn(
        '[waveform-playlist] Failed to extract peaks from waveform data: ' + String(err)
      );
      return null;
    }
  }, [trackWaveformData, samplesPerPixel, sampleRate]);

  // The one clip of the one track. It carries the track's fades, so the view
  // draws them as it draws any clip's (#685).
  // Compared by value: a fade written inline (`fadeIn: { duration: 1 }` in a
  // `track` that is not memoized) is a new object on every render of the
  // parent, and must neither build a new clip nor a new player (below).
  const trackFadeIn = useShallowStable(track.fadeIn);
  const trackFadeOut = useShallowStable(track.fadeOut);
  const peaksDataArray = useMemo<TrackClipPeaks[]>(() => {
    if (!trackPeaks) return [];
    const clipPeaks: ClipPeaks = {
      clipId: 'media-element-clip',
      // No name: the header shows the untitled word, as for any track.
      trackName: trackName ?? '',
      peaks: trackPeaks.peaks,
      startSample: 0,
      durationSamples: trackPeaks.durationSamples,
      // A fade the player does not play (core's `fadeProblem`: a duration or
      // a type it refuses, with a warning) is not drawn either (#489).
      fadeIn: fadeProblem(trackFadeIn, 'fadeIn') ? undefined : trackFadeIn,
      fadeOut: fadeProblem(trackFadeOut, 'fadeOut') ? undefined : trackFadeOut,
      isPlaceholder: false,
    };
    return [[clipPeaks]];
  }, [trackPeaks, trackName, trackFadeIn, trackFadeOut]);

  // The audio of the latest COMMITTED render, read by two things that must not
  // wait for a render or an effect of their own:
  //  - the cleanup below, to tell "new audio" from "the same audio in a new
  //    player" (a new name, fades, the pitch setting, a callback's identity);
  //  - `seekTo`, which clamps to the length of this audio. The `duration`
  //    state cannot serve: it is 0 until the first player is ready and still
  //    the previous file's length while the next one loads (and inside
  //    `onReady`), so a saved position restored for a longer file was cut off
  //    at the old length. Reading a ref also keeps `seekTo`'s identity (#767).
  // Written in a layout effect, not during render: a render React discards
  // (a transition, Suspense) must not leave audio here that never committed.
  // Layout effects run before the passive cleanups of the same commit.
  const latestAudioRef = useRef({ source: track.source, waveformData: track.waveformData });
  useLayoutEffect(() => {
    latestAudioRef.current = { source: track.source, waveformData: track.waveformData };
  }, [track.source, track.waveformData]);

  /**
   * The range two requested times give: ordered and inside the audio, whoever
   * asks. The highlight, the cursor and what Play plays must be one range
   * (typed times can be reversed or past the end). The multitrack provider
   * orders its pair too, and holds it at 0 only: its view can be drawn past
   * the audio (#825). Refused under both (null) unless the two are finite
   * numbers: nothing changes, playback included.
   */
  const heldSelection = useCallback((requestedStart: number, requestedEnd: number) => {
    const length = latestAudioRef.current.waveformData.duration;
    const stored = requestedSelection(requestedStart, requestedEnd);
    return stored && { start: Math.min(stored.start, length), end: Math.min(stored.end, length) };
  }, []);

  /** Stores a range and moves the cursor to its start. */
  const showSelection = useCallback((start: number, end: number) => {
    const previous = selectionRef.current;
    if (previous.selectionStart !== start || previous.selectionEnd !== end) {
      selectionRef.current = { selectionStart: start, selectionEnd: end };
      setSelectionState(selectionRef.current);
    }
    const cursorMoved = currentTimeRef.current !== start;
    currentTimeRef.current = start;
    setCurrentTime(start);
    return cursorMoved;
  }, []);

  // What a selection drag draws while nothing plays; its release is a
  // `setSelection`.
  const {
    target: selectionDragTarget,
    releaseCursor: releaseDragCursor,
    settleCursor: settleDragCursor,
    endHold: endDragHold,
  } = useSelectionDragTarget({
    isPlaying,
    draw: (start, end) => {
      const stored = heldSelection(start, end);
      if (stored === null) return;
      // Only when the start moved: a rightward drag keeps its start, and must
      // not seek the media element on every pointer move.
      if (showSelection(stored.start, stored.end)) playoutRef.current?.seekTo(stored.start);
    },
    holdSelection: () => {
      const held = selectionRef.current;
      const { source, waveformData } = latestAudioRef.current;
      return () => {
        // New audio since: what there was is not its own (#1298).
        const latest = latestAudioRef.current;
        const isSameAudio = latest.source === source && latest.waveformData === waveformData;
        selectionRef.current = isSameAudio ? held : NO_SELECTION;
        setSelectionState(selectionRef.current);
      };
    },
    holdCursor: () => {
      const cursor = currentTimeRef.current;
      return () => {
        if (currentTimeRef.current === cursor) return;
        currentTimeRef.current = cursor;
        setCurrentTime(cursor);
        playoutRef.current?.seekTo(cursor);
      };
    },
    restAtCursor: () => {
      playStartPositionRef.current = currentTimeRef.current;
      annotationPlayPausedRef.current = false;
    },
  });

  // Ends playback with the cursor resting at `cursor`. The player is paused
  // and moved there too (not `stop()`, which rewinds the element to 0): its
  // own time must agree with the cursor, because the element reports its
  // position back (`timeupdate` writes `currentTimeRef`).
  const restAt = useCallback(
    (cursor: number) => {
      const playout = playoutRef.current;
      if (playout) {
        playout.pause();
        playout.seekTo(cursor);
      }
      stopAnimationFrameLoop();
      setIsPlaying(false);
      playbackEndTimeRef.current = null;
      currentTimeRef.current = cursor;
      setCurrentTime(cursor);
      // Where playback came to rest is where the next one starts from: a Stop
      // pressed while stopped must not move the cursor (to the start of a
      // range that has played out, say). A pause is not a rest.
      playStartPositionRef.current = cursor;
      // Stopped, not paused: nothing is playing. The selection stays (#1080).
      annotationPlaybackStopped();
    },
    [stopAnimationFrameLoop, setIsPlaying, annotationPlaybackStopped]
  );

  // The init effect starts a queued play when its player arrives, long after
  // the render that created the effect: it reads the loop starter from here.
  const startAnimationLoopRef = useRef<() => void>(() => {});
  // Likewise whether that play is over before it starts.
  const isOverBeforeStartRef = useRef<(position: number) => boolean>(() => false);
  // Likewise the step that ends playback, for the engine's `timeupdate`.
  const endPlaybackIfDueRef = useRef<(time: number) => boolean>(() => false);

  // Initialize playout and load track
  useEffect(() => {
    let cancelled = false;
    let createdPlayout: MediaElementPlayout | null = null;
    // The audio this run's player is for.
    const source = track.source;
    const waveformData = track.waveformData;
    playoutInFlightRef.current = true;

    (async () => {
      try {
        // The speed the bundled engine is built at, read when it is built.
        let createdAt = playbackRateRef.current;
        const playout = await resolveMediaElementPlayout({
          createPlayout,
          // The speed it should play: the prop's, or the one chosen since
          // (the layout effect above has written a new prop value already).
          playbackRate: () => {
            createdAt = playbackRateRef.current;
            return createdAt;
          },
          preservesPitch,
        });
        if (cancelled) {
          playout.dispose();
          return;
        }
        createdPlayout = playout;

        // Subscribed before the track exists: the engine attaches the
        // listeners when it creates the media element, so neither event can
        // be missed. "Ready" is the element having its metadata (#688), not
        // this object existing; a source that cannot be loaded never is.
        playout.on('loadedmetadata', () => {
          if (cancelled) return;
          setIsReady(true);
          // A throw from the app's callback goes to `onError`, as under
          // WebAudioProvider (the player would only warn).
          callReadyCallback(onReady, onError);
        });
        // The URL is left out of the message on purpose: it may carry a
        // token, and consumers show `error.message` in their UI.
        playout.on('error', (mediaError) => {
          if (cancelled) return;
          const detail = mediaError
            ? ' (code ' +
              mediaError.code +
              (mediaError.message ? ': ' + mediaError.message : '') +
              ')'
            : '';
          const error = new Error('Media failed to load' + detail);
          console.warn('[waveform-playlist] ' + error.message);
          // Nothing is audible any more: do not go on showing "playing".
          if (isPlayingRef.current) restAt(currentTimeRef.current);
          onError?.(error);
        });
        // The browser refused to start playback (no user gesture, most often
        // for a play that was queued and started here, outside the click).
        // Reported as under WebAudioProvider, once the play has ended; a
        // refusal while nothing plays ended nothing, and says nothing.
        playout.on('playrejected', (refusal) => {
          if (cancelled || !isPlayingRef.current) return;
          restAt(currentTimeRef.current);
          reportRefusedPlay(onPlayRefusedRef.current, refusal);
        });

        playout.addTrack({
          source: track.source,
          peaks: track.waveformData,
          name: track.name,
          audioContext,
          fadeIn: trackFadeIn,
          fadeOut: trackFadeOut,
        });

        // The media element reports its position about four times a second,
        // also while the tab is hidden and animation frames are not running.
        // It keeps the cursor current, and it is the fallback that ends a
        // range or an annotation in a hidden tab (up to a quarter of a second
        // late); in a visible tab the animation loop sees the end first.
        playout.on('timeupdate', (time) => {
          if (cancelled) return;
          currentTimeRef.current = time;
          if (isPlayingRef.current) endPlaybackIfDueRef.current(time);
        });

        // The audio played to its end. The cursor returns to where playback
        // started, as on Stop, and as when a bounded play reaches its own end
        // (the loop below): every play that ends by itself rests where it
        // began, under both providers (#851).
        playout.setOnPlaybackComplete(() => {
          // The element's `ended` also arrives after the loop or `timeupdate`
          // has already ended a range that reaches the end of the audio;
          // that rest stands.
          if (cancelled || !isPlayingRef.current) return;
          restAt(playStartPositionRef.current);
        });

        playoutRef.current = playout;
        // The speed the provider shows (`usePlaybackRate()`, the speed
        // select) is the prop's, or the one chosen since the prop last
        // changed. The bundled engine was built at the speed of the moment
        // it was built, after its import (as `<daw-player>` builds its audio
        // element at the speed it has when `src` is set), and is told the
        // speed again only when one was chosen after that (telling it the
        // same speed would repeat a refusal and its warning). A custom
        // `createPlayout` is called with no arguments and is told it here.
        // Then the provider shows the speed the audio element took: it may
        // have refused one (#1185).
        const speed = playbackRateRef.current;
        const tell = createPlayout
          ? !Object.is(speed, playout.playbackRate)
          : !Object.is(speed, createdAt);
        if (tell) {
          playout.setPlaybackRate(speed);
        }
        const played = playout.playbackRate;
        if (!Object.is(played, speed)) {
          playbackRateRef.current = played;
          setPlaybackRateState(played);
        }
        // The cursor may not be at 0: a position kept across a same-audio
        // replacement, or one stored by `seekTo` while there was no player (a
        // restore for this file). Move the new player there now, so its own
        // time agrees with the cursor before Play is pressed (`pause()` reads
        // it, and the media element reports it).
        if (currentTimeRef.current > 0) {
          playout.seekTo(currentTimeRef.current);
        }
        // A play asked for while there was no player starts now. The media
        // element accepts play() before its metadata has loaded.
        const queued = pendingPlayRef.current;
        pendingPlayRef.current = null;
        if (queued && isOverBeforeStartRef.current(queued.position)) {
          restAt(playStartPositionRef.current);
        } else if (queued) {
          currentTimeRef.current = queued.position;
          playout.play(undefined, queued.position);
          setIsPlaying(true);
          startAnimationLoopRef.current();
        }
      } catch (err) {
        if (!cancelled) {
          // Nothing will arrive for a queued play to wait for.
          playoutInFlightRef.current = false;
          pendingPlayRef.current = null;
          // A play that was queued moved the cursor ref to its start; show it.
          setCurrentTime(currentTimeRef.current);
        }
        console.warn('[waveform-playlist] MediaElement playout init failed: ' + String(err));
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    })();

    return () => {
      cancelled = true;
      stopAnimationFrameLoop();
      // The player that was playing is about to be disposed: playback has
      // stopped, whatever replaces it. Left true, the UI showed "playing"
      // with no audio and no loop, and the playhead and progress overlay
      // (drawn at rest only while not playing) stopped following seeks.
      // The phase is set below: a pause is kept for the same audio (#726).
      // Read now, not when the effect ran: it is a flag, not a node.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      const wasPlaying = isPlayingRef.current;
      // Whatever replaces this player has its own metadata to load.
      setIsReady(false);
      // A player is on its way again, also after an init that failed.
      playoutInFlightRef.current = true;
      const latest = latestAudioRef.current;
      if (latest.source !== source || latest.waveformData !== waveformData) {
        // New audio: the old position, the selection (#1298), the selected
        // annotation and the playing one mean nothing in it. Done here, in the cleanup, and not when the next
        // player is set up: React runs every cleanup of a commit before any
        // effect, so an effect of a child that restores a saved position for
        // the new audio (`seekTo`, `setSelection`, `setActiveAnnotationId`) runs after this
        // and is kept.
        setIsPlaying(false);
        currentTimeRef.current = 0;
        setCurrentTime(0);
        selectionRef.current = NO_SELECTION;
        setSelectionState(NO_SELECTION);
        // A selection drag in progress does not bring the old position back.
        releaseDragCursor();
        setActiveAnnotationId(null);
        annotationPlaybackStopped();
        // A play queued for the old audio, and where a Stop would return to
        // in it, mean nothing either. (A play queued AFTER this cleanup, for
        // the new audio, is kept: the cleanup has already run by then.)
        pendingPlayRef.current = null;
        playStartPositionRef.current = 0;
        isSelectionPlayRef.current = false;
      } else {
        // The same audio (or an unmount): a play that was running has ended
        // with its player, and a pause is kept, as WebAudioProvider keeps
        // one through an engine rebuild (#726): Stop stays available.
        endPlayKeepingPause();
        // Keep the listener's place, and bring the state up to it. During
        // playback only the ref advances.
        setCurrentTime(currentTimeRef.current);
        // A running play came to rest there, so that place is where a Stop
        // leaves the cursor from now on. A kept pause is not a rest and a
        // replacement is not a cursor move: Stop still returns to where the
        // paused play began (#726). A queued play is not running either: it
        // has set its own play start (the selection's start for a resumed
        // selection), and it is kept; nor is a paused play of an annotation,
        // whose resume returns the cursor to where that play began.
        if (wasPlaying) {
          playStartPositionRef.current = currentTimeRef.current;
          // Stopped, not paused: nothing is marked as playing (#1084).
          setPlayingAnnotationId(null);
        }
      }
      if (createdPlayout) {
        createdPlayout.dispose();
      }
      playoutRef.current = null;
    };
  }, [
    isPlayingRef,
    track.source,
    track.waveformData,
    track.name,
    trackFadeIn,
    trackFadeOut,
    audioContext,
    initialPlaybackRate,
    preservesPitch,
    onReady,
    onError,
    stopAnimationFrameLoop,
    setActiveAnnotationId,
    annotationPlaybackStopped,
    annotationPlayPausedRef,
    setPlayingAnnotationId,
    setIsPlaying,
    endPlayKeepingPause,
    restAt,
    createPlayout,
    releaseDragCursor,
  ]);

  // Continuous play takes the end of the annotation being played away for the
  // rest of this play: switched off again, playback runs on. One whose range
  // is the selection is a play of the selection and keeps its end, as under
  // WebAudioProvider and in `<daw-editor>` (#1271).
  const dropEndForContinuousPlay = useCallback(() => {
    if (
      continuousPlayRef.current &&
      playEndsWithAnnotationRef.current !== null &&
      !isSelectionPlayRef.current
    ) {
      playEndsWithAnnotationRef.current = null;
      playbackEndTimeRef.current = null;
    }
  }, [continuousPlayRef, playEndsWithAnnotationRef]);

  // Whether the annotation of a play that is about to start at `position` was
  // moved ahead of it since the play was asked for: it does not start, as
  // under WebAudioProvider and in `<daw-editor>` (#1295).
  const isOverBeforeStart = useCallback(
    (position: number): boolean => {
      dropEndForContinuousPlay();
      const heldEnd = playbackEndTimeRef.current;
      return heldEnd !== null && playedAnnotationEnd(heldEnd, position)?.isOver === true;
    },
    [dropEndForContinuousPlay, playedAnnotationEnd]
  );

  // The step that follows the annotations and ends playback when it is due.
  // Returns true when it ended playback. Run by the animation loop on every
  // frame and by the engine's `timeupdate` (see the init effect), so it must
  // give the same result when it runs twice for one position.
  const endPlaybackIfDue = useCallback(
    (time: number): boolean => {
      dropEndForContinuousPlay();
      // The playing highlight follows the playhead; the selection is the
      // user's and is not written here (#1080). As in the WebAudio loop.
      const playedAnnotationEnded = followAnnotations({
        annotations: getAnnotations(),
        lookup: annotationLookup,
        time,
        visualTime: time,
        playingId: playingAnnotationIdRef.current,
        endsAt: playEndsWithAnnotationRef.current === null ? null : playbackEndTimeRef.current,
        setPlayingAnnotationId,
      });
      if (playedAnnotationEnded) {
        // Stop at the end of the annotation that was played (`playAnnotation`,
        // continuous play off) and return the cursor to where playback started.
        restAt(playStartPositionRef.current);
        return true;
      }

      // A bounded play (`play(start, duration)`, the selection) has reached
      // its end: the cursor returns to where it began (the selection's start
      // for the selection), as under WebAudioProvider (#851).
      const endTime = playbackEndTimeRef.current;
      if (endTime !== null && time >= endTime) {
        restAt(playStartPositionRef.current);
        return true;
      }
      return false;
    },
    [
      getAnnotations,
      annotationLookup,
      playingAnnotationIdRef,
      setPlayingAnnotationId,
      playEndsWithAnnotationRef,
      dropEndForContinuousPlay,
      restAt,
    ]
  );

  // Animation loop
  const startAnimationLoop = useCallback(() => {
    const updateTime = () => {
      const time = playoutRef.current?.getCurrentTime() ?? 0;
      currentTimeRef.current = time;

      // The media element reports the audible position: one time for logic
      // and for drawing.
      const frame = animationFrameRef.current;
      runFrameCallbacks({
        time,
        visualTime: time,
        sampleRate,
        samplesPerPixel: samplesPerPixelRef.current,
      });
      // A callback paused, stopped or started playback: see the WebAudio loop.
      if (animationFrameRef.current !== frame) return;

      if (endPlaybackIfDue(time)) return;

      if (isAutomaticScrollRef.current) {
        const spp = samplesPerPixelRef.current;
        // The cached list: an index loop makes nothing per frame.
        const views = getScrollContainers();
        for (let i = 0; i < views.length; i++) centrePlayhead(views[i], time, sampleRate, spp);
      }

      startAnimationFrameLoop(updateTime);
    };

    startAnimationFrameLoop(updateTime);
  }, [
    samplesPerPixelRef,
    sampleRate,
    animationFrameRef,
    startAnimationFrameLoop,
    isAutomaticScrollRef,
    getScrollContainers,
    runFrameCallbacks,
    endPlaybackIfDue,
  ]);
  useLayoutEffect(() => {
    startAnimationLoopRef.current = startAnimationLoop;
    isOverBeforeStartRef.current = isOverBeforeStart;
    endPlaybackIfDueRef.current = endPlaybackIfDue;
  }, [startAnimationLoop, isOverBeforeStart, endPlaybackIfDue]);

  const stopAnimationLoop = stopAnimationFrameLoop;

  // A play of an annotation ends where the annotation ends now (#1295): an
  // edit of its end during the play moves the end of the play, and one that
  // puts it at the playhead or behind it stops playback. As under
  // WebAudioProvider.
  useEffect(() => {
    // Switched on since the last frame.
    dropEndForContinuousPlay();
    const heldEnd = playbackEndTimeRef.current;
    if (heldEnd === null) return;
    const position = playoutRef.current?.getCurrentTime() ?? currentTimeRef.current;
    const next = playedAnnotationEnd(heldEnd, position);
    if (next === null || next.end === heldEnd) return;
    // Also of a play that waits for its player.
    playbackEndTimeRef.current = next.end;
    if (next.isOver && isPlayingRef.current) restAt(playStartPositionRef.current);
  }, [annotations, isPlayingRef, dropEndForContinuousPlay, playedAnnotationEnd, restAt]);

  // Playback controls. The rules are the WebAudio provider's (#688), so that
  // one Play, Stop or seek control means the same under either provider.
  // `endsWith`: the annotation this play is a play OF, which only
  // `playAnnotation` passes.
  const startPlay = useCallback(
    async (
      startTime: number | undefined,
      playDuration: number | undefined,
      endsWith: Pick<AnnotationData, 'id' | 'end'> | null
    ) => {
      const actualStartTime = startTime ?? currentTimeRef.current;
      const endTime = playDuration !== undefined ? actualStartTime + playDuration : undefined;
      // A start that is not a finite time, or a length that leaves the end
      // NaN, plays nothing and changes nothing (#954), as under
      // WebAudioProvider.
      if (!Number.isFinite(actualStartTime)) return;
      if (endTime !== undefined && Number.isNaN(endTime)) return;

      const playout = playoutRef.current;
      // No player and none on its way (the init failed): nothing to do.
      if (!playout && !playoutInFlightRef.current) return;
      // An open-ended play from the cursor (the Play button, Space, `play()`)
      // while a play of an annotation is paused carries on with that play:
      // it still ends at the annotation's end (maintainer, #1080). A Stop, a
      // seek or a cursor move has cleared the flag, and a play from another
      // position or with a length of its own is a plain play. The rule is
      // core's `resumesAnnotationPlay`, `<daw-editor>`'s too (#1082).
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
          start: actualStartTime,
          cursor: currentTimeRef.current,
          hasEnd: playDuration !== undefined,
          continuousPlay: continuousPlayRef.current,
        });
      const played = resumesAnnotation ? pausedAnnotation : endsWith;
      playEndsWithAnnotationRef.current = played?.id ?? null;

      // Is this the highlighted selection being played? (core's rule) An
      // annotation with its range is; one carried on after a pause is not.
      const { selectionStart, selectionEnd } = selectionRef.current;
      isSelectionPlayRef.current = isSelectionPlay({
        start: actualStartTime,
        end: endTime ?? (resumesAnnotation ? undefined : endsWith?.end),
        selectionStart,
        selectionEnd,
      });
      // Where a Stop (or the play finishing) returns the cursor. For the
      // selection that is its start even when this play resumed part-way in.
      // A resumed play of an annotation is the same play: where it began stays.
      if (isSelectionPlayRef.current) playStartPositionRef.current = selectionStart;
      else if (!resumesAnnotation) playStartPositionRef.current = actualStartTime;
      // A play of an annotation ends where the store has its end now.
      playbackEndTimeRef.current =
        (played && playedAnnotationEnd(played.end, actualStartTime)?.end) ?? endTime ?? null;
      currentTimeRef.current = actualStartTime;

      if (!playout) {
        // The player is loading or being replaced: the init effect starts
        // this when it arrives. `isPlaying` stays false until audio starts.
        pendingPlayRef.current = { position: actualStartTime };
        return;
      }
      pendingPlayRef.current = null;
      if (isOverBeforeStart(actualStartTime)) {
        restAt(playStartPositionRef.current);
        return;
      }

      // The engine schedules the track's fades in `play()`, relative to the
      // start position; the end is watched by the loop, not by the engine
      // (its own duration timer does not follow a pause or a rate change).
      playout.play(undefined, actualStartTime);
      setIsPlaying(true);
      startAnimationLoop();
    },
    [
      settleDragCursor,
      startAnimationLoop,
      setIsPlaying,
      playEndsWithAnnotationRef,
      annotationPlayPausedRef,
      continuousPlayRef,
      annotationLookup,
      getAnnotations,
      playedAnnotationEnd,
      isOverBeforeStart,
      restAt,
    ]
  );
  const play = useCallback(
    (startTime?: number, playDuration?: number) => startPlay(startTime, playDuration, null),
    [startPlay]
  );

  const pause = useCallback(() => {
    // Cancels a play queued for a player that has not arrived.
    pendingPlayRef.current = null;
    if (!playoutRef.current) {
      // The play it cancelled moved the cursor ref to its start; show it.
      setCurrentTime(currentTimeRef.current);
      return;
    }

    // A play of an annotation that is running is paused here: Play from the
    // cursor carries on with it. A pause while already paused changes nothing.
    if (isPlayingRef.current && playEndsWithAnnotationRef.current !== null) {
      annotationPlayPausedRef.current = true;
    }
    playoutRef.current.pause();
    pausePlayback();
    stopAnimationLoop();
    // The ref too, so the cursor an app reads and the one Play starts from
    // are the same time from here on.
    const pausedAt = playoutRef.current.getCurrentTime();
    currentTimeRef.current = pausedAt;
    setCurrentTime(pausedAt);
  }, [
    stopAnimationLoop,
    pausePlayback,
    isPlayingRef,
    annotationPlayPausedRef,
    playEndsWithAnnotationRef,
  ]);

  const stop = useCallback(() => {
    settleDragCursor();
    // Cancels a play queued for a player that has not arrived.
    pendingPlayRef.current = null;
    // Return the cursor to where playback started (Audacity-style), with or
    // without a player.
    restAt(playStartPositionRef.current);
  }, [restAt, settleDragCursor]);

  const seekTo = useCallback(
    (time: number) => {
      // Held between 0 and the length of the audio (an infinity is its
      // end). A time that leaves the clamp NaN (NaN itself, or `undefined`
      // from plain JavaScript) is not a position: it would go into the time
      // ref, into the state and into the player. It is ignored (#954).
      const trackDuration = latestAudioRef.current.waveformData.duration;
      const clampedTime = Math.max(0, Math.min(time, trackDuration));
      if (Number.isNaN(clampedTime)) return;
      releaseDragCursor();
      currentTimeRef.current = clampedTime;
      setCurrentTime(clampedTime);

      // Whatever play was running or queued started somewhere else and may
      // have had an end: from here on this position is where playback began.
      playStartPositionRef.current = clampedTime;
      playbackEndTimeRef.current = null;
      isSelectionPlayRef.current = false;
      playEndsWithAnnotationRef.current = null;
      annotationPlayPausedRef.current = false;
      const queued = pendingPlayRef.current;
      if (queued) {
        queued.position = clampedTime;
        return;
      }

      const playout = playoutRef.current;
      if (!playout) return;
      if (isPlayingRef.current) {
        // Restart at the new position instead of moving the element under
        // the running play: the engine schedules fades in `play()`, so a bare
        // seek would land mid-fade at the wrong gain.
        playout.play(undefined, clampedTime);
        // The loop from here, also when a frame callback made the seek.
        startAnimationLoop();
      } else {
        playout.seekTo(clampedTime);
      }
    },
    [
      startAnimationLoop,
      isPlayingRef,
      playEndsWithAnnotationRef,
      annotationPlayPausedRef,
      releaseDragCursor,
    ]
  );

  // Selection. As under the WebAudio provider: the cursor moves to its start,
  // a range set during playback is played start to end, and a collapsed one
  // (a cursor move) carries on open-ended from there.
  const setSelection = useCallback(
    (requestedStart: number, requestedEnd: number) => {
      const stored = heldSelection(requestedStart, requestedEnd);
      if (stored === null) return;
      endDragHold();
      const { start, end } = stored;
      const cursorMoved = showSelection(start, end);

      const endTime = newSelectionPlayEnd({ start, end }, false); // no loop here
      const playsRange = endTime !== undefined;
      // Whatever bounded play was running or queued is over: its end, its
      // start and the annotation it ended with must not outlive it. The
      // selected annotation is not part of a play and stays.
      const replaceBoundedPlay = () => {
        playbackEndTimeRef.current = endTime ?? null;
        isSelectionPlayRef.current = playsRange;
        playStartPositionRef.current = start;
        playEndsWithAnnotationRef.current = null;
      };

      const queued = pendingPlayRef.current;
      if (queued) {
        queued.position = start;
        replaceBoundedPlay();
        return;
      }

      const playout = playoutRef.current;
      if (!isPlayingRef.current) {
        // Nothing is playing: an earlier play no longer says anything about
        // this position.
        playStartPositionRef.current = start;
        // A paused play of an annotation is over too: the next Play is plain.
        annotationPlayPausedRef.current = false;
        if (playout && cursorMoved) playout.seekTo(start);
        return;
      }

      if (playout) {
        replaceBoundedPlay();
        playout.play(undefined, start);
        startAnimationLoop();
      }
    },
    [
      startAnimationLoop,
      isPlayingRef,
      playEndsWithAnnotationRef,
      annotationPlayPausedRef,
      heldSelection,
      showSelection,
      endDragHold,
    ]
  );

  const setPlaybackRate = useCallback((given: number) => {
    // Read with core's PLAYBACK_RATE_RULE, as `<daw-player>`'s
    // `setPlaybackRate()` reads it: any finite number, text by HTML's float
    // rules. What is not a number (NaN, the infinities, `undefined` or other
    // text from plain JavaScript) keeps the speed, with a warning, as the
    // audio element keeps its rate when it refuses one. A number goes to the
    // player, whose audio element decides which rates it plays (#1185); the
    // provider shows the speed that plays. With no player yet it is kept for
    // the next one.
    const rate = numberUnder(given, PLAYBACK_RATE_RULE);
    if (rate === null) {
      console.warn(
        `[waveform-playlist] setPlaybackRate(${shownValue(given)}): not a finite number — ` +
          `the speed stays at ${playbackRateRef.current}`
      );
      return;
    }
    const playout = playoutRef.current;
    let next = rate;
    if (playout) {
      playout.setPlaybackRate(rate);
      next = playout.playbackRate;
    }
    playbackRateRef.current = next;
    setPlaybackRateState(next);
  }, []);

  // Context values. The shared ones are the same context objects the
  // WebAudio provider renders (#688), each holding fields that change together.
  // `canPlay` is always true here: a play before the player arrives is
  // queued until it does (#1203).
  const isPlayingValue: IsPlayingContextValue = useMemo(
    () => ({ isPlaying, canPlay: true }),
    [isPlaying]
  );
  const playbackPhaseValue: PlaybackPhaseContextValue = useMemo(
    // Nothing records under this provider.
    () => ({ phase: playbackPhase, isTakeRunning: false }),
    [playbackPhase]
  );
  const currentTimeValue: CurrentTimeContextValue = useMemo(() => ({ currentTime }), [currentTime]);
  const settingsValue: DisplaySettingsContextValue = useMemo(
    () => ({ timeFormat, isAutomaticScroll }),
    [timeFormat, isAutomaticScroll]
  );

  // Never changes. A media element reports the audible position, so the
  // position to draw is the playback position itself.
  const refsValue: PlaybackRefsContextValue = useMemo(
    () => ({
      currentTimeRef,
      visualTimeRef: currentTimeRef,
      registerFrameCallback,
      unregisterFrameCallback,
    }),
    [registerFrameCallback, unregisterFrameCallback]
  );

  // What a click on an annotation does (#686). An open-ended play: where it
  // ends (the annotation's end, or not at all with continuous play) is the
  // animation loop's job, which follows the option and the annotation as they
  // are at that moment. Changes with `play`, which changes only with the
  // sample rate of the track's waveform data (the animation loop reads it).
  const playAnnotation = useCallback(
    (annotation: AnnotationData) => {
      setActiveAnnotationId(annotation.id);
      const started = startPlay(
        annotation.start,
        undefined,
        continuousPlayRef.current ? null : annotation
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
    [startPlay, setActiveAnnotationId, continuousPlayRef]
  );

  // Changes only with the `annotationStore` prop and with the sample rate of
  // the track's waveform data (through `play`).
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

  // A single track, zoomed by the `samplesPerPixel` prop only: `mono` and
  // both zoom directions are always off.
  const viewValue: AudioSettingsContextValue = useMemo(
    () => ({ sampleRate, mono: false }),
    [sampleRate]
  );
  const zoomValue: ZoomContextValue = useMemo(
    () => ({ samplesPerPixel, canZoomIn: false, canZoomOut: false }),
    [samplesPerPixel]
  );

  const playbackRateValue: PlaybackRateContextValue = useMemo(
    () => ({ playbackRate, setPlaybackRate }),
    [playbackRate, setPlaybackRate]
  );

  const trackValue: MediaElementTrackContextValue = useMemo(
    () => ({
      duration,
      isReady,
      peaksDataArray,
      playoutRef,
    }),
    [duration, isReady, peaksDataArray]
  );

  // The fifteen contexts only the WebAudio provider serves are blocked, so that
  // inside this provider `useLoop()` (say) throws instead of reading a
  // WebAudio provider further out. Outermost: what changes least.
  return (
    <ThemeProvider theme={mergedTheme}>
      {/* One device pixel ratio for the whole app under this provider: the view
          and SpectrogramProvider read it, and follow its changes (#998). */}
      <DevicePixelRatioProvider>
        <ArrangementContext value={BLOCKED}>
          <EditorControlsContext value={BLOCKED}>
            <EngineRefsContext value={BLOCKED}>
              <PlayoutAdapterContext value={BLOCKED}>
                <AnnotationOptionsContext value={annotationOptionsValue}>
                  <LoopContext value={BLOCKED}>
                    <SelectedTrackIdContext value={BLOCKED}>
                      <UndoRedoContext value={BLOCKED}>
                        <TimelineContext value={BLOCKED}>
                          <MixerContext value={BLOCKED}>
                            <TrackReorderPreviewContext value={BLOCKED}>
                              <TrimPreviewContext value={BLOCKED}>
                                <TrimPreviewPeaksContext value={BLOCKED}>
                                  <PlaybackRefsContext value={refsValue}>
                                    <PlaybackControlsContext value={controlsValue}>
                                      <AudioSettingsContext value={viewValue}>
                                        <ZoomContext value={zoomValue}>
                                          <DisplaySettingsContext value={settingsValue}>
                                            <MediaElementTrackContext value={trackValue}>
                                              <PlaybackRateContext value={playbackRateValue}>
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
                                                            <SelectionContext value={selection}>
                                                              <SelectedRowContext
                                                                value={ONLY_ROW_SELECTED}
                                                              >
                                                                <RecordingTrackContext
                                                                  value={BLOCKED}
                                                                >
                                                                  <DragGuardContext value={BLOCKED}>
                                                                    <SelectionDragContext
                                                                      value={selectionDragTarget}
                                                                    >
                                                                      <TrackUseContext
                                                                        value={BLOCKED}
                                                                      >
                                                                        {children}
                                                                      </TrackUseContext>
                                                                    </SelectionDragContext>
                                                                  </DragGuardContext>
                                                                </RecordingTrackContext>
                                                              </SelectedRowContext>
                                                            </SelectionContext>
                                                          </CurrentTimeContext>
                                                        </AnnotationTabStopContext>
                                                      </ActiveAnnotationContext>
                                                    </PlaybackPhaseContext>
                                                  </IsPlayingContext>
                                                </AnnotationsContext>
                                              </PlaybackRateContext>
                                            </MediaElementTrackContext>
                                          </DisplaySettingsContext>
                                        </ZoomContext>
                                      </AudioSettingsContext>
                                    </PlaybackControlsContext>
                                  </PlaybackRefsContext>
                                </TrimPreviewPeaksContext>
                              </TrimPreviewContext>
                            </TrackReorderPreviewContext>
                          </MixerContext>
                        </TimelineContext>
                      </UndoRedoContext>
                    </SelectedTrackIdContext>
                  </LoopContext>
                </AnnotationOptionsContext>
              </PlayoutAdapterContext>
            </EngineRefsContext>
          </EditorControlsContext>
        </ArrangementContext>
      </DevicePixelRatioProvider>
    </ThemeProvider>
  );
};
