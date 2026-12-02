/**
 * Add User Tracks
 *
 * For the example pages that take dropped or picked audio files. What an app
 * adds to the arrangement is not an undo step (#994): content the page loads
 * stays through every Undo. A drop is the user's own edit, so these tracks
 * are added with `{ undoable: true }`, all of one drop in one transaction:
 * one Undo takes the whole drop out, however many files it held.
 */

import type { ArrangementTrack } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';

export function addUserTracks(
  arrangement: Arrangement,
  tracks: readonly ArrangementTrack[]
): void {
  if (tracks.length === 0) return;
  arrangement.beginTransaction();
  try {
    for (const track of tracks) arrangement.addTrack(track, { undoable: true });
  } finally {
    arrangement.commitTransaction();
  }
}
