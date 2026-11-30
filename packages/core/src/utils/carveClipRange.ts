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

/** Whether `clip` is a loading clip of unknown length that starts in [rangeStart, rangeEnd). */
function startsUnknownInRange(
  clip: AudioClip | LoadingClip,
  rangeStart: number,
  rangeEnd: number,
  sampleRate: number
): boolean {
  if (!isLoadingClip(clip)) return false;
  const span = loadingClipSpan(clip, sampleRate);
  return (
    span !== null &&
    span.endSample === null &&
    span.startSample >= rangeStart &&
    span.startSample < rangeEnd
  );
}

/** The start in samples of each clip of `clips` (a loading clip's at `sampleRate`); null when not usable. */
function startSampleOf(clip: AudioClip | LoadingClip, sampleRate: number): number | null {
  if (!isLoadingClip(clip)) return clip.startSample;
  return loadingClipSpan(clip, sampleRate)?.startSample ?? null;
}

/**
 * Punch-in replace on a track that can hold loading clips (#859): every clip
 * keeps its place in the list; a loaded clip is carved as `carveClipRange`
 * does, a loading clip in seconds (`sampleRate` is the rate the range is
 * counted in, the take's). After it, no clip of the list covers the range,
 * so the arrangement accepts the take beside them.
 *
 * A loading clip of unknown length that starts in the range is treated as its
 * audio will be when it arrives: it ends, at the latest, where the next clip
 * starts. When that is at or before the end of the range (a clip starts
 * there, or a clip carved by the range now does, or another clip starts after
 * it inside the range) it lies under the take and is removed; otherwise it
 * starts at the end of the range, its offset advanced.
 */
export function carveTrackClipRange(
  clips: readonly (AudioClip | LoadingClip)[],
  rangeStart: number,
  rangeEnd: number,
  sampleRate: number
): (AudioClip | LoadingClip)[] {
  if (!(rangeEnd > rangeStart)) return [...clips];
  const carved = clips.map((clip): (AudioClip | LoadingClip)[] => {
    if (startsUnknownInRange(clip, rangeStart, rangeEnd, sampleRate)) return [clip];
    return isLoadingClip(clip)
      ? carveLoadingClip(clip, rangeStart, rangeEnd, sampleRate)
      : carveClipRange([clip], rangeStart, rangeEnd);
  });
  // What each unknown clip in the range runs into: the starts after the carve,
  // and the starts before it (a clip wholly under the take is gone after the
  // carve, but the unknown clip's audio would have ended where it began).
  const starts = [...clips, ...carved.flat()]
    .map((clip) => ({ clip, start: startSampleOf(clip, sampleRate) }))
    .filter(
      (entry): entry is { clip: AudioClip | LoadingClip; start: number } => entry.start !== null
    );
  return carved.flatMap((pieces, i): (AudioClip | LoadingClip)[] => {
    const clip = clips[i];
    if (!startsUnknownInRange(clip, rangeStart, rangeEnd, sampleRate)) return pieces;
    const own = startSampleOf(clip, sampleRate) as number;
    const next = starts
      .filter((entry) => entry.clip !== clip && entry.start > own)
      .reduce((min, entry) => Math.min(min, entry.start), Number.POSITIVE_INFINITY);
    if (next <= rangeEnd) return [];
    return carveLoadingClip(clip as LoadingClip, rangeStart, rangeEnd, sampleRate);
  });
}
