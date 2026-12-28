/**
 * Clip edits as pure functions over a tracks array: each returns the new
 * array (only the edited track and clip are new objects), or null when the
 * edit changes nothing. The arrangement decides about history, versions and
 * announcements.
 */

import type {
  ArrangementTrack,
  TrackClip,
  LoadingClip,
  ClipId,
  SnapTempo,
  TrackId,
} from '@waveform-playlist/core';
import { clipEndUnits, clipTimeUnits, isLoadingClip, isMidiClip } from '@waveform-playlist/core';
import {
  trackClipSpans,
  constrainClipDrag,
  constrainBoundaryTrim,
  canSplitAt,
  splitClip as splitClipOp,
  timesAfterMove,
  timesAfterTrim,
} from '../operations/clipOperations';
import type { ClipTimes } from '../operations/clipOperations';
import type { ClipBounds } from './types';

type Tracks = readonly ArrangementTrack[];
type AnyClip = TrackClip | LoadingClip;

/** What an edit needs to know about time. */
export interface ClipEditTime {
  /** The tick of a time in seconds; undefined when there is no engine to convert with. */
  tickAt(start: number): number | undefined;
  /** The shortest a clip may be, in seconds. */
  minDuration: number;
  /** The tempo of the song now. */
  readonly tempo: SnapTempo;
}

interface Found {
  track: ArrangementTrack;
  clip: TrackClip;
  /** Its place among ALL the track's clips, loading ones included. */
  clipIndex: number;
}

/**
 * What an edit of `clip` collides with, in time order, and where the clip is
 * in it: the track's loaded clips and the spans of its loading clips (#859).
 */
function neighboursOf(track: ArrangementTrack, clip: TrackClip) {
  const sortedClips = trackClipSpans(track.clips);
  return { sortedClips, sortedIndex: sortedClips.indexOf(clip) };
}

/**
 * The track that holds a clip of that id: a clip id is unique across the
 * tracks (#1034), so the id alone finds the clip.
 */
export function trackOfClip(tracks: Tracks, clipId: ClipId): ArrangementTrack | undefined {
  return tracks.find((t) => t.clips.some((c) => c.id === clipId));
}

/** The loaded clip of that id and its track, or undefined (also for a clip that is still loading). */
function loadedClip(
  tracks: Tracks,
  clipId: ClipId
): { track: ArrangementTrack; clip: TrackClip } | undefined {
  const track = trackOfClip(tracks, clipId);
  const clip = track?.clips.find((c) => c.id === clipId);
  return track && clip && !isLoadingClip(clip) ? { track, clip } : undefined;
}

/**
 * Whether `tracks` still hold a clip that is being moved or trimmed where it
 * was when the hold began: on that track, loaded, with the same start, end and
 * offset on the clip-time grid. The one rule of both editors, for the pointer
 * and for a key: a hold goes on through a change that leaves it true (a name, a
 * gain, other audio) and ends with one that does not.
 */
export function isClipInPlace(
  tracks: Tracks,
  held: { readonly trackId: TrackId; readonly clipId: ClipId } & Pick<
    TrackClip,
    'start' | 'duration' | 'offset'
  >
): boolean {
  const found = loadedClip(tracks, held.clipId);
  return (
    found !== undefined &&
    found.track.id === held.trackId &&
    clipTimeUnits(found.clip.start) === clipTimeUnits(held.start) &&
    clipEndUnits(found.clip) === clipEndUnits(held) &&
    clipTimeUnits(found.clip.offset) === clipTimeUnits(held.offset)
  );
}

/** The clip, or null with a warning naming the operation that asked. */
function findClip(tracks: Tracks, clipId: ClipId, operation: string): Found | null {
  const track = trackOfClip(tracks, clipId);
  if (!track) {
    console.warn(`[waveform-playlist/engine] ${operation}: clip "${clipId}" not found`);
    return null;
  }
  const clipIndex = track.clips.findIndex((c) => c.id === clipId);
  const clip = track.clips[clipIndex];
  if (isLoadingClip(clip)) {
    console.warn(
      `[waveform-playlist/engine] ${operation}: clip "${clipId}" in track "${track.id}" is still loading ` +
        'and cannot be edited until its audio has loaded'
    );
    return null;
  }
  return { track, clip, clipIndex };
}

/** `tracks` with the clips of one track replaced. */
function withTrackClips(tracks: Tracks, trackId: TrackId, clips: AnyClip[]): Tracks {
  return tracks.map((t) => (t.id === trackId ? { ...t, clips } : t));
}

