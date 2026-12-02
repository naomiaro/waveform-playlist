/**
 * Checks a track must pass before it enters an arrangement. Each throws
 * before anything has changed (#756).
 */

import { assertTrackKind, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { trackClipSpans } from '../operations/clipOperations';

/** The rate a loading clip's span is counted at when the track holds no loaded clip. */
const SPAN_RATE_WITHOUT_AUDIO = 48000;

/**
 * A track holds audio clips or MIDI clips, never both (#756). A clip that is
 * still loading is an audio clip (its source becomes an AudioBuffer, and it
 * has no `midiNotes`), so a MIDI track that holds one is refused like a MIDI
 * track that holds a loaded audio clip. No state of an arrangement therefore
 * has a loading clip on a MIDI track.
 */
export function assertClipsOfTrackKind(track: ArrangementTrack): void {
  // Whatever else a loading clip carries (plain JavaScript can give it
  // `midiNotes`), it is read as an audio clip: that is what it will become.
  const clips = track.clips.map((clip) =>
    isLoadingClip(clip) ? { id: clip.id, name: clip.name } : clip
  );
  assertTrackKind({ ...track, clips } as ClipTrack);
}

/** Readers address a clip by its id within its track, so two clips of one id cannot be told apart. */
export function assertUniqueClipIds(track: ArrangementTrack): void {
  const seen = new Set<string>();
  for (const clip of track.clips) {
    if (seen.has(clip.id)) {
      throw new Error(
        `[waveform-playlist] Track "${track.id}" has a duplicate clip id "${clip.id}". ` +
          'Clip ids must be unique within a track.'
      );
    }
    seen.add(clip.id);
  }
}

/** Two clips of a track that overlap, by id, in time order. */
export interface ClipOverlap {
  first: string;
  second: string;
}

/**
 * The first two clips of `clips` that overlap, or null (#859; the
 * maintainer's rule of #748: clips on a track do not overlap). Not two loaded
 * clips, not a loaded clip and a loading clip of known length, and no clip
 * starts inside another or where a clip of unknown length starts. Spans are
 * counted at the rate of the loaded clips, the rate edits use; with none, at
 * any rate for clips of known length: both ends of a loading clip are rounded
 * from their own time, so they do not overlap in samples when they do not in
 * seconds. Two starts of clips of unknown length less than one sample apart
 * can round to one sample at another rate (#859 review); at the rate the
 * audio decodes at, the arrival is cut or refused. The rule the
 * arrangement refuses a track by, for a host that refuses one clip instead.
 */
export function findClipOverlap(clips: readonly (AudioClip | LoadingClip)[]): ClipOverlap | null {
  const loaded = clips.find((clip): clip is AudioClip => !isLoadingClip(clip));
  const spans = trackClipSpans(clips, loaded ? loaded.sampleRate : SPAN_RATE_WITHOUT_AUDIO);
  for (let i = 1; i < spans.length; i++) {
    const before = spans[i - 1];
    const after = spans[i];
    if (before.startSample + before.durationSamples > after.startSample) {
      return { first: before.id, second: after.id };
    }
  }
  return null;
}

/** A track whose clips overlap (`findClipOverlap`) cannot enter. */
export function assertNoOverlappingClips(track: ArrangementTrack): void {
  const overlap = findClipOverlap(track.clips);
  if (overlap) {
    throw new Error(
      `[waveform-playlist] Track "${track.id}": clip "${overlap.first}" overlaps clip ` +
        `"${overlap.second}". Clips on a track cannot overlap.`
    );
  }
}

/** Mixer values, adapter nodes and every edit are keyed by track id. */
export function assertUniqueTrackIds(tracks: readonly ArrangementTrack[]): void {
  const seen = new Set<string>();
  for (const track of tracks) {
    if (seen.has(track.id)) throw duplicateTrackId(track.id);
    seen.add(track.id);
  }
}

export function duplicateTrackId(trackId: string): Error {
  return new Error(
    `[waveform-playlist] Duplicate track id "${trackId}". Track ids must be unique in an arrangement.`
  );
}

export function assertFiniteNumber(value: number, label: string, requirement: string): void {
  // Number.isFinite does not convert, so a string, null or undefined is refused too.
  if (!Number.isFinite(value)) {
    throw new TypeError(
      `[waveform-playlist] ${label} must be ${requirement}, got ${String(value)}`
    );
  }
}

/** A position in a list is a whole number: a fraction is not truncated, and no non-number is read as one. */
export function assertInteger(value: number, label: string): void {
  if (!Number.isInteger(value)) {
    throw new TypeError(`[waveform-playlist] ${label} must be an integer, got ${String(value)}`);
  }
}

export function assertPositiveFinite(value: number, label: string): void {
  assertFiniteNumber(value, label, 'a positive finite number');
  if (value <= 0) {
    throw new RangeError(`[waveform-playlist] ${label} must be > 0, got ${String(value)}`);
  }
}

export function assertNonNegative(value: number, label: string): void {
  assertFiniteNumber(value, label, 'a finite number >= 0');
  if (value < 0) {
    throw new RangeError(`[waveform-playlist] ${label} must be >= 0, got ${String(value)}`);
  }
}

/** A clip fade, when given (not undefined or null), must be an object with a finite duration >= 0. */
export function assertValidFade(fade: unknown, label: string): void {
  if (typeof fade !== 'object') {
    throw new TypeError(
      `[waveform-playlist] ${label} must be an object with a finite duration >= 0, got ${String(fade)}`
    );
  }
  assertNonNegative((fade as { duration: number }).duration, `${label}.duration`);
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
      `[waveform-playlist] ${context}: pan must be between -1 and 1, got ${String(pan)}`
    );
  }
}

