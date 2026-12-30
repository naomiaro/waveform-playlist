import {
  annotationIdAfterChange,
  centrePlayhead,
  createPlayback,
  createValueSource,
  endCentring,
  shownPhase,
} from '@waveform-playlist/core';
import type { Hold } from './hold';
import type {
  Announcer,
  AnnotationStoreChange,
  AnnotationData,
  AnnotationLookup,
  Playback,
  PlaybackPort,
  PlayFacts,
  ValueSource,
} from '@waveform-playlist/core';
import type { FrameData } from './useFrameCallbacks';
import { deferred } from '../utils/deferred';

/** What a provider's engine or media player does for the play state, and knows. */
export interface PlayerOfProvider extends Omit<PlaybackPort<string>, 'now' | 'tell'> {
  facts(): Omit<PlayFacts<string>, 'annotation' | 'isContinuous' | 'position'>;
  /** The times and the scale of the frame that is drawn now. */
  readFrame(): FrameData;
  /** A play, or a change of one, that the player refused. Playback has ended. */
  refused(error: unknown): void;
  /** Whether a play asked for now does nothing, before the first ready (#1203). */
  refusesPlay(): boolean;
}

/** All of it keeps its identity for the life of the provider. */
export interface ProviderPlaybackParts {
  announcer: Announcer;
  getAnnotations: () => readonly AnnotationData[];
  annotationLookup: AnnotationLookup<AnnotationData>;
  continuousPlayRef: React.RefObject<boolean>;
  playingAnnotationIdRef: React.RefObject<string | null>;
  setPlayingAnnotationId: (id: string | null) => void;
  setActiveAnnotationId: (id: string | null) => void;
  animationFrameRef: React.RefObject<number | null>;
  startAnimationFrameLoop: (callback: () => void) => void;
  stopAnimationFrameLoop: () => void;
  runFrameCallbacks: (data: FrameData) => void;
  isAutomaticScrollRef: React.RefObject<boolean>;
  getScrollContainers: () => readonly HTMLElement[];
  /** Active while an edge is held under the pointer (`useScrollFollow`). */
  scrollHold: Hold;
  /** A held key moves or trims a clip, and the view follows that clip. */
  isClipHeld?: () => boolean;
  currentTimeRef: React.RefObject<number>;
  visualTimeRef: React.RefObject<number>;
  /** The provider's latest player; `null` until the provider has given one. */
  playerRef: React.RefObject<PlayerOfProvider | null>;
}

export interface ProviderPlayback {
  readonly playback: Playback<string>;
  /** The cursor a selection drag has drawn, until its release; `null` without one. */
  readonly dragCursor: ValueSource<number | null>;
  drawDragCursor(position: number): void;
  /** What the drag has drawn is dropped: the cursor is where it rests. */
  dropDragCursor(): void;
  /** Resolves when no play waits any more, or when the provider goes (`leave`). */
  play(startTime?: number, playDuration?: number): Promise<void>;
  /** The provider is mounted, or shown again: `play()` waits. */
  arrive(): void;
  /**
   * The provider is unmounted or hidden: nobody waits for a `play()`, also one
   * asked for from now on. The play state stays: it may be shown again.
   */
  leave(): void;
  playAnnotation(annotation: AnnotationData): void;
  pause(): void;
  stop(): void;
  seekTo(time: number): void;
  takesChanged(isTakeRunning: boolean): void;
  /** The player gets other audio: what played ends, and a screen reader is not told so. */
  audioChanged(): void;
  /** The ids the store has just renamed; `getAnnotations()` already has the new ones. */
  annotationsRenamed(renamed: NonNullable<AnnotationStoreChange['renamed']>): void;
  /** The player says where it is, outside the frame loop: a page in the background draws no frames. */
  playerReports(time: number): void;
  /** The player is silent at `time`, where an app may have put it itself: the cursor goes there. */
  playerRestsAt(time: number): void;
}

/**
 * A provider's playback (#1341), under either provider: core's play state over
 * the provider's player, and what follows it (the frame loop, the times read
 * by the view, the mark of the playing annotation). Made once per mount and
 * never cleared: a StrictMode remount and a hidden `<Activity>` keep it.
 */