/** The tick `start` is on for a clip made of the audio clip `clip`: none when that one has none. */
const tickFor = (clip: TrackClip, start: number, time: ClipEditTime): number | undefined =>
  clip.startTick !== undefined ? time.tickAt(start) : undefined;

/** `clip` at `times`. A MIDI clip has its ticks from the edit; an audio clip that starts elsewhere gets the tick of its start. */
function withTimes(clip: TrackClip, times: ClipTimes, time: ClipEditTime): TrackClip {
  if (isMidiClip(clip)) return { ...clip, ...times };
  const { start, duration, offset } = times;
  const hasMoved = clipTimeUnits(start) !== clipTimeUnits(clip.start);
  const startTick = hasMoved ? tickFor(clip, start, time) : clip.startTick;
  return { ...clip, start, duration, offset, startTick };
}

/** One half of `clip`, on the tick of its start. */
const halfOnTick = (clip: TrackClip, half: TrackClip, time: ClipEditTime): TrackClip =>
  isMidiClip(half) ? half : { ...half, startTick: tickFor(clip, half.start, time) };

/** A clip's full bounds for trim constraint computation. Null if not found. */
export function clipBounds(tracks: Tracks, clipId: ClipId): ClipBounds | null {
  const clip = loadedClip(tracks, clipId)?.clip;
  if (!clip) return null;
  return {
    offset: clip.offset,
    duration: clip.duration,
    start: clip.start,
    sourceDuration: clip.sourceDuration,
  };
}

/** How far a trim may go, from the clip's current state and its neighbours. 0 if not found. */
export function constrainTrim(
  tracks: Tracks,
  clipId: ClipId,
  boundary: 'left' | 'right',
  delta: number,
  time: ClipEditTime
): number {
  const found = loadedClip(tracks, clipId);
  if (!found) return 0;
  const { track, clip } = found;
  const { sortedClips, sortedIndex } = neighboursOf(track, clip);
  return constrainBoundaryTrim(
    clip,
    delta,
    boundary,
    sortedClips,
    sortedIndex,
    time.minDuration,
    time.tempo
  );
}

/** Move a clip. Null when it cannot move; otherwise the tracks and the delta applied. */
export function moveClip(
  tracks: Tracks,
  clipId: ClipId,
  delta: number,
  time: ClipEditTime
): { tracks: Tracks; delta: number } | null {
  const found = findClip(tracks, clipId, 'moveClip');
  if (!found) return null;
  const { track, clip, clipIndex } = found;
  const { sortedClips, sortedIndex } = neighboursOf(track, clip);
  const applied = constrainClipDrag(clip, delta, sortedClips, sortedIndex, time.tempo);
  if (applied === 0) return null;

  const times = timesAfterMove(clip, applied, time.tempo);
  const moved = withTimes(clip, times, time);
  const clips = track.clips.map((c, i) => (i === clipIndex ? moved : c));
  return { tracks: withTrackClips(tracks, track.id, clips), delta: applied };
}

/** Trim one edge of a clip. Null when nothing changes. */
export function trimClip(
  tracks: Tracks,
  clipId: ClipId,
  boundary: 'left' | 'right',
  delta: number,
  time: ClipEditTime
): Tracks | null {
  const found = findClip(tracks, clipId, 'trimClip');
  if (!found) return null;
  const { track, clip, clipIndex } = found;
  const constrained = constrainTrim(tracks, clipId, boundary, delta, time);
  if (constrained === 0) return null;

  const times = timesAfterTrim(clip, boundary, constrained, time.tempo);
  const trimmed = withTimes(clip, times, time);
  const clips = track.clips.map((c, i) => (i === clipIndex ? trimmed : c));
  return withTrackClips(tracks, track.id, clips);
}

/** Split a clip in two at a time in seconds. Null (with a warning) when it cannot be split there. */
export function splitClip(
  tracks: Tracks,
  clipId: ClipId,
  at: number,
  time: ClipEditTime
): Tracks | null {
  const found = findClip(tracks, clipId, 'splitClip');
  if (!found) return null;
  const { track, clip, clipIndex } = found;
  if (!canSplitAt(clip, at, time.minDuration, time.tempo)) {
    console.warn(
      `[waveform-playlist/engine] splitClip: cannot split clip "${clipId}" at ${at} s ` +
        `(clip range: ${clip.start} s to ${clip.start + clip.duration} s, minDuration: ${time.minDuration} s)`
    );
    return null;
  }

  const { left, right } = splitClipOp(clip, at, time.tempo);
  const clips: AnyClip[] = [...track.clips];
  clips.splice(clipIndex, 1, halfOnTick(clip, left, time), halfOnTick(clip, right, time));
  return withTrackClips(tracks, track.id, clips);
}
