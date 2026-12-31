import { useCallback, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { shownPhase } from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationStore,
  PlayState,
  ShownPhase,
} from '@waveform-playlist/core';
import {
  createProviderPlayback,
  type PlayerOfProvider,
  type ProviderPlayback,
  type ProviderPlaybackParts,
} from './createProviderPlayback';
import { usePausedAnnotationMark } from './usePausedAnnotationMark';

export interface UsePlaybackOptions
  extends Omit<ProviderPlaybackParts, 'playerRef' | 'currentTimeRef' | 'visualTimeRef'> {
  annotationStore: AnnotationStore | undefined;
  annotations: readonly AnnotationData[];
  continuousPlay: boolean;
}

export interface PlaybackOfHook extends ProviderPlayback {
  /** What `isPlaying` and Stop read: a waiting play shows what was there before it. */
  phase: ShownPhase;
  isPlaying: boolean;
  /** A play was asked for and waits for its engine, its player or the audio context. */
  isStarting: boolean;
  /** Where the cursor rests, or where the running play last started or was moved to. */
  currentTime: number;
  /** The position, advanced by each frame. */
  currentTimeRef: React.RefObject<number>;
  /** The position that is heard and drawn. */
  visualTimeRef: React.RefObject<number>;
  playerRef: React.RefObject<PlayerOfProvider | null>;
}

const isStartingOf = (state: PlayState<string>) => state.kind === 'starting';
const cursorOf = (state: PlayState<string>) => state.cursor;

/**
 * Reads one field of the play state: a component renders when that field
 * changes, not on every change of the state. `select` returns a primitive.
 */
function usePlayStateField<T extends string | number | boolean>(
  { playback }: ProviderPlayback,
  select: (state: PlayState<string>) => T
): T {
  const read = useCallback(() => select(playback.getSnapshot()), [playback, select]);
  return useSyncExternalStore(playback.subscribe, read, read);
}

/** The play state of a provider (#1341), and what its components read of it. */
export function usePlayback(options: UsePlaybackOptions): PlaybackOfHook {
  const { annotationStore, continuousPlay } = options;
  const currentTimeRef = useRef(0);
  const visualTimeRef = useRef(0);
  const playerRef = useRef<PlayerOfProvider | null>(null);
  // Every part of `options` it keeps is stable for the life of the provider.
  const [provided] = useState(() =>
    createProviderPlayback({ ...options, currentTimeRef, visualTimeRef, playerRef })
  );

  // A rename is heard at once, before a later change of the same batch, and
  // before any passive effect of the tree, so that a child's effect that makes
  // one is heard. What else changed is read once for each commit: an adapter
  // that cannot move the end of a play starts it again for every new end.
  useLayoutEffect(
    () =>
      annotationStore?.subscribe((change) => {
        if (change?.renamed?.size) provided.annotationsRenamed(change.renamed);
      }),
    [annotationStore, provided]
  );
  const { annotations } = options;
  useLayoutEffect(() => {
    provided.playback.send({ type: 'annotationsChanged' });
  }, [annotations, provided]);
  useLayoutEffect(() => {
    provided.playback.send({ type: 'continuousPlayChanged' });
  }, [continuousPlay, provided]);

  // Before any passive effect of the tree, so that a play a child's effect asks
  // for as the provider is shown again is waited for.
  useLayoutEffect(() => {
    provided.arrive();
    return () => provided.leave();
  }, [provided]);

  const phase = usePlayStateField(provided, shownPhase);
  const isStarting = usePlayStateField(provided, isStartingOf);
  const cursor = usePlayStateField(provided, cursorOf);
  const { subscribe, getSnapshot } = provided.dragCursor;
  const dragCursor = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);

  const currentTime = dragCursor ?? cursor;
  usePausedAnnotationMark({
    phase,
    currentTime,
    annotations: options.annotations,
    lookup: options.annotationLookup,
    setPlayingAnnotationId: options.setPlayingAnnotationId,
  });

  return {
    ...provided,
    phase,
    isPlaying: phase === 'playing',
    isStarting,
    currentTime,
    currentTimeRef,
    visualTimeRef,
    playerRef,
  };
}

/**
 * Gives the play state the provider's player, as of the latest commit. In the
 * first render at once: a child's layout effect runs before the provider's.
 */
export function usePlayer(
  playerRef: React.RefObject<PlayerOfProvider | null>,
  player: PlayerOfProvider
): void {
  if (playerRef.current === null) playerRef.current = player;
  useLayoutEffect(() => {
    playerRef.current = player;
  });
}