export function createProviderPlayback(parts: ProviderPlaybackParts): ProviderPlayback {
  const { playerRef, currentTimeRef, visualTimeRef, setPlayingAnnotationId } = parts;
  const { source: drag, publish: publishDrag } = createValueSource<number | null>(null);
  let isTakeBeginning = false;
  let isAudioChanging = false;
  let isHere = true;
  let departure = deferred<void>();

  const annotationById = (id: string) => parts.annotationLookup.byId(parts.getAnnotations(), id);

  // A resting cursor is drawn where it is: what is heard lags behind the
  // engine only while it plays.
  const writeTimes = (time: number) => {
    currentTimeRef.current = time;
    visualTimeRef.current = time;
  };

  const playback: Playback<string> = createPlayback<string>({
    now() {
      const facts = playerRef.current?.facts();
      return {
        isReady: facts?.isReady ?? false,
        canPlay: facts?.canPlay ?? false,
        isLooping: facts?.isLooping ?? false,
        selection: facts?.selection ?? { start: 0, end: 0 },
        isTakeRunning: !isTakeBeginning && (facts?.isTakeRunning ?? false),
        annotation: annotationById,
        isContinuous: () => parts.continuousPlayRef.current,
      };
    },
    position: () => playerRef.current?.position() ?? null,
    prepare: () => playerRef.current?.prepare() ?? new Promise<void>(() => {}),
    start(from, end) {
      writeTimes(from);
      playerRef.current?.start(from, end);
    },
    move(to, end) {
      writeTimes(to);
      playerRef.current?.move(to, end);
    },
    setEnd: (end) => playerRef.current?.setEnd(end),
    pause: () => playerRef.current?.pause(),
    silence: (at) => playerRef.current?.silence(at),
    place: (at) => playerRef.current?.place(at),
    endTakes: () => playerRef.current?.endTakes(),
    tell(news) {
      follow();
      if (!isAudioChanging) parts.announcer.playback(news, playback.getSnapshot);
      if (news.what === 'refused') playerRef.current?.refused(news.error);
    },
  });

  const markPlayingAnnotation = (visualTime: number) => {
    const current = parts.annotationLookup.atTime(parts.getAnnotations(), visualTime)?.id ?? null;
    if (current !== parts.playingAnnotationIdRef.current) setPlayingAnnotationId(current);
  };

  /** Returns whether the play has ended there. The mark then stays off the next annotation. */
  const playerIsAt = (time: number, visualTime: number): boolean => {
    if (playback.reached(time)) return true;
    markPlayingAnnotation(visualTime);
    return false;
  };

  const drawFrame = () => {
    const player = playerRef.current;
    if (!player) return;
    const data = player.readFrame();
    currentTimeRef.current = data.time;
    visualTimeRef.current = data.visualTime;
    // Before the end is looked for, so that the last frame is drawn there.
    const frame = parts.animationFrameRef.current;
    parts.runFrameCallbacks(data);
    // A callback paused, stopped or started playback: `time` is not where it
    // is any more, and the loop has ended or runs on in a new frame.
    if (parts.animationFrameRef.current !== frame) return;
    if (playerIsAt(data.time, data.visualTime)) return;
    // Also on an empty timeline (a first take): the view is drawn ahead of the
    // playhead whatever the audio's length (#851).
    // Not while a held key moves a clip: two would write the scroll position in
    // every frame, and the clip would be moved out of sight. From the key's
    // release on the view is the playhead's again. Nor while the pointer holds an
    // edge, which stays under it only if the timeline does (maintainer, 2026-12-29).
    // The cached list: an index loop makes nothing per frame.
    const views = parts.getScrollContainers();
    const isFollowing =
      parts.isAutomaticScrollRef.current && !parts.scrollHold.active && !parts.isClipHeld?.();
    for (let i = 0; i < views.length; i++) {
      if (isFollowing) centrePlayhead(views[i], data.axis.pixelAtSeconds(data.visualTime));
      else endCentring(views[i]);
    }
    // No stop at the end of the audio: playback rolls on until Stop (#851).
    parts.startAnimationFrameLoop(drawFrame);
  };

  let followed = playback.getSnapshot();
  /** Brings the loop, the times and the mark to the play state; twice for one state does nothing. */
  function follow(): void {
    const state = playback.getSnapshot();
    const before = followed;
    if (state === before) return;
    followed = state;
    // What a drag at rest has drawn is over once something else places the cursor.
    if (state.kind !== before.kind || state.cursor !== before.cursor) publishDrag(null);
    if (state.kind === 'playing') {
      // One the app started on the engine itself has not gone through `start`.
      if (before.kind !== 'playing' || state.request !== before.request) writeTimes(state.cursor);
      // Also when it runs: a frame callback may have moved the play, and the
      // time of its frame says nothing about it now.
      parts.startAnimationFrameLoop(drawFrame);
      return;
    }
    parts.stopAnimationFrameLoop();
    for (const view of parts.getScrollContainers()) endCentring(view);
    writeTimes(drag.getSnapshot() ?? state.cursor);
    const shown = shownPhase(state);
    if (shown === 'stopped') setPlayingAnnotationId(null);
    // One that waits in place of a running play still shows as playing, when
    // only frames move the playhead: one frame puts it where the play starts.
    const isAnotherPlay =
      before.kind === 'stopped' || state.kind === 'stopped' || state.play !== before.play;
    if (shown === 'playing' && isAnotherPlay && playerRef.current) {
      parts.runFrameCallbacks({
        ...playerRef.current.readFrame(),
        time: state.cursor,
        visualTime: state.cursor,
      });
    }
  }
  playback.subscribe(follow);

  const dropDragCursor = () => {
    if (drag.getSnapshot() === null) return;
    publishDrag(null);
    // While something plays there is none: `follow` has dropped it.
    writeTimes(playback.getSnapshot().cursor);
  };

  /** A Play or a Stop during a drag acts on the cursor it has drawn, as if it had been released there. */
  const settleDragCursor = () => {
    const cursor = drag.getSnapshot();
    if (cursor === null) return;
    dropDragCursor();
    playback.send({ type: 'select', start: cursor, end: cursor });
  };

  return {
    playback,
    dragCursor: drag,
    drawDragCursor(position) {
      publishDrag(position);
      writeTimes(position);
    },
    dropDragCursor,
    async play(startTime, playDuration) {
      if (playerRef.current?.refusesPlay()) return;
      settleDragCursor();
      // `null` is not given, as everywhere.
      if (playDuration === undefined || playDuration === null) {
        playback.send({ type: 'play', from: startTime ?? undefined });
      } else {
        const from = startTime ?? currentTimeRef.current;
        playback.send({ type: 'play', from, end: from + playDuration });
      }
      // A child's layout effect runs before `arrive()` of the same commit.
      await Promise.resolve();
      return Promise.race([playback.settled(), departure.promise]);
    },
    arrive() {
      if (isHere) return;
      isHere = true;
      departure = deferred<void>();
    },
    leave() {
      isHere = false;
      departure.resolve();
    },
    playAnnotation({ id, start, end }) {
      const player = playerRef.current;
      // Before the first ready the click does nothing, the highlight included,
      // nor during a take: it would move the playhead (#1294).
      if (player?.refusesPlay() || player?.facts().isTakeRunning) return;
      parts.setActiveAnnotationId(id);
      settleDragCursor();
      playback.send({ type: 'playAnnotation', annotation: id, start, end });
    },
    pause: () => playback.send({ type: 'pause' }),
    stop() {
      settleDragCursor();
      playback.send({ type: 'stop' });
    },
    seekTo(time) {
      // One that is refused leaves a drag as it is.
      if (Number.isFinite(time) && !playerRef.current?.facts().isTakeRunning) dropDragCursor();
      playback.send({ type: 'seek', to: time });
    },
    takesChanged(isTakeRunning) {
      if (isTakeRunning) {
        // The cursor of a drag at rest is where the take begins.
        isTakeBeginning = true;
        try {
          settleDragCursor();
        } finally {
          isTakeBeginning = false;
        }
      }
      playback.send({ type: isTakeRunning ? 'takeBegan' : 'takesEnded' });
    },
    audioChanged() {
      // The stop is not the user's; one of the user's that is not said yet is.
      parts.announcer.keepPlayback();
      isAudioChanging = true;
      try {
        playback.send({ type: 'audioChanged' });
      } finally {
        isAudioChanging = false;
      }
    },
    annotationsRenamed(renamed) {
      const after = parts.getAnnotations().map((annotation) => annotation.id);
      playback.send({
        type: 'annotationsRenamed',
        renamed: (id) => annotationIdAfterChange(id, after, renamed) ?? id,
      });
    },
    playerReports(time) {
      if (playback.getSnapshot().kind !== 'playing') return;
      writeTimes(time);
      playerIsAt(time, time);
    },
    playerRestsAt(time) {
      const { kind, cursor } = playback.getSnapshot();
      const isAtRest = kind === 'stopped' || kind === 'paused';
      if (isAtRest && time !== cursor) playback.send({ type: 'seek', to: time });
    },
  };
}
