/**
 * Checks a track must pass before it enters an arrangement. Each throws
 * before anything has changed (#756).
 */

import {
  assertMidiClipBeats,
  beatProblem,
  assertTimebase,
  assertTrackKind,
  clipDurationUnits,
  clipEndUnits,
  clipTimeLimitMessage,
  clipTimeOverLimit,
  clipPastSourceMessage,
  clipRunsPastSource,
  clipSourceDuration,
  clipTimeUnits,
  fadeProblem,
  isLoadingClip,
  isLoadingMidiClip,
  isMidiClip,
  isTimebase,
  tempoProblem,
  shownValue,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  TrackClip,
  LoadingClip,
  NewMidiClip,
  NewTrack,
  Timebase,
  TrackId,
  ClipId,
} from '@waveform-playlist/core';
import { trackClipSpans } from '../operations/clipOperations';

/**
 * A track holds audio clips or MIDI clips, never both (#756), a clip that is
 * still loading included: core's `clipKind` says which it will be.
 */
export function assertClipsOfTrackKind(track: NewTrack): void {
  assertTrackKind(track);
  assertTimebase(track);
}

export function checkedTimebase(value: Timebase, caller: string): Timebase {
  if (isTimebase(value)) return value;
  throw new TypeError(
    `[waveform-playlist] EditorEngine: ${caller} must be 'seconds' or 'beats', got ${shownValue(value)}`
  );
}

/** Two clips of one id on a track cannot be told apart (across tracks: `assertClipIdsNotHeldElsewhere`). */
export function assertUniqueClipIds(track: NewTrack): void {
  const seen = new Set<string>();
  for (const clip of track.clips) {
    if (seen.has(clip.id)) {
      throw new Error(
        `[waveform-playlist] Track "${track.id}" has a duplicate clip id "${clip.id}". ` +
          'Clip ids must be unique in an arrangement.'
      );
    }
    seen.add(clip.id);
  }
}

/**
 * Clip ids are unique across the arrangement, not only within a track
 * (#1034): a cache keyed by clip id (React's `derivePeaks`, dawcore's peaks)
 * would otherwise hold one entry for two clips. A clip keeps its id when it
 * moves to another track, so it leaves its track before it enters the other.
 * `others` are the tracks `track` would sit beside.
 */
export function assertClipIdsNotHeldElsewhere(
  track: ArrangementTrack,
  others: readonly ArrangementTrack[]
): void {
  const ids = new Set(track.clips.map((clip) => clip.id));
  for (const other of others) {
    const held = other.clips.find((clip) => ids.has(clip.id));
    if (held) {
      throw new Error(
        `[waveform-playlist] Track "${track.id}" has clip id "${held.id}", which track ` +
          `"${other.id}" already holds. Clip ids must be unique in an arrangement.`
      );
    }
  }
}

/**
 * The list of clips an `updateTrack` names as removed (#1067), checked
 * before anything else, in every form of the call: an array of strings, no
 * id twice (each would be listed, and reported, once per mention).
 */
export function assertRemovedClipIdList(removedClips: readonly ClipId[]): void {
  if (!Array.isArray(removedClips) || removedClips.some((id) => typeof id !== 'string')) {
    throw new TypeError(
      '[waveform-playlist] updateTrack: removedClips must be an array of clip ids (strings)'
    );
  }
  const twice = removedClips.find((id, i) => removedClips.indexOf(id) !== i);
  if (twice !== undefined) {
    throw new Error(`[waveform-playlist] updateTrack: removedClips names clip "${twice}" twice`);
  }
}

/**
 * The clips an `updateTrack` names as removed are held by none of `tracks`:
 * the new track and every other track (#1119). A change that listed a clip
 * another track still holds would report a live clip as removed.
 */
