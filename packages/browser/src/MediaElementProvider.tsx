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
import type {
  MediaElementPlayout,
  MediaElementTrack,
} from '@waveform-playlist/media-element-playout';
import { resolveMediaElementPlayout } from './playout/resolveMediaElementPlayout';
import type {
  MediaElementTrackContextValue,
  PlaybackRateContextValue,
} from './contexts/mediaElementContexts';
import {
  cutSegmentPeaks,
  fadeProblem,
  firstTempoZoom,
  isSelectionPlay,
  selectionOrCursorPlay,
  sampleLinePeaks,
  sampleLineZoom,
  shownTrackName,
  type AnnouncementText,
  type TempoChange,
  type TimelineAxisKind,
  type WaveformDataObject,
} from '@waveform-playlist/core';
import {
  DevicePixelRatioProvider,
  MusicalTimeContext,
  type WaveformTheme,
} from '@waveform-playlist/ui-components';
import type { AnnotationStore, MusicalTime } from '@waveform-playlist/core';
import { extractPeaksFromWaveformData } from './waveformDataLoader';
import type WaveformData from 'waveform-data';
import type { FadeConfig, PeakData } from '@waveform-playlist/core';
import type { ClipPeaks, TrackClipPeaks } from './WebAudioProvider';
import { useAnimationFrameLoop } from './hooks/useAnimationFrameLoop';
import { drawnSamplesPerPixel } from './utils/samplesPerPixelProp';
import { drawnAxisKind } from './utils/timelineAxisProp';
import { reportRefusedPlay } from './utils/reportRefusedPlay';
import { requestedSelection } from './utils/requestedSelection';
import { callReadyCallback } from './providerInternals/callReadyCallback';
import { playableRate } from './utils/playbackRateProp';
import {
  useAnnotationState,
  type AnnotationListProp,
} from './providerInternals/useAnnotationState';
import { useFrameCallbacks } from './providerInternals/useFrameCallbacks';
import { useScrollFollow } from './providerInternals/useScrollFollow';
import { useZoomAnchor } from './providerInternals/zoomAnchor';
import { useMergedTheme } from './providerInternals/useMergedTheme';
import { AnnouncementRegions, useAnnouncer } from './providerInternals/useAnnouncer';
import { usePlayback, usePlayer } from './providerInternals/usePlayback';
import { useNextPlayer } from './providerInternals/useNextPlayer';
import { SelectionDragContext, useSelectionDragTarget } from './hooks/useSelectionDragTarget';
import { useTimeFormat } from './hooks/useTimeFormat';
import { useShallowStable } from './hooks/useShallowStable';
import { useStableMusicalTime } from './hooks/useStableMusicalTime';
import { useAnnotationSeconds } from './providerInternals/useAnnotationSeconds';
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
  MEDIA_ELEMENT_TRACK_ID,
  SelectionContext,
  TrackReorderPreviewContext,
  TrimPreviewContext,
  RecordingTrackContext,
  DragGuardContext,
  ScrollHoldContext,
  TrackUseContext,
  ClipListContext,
  SelectedClipIdContext,
  PeaksOptionsContext,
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
  /**
   * What is spaced evenly along the timeline: time (core's `timeAxis`, the default),
   * or the bars of `musicalTime`, with `timelineAxis={beatsAxis}` from
   * `@waveform-playlist/core`. With even bars `samplesPerPixel` is the zoom at 120 bpm.
   * Anything else draws even time, with a warning.
   */
  timelineAxis?: TimelineAxisKind;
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
  /**
   * The tempos and time signatures of the audio, by beat: where the beats ruler
   * (`BeatsAndBarsProvider`) has its lines, and what a musical snap value snaps
   * to. Default: 120 bpm in 4/4, as for an empty list. Followed, and compared by
   * content, so a value written in the JSX is fine. One that cannot be a song's
   * (core's `musicalTimeProblem`) draws the default, with a warning. It changes
   * nothing about how the audio plays.
   *
   * With it, a beat-based annotation can be edited, and its `start` and `end`
   * follow its beats, as under `WebAudioProvider`. Without it, or with one that
   * cannot be a song's, such an edit is refused and the seconds stay as they are.
   */
  musicalTime?: MusicalTime;
  /** Theme configuration */
  theme?: Partial<WaveformTheme>;
  /**
   * The owner of the annotations (#867): make it with
   * `useCreateAnnotationStore` and change the annotations with its methods.
   * The provider publishes what it holds and keeps no copy. With a
   * `musicalTime` it writes one thing to it: the seconds of beat-based
   * annotations, at those tempos. Without a store there are no annotations.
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
   *  without a user gesture), when the player throws on a Stop, a Pause, a
   *  seek or a selection, playing or not, and for a `play()` after the player
   *  could not be built. Receives the error after the provider
   *  has ended the play in its own state: a `play()` from the callback starts
   *  a new play, and the `isPlaying` components read turns false with the
   *  next render. The cursor is where the play was to start, or where the
   *  seek or selection was to go; after a Stop where the play began, after a
   *  Pause where playback was. Read when called: a new function identity does
   *  not recreate the player. */
  onPlayRefused?: (error: Error) => void;
  /** Factory for a custom MediaElement playout. When omitted, the bundled engine
   *  (@waveform-playlist/media-element-playout) is dynamically imported. A
   *  custom playout must implement `on()` and emit `loadedmetadata`: the
   *  provider is not ready until it does. Its `isPlaying`, read at its `play`
   *  and `pause` events, says what a media key or the page did. */
  createPlayout?: () => MediaElementPlayout;
  /**
   * The words announced to a screen reader when something happened that is not
   * where the focus is: a pause, a stop, the audio that loaded or failed to
   * (core's `AnnouncementText`). A key left out is said in English; a function
   * that returns `''` silences its message. Read for each message. Announce
   * something of your own with `useAnnounce()`.
   */
  announcementText?: Partial<AnnouncementText>;
  children: ReactNode;
}

