import type { ArrangementPlaybackPoint } from './attach';
import { ARRANGEMENT_PLAYBACK } from './attach';
import type { Arrangement } from './types';

/**
 * Why the tempos cannot change now, or `null` when they can: only at rest
 * (maintainer, 2026-12-26). What plays is scheduled at the tempo there is, and
 * would have to jump, or be stretched. A play that waits for its engine or the
 * audio context counts, and so does a take without playback, until it is saved:
 * one piece of audio cannot be on the beats of two tempos.
 */
export function tempoRefusal(
  arrangement: Pick<Arrangement, 'takeTrackIds'> & {
    readonly [ARRANGEMENT_PLAYBACK]: Pick<ArrangementPlaybackPoint, 'isPlaying'>;
  },
  caller: string
): Error | null {
  const refuse = (why: string) =>
    new Error(`[waveform-playlist] ${caller}: the tempo cannot be changed while ${why}`);
  if (arrangement[ARRANGEMENT_PLAYBACK].isPlaying()) {
    return refuse('the arrangement plays. Pause or stop it first.');
  }
  if (arrangement.takeTrackIds.size > 0) {
    return refuse('a take is being recorded or saved. Stop the take first, and wait for its end.');
  }
  return null;
}
