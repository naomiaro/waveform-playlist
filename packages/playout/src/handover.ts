import { clipHandoverTime, type StartedSource } from '@waveform-playlist/core';
import { getContext } from 'tone';
import type { ActiveSources } from './activeSources';

let shared: number | undefined;

/** When clips that an edit changes during a play are exchanged, in context time. */
export function handoverTime(): number {
  return shared ?? clipHandoverTime(getContext().rawContext as AudioContext);
}

/**
 * Runs edits that belong together, a track that goes and the one in its place,
 * with one handover. Core's time moves on with the clock: read once for each,
 * it can differ, and neither is heard from the one to the other.
 */
export function atOneHandover(edits: () => void): void {
  shared = handoverTime();
  try {
    edits();
  } finally {
    shared = undefined;
  }
}

/** The sources of the clips that are off their track and still sound, by context. */
const leavingSources = new WeakMap<object, Set<ActiveSources>>();

/** Keeps a clip's sources for `sourcesToHandover()`. Returns what ends that. */
export function keepLeaving(sources: ActiveSources): () => void {
  const { rawContext } = getContext();
  const leaving = leavingSources.get(rawContext) ?? new Set();
  leavingSources.set(rawContext, leaving.add(sources));
  return () => void leaving.delete(sources);
}

/**
 * Those an edit just before has told to play to its handover, of every track:
 * what took over from them there can be on another track, or on a new one.
 */
export function sourcesToHandover(): readonly StartedSource[] {
  const leaving = leavingSources.get(getContext().rawContext) ?? [];
  return [...leaving].flatMap(({ timesToHandover }) => timesToHandover);
}
