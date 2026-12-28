/** What the clip factories check alike. Internal: not exported by the package. */
import {
  clipTimeLimitMessage,
  clipTimeOverLimit,
  clipTimeSeconds,
  clipTimeUnits,
} from './clipTime';

/**
 * The default duration: the rest of the source after the offset, on the grid
 * (as `audioTrack` and a loading clip have it). An offset at or past the end
 * of the source leaves no length, which is refused.
 */
export function restOfSource(offset: number, sourceDuration: number, caller: string): number {
  const remaining = clipTimeUnits(sourceDuration) - clipTimeUnits(offset);
  // A value that is not a number gives NaN, which the arrangement refuses as it is.
  if (remaining <= 0) {
    throw new RangeError(
      `${caller}: offset ${String(offset)} is at or past the end of the source ` +
        `(${String(sourceDuration)} s); give a duration, or an offset inside the source`
    );
  }
  return clipTimeSeconds(remaining);
}

/** Throws for a clip time at or past the limit (`CLIP_TIME_LIMIT_SECONDS`). */
export function assertClipTimesBelowLimit(
  times: { start: number; offset: number; duration: number },
  caller: string
): void {
  const overLimit = clipTimeOverLimit(times);
  if (overLimit !== null) {
    throw new RangeError(`${caller}: ` + clipTimeLimitMessage(overLimit, times));
  }
}
