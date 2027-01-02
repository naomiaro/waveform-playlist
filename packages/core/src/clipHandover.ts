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
 * What a player counts as the `baseLatency` of an audio context that reports
 * none (Firefox: 0), to start sources far enough ahead: `baseLatency ||
 * UNREPORTED_BASE_LATENCY_SECONDS`, and the time the calls take. Measured: with
 * 10 ms for the calls no source was late in Firefox, and with 5 ms less some were.
 */
export const UNREPORTED_BASE_LATENCY_SECONDS = 0.015;

/** The last handover of each context. */
const planned = new WeakMap<object, number>();

/**
 * The context time, a little ahead, at which the sources of an edited clip take
 * over from those that sound: `stop()` the old ones and `start()` the new ones
 * at this one time. With "now" for both, the audio thread can render a block of
 * 128 samples between the two calls, which is then silent, or before the start
 * arrives, and the source is as much late until it ends (#841).
 *
 * On a whole sample, and further ahead on a context with large buffers
 * (`baseLatency`), which renders many blocks at once: 20 ms and that, or 35 ms
 * where the context reports none (Firefox). Edits that follow each other closely
 * get one time, so pass the audio context itself: a clip that is moved to
 * another track is an edit of each.
 */
export function clipHandoverTime(context: {
  readonly currentTime: number;
  readonly sampleRate: number;
  readonly baseLatency?: number;
}): number {
  const { currentTime, sampleRate, baseLatency } = context;
  const buffered = baseLatency || UNREPORTED_BASE_LATENCY_SECONDS;
  const next = Math.ceil((currentTime + HANDOVER_SECONDS + buffered) * sampleRate) / sampleRate;
  const last = planned.get(context);
  // Not one that is about to be heard, nor one from before the clock went back.
  const isUsable =
    last !== undefined && last <= next && last - currentTime >= HANDOVER_SECONDS / 2 + buffered;
  const time = isUsable ? last : next;
  planned.set(context, time);
  return time;
}

/** A source as its context was told to play it. */
export interface StartedSource {
  readonly startsAt: number;
  /** `Infinity`: it was not told to stop. */
  readonly stopsAt: number;
  /** How far into its clip it begins, in seconds. */
  readonly elapsed: number;
}

/** Two context times closer than this are one: far less than a sample. */
const SAME_TIME = 1e-6;

/** A pass that begins this soon is heard now: a player can round its clock to a sample. */
const NOW_SECONDS = 1e-4;

/**
 * Whether a source of a clip that an edit changed plays on to the handover. One
 * that has not begun is stopped at once, or the beginning of a clip that is gone
 * is heard for a moment. The exception carries on a sound: it begins mid-clip
 * at the time another source that leaves stops at, that of a loop's pass
 * before or of an edit just before.
 *
 * @param trackSources - What can carry it on. Those an edit just before has told
 * to stop at its handover, of every track: what took over there can be on
 * another track than what it took over from. And those that leave its own track,
 * which count at the end of a loop too: not for a source this edit removes with
 * no clip in its place, since one of another track may take over there. Never
 * those of a clip that plays on: at the end of a loop they stop as well, and
 * nothing of a deleted clip carries them on.
 */
export function playsToHandover(
  source: StartedSource,
  trackSources: readonly StartedSource[],
  currentTime: number
): boolean {
  // Back from source to source, each once: with clips that overlap in a short
  // loop there are many ways back.
  const reached = new Set([source]);
  for (const { startsAt, elapsed } of reached) {
    const isMidClip = elapsed > SAME_TIME;
    if (startsAt <= currentTime + (isMidClip ? NOW_SECONDS : 0)) return true;
    if (!isMidClip) continue;
    for (const before of trackSources) {
      if (Math.abs(before.stopsAt - startsAt) < SAME_TIME) reached.add(before);
    }
  }
  return false;
}

/** Where a clip joins one pass of a play, in context times. */
export interface ClipJoin {
  /** When the clip's own start is heard in this pass; past for one it is inside of. */
  readonly clipStartsAt: number;
  /** When the pass begins, or now for the one that is heard. */
  readonly passBegins: number;
  /** When a loop goes back, if it does. */
  readonly passEnds?: number;
  readonly currentTime: number;
  readonly handover: number;
  /** The sources of the track that an edit has told to stop, at the handover or before. */
  readonly leaving: readonly StartedSource[];
}

/**
 * When the source of a clip that is new in a running play starts: when the last
 * source it takes over from stops, and at the handover when the position is
 * inside of the clip now. Else at the clip's own start, however near, so that
 * its attack is heard, or at the wrap that brings the position into it. A start
 * only a few milliseconds ahead can still reach the audio thread too late: the
 * clip is then heard from its start and is that much late until it ends.
 */
export function clipJoinTime(join: ClipJoin): number {
  const { clipStartsAt, passBegins, passEnds = Infinity, currentTime, handover, leaving } = join;
  const takesOverAt = leaving
    .filter(({ startsAt }) => startsAt < passEnds - SAME_TIME)
    .map(({ stopsAt }) => stopsAt);
  const isInsideNow =
    clipStartsAt < passBegins - SAME_TIME && passBegins <= currentTime + NOW_SECONDS;
  return Math.max(clipStartsAt, passBegins, isInsideNow ? handover : passBegins, ...takesOverAt);
}
