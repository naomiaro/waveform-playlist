import { clipHandoverTime } from '@waveform-playlist/core';
import { getContext } from 'tone';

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