export function assertRequestedRemovalsGone(
  tracks: readonly ArrangementTrack[],
  removedClips: readonly ClipId[]
): void {
  if (removedClips.length === 0) return;
  const removed = new Set(removedClips);
  for (const track of tracks) {
    const kept = track.clips.find((clip) => removed.has(clip.id));
    if (kept) {
      throw new Error(
        `[waveform-playlist] updateTrack: removedClips names clip "${kept.id}", which track ` +
          `"${track.id}" still holds`
      );
    }
  }
}

/** Two clips of a track that overlap, by id, in time order. */
export interface ClipOverlap {
  first: ClipId;
  second: ClipId;
}

/**
 * The first two clips of `clips` that overlap, or null (#859; the
 * maintainer's rule of #748: clips on a track do not overlap). Not two loaded
 * clips, not a loaded clip and a loading clip of known length, and no clip
 * starts inside another or where a clip of unknown length starts. Times are
 * compared on the clip-time grid, so the answer does not depend on a sample
 * rate: clips that touch in seconds do not overlap, at any rate their
 * samples are counted at. The rule the arrangement refuses a track by, for a
 * host that refuses one clip instead.
 */
export function findClipOverlap(clips: readonly (TrackClip | LoadingClip)[]): ClipOverlap | null {
  const spans = trackClipSpans(clips);
  for (let i = 1; i < spans.length; i++) {
    const before = spans[i - 1];
    const after = spans[i];
    if (clipEndUnits(before) > clipTimeUnits(after.start)) {
      return { first: before.id, second: after.id };
    }
  }
  return null;
}

/** A span's place on the clip-time grid. */
interface UnitSpan {
  id: ClipId;
  start: number;
  end: number;
}

const unitSpans = (clips: readonly (TrackClip | LoadingClip)[]): UnitSpan[] =>
  trackClipSpans(clips).map((span) => ({
    id: span.id,
    start: clipTimeUnits(span.start),
    end: clipEndUnits(span),
  }));

/** The first unit where `now` holds two clips or more, and more than `before` does. */
function firstFullerUnit(now: readonly UnitSpan[], before: readonly UnitSpan[]): number | null {
  const steps = new Map<number, { now: number; before: number }>();
  const step = (unit: number, list: 'now' | 'before', by: number) => {
    const at = steps.get(unit) ?? { now: 0, before: 0 };
    steps.set(unit, { ...at, [list]: at[list] + by });
  };
  for (const [list, spans] of [['now', now] as const, ['before', before] as const]) {
    for (const { start, end } of spans) {
      step(start, list, 1);
      step(end, list, -1);
    }
  }
  let held = 0;
  let heldBefore = 0;
  for (const [unit, by] of [...steps].sort(([a], [b]) => a - b)) {
    held += by.now;
    heldBefore += by.before;
    if (held > 1 && held > heldBefore) return unit;
  }
  return null;
}

/**
 * The first overlap in `clips` that `before`, the track's clips until now,
 * did not have, or null (#1343). A tempo change moves starts and leaves
 * lengths, so a track can hold clips that overlap without an edit (#1062). An
 * edit of it is refused only where the track would hold more clips at once
 * than it did: a clip can be removed, renamed or added elsewhere, and a take
 * can cut a clip that overlaps (its tail is a new clip, over the same
 * neighbour). With no overlap in `before` it finds one where
 * `findClipOverlap` does, for clips an arrangement can hold (each id once,
 * each clip with a length). One of the two clips it names is new, or has
 * another place.
 */
export function findAddedClipOverlap(
  clips: readonly (TrackClip | LoadingClip)[],
  before: readonly (TrackClip | LoadingClip)[]
): ClipOverlap | null {
  // The usual case, and nothing to compare.
  if (findClipOverlap(clips) === null) return null;
  const now = unitSpans(clips);
  const held = unitSpans(before);
  const unit = firstFullerUnit(now, held);
  if (unit === null) return null;
  const there = now.filter((span) => span.start <= unit && unit < span.end);
  const places = new Map(held.map((span) => [span.id, span]));
  const changed = there.find(({ id, start, end }) => {
    const place = places.get(id);
    return place?.start !== start || place.end !== end;
  });
  const other = there.find((span) => span !== changed);
  // More clips there than before, so one of the two or more has changed.
  if (!changed || !other) return null;
  const [first, second] =
    there.indexOf(changed) < there.indexOf(other) ? [changed, other] : [other, changed];
  return { first: first.id, second: second.id };
}

