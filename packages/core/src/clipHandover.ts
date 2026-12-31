/**
 * An edit of a track that plays: which of its clips play on, and when the
 * others are replaced. For every player that starts a source for each clip.
 */

import { clipEndUnits, clipTimeUnits } from './clipTime';
import { DEFAULT_FADE_TYPE } from './fadeTypes';
import type { Fade } from './types';

/** What is heard of an audio clip. */
export interface ClipSound {
  readonly audioBuffer?: AudioBuffer;
  readonly start: number;
  readonly offset: number;
  readonly duration: number;
  readonly gain: number;
  readonly fadeIn?: Fade;
  readonly fadeOut?: Fade;
}

const isSameFade = (a: Fade | undefined, b: Fade | undefined): boolean => {
  const [lengthA, lengthB] = [a?.duration ?? 0, b?.duration ?? 0];
  if (lengthA !== lengthB) return false;
  return lengthA === 0 || (a?.type ?? DEFAULT_FADE_TYPE) === (b?.type ?? DEFAULT_FADE_TYPE);
};

/**
 * Whether two audio clips are heard as one: the same audio at the same place, gain
 * and fades. A source that plays the one plays the other, so an edit that
 * leaves a clip like this has nothing to start again. The ids, and what is only
 * drawn, do not count. Times are compared on the clip-time grid.
 */
export function isSameClipSound(a: ClipSound, b: ClipSound): boolean {
  return (
    a.audioBuffer === b.audioBuffer &&
    clipTimeUnits(a.start) === clipTimeUnits(b.start) &&
    clipEndUnits(a) === clipEndUnits(b) &&
    clipTimeUnits(a.offset) === clipTimeUnits(b.offset) &&
    a.gain === b.gain &&
    isSameFade(a.fadeIn, b.fadeIn) &&
    isSameFade(a.fadeOut, b.fadeOut)
  );
}

/** Longer than an edit takes to start its sources, and too short to be noticed. */
const HANDOVER_SECONDS = 0.02;

/**
 * The context time, a little ahead, at which the sources of an edited clip take
 * over from those that sound: `stop()` the old ones and `start()` the new ones
 * at this one time. With "now" for both, the audio thread can render a block of
 * 128 samples between the two calls, which is then silent, or before the start
 * arrives, and the source is as much late until it ends (#841).
 *
 * On a whole sample, and further ahead on a context with large buffers
 * (`baseLatency`), which renders many blocks at once.
 */
export function clipHandoverTime(context: {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly baseLatency?: number;
}): number {
  const { currentTime, sampleRate, baseLatency } = context;
  const ahead = currentTime + HANDOVER_SECONDS + (baseLatency || 0);
  return Math.ceil(ahead * sampleRate) / sampleRate;
}
