/**
 * Punch-in replace: carve a sample range out of a clip list.
 *
 * Used when a newly recorded clip lands at the playhead and must REPLACE any
 * existing clip content between its start and end (issue #579): partial
 * overlaps are trimmed, fully-covered clips are removed, and a clip that
 * spans the whole range is split into two.
 */

import type { AudioClip, LoadingClip } from '../types/clip';
import { isLoadingClip } from '../types/clip';
import { loadingClipSpan } from '../loadingClipSpan';

/**
 * Return a new clip list with the sample range [rangeStart, rangeEnd)
 * removed from every clip that overlaps it.
 *
 * - Clips outside the range are returned by reference (untouched).
 * - Clips fully inside the range are dropped.
 * - A clip overlapping only the range's start keeps its head (right-trim).
 * - A clip overlapping only the range's end keeps its tail: its start moves
 *   to rangeEnd and `offsetSamples` advances by the carved amount.
 * - A clip containing the whole range splits into head + tail; the tail is a
 *   new clip (deterministic id `<original>-carve-<rangeEnd>`) sharing the
 *   same audioBuffer.
 *
 * Clips whose `startSample` changes lose their `startTick` — a sample-space
 * carve cannot recompute ticks, and the engine re-enriches clips without
 * `startTick` on ingestion (see AudioClip.startTick).
 *
 * Pure and immutable: input clips are never mutated. An empty or inverted
 * range returns the input list unchanged.
 */
export function carveClipRange(
  clips: readonly AudioClip[],
  rangeStart: number,
  rangeEnd: number
): AudioClip[] {
  if (!(rangeEnd > rangeStart)) {
    return [...clips];
  }

  const result: AudioClip[] = [];

  for (const clip of clips) {
    const clipStart = clip.startSample;
    const clipEnd = clip.startSample + clip.durationSamples;

    // [start, end) overlap test — shared boundaries don't overlap
    if (clipEnd <= rangeStart || clipStart >= rangeEnd) {
      result.push(clip);
      continue;
    }

    const keepHead = clipStart < rangeStart;
    const keepTail = clipEnd > rangeEnd;

    if (keepHead) {
      result.push({
        ...clip,
        durationSamples: rangeStart - clipStart,
      });
    }

    if (keepTail) {
      const carvedFromClipStart = rangeEnd - clipStart;
      const tail: AudioClip = {
        ...clip,
        // Head + tail from one clip must not share an id
        id: keepHead ? `${clip.id}-carve-${rangeEnd}` : clip.id,
        startSample: rangeEnd,
        durationSamples: clipEnd - rangeEnd,
        offsetSamples: clip.offsetSamples + carvedFromClipStart,
      };
      // startSample changed — the stale authoritative tick position must not
      // survive (the engine re-derives it from startSample on ingestion).
      delete tail.startTick;
      result.push(tail);
    }

    // Neither head nor tail: fully covered, dropped.
  }

  return result;
}

/**
 * A loading clip with the range [rangeStart, rangeEnd) (samples at
 * `sampleRate`) carved out, in seconds: the same cases as `carveClipRange`,
 * told apart by `loadingClipSpan` so that they agree with the engine's
 * entry check. A clip of unknown length that starts in the range starts at
 * its end; one that starts before it is kept, and the engine cuts it when
 * its audio arrives. A clip with numbers that are not usable is kept.
 */
function carveLoadingClip(
  clip: LoadingClip,
  rangeStart: number,
  rangeEnd: number,
  sampleRate: number
): LoadingClip[] {
  const span = loadingClipSpan(clip, sampleRate);
  if (!span) return [clip];
  const { startSample, endSample } = span;
  if (startSample >= rangeEnd || (endSample !== null && endSample <= rangeStart)) return [clip];
  if (endSample === null && startSample < rangeStart) return [clip];

  const start = clip.start ?? 0;
  const rangeStartSeconds = rangeStart / sampleRate;
  const rangeEndSeconds = rangeEnd / sampleRate;
  const result: LoadingClip[] = [];
  const keepHead = startSample < rangeStart;
  const keepTail = endSample === null || endSample > rangeEnd;
  if (keepHead) result.push({ ...clip, duration: rangeStartSeconds - start });
  if (keepTail) {
    const carved = rangeEndSeconds - start;
    // A duration that was given shrinks; one that came from peaks stays the rest of the file.
    const duration = clip.duration ?? undefined;
    const tail: LoadingClip = {
      ...clip,
      id: keepHead ? `${clip.id}-carve-${rangeEnd}` : clip.id,
      start: rangeEndSeconds,
      offset: (clip.offset ?? 0) + carved,
    };
    if (duration !== undefined) tail.duration = duration - carved;
    result.push(tail);
  }
  return result;
}

/**
 * Punch-in replace on a track that can hold loading clips (#859): every clip
 * keeps its place in the list; a loaded clip is carved as `carveClipRange`
 * does, a loading clip in seconds (`sampleRate` is the rate the range is
 * counted in, the take's). After it, no clip of the list covers the range,
 * so the arrangement accepts the take beside them.
 */
export function carveTrackClipRange(
  clips: readonly (AudioClip | LoadingClip)[],
  rangeStart: number,
  rangeEnd: number,
  sampleRate: number
): (AudioClip | LoadingClip)[] {
  if (!(rangeEnd > rangeStart)) return [...clips];
  return clips.flatMap((clip): (AudioClip | LoadingClip)[] =>
    isLoadingClip(clip)
      ? carveLoadingClip(clip, rangeStart, rangeEnd, sampleRate)
      : carveClipRange([clip], rangeStart, rangeEnd)
  );
}