function overlapError(track: ArrangementTrack, overlap: ClipOverlap): Error {
  return new Error(
    `[waveform-playlist] Track "${track.id}": clip "${overlap.first}" overlaps clip ` +
      `"${overlap.second}". Clips on a track cannot overlap.`
  );
}

/** A track whose clips overlap (`findClipOverlap`) cannot enter. */
export function assertNoOverlappingClips(track: ArrangementTrack): void {
  const overlap = findClipOverlap(track.clips);
  if (overlap) throw overlapError(track, overlap);
}

/** An edit of a track cannot add an overlap (`findAddedClipOverlap`). */
export function assertNoAddedOverlap(track: ArrangementTrack, before: ArrangementTrack): void {
  const overlap = findAddedClipOverlap(track.clips, before.clips);
  if (overlap) throw overlapError(track, overlap);
}

/** Mixer values, adapter nodes and every edit are keyed by track id. */
export function assertUniqueTrackIds(tracks: readonly { readonly id: TrackId }[]): void {
  const seen = new Set<string>();
  for (const track of tracks) {
    if (seen.has(track.id)) throw duplicateTrackId(track.id);
    seen.add(track.id);
  }
}

export function duplicateTrackId(trackId: TrackId): Error {
  return new Error(
    `[waveform-playlist] Duplicate track id "${trackId}". Track ids must be unique in an arrangement.`
  );
}

export function assertFiniteNumber(value: number, label: string, requirement: string): void {
  // Number.isFinite does not convert, so a string, null or undefined is refused too.
  if (!Number.isFinite(value)) {
    throw new TypeError(
      `[waveform-playlist] ${label} must be ${requirement}, got ${shownValue(value)}`
    );
  }
}

/** A position in a list is a whole number: a fraction is not truncated, and no non-number is read as one. */
export function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new TypeError(
      `[waveform-playlist] ${label} must be an integer, got ${shownValue(value)}`
    );
  }
}

export function assertPositiveFinite(value: number, label: string): void {
  assertFiniteNumber(value, label, 'a positive finite number');
  if (value <= 0) {
    throw new RangeError(`[waveform-playlist] ${label} must be > 0, got ${shownValue(value)}`);
  }
}

/**
 * A tempo is core's rule (`tempoProblem`: from 1 to 1000 bpm). Anything else
 * throws: a `TypeError` for a value that is not a finite number, a `RangeError`
 * for one out of range. `label` names the caller.
 */
export function assertValidTempo(bpm: number, label: string): void {
  const problem = tempoProblem(bpm);
  if (problem === null) return;
  const ErrorType = Number.isFinite(bpm) ? RangeError : TypeError;
  throw new ErrorType(`[waveform-playlist] ${label}: ${problem}`);
}

export function assertNonNegative(value: number, label: string): void {
  assertFiniteNumber(value, label, 'a finite number >= 0');
  if (value < 0) {
    throw new RangeError(`[waveform-playlist] ${label} must be >= 0, got ${shownValue(value)}`);
  }
}

/** A beat: a `TypeError` for no finite number, a `RangeError` for one out of range. */
export function assertBeat(value: number, label: string): void {
  assertNonNegative(value, label);
  const problem = beatProblem(value);
  if (problem !== null) throw new RangeError(`[waveform-playlist] ${label}: ${problem}`);
}

/**
 * A clip fade, when given (not undefined or null), must be an object with a
 * finite duration >= 0, and a `type` that is one of core's `FADE_TYPES` or
 * not given (#489): core's `fadeProblem`, thrown as a `RangeError` for a
 * duration below 0 and a `TypeError` otherwise.
 */
