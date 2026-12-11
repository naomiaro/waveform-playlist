/**
 * The first ready of a playlist, the one rule both editors read
 * (`WebAudioProvider` and `<daw-editor>`): it happens the first time an engine
 * is attached and no source of the arrangement is pending. Play is refused
 * before it, and the built-in Play button is unavailable until it.
 */
export interface CanPlayArrangementState {
  /** The first ready has happened already (for this provider mount, or this arrangement in `<daw-editor>`). */
  readonly hasBeenReady: boolean;
  /** An engine is attached to the arrangement now. */
  readonly engineAttached: boolean;
  /**
   * Sources that are still loading (`arrangement.sources`' `pendingCount`),
   * plus anything the editor holds that has not entered the arrangement yet.
   */
  readonly pendingSources: number;
}

/**
 * True when a play would start: from the first ready on. It stays true
 * after it, through a later engine build (the play waits for the engine) and
 * a later load (it plays what has loaded).
 */
export function canPlayArrangement(state: CanPlayArrangementState): boolean {
  return state.hasBeenReady || (state.engineAttached && state.pendingSources === 0);
}
