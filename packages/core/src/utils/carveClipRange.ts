/**
 * Punch-in replace: carve a range of the timeline out of a clip list.
 *
 * Used when a newly recorded clip lands at the playhead and must REPLACE any
 * existing clip content between its start and end (issue #579): partial
 * overlaps are trimmed, fully-covered clips are removed, and a clip that
 * spans the whole range is split into two.
 */
import type { AudioClip, LoadingClip } from '../types/clip';
import { isLoadingClip } from '../types/clip';
import { loadingClipSpan } from '../loadingClipSpan';
import { clipEndUnits, clipTimeSeconds, clipTimeUnits } from '../clipTime';

/** One clip carved: the pieces kept, and the tails dropped (#1067). */
interface CarvedClip {
  kept: (AudioClip | LoadingClip)[];
  dropped: LoadingClip[];
}

const NOTHING_LEFT: CarvedClip = { kept: [], dropped: [] };

/**
 * What `carveTrackClipRange` returns: the clips of the track after the carve,
 * and the tails of loading clips it dropped because less than a grid unit of
 * their peaks was left after their offset (#1067). A dropped tail is under
 * its own id: `<id>-carve-<range end in grid units>` when the head was kept,
 * the clip's id when the clip started in the range. The caller reports them
 * as removed (the arrangement's `updateTrack(…, { removedClips })`).
 */
export interface CarvedTrackClips {
  clips: (AudioClip | LoadingClip)[];
  dropped: LoadingClip[];
}

/** The id of the tail of a clip the range split in two: head and tail must not share one. */
function tailId(id: string, rangeEndUnits: number): string {
  return `${id}-carve-${rangeEndUnits}`;
}

/**
 * Return a new clip list with the range [rangeStart, rangeEnd) (seconds on
 * the timeline) removed from every clip that overlaps it. Times are compared
 * on the clip-time grid.
 *
 * - Clips outside the range are returned by reference (untouched).
 * - Clips fully inside the range are dropped.
 * - A clip overlapping only the range's start keeps its head (right-trim).
 * - A clip overlapping only the range's end keeps its tail: its start moves
 *   to rangeEnd and `offset` advances by the carved amount.
 * - A clip containing the whole range splits into head + tail; the tail is a
 *   new clip (deterministic id `<original>-carve-<rangeEnd in grid units>`)
 *   sharing the same audioBuffer.
 *
 * Clips whose `start` changes lose their `startTick`: a carve in seconds
 * cannot recompute ticks, and the engine gives a clip without a `startTick`
 * one when it enters (see AudioClip.startTick).
 *
 * Pure and immutable: input clips are never mutated. An empty or inverted
 * range returns the input list unchanged.
 */
export function carveClipRange(
  clips: readonly AudioClip[],
  rangeStart: number,
  rangeEnd: number
): AudioClip[] {
  const from = clipTimeUnits(rangeStart);
  const to = clipTimeUnits(rangeEnd);
  if (!(to > from)) {
    return [...clips];
  }

  const result: AudioClip[] = [];
  for (const clip of clips) {
    const clipStart = clipTimeUnits(clip.start);
    const clipEnd = clipEndUnits(clip);

    // [start, end) overlap test — shared boundaries don't overlap
    if (clipEnd <= from || clipStart >= to) {
      result.push(clip);
      continue;
    }

    const keepHead = clipStart < from;
    const keepTail = clipEnd > to;

    if (keepHead) {
      result.push({
        ...clip,
        start: clipTimeSeconds(clipStart),
        duration: clipTimeSeconds(from - clipStart),
      });
    }

    if (keepTail) {
      const tail: AudioClip = {
        ...clip,
        id: keepHead ? tailId(clip.id, to) : clip.id,
        start: clipTimeSeconds(to),
        duration: clipTimeSeconds(clipEnd - to),
        offset: clipTimeSeconds(clipTimeUnits(clip.offset) + to - clipStart),
      };
      // The start changed: the stale authoritative tick position must not
      // survive (the engine derives it again from `start` when the clip enters).
      delete tail.startTick;
      result.push(tail);
    }
    // Neither head nor tail: fully covered, dropped.
  }
  return result;
}

/**
 * A loading clip with the range [rangeStart, rangeEnd) (seconds) carved out:
 * the same cases as `carveClipRange`, told apart by `loadingClipSpan` so that
 * they agree with the engine's entry check. A clip of unknown length that
 * starts in the range starts at its end; one that starts before it is kept,
 * and the engine cuts it when its audio arrives. A clip with numbers that are
 * not usable is kept. A tail of a clip whose length was known, left with less
 * than a grid unit of its peaks after its offset, is dropped (#1067).
 */
