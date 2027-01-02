import type { ClipId } from '@waveform-playlist/core';
import { SpectrogramAbortError } from '../worker';

/**
 * What a render pass does when the computation or the draw of one clip (or
 * one group of a clip's chunks) fails:
 *
 * - `'end-pass'`: the pass is no longer current (a newer pass replaced it, or
 *   its owner was disposed). It stops, and its errors are dropped: the newer
 *   pass draws.
 * - `'next-clip'`: the worker dropped the computation because the clip's
 *   audio was replaced or removed while it ran (`SpectrogramAbortError` at an
 *   unchanged generation). Only this clip is skipped; the rest of the pass
 *   draws. A clip whose audio was replaced is drawn by the pass its new audio
 *   starts (`clipAudioChanges`).
 * - `'report'`: any other error of a current pass.
 *
 * One rule for both editors: `SpectrogramOrchestrator` (`<daw-editor>`) and
 * the React `SpectrogramProvider`.
 */
export type ClipErrorAction = 'end-pass' | 'next-clip' | 'report';

export function clipErrorAction(error: unknown, passIsCurrent: boolean): ClipErrorAction {
  if (!passIsCurrent) return 'end-pass';
  return error instanceof SpectrogramAbortError ? 'next-clip' : 'report';
}

/**
 * Whether to stop the draw under way for a chunk that is on screen now: when
 * nothing of what it draws is on screen and something else there waits, or when
 * it reaches beyond the buffer, so that its computation can be of a long clip and
 * keep its own chunks on screen waiting. Anything else is soon there: stopped at
 * each step of a scroll, it would never be drawn.
 *
 * One rule for both editors, asked after a scroll, after a clip has moved and
 * after canvases have registered.
 */
export function drawHoldsUpScreen(draw: {
  /** A chunk it draws is on screen now. */
  readonly isOnScreen: boolean;
  /** A chunk it draws is past the buffer around the screen. */
  readonly isBeyondBuffer: boolean;
  /** A chunk it does not draw is on screen, and not drawn yet. */
  readonly isScreenWaiting: boolean;
}): boolean {
  return draw.isOnScreen ? draw.isBeyondBuffer : draw.isScreenWaiting;
}

/** The clips whose audio is new since the last look, by clip id (`clipAudioChanges`). */
export interface ClipAudioChanges {
  /**
   * Clips with audio that were not in the last look: their audio is
   * registered. A clip an undo brings back is added again.
   */
  readonly added: readonly ClipId[];
  /**
   * Clips seen before whose value is now different: a buffer replaced under
   * the same clip id, audio that arrived for a clip that had none, or, where
   * the value is a record of the clip's track and part (`<daw-editor>`), a
   * move between spectrogram tracks, a trim, a slip, a split's left half, or
   * a move onto a spectrogram track. What each needs is the caller's: new
   * audio is registered again and drawn again where the clip has canvases, and
   * another part of the same audio needs only that part
   * (`SpectrogramOrchestrator.setClipPart`).
   */
  readonly replaced: readonly ClipId[];
  /**
   * Clips seen before with a value that now have none: an `updateTrack` that
   * takes a clip's buffer away or, where the value is a record of the clip's
   * part (`<daw-editor>`), a move off a spectrogram track or a switch of its
   * track to another render mode. Their audio is released.
   */
  readonly dropped: readonly ClipId[];
  /**
   * Clips seen before with audio that are gone (an `updateTrack` or a
   * `setTracks` without them, a removed track): their audio is released.
   */
  readonly removed: readonly ClipId[];
}

/**
 * Compares each clip's audio with what it was at the last look. Both maps hold
 * every clip, by id, with its audio, or `null` for a clip without audio (so a
 * clip whose audio arrives later counts as replaced, not added). Values are
 * compared by identity: an `AudioBuffer`, a key that names one, or a record
 * the caller keeps as one object for as long as it does not change.
 *
 * One rule for both editors, over what each one's spectrogram holds.
 * `<daw-editor>` compares each clip's part (its buffer, its track and the
 * range it plays, `null` on a track that draws no spectrogram). With its
 * `SpectrogramOrchestrator` it registers `added`, and of `replaced` those with
 * other audio or another track (`registerClip` draws a clip with canvases
 * again); for the rest of `replaced` it calls `setClipPart`; and it unregisters
 * `dropped` and `removed`. The React `SpectrogramProvider` compares each clip's buffer key,
 * starts a pass for the tracks of `replaced` clips that have canvases, and
 * registers audio by buffer (a range comes with each canvas).
 */
export function clipAudioChanges<A>(
  previous: ReadonlyMap<ClipId, A | null>,
  current: ReadonlyMap<ClipId, A | null>
): ClipAudioChanges {
  const added: ClipId[] = [];
  const replaced: ClipId[] = [];
  const dropped: ClipId[] = [];
  for (const [clipId, audio] of current) {
    const before = previous.get(clipId) ?? null;
    if (audio === null) {
      if (before !== null) dropped.push(clipId);
    } else if (!previous.has(clipId)) added.push(clipId);
    else if (before !== audio) replaced.push(clipId);
  }
  const removed: ClipId[] = [];
  for (const [clipId, audio] of previous) {
    if (audio !== null && !current.has(clipId)) removed.push(clipId);
  }
  return { added, replaced, dropped, removed };
}
