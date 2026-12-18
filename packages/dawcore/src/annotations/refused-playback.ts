import type { DawErrorDetail } from '../events';

/**
 * Whether a `daw-error` of `<daw-editor>` says that a play, or a seek's
 * restart, was refused: nothing plays after it, and no annotation is marked as
 * playing, a paused one included (as React's `endRefusedPlay`).
 */
export function refusedPlayback(detail: DawErrorDetail): boolean {
  return detail.operation === 'play' || detail.operation === 'seek';
}