function carveLoadingClip(clip: LoadingClip, rangeStart: number, rangeEnd: number): CarvedClip {
  const untouched: CarvedClip = { kept: [clip], dropped: [] };
  const span = loadingClipSpan(clip);
  if (!span) return untouched;
  const from = clipTimeUnits(rangeStart);
  const to = clipTimeUnits(rangeEnd);
  const start = clipTimeUnits(span.start);
  const end = span.end === null ? null : clipTimeUnits(span.end);
  if (start >= to || (end !== null && end <= from)) return untouched;
  if (end === null && start < from) return untouched;

  const result: LoadingClip[] = [];
  const keepHead = start < from;
  const keepTail = end === null || end > to;
  // The start goes on the grid with the length: a length in units after a
  // start between two units can end a unit off.
  if (keepHead) {
    result.push({
      ...clip,
      start: clipTimeSeconds(start),
      duration: clipTimeSeconds(from - start),
    });
  }
  if (keepTail) {
    const carved = to - start;
    // A duration that was given shrinks; one that came from peaks stays the rest of the file.
    const duration = clip.duration ?? undefined;
    const tail: LoadingClip = {
      ...clip,
      id: keepHead ? tailId(clip.id, to) : clip.id,
      start: clipTimeSeconds(to),
      offset: clipTimeSeconds(clipTimeUnits(clip.offset ?? 0) + carved),
    };
    // Up to the end the clip declared, counted as an end is: the unit of start + duration.
    if (duration !== undefined) {
      tail.duration = clipTimeSeconds(clipTimeUnits((clip.start ?? 0) + duration) - to);
    }
    if (end === null) return { kept: [...result, tail], dropped: [] };
    const fitted = endingBy(tail, end);
    // Less than a unit of the peaks left after the tail's offset: its length
    // can no longer be told, and its audio would leave nothing either. It is
    // dropped now, and the caller reports it as removed (#1067).
    if (loadingClipSpan(fitted)?.end === null) return { kept: result, dropped: [fitted] };
    result.push(fitted);
  }
  return { kept: result, dropped: [] };
}

/** The most times `endingBy` moves the offset: each move takes the end back by about a unit. */
const END_ADJUSTMENTS = 4;

/**
 * `tail` with its end at or before `end` (grid units). An end that comes from
 * the peaks is counted again from the tail's start and offset, which are on
 * the grid now, and can come out a unit later. The offset then moves on by
 * that many units and the end is counted again: it is a sum of doubles, so a
 * unit of offset is not always a unit of end.
 */
function endingBy(tail: LoadingClip, end: number): LoadingClip {
  let fitted = tail;
  for (let attempt = 0; attempt < END_ADJUSTMENTS; attempt++) {
    const span = loadingClipSpan(fitted);
    if (!span || span.end === null) return fitted;
    const over = clipTimeUnits(span.end) - end;
    if (over <= 0) return fitted;
    fitted = { ...fitted, offset: clipTimeSeconds(clipTimeUnits(fitted.offset ?? 0) + over) };
  }
  return fitted;
}

/** Whether `clip` is a loading clip of unknown length that starts in [from, to) (grid units). */
function startsUnknownInRange(clip: AudioClip | LoadingClip, from: number, to: number): boolean {
  if (!isLoadingClip(clip)) return false;
  const span = loadingClipSpan(clip);
  if (span === null || span.end !== null) return false;
  const start = clipTimeUnits(span.start);
  return start >= from && start < to;
}

/** The start of a clip in grid units; null when a loading clip's is not usable. */
function startUnitsOf(clip: AudioClip | LoadingClip): number | null {
  if (!isLoadingClip(clip)) return clipTimeUnits(clip.start);
  const span = loadingClipSpan(clip);
  return span ? clipTimeUnits(span.start) : null;
}

/**
 * Punch-in replace on a track that can hold loading clips (#859): every clip
 * keeps its place in the list; a loaded clip is carved as `carveClipRange`
 * does, a loading clip the same way from its span. The range is seconds on
 * the timeline. After it, no clip of the list covers the range, so the
 * arrangement accepts the take beside them.
 *
 * A loading clip of unknown length that starts in the range is treated as its
 * audio will be when it arrives: it ends, at the latest, where the next clip
 * starts. When that is at or before the end of the range (a clip starts
 * there, or a clip carved by the range now does, or another clip starts after
 * it inside the range) it lies under the take and is removed; otherwise it
 * starts at the end of the range, its offset advanced.
 *
 * The tail of a loading clip whose length came from its peaks can be left
 * with less than a grid unit of them after its offset (a range that ends a
 * few units before the clip's end): it is not kept as a clip of unknown
 * length but returned in `dropped`, for the caller to report as removed, the
 * outcome its audio would reach when it arrives (#1067).
 */
export function carveTrackClipRange(
  clips: readonly (AudioClip | LoadingClip)[],
  rangeStart: number,
  rangeEnd: number
): CarvedTrackClips {
  const from = clipTimeUnits(rangeStart);
  const to = clipTimeUnits(rangeEnd);
  if (!(to > from)) return { clips: [...clips], dropped: [] };
  const carved = clips.map((clip): CarvedClip => {
    if (startsUnknownInRange(clip, from, to)) return { kept: [clip], dropped: [] };
    return isLoadingClip(clip)
      ? carveLoadingClip(clip, rangeStart, rangeEnd)
      : { kept: carveClipRange([clip], rangeStart, rangeEnd), dropped: [] };
  });
  // What each unknown clip in the range runs into: the starts after the carve,
  // and the starts before it (a clip wholly under the take is gone after the
  // carve, but the unknown clip's audio would have ended where it began).
  const starts = [...clips, ...carved.flatMap((piece) => piece.kept)]
    .map((clip) => ({ clip, start: startUnitsOf(clip) }))
    .filter(
      (entry): entry is { clip: AudioClip | LoadingClip; start: number } => entry.start !== null
    );
  const result = carved.map((piece, i): CarvedClip => {
    const clip = clips[i];
    if (!startsUnknownInRange(clip, from, to)) return piece;
    const own = startUnitsOf(clip) as number;
    const next = starts
      .filter((entry) => entry.clip !== clip && entry.start > own)
      .reduce((min, entry) => Math.min(min, entry.start), Number.POSITIVE_INFINITY);
    if (next <= to) return NOTHING_LEFT;
    return carveLoadingClip(clip as LoadingClip, rangeStart, rangeEnd);
  });
  return {
    clips: result.flatMap((piece) => piece.kept),
    dropped: result.flatMap((piece) => piece.dropped),
  };
}
