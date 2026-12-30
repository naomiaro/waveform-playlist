import type { TrackId } from '@waveform-playlist/core';

/**
 * The buffer sources that are started and have not ended. They do not follow
 * the Transport, so whoever starts one keeps it here until it ends.
 *
 * A source that is told when to stop stays in the set: a Stop before that time
 * still reaches it. Of two times the earlier one holds, since a later `stop()`
 * of a native source replaces the one before (a loop shorter than the lookahead
 * ends several passes before the first of them is heard).
 */
export class ActiveSources {
  private stopTimes = new Map<AudioBufferSourceNode, number>();

  get size(): number {
    return this.stopTimes.size;
  }

  /** `stopTime`: when the source was already told to stop, if it was. */
  add(source: AudioBufferSourceNode, stopTime = Infinity): void {
    this.stopTimes.set(source, stopTime);
  }

  delete(source: AudioBufferSourceNode): void {
    this.stopTimes.delete(source);
  }

  /** Stops every source at `when` (context time), or now, and forgets it, without one. */
  stop(when: number | undefined, trackId: TrackId): void {
    for (const [source, stopTime] of [...this.stopTimes]) {
      if (when !== undefined && stopTime <= when) continue;
      try {
        if (when === undefined) source.stop();
        else source.stop(when);
      } catch (err) {
        console.warn(
          '[waveform-playlist] Error stopping source on track "' + trackId + '": ' + String(err)
        );
      }
      if (when !== undefined) this.stopTimes.set(source, when);
    }
    if (when === undefined) this.stopTimes.clear();
  }
}