export function assertValidFade(fade: unknown, label: string): void {
  const problem = fadeProblem(fade, label);
  if (!problem) return;
  const duration = (fade as { duration?: unknown }).duration;
  // A finite duration below 0 is out of range; anything else is the wrong kind.
  const outOfRange = typeof duration === 'number' && Number.isFinite(duration) && duration < 0;
  const message = `[waveform-playlist] ${problem}`;
  throw outOfRange ? new RangeError(message) : new TypeError(message);
}

/** Volume is linear gain: a finite number >= 0 (above 1 boosts). */
export function assertValidVolume(volume: number, context: string): void {
  assertNonNegative(volume, `${context}: volume`);
}

/** Track pan must be a finite number in [-1, 1]. */
export function assertValidPan(pan: number, context: string): void {
  assertFiniteNumber(pan, `${context}: pan`, 'a finite number in [-1, 1]');
  if (pan < -1 || pan > 1) {
    throw new RangeError(
      `[waveform-playlist] ${context}: pan must be between -1 and 1, got ${shownValue(pan)}`
    );
  }
}

/**
 * A loaded clip's numbers must be ones that can be played (#985), and its
 * end in the source (`offset + duration`) must not run past the source
 * (#1093; a sample at 44100 Hz of rounding is allowed), the source's length
 * read from its owner (core's `clipSourceDuration`: the buffer, else
 * `sourceDuration`, else the peaks; #1096). A MIDI clip that carries an
 * `audioBuffer` is refused with a `TypeError`: its notes are its source. An optional
 * field that is undefined or null is not given: the arrangement fills in gain
 * (an audio clip's) and startBeat, and stores sourceDuration from its owner, when the clip
 * enters, and a fade that is not given is no fade. A clip in the shape from before clip times were
 * seconds (sample counts, no `start`) is refused here, by its missing `start`.
 */
export function assertValidLoadedClipNumbers(
  trackId: TrackId,
  clip: TrackClip | NewMidiClip
): void {
  if (isMidiClip(clip)) {
    assertValidMidiClipNumbers(trackId, clip);
    return;
  }
  const prefix = `Track "${trackId}", clip "${clip.id}"`;
  assertNonNegative(clip.start, `${prefix}: start`);
  assertNonNegative(clip.offset, `${prefix}: offset`);
  assertPositiveFinite(clip.duration, `${prefix}: duration`);
  // The grid is where clips are compared: a clip needs a length there, and
  // its times below the limit, where every unit is exact in seconds.
  const overLimit = clipTimeOverLimit(clip);
  if (overLimit !== null) {
    throw new RangeError(`[waveform-playlist] ${prefix}: ${clipTimeLimitMessage(overLimit, clip)}`);
  }
  if (clipDurationUnits(clip) < 1) {
    throw new RangeError(
      `[waveform-playlist] ${prefix}: duration is too short, got ${shownValue(clip.duration)}`
    );
  }
  if (clip.sourceDuration != null) {
    assertNonNegative(clip.sourceDuration, `${prefix}: sourceDuration`);
  }
  // A clip plays a part of its source and never runs past its end (#1093).
  // The source's length is what the arrangement will hold, from its owner:
  // the audio's, else sourceDuration, else the peaks' (#1096; a clip with
  // none gets its end in the source, which cannot run past).
  const source = clipSourceDuration(clip);
  if (source != null && clipRunsPastSource(clip, source)) {
    throw new RangeError(`[waveform-playlist] ${prefix}: ${clipPastSourceMessage(clip, source)}`);
  }
  if (clip.startBeat != null) assertBeat(clip.startBeat, `${prefix}: startBeat`);
  if (clip.gain != null) assertNonNegative(clip.gain, `${prefix}: gain`);
  if (clip.fadeIn != null) assertValidFade(clip.fadeIn, `${prefix}: fadeIn`);
  if (clip.fadeOut != null) assertValidFade(clip.fadeOut, `${prefix}: fadeOut`);
  // Last: a clip of the old shape alone is refused above, by its missing `start`.
  assertNoOldClipFields(trackId, clip);
}

