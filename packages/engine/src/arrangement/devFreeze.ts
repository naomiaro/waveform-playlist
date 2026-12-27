/**
 * Outside production builds, freeze what the arrangement and the engine
 * hand out. The tracks are shared between states, the undo history and
 * every reader, so a write by a consumer would change all of them; frozen,
 * the write throws where it is made (in a module, which is strict code).
 *
 * Frozen: the tracks array, each track, its `clips` array and each clip.
 * Not what a clip refers to (its AudioBuffer, peaks, fades, notes). And the
 * arrangement's musical time, with its lists and their entries.
 */

import type { MusicalTime } from '@waveform-playlist/core';

/** What is frozen: a track with its clips (also one without its view fields, an adapter's). */
type FreezableTrack = { readonly clips: readonly object[] };

declare const process: { env: { NODE_ENV?: string } };

// Development builds are tested at each use, written out, so bundlers can
// replace `process.env.NODE_ENV` and drop the branch. Where there is no
// `process`, or one with no `env` (a page that loads the module without a
// bundler), reading it throws and the `catch` makes it production: nothing is
// frozen. (`typeof process` is not the test: a bundler that replaces
// `process.env.NODE_ENV` may define no global `process`.)

/** Freeze one track with its clips. A track that is already frozen is done. */
export function freezeTrackInDevelopment<T extends FreezableTrack>(track: T): T {
  try {
    if (process.env.NODE_ENV === 'production') return track;
  } catch {
    // No `process` (no bundler): a production page.
    return track;
  }
  if (Object.isFrozen(track)) return track;
  for (const clip of track.clips) Object.freeze(clip);
  Object.freeze(track.clips);
  return Object.freeze(track);
}

/** Freeze a tracks array and every track in it. */
export function freezeTracksInDevelopment<T extends readonly FreezableTrack[]>(tracks: T): T {
  try {
    if (process.env.NODE_ENV === 'production') return tracks;
  } catch {
    // No `process` (no bundler): a production page.
    return tracks;
  }
  for (const track of tracks) freezeTrackInDevelopment(track);
  return Object.freeze(tracks);
}

/** Freeze a musical time, its two lists and their entries. */
export function freezeTimeInDevelopment(time: MusicalTime): MusicalTime {
  try {
    if (process.env.NODE_ENV === 'production') return time;
  } catch {
    // No `process` (no bundler): a production page.
    return time;
  }
  for (const list of [time.tempos, time.meters]) {
    for (const entry of list) Object.freeze(entry);
    Object.freeze(list);
  }
  return Object.freeze(time);
}