/**
 * A loaded clip's numbers must be ones that can be played (#985). An optional
 * field that is undefined or null is not given: the arrangement fills in gain,
 * sourceDurationSamples and startTick when the clip enters, and a fade that is
 * not given is no fade.
 */
export function assertValidLoadedClipNumbers(trackId: string, clip: AudioClip): void {
  const prefix = `Track "${trackId}", clip "${clip.id}"`;
  assertNonNegative(clip.startSample, `${prefix}: startSample`);
  assertNonNegative(clip.offsetSamples, `${prefix}: offsetSamples`);
  assertFiniteNumber(clip.durationSamples, `${prefix}: durationSamples`, 'a finite number >= 1');
  if (clip.durationSamples < 1) {
    throw new RangeError(
      `[waveform-playlist] ${prefix}: durationSamples must be >= 1, got ${String(clip.durationSamples)}`
    );
  }
  assertPositiveFinite(clip.sampleRate, `${prefix}: sampleRate`);
  if (clip.gain != null) assertNonNegative(clip.gain, `${prefix}: gain`);
  if (clip.sourceDurationSamples != null) {
    assertNonNegative(clip.sourceDurationSamples, `${prefix}: sourceDurationSamples`);
  }
  if (clip.startTick != null) assertNonNegative(clip.startTick, `${prefix}: startTick`);
  if (clip.fadeIn != null) assertValidFade(clip.fadeIn, `${prefix}: fadeIn`);
  if (clip.fadeOut != null) assertValidFade(clip.fadeOut, `${prefix}: fadeOut`);
}

/**
 * A track's mixer numbers (when given; undefined or null takes the default)
 * and its loaded clips' numbers must be ones that can be played (#985).
 * Loading clips are checked by `resolveLoadingClip` when their audio arrives.
 */
export function assertValidTrackNumbers(track: ArrangementTrack): void {
  if (track.volume != null) assertValidVolume(track.volume, `Track "${track.id}"`);
  if (track.pan != null) assertValidPan(track.pan, `Track "${track.id}"`);
  for (const clip of track.clips) {
    if (isLoadingClip(clip)) continue;
    assertValidLoadedClipNumbers(track.id, clip);
  }
}