const NO_TEMPOS: readonly TempoChange[] = [];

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
  timelineAxis: timelineAxisProp,
  playbackRate: playbackRateProp,
  preservesPitch = true,
  automaticScroll = false,
  musicalTime: musicalTimeProp,
  theme: userThemeProp,
  annotationStore,
  annotationList,
  audioContext,
  onReady,
  onError,
  onPlayRefused,
  createPlayout,
  announcementText,
  children,
}) => {
  const mergedTheme = useMergedTheme(userThemeProp);
  const { musicalTime, tempo: songTempo } = useStableMusicalTime(musicalTimeProp);
  // The speed the prop asks for, or 1 for one that cannot be played (#954).
  const initialPlaybackRate = playableRate(playbackRateProp);

  // State
  // The latest committed callback, read when a refusal arrives: not a
  // dependency of the init effect, so a new identity does not recreate the
  // player (as `onReady` and `onError` do).
  const onPlayRefusedRef = useRef(onPlayRefused);
  useLayoutEffect(() => {
    onPlayRefusedRef.current = onPlayRefused;
  });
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
  useAnnotationSeconds({ annotationStore, tempo: songTempo });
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
  // The playhead, the progress overlay and `AudioPosition` register here; the
  // one loop below draws them.
  const { registerFrameCallback, unregisterFrameCallback, runFrameCallbacks } = useFrameCallbacks();

  const { animationFrameRef, startAnimationFrameLoop, stopAnimationFrameLoop } =
    useAnimationFrameLoop();
  // What the provider says to a screen reader.
  const announcer = useAnnouncer(announcementText);
  /** The audio that was last said to have loaded. */
  const announcedSourceRef = useRef<string | null>(null);

  // Stopped, waiting to play, playing or paused, and where the cursor rests:
  // one owner, with the WebAudio provider's rules (#688, #1341). What it asks
  // of the media player is `usePlayer`, below.
  const {
    playback,
    phase: playbackPhase,
    isPlaying,
    isStarting,
    currentTime,
    currentTimeRef,
    playerRef,
    drawDragCursor,
    audioChanged,
    dropDragCursor,
    play: playPlayback,
    playAnnotation,
    pause,
    stop,
    seekTo: seekPlayback,
    playerReports,
    playerRestsAt,
  } = usePlayback({
    scrollHold,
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

  // The time selection. Setting it moves the cursor to its start, and Play
  // plays it (see `setSelection` below), as under the WebAudio provider (#688).
  const [selection, setSelectionState] = useState<SelectionContextValue>(NO_SELECTION);
  const selectionRef = useRef(selection);

  const { timeFormat, setTimeFormat } = useTimeFormat();

  // Refs
  const playoutRef = useRef<MediaElementPlayout | null>(null);
  // A play asked for while there is no player (the first one is loading, or
  // one is being replaced) waits for the next.
  const nextPlayer = useNextPlayer(playoutRef);
  const warnedRefusalRef = useRef<unknown>(null);
  // The app has loaded the audio element itself: what it does since is not ours to silence.
  const isLoadedByAppRef = useRef(false);
  const elementRef = useRef<HTMLAudioElement | undefined>(undefined);
  // Silent by the app's hand, or at its end, with the event of that to come:
  // what the element says of its place is no progress of the play.
  const isSilent = useCallback(() => elementRef.current?.paused === true, []);
  // Moves the cursor of a silent player to where the app has put its audio element.
  const followPlaceRef = useRef(() => {});
  // The zoom level follows the prop (#828), no finer than the waveform data:
  // peaks cannot be drawn below the data's own samples per pixel.
  // A value that cannot be drawn at is the default, with one warning.
  const axisKind = drawnAxisKind(timelineAxisProp, 'MediaElementProvider');
  const askedZoom = drawnSamplesPerPixel(samplesPerPixelProp, 'MediaElementProvider');
  const dataZoom = dataSamplesPerPixel(track.waveformData);
  // Get sample rate from waveform data
  const sampleRate = track.waveformData.sample_rate;
  // The tempos of a value that cannot be a song's are not drawn at.
  const tempos = songTempo ? musicalTime.tempos : NO_TEMPOS;
  const axis = useMemo(() => {
    const at = (samplesPerPixel: number) =>
      axisKind.create({ tempos, sampleRate, samplesPerPixel });
    const asked = at(askedZoom);
    // On even bars a pixel holds other samples than `samplesPerPixel` says, by the tempo.
    const drawnZoom = firstTempoZoom(asked, tempos);
    if (drawnZoom >= dataZoom) return asked;
    return at(asked.timebase === 'seconds' ? dataZoom : (askedZoom * dataZoom) / drawnZoom);
  }, [axisKind, tempos, sampleRate, askedZoom, dataZoom]);
  const { samplesPerPixel } = axis;
  // The committed axis for the animation loop. A change keeps a point of the
  // view in place, as under the WebAudio provider: the hovering pointer, else
  // the selection, else the cursor, else the centre (#828; `zoomAnchorX`).
  const getZoomAnchorTimes = useCallback(
    () => ({ ...selectionRef.current, cursorTime: currentTimeRef.current }),
    [currentTimeRef]
  );
  const axisRef = useZoomAnchor({
    getScrollContainers,
    containerDocuments,
    axis,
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
      if (axis.timebase === 'beats') {
        const clip = { start: 0, offset: 0, duration: durationSamples / sampleRate };
        const extract = (offset: number, length: number): PeakData => {
          const {
            data,
            bits,
            length: count,
          } = extractPeaksFromWaveformData(
            trackWaveformData as WaveformData,
            trackWaveformData.scale,
            0, // channel index
            offset,
            length
          );
          return { length: count, data: [data], bits };
        };
        const peaks = cutSegmentPeaks(
          clip,
          axis,
          { peaks: trackWaveformData as WaveformData, extract },
          { samplesPerPixel: firstTempoZoom(axis, tempos), mono: false }
        );
        return { peaks, durationSamples };
      }
      const lineZoom = sampleLineZoom(dataSamplesPerPixel(trackWaveformData), samplesPerPixel);
      const extractedPeaks = extractPeaksFromWaveformData(
        trackWaveformData as WaveformData,
        lineZoom ? 1 : samplesPerPixel,
        0, // channel index
        0, // offset
        durationSamples
      );
      const peaks: PeakData = {
        length: extractedPeaks.length,
        data: [extractedPeaks.data],
        bits: extractedPeaks.bits,
      };
      return { peaks: lineZoom ? sampleLinePeaks(peaks, lineZoom) : peaks, durationSamples };
    } catch (err) {
      console.warn(
        '[waveform-playlist] Failed to extract peaks from waveform data: ' + String(err)
      );
      return null;
    }
  }, [trackWaveformData, samplesPerPixel, sampleRate, axis, tempos]);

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

  const showSelection = useCallback((start: number, end: number) => {
    const previous = selectionRef.current;
    if (previous.selectionStart === start && previous.selectionEnd === end) return;
    selectionRef.current = { selectionStart: start, selectionEnd: end };
    setSelectionState(selectionRef.current);
  }, []);

  // What a selection drag draws while nothing plays; its release is a
  // `setSelection`.
  const { target: selectionDragTarget, endHold: endDragHold } = useSelectionDragTarget({
    drawSelection: (start, end) => {
      const stored = heldSelection(start, end);
      if (stored === null) return null;
      showSelection(stored.start, stored.end);
      return stored.start;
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
    drawCursor: drawDragCursor,
    dropCursor: dropDragCursor,
  });

  usePlayer(playerRef, {
    position: () => playoutRef.current?.getCurrentTime() ?? null,
    facts: () => ({
      // The media element accepts a play before its metadata has loaded.
      isReady: playoutRef.current !== null,
      canPlay: true,
      isTakeRunning: false,
      isLooping: false,
      selection: {
        start: selectionRef.current.selectionStart,
        end: selectionRef.current.selectionEnd,
      },
    }),
    refusesPlay: () => false,
    async prepare() {
      await nextPlayer.next();
    },
    // The player is given no end: its own timer does not follow a pause or a
    // change of the speed. The frames and `timeupdate` watch the end.
    start: (from) => playoutRef.current?.play(undefined, from),
    // Not another `play()`: the app may have loaded or paused the element in
    // this task, and its event, which ends the play, is still to come.
    move: (to) => playoutRef.current?.seekTo(to),
    setEnd: () => {},
    pause: () => playoutRef.current?.pause(),
    // Not its `stop()`, which rewinds the element to 0.
    silence(at) {
      if (isLoadedByAppRef.current) {
        isLoadedByAppRef.current = false;
        return;
      }
      playoutRef.current?.pause();
      playoutRef.current?.seekTo(at);
    },
    place(at) {
      // Not where the app has put the element itself: it is there.
      if (playoutRef.current?.getCurrentTime() !== at) playoutRef.current?.seekTo(at);
    },
    endTakes: () => {},
    // A media element reports the audible position: one time for logic and
    // for drawing.
    readFrame() {
      const time = isSilent()
        ? currentTimeRef.current
        : (playoutRef.current?.getCurrentTime() ?? 0);
      return { time, visualTime: time, axis: axisRef.current };
    },
    refused(error) {
      // The player has warned of one that it reports itself.
      if (error !== warnedRefusalRef.current) {
        console.warn('[waveform-playlist] Playback failed: ' + String(error));
      }
      warnedRefusalRef.current = null;
      reportRefusedPlay(onPlayRefusedRef.current, error);
    },
  });

  /** Shows the speed the audio element plays at: it may have refused one, or the app has set it. */
  const showPlayedRate = useCallback((playout: MediaElementPlayout) => {
    const played = playout.playbackRate;
    if (Object.is(played, playbackRateRef.current)) return;
    playbackRateRef.current = played;
    setPlaybackRateState(played);
  }, []);

  // Initialize playout and load track
  useEffect(() => {
    let cancelled = false;
    let createdPlayout: MediaElementPlayout | null = null;
    // The audio this run's player is for.
    const source = track.source;
    const waveformData = track.waveformData;
    nextPlayer.isExpected();
    const name = track.name;
    const shownName = () => shownTrackName(name, announcer.untitledTrack());
    const sayNotLoaded = () => {
      announcedSourceRef.current = null;
      announcer.say('loadFailed', () => ({ names: [shownName()] }));
    };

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
          // Once per audio: a new player for the same audio (new fades, say)
          // is not news.
          if (announcedSourceRef.current !== source) {
            announcedSourceRef.current = source;
            announcer.say('tracksLoaded', () => ({ tracks: [shownName()] }));
          }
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
          playback.send({ type: 'playerFailed' });
          sayNotLoaded();
          onError?.(error);
        });
        // The browser refused to start playback (no user gesture, most often
        // for a play that was queued and started here, outside the click).
        // Reported as under WebAudioProvider, once the play has ended; a
        // refusal while nothing plays ended nothing, and says nothing.
        playout.on('playrejected', (refusal) => {
          if (cancelled) return;
          warnedRefusalRef.current = refusal;
          playback.send({ type: 'refused', error: refusal });
        });

        const added: MediaElementTrack | undefined = playout.addTrack({
          source: track.source,
          peaks: track.waveformData,
          name: track.name,
          audioContext,
          fadeIn: trackFadeIn,
          fadeOut: trackFadeOut,
        });

        // A media key, or the app on the audio element: the player's
        // `isPlaying` tells it from the late event of a call of ours, and from
        // the end; its time is then where that play started.
        playout.on('pause', () => {
          if (!cancelled && !playout.isPlaying) playback.send({ type: 'enginePaused' });
        });
        playout.on('play', () => {
          if (cancelled || !playout.isPlaying) return;
          if (playback.getSnapshot().kind === 'playing') return;
          const from = playout.getCurrentTime();
          const { selectionStart, selectionEnd } = selectionRef.current;
          // It stops at the selection's end, as the Play button's would from
          // here. Outside the selection that one would start elsewhere: the
          // audio is not moved, and plays on.
          const { end } = selectionOrCursorPlay({
            selectionStart,
            selectionEnd,
            cursor: from,
            isLooping: false,
          });
          const isSelection = isSelectionPlay({ start: from, end, selectionStart, selectionEnd });
          playback.send({ type: 'enginePlayed', from, end: isSelection ? end : undefined });
        });

        // What the app does to the audio element itself. The player hears of it
        // first, and says where that is. One of a custom `createPlayout` may
        // give no element.
        const element = added?.element;
        elementRef.current = element;
        const followPlace = () => {
          if (!cancelled) playerRestsAt(playout.getCurrentTime());
        };
        if (element) followPlaceRef.current = followPlace;
        element?.addEventListener('seeking', followPlace);
        // A load, `element.load()` or another `src`, ends what played or was
        // paused, silently, as a new `track.source` does (maintainer,
        // 2026-12-25). One the app plays again in the same task goes on.
        element?.addEventListener('emptied', () => {
          if (cancelled) return;
          // Here too: a second load in the task drops the first one's `ratechange`.
          showPlayedRate(playout);
          if (playout.isPlaying) return;
          if (playback.getSnapshot().kind !== 'stopped') {
            isLoadedByAppRef.current = true;
            audioChanged();
          }
          followPlace();
        });
        element?.addEventListener('ratechange', () => {
          if (!cancelled) showPlayedRate(playout);
        });

        // The media element reports its position about four times a second,
        // also while the tab is hidden and animation frames are not running.
        // It keeps the cursor current, and it is the fallback that ends a
        // range or an annotation in a hidden tab (up to a quarter of a second
        // late); in a visible tab the animation loop sees the end first.
        playout.on('timeupdate', (time) => {
          if (!cancelled && !isSilent()) playerReports(time);
        });

        // The audio played to its end. The cursor returns to where playback
        // started, as on Stop, and as when a bounded play reaches its own end
        // (the loop below): every play that ends by itself rests where it
        // began, under both providers (#851).
        playout.setOnPlaybackComplete(() => {
          // The element's `ended` also arrives after the loop or `timeupdate`
          // has already ended a range that reaches the end of the audio;
          // that rest stands.
          if (!cancelled) playback.send({ type: 'ended' });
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
        showPlayedRate(playout);
        // The cursor may not be at 0: a position kept across a same-audio
        // replacement, or one stored by `seekTo` while there was no player (a
        // restore for this file). Move the new player there now, so its own
        // time agrees with the cursor before Play is pressed (`pause()` reads
        // it, and the media element reports it).
        const { cursor } = playback.getSnapshot();
        if (cursor > 0) playout.seekTo(cursor);
        // Starts a play that was asked for while there was no player.
        nextPlayer.arrived(playout);
      } catch (err) {
        if (!cancelled) {
          nextPlayer.failed();
          playback.send({ type: 'playerFailed' });
          sayNotLoaded();
        }
        console.warn('[waveform-playlist] MediaElement playout init failed: ' + String(err));
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    })();

    return () => {
      cancelled = true;
      // Whatever replaces this player has its own metadata to load.
      setIsReady(false);
      // A player is on its way again, also after an init that failed.
      nextPlayer.isExpected();
      const latest = latestAudioRef.current;
      if (latest.source !== source || latest.waveformData !== waveformData) {
        // New audio: the old position, the selection (#1298), the selected
        // annotation and the playing one mean nothing in it. Done here, in the
        // cleanup, and not when the next player is set up: React runs every
        // cleanup of a commit before any effect, so an effect of a child that
        // restores a saved position for the new audio (`seekTo`,
        // `setSelection`, `setActiveAnnotationId`) runs after this and is kept.
        // Its player is let go of first: only its disposal is left to do.
        playoutRef.current = null;
        audioChanged();
        // A selection drag in progress does not bring the old position back.
        dropDragCursor();
        selectionRef.current = NO_SELECTION;
        setSelectionState(NO_SELECTION);
        setActiveAnnotationId(null);
      } else {
        // The same audio (or an unmount): a play that ran ends with its player,
        // where it was, a pause is kept, and one that waits goes on waiting,
        // for the next player also when this one has just come (#726).
        nextPlayer.leaves(true);
        try {
          playback.send({ type: 'playerSwapped' });
        } finally {
          nextPlayer.leaves(false);
        }
      }
      if (createdPlayout) {
        createdPlayout.dispose();
      }
      playoutRef.current = null;
    };
  }, [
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
    announcer,
    setActiveAnnotationId,
    createPlayout,
    playback,
    audioChanged,
    playerReports,
    playerRestsAt,
    showPlayedRate,
    isSilent,
    nextPlayer,
    dropDragCursor,
  ]);

  const play = useCallback(
    (startTime?: number, playDuration?: number) => {
      // The app may have moved the audio element in this task: its event is to come.
      followPlaceRef.current();
      return playPlayback(startTime, playDuration);
    },
    [playPlayback]
  );

  const seekTo = useCallback(
    // Held to the length of the audio: `Infinity` is its end. A time that is
    // no number is refused with a warning (#954).
    (time: number) => seekPlayback(Math.min(time, latestAudioRef.current.waveformData.duration)),
    [seekPlayback]
  );

  // As under the WebAudio provider: the cursor moves to its start, a range set
  // during playback is played start to end, and a collapsed one (a cursor
  // move) carries on open-ended from there.
  const setSelection = useCallback(
    (requestedStart: number, requestedEnd: number) => {
      const stored = heldSelection(requestedStart, requestedEnd);
      if (stored === null) return;
      endDragHold();
      showSelection(stored.start, stored.end);
      playback.send({ type: 'select', ...stored });
      dropDragCursor();
    },
    [heldSelection, endDragHold, showSelection, playback, dropDragCursor]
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
    () => ({ isPlaying, isStarting, canPlay: true }),
    [isPlaying, isStarting]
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
    [currentTimeRef, registerFrameCallback, unregisterFrameCallback]
  );

  // Changes only with the `annotationStore` prop.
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

  // The contexts only the WebAudio provider serves are blocked, so that
  // inside this provider `useLoop()` (say) throws instead of reading a
  // WebAudio provider further out. Outermost: what changes least.
  return (
    <ThemeProvider theme={mergedTheme}>
      {/* One device pixel ratio for the whole app under this provider: the view
          and SpectrogramProvider read it, and follow its changes (#998). */}
      <DevicePixelRatioProvider>
        <MusicalTimeContext value={musicalTime}>
          <SongTempoContext value={songTempo}>
            <ArrangementContext value={BLOCKED}>
              <AnnouncerContext value={announcer}>
                <EditorControlsContext value={BLOCKED}>
                  <EngineRefsContext value={BLOCKED}>
                    <PlayoutAdapterContext value={BLOCKED}>
                      <AnnotationOptionsContext value={annotationOptionsValue}>
                        <LoopContext value={BLOCKED}>
                          <SelectedTrackIdContext value={BLOCKED}>
                            <SelectedClipIdContext value={BLOCKED}>
                              <ClipListContext value={BLOCKED}>
                                <UndoRedoContext value={BLOCKED}>
                                  <TimelineContext value={BLOCKED}>
                                    <MixerContext value={BLOCKED}>
                                      <TrackReorderPreviewContext value={BLOCKED}>
                                        <TrimPreviewContext value={BLOCKED}>
                                          <TrimPreviewPeaksContext value={BLOCKED}>
                                            <PeaksOptionsContext value={BLOCKED}>
                                              <PlaybackRefsContext value={refsValue}>
                                                <PlaybackControlsContext value={controlsValue}>
                                                  <AudioSettingsContext value={viewValue}>
                                                    <ZoomContext value={zoomValue}>
                                                      <TimelineAxisContext value={axis}>
                                                        <DisplaySettingsContext
                                                          value={settingsValue}
                                                        >
                                                          <MediaElementTrackContext
                                                            value={trackValue}
                                                          >
                                                            <PlaybackRateContext
                                                              value={playbackRateValue}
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
                                                                      value={activeAnnotationValue}
                                                                    >
                                                                      <AnnotationTabStopContext
                                                                        value={
                                                                          annotationTabStopValue
                                                                        }
                                                                      >
                                                                        <CurrentTimeContext
                                                                          value={currentTimeValue}
                                                                        >
                                                                          <SelectionContext
                                                                            value={selection}
                                                                          >
                                                                            <SelectedRowContext
                                                                              value={
                                                                                ONLY_ROW_SELECTED
                                                                              }
                                                                            >
                                                                              <RecordingTrackContext
                                                                                value={BLOCKED}
                                                                              >
                                                                                <DragGuardContext
                                                                                  value={BLOCKED}
                                                                                >
                                                                                  <SelectionDragContext
                                                                                    value={
                                                                                      selectionDragTarget
                                                                                    }
                                                                                  >
                                                                                    <ScrollHoldContext
                                                                                      value={
                                                                                        scrollHold
                                                                                      }
                                                                                    >
                                                                                      <TrackUseContext
                                                                                        value={
                                                                                          BLOCKED
                                                                                        }
                                                                                      >
                                                                                        {children}
                                                                                      </TrackUseContext>
                                                                                    </ScrollHoldContext>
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
                                                      </TimelineAxisContext>
                                                    </ZoomContext>
                                                  </AudioSettingsContext>
                                                </PlaybackControlsContext>
                                              </PlaybackRefsContext>
                                            </PeaksOptionsContext>
                                          </TrimPreviewPeaksContext>
                                        </TrimPreviewContext>
                                      </TrackReorderPreviewContext>
                                    </MixerContext>
                                  </TimelineContext>
                                </UndoRedoContext>
                              </ClipListContext>
                            </SelectedClipIdContext>
                          </SelectedTrackIdContext>
                        </LoopContext>
                      </AnnotationOptionsContext>
                    </PlayoutAdapterContext>
                  </EngineRefsContext>
                </EditorControlsContext>
              </AnnouncerContext>
            </ArrangementContext>
          </SongTempoContext>
        </MusicalTimeContext>
      </DevicePixelRatioProvider>
      <AnnouncementRegions announcer={announcer} />
    </ThemeProvider>
  );
};