/**
 * The numbers of a MIDI clip, each of which may be missing: the arrangement
 * works out the ones a clip lacks (`NewMidiClip`). An `audioBuffer` is refused
 * with a `TypeError`: its notes are its source, and its length follows from
 * them (#1096). A gain or a fade is not read, and not kept.
 */
export function assertValidMidiClipNumbers(trackId: TrackId, clip: NewMidiClip): void {
  const prefix = `Track "${trackId}", clip "${clip.id}"`;
  const { start, offset, duration } = clip;
  if (start != null) assertNonNegative(start, `${prefix}: start`);
  if (offset != null) assertNonNegative(offset, `${prefix}: offset`);
  if (duration != null) assertPositiveFinite(duration, `${prefix}: duration`);
  assertMidiClipBeats(clip, `[waveform-playlist] ${prefix}`);
  const times = { start: start ?? 0, offset: offset ?? 0, duration: duration ?? 0 };
  const overLimit = clipTimeOverLimit(times);
  if (overLimit !== null) {
    throw new RangeError(
      `[waveform-playlist] ${prefix}: ${clipTimeLimitMessage(overLimit, times)}`
    );
  }
  if (clip.audioBuffer != null) {
    throw new TypeError(
      `[waveform-playlist] ${prefix}: a MIDI clip takes no audioBuffer; its notes are its source`
    );
  }
  assertNoOldClipFields(trackId, clip);
}

/** The fields a clip held as sample counts before its times were seconds. */
const OLD_CLIP_FIELDS = [
  'startSample',
  'durationSamples',
  'offsetSamples',
  'sourceDurationSamples',
];

/**
 * A clip that gives a field of the shape from before clip times were seconds
 * is refused (#1007): nothing reads it. A loading clip is made from `start`,
 * `offset` and `duration` when its audio arrives, so it would load at 0, as
 * long as its audio; a loaded clip would sit where its seconds say, whatever
 * the sample counts beside them said. A field that is undefined or null is
 * not given.
 */
export function assertNoOldClipFields(
  trackId: TrackId,
  clip: TrackClip | LoadingClip | NewMidiClip
): void {
  const given: Record<string, unknown> = { ...clip };
  const old = OLD_CLIP_FIELDS.find((name) => given[name] != null);
  if (old === undefined) return;
  throw new TypeError(
    `[waveform-playlist] Track "${trackId}", clip "${clip.id}": ${old} is no longer a clip field; give start, offset and duration in seconds`
  );
}

/**
 * The numbers of a MIDI clip that is still loading. Unlike a loading audio
 * clip's they are read at once, since they become beats.
 */
export function assertValidLoadingClipNumbers(trackId: TrackId, clip: LoadingClip): void {
  if (!isLoadingMidiClip(clip)) {
    assertNoOldClipFields(trackId, clip);
    return;
  }
  const { midiTrack } = clip;
  if (midiTrack != null && !(Number.isSafeInteger(midiTrack) && midiTrack >= 0)) {
    throw new RangeError(
      `[waveform-playlist] Track "${trackId}", clip "${clip.id}": midiTrack must be a whole number of 0 or more, got ${shownValue(midiTrack)}`
    );
  }
  assertValidMidiClipNumbers(trackId, { ...clip, src: undefined, midiNotes: [] });
}

/**
 * A track's mixer numbers (when given; undefined or null takes the default)
 * and its loaded clips' numbers must be ones that can be played (#985).
 * A loading audio clip's numbers are checked by `resolveLoadingClip` when its audio
 * arrives; here it is only refused for fields of the old shape.
 */
export function assertValidTrackNumbers(track: NewTrack): void {
  if (track.volume != null) assertValidVolume(track.volume, `Track "${track.id}"`);
  if (track.pan != null) assertValidPan(track.pan, `Track "${track.id}"`);
  for (const clip of track.clips) {
    if (isLoadingClip(clip)) assertValidLoadingClipNumbers(track.id, clip);
    else assertValidLoadedClipNumbers(track.id, clip);
  }
}
