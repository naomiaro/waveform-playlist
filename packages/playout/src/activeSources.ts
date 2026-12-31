import type { StartedSource, TrackId } from '@waveform-playlist/core';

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
  private started = new Map<AudioBufferSourceNode, StartedSource>();

  get size(): number {
    return this.started.size;
  }

  /** What each source was told, for core's rules of a handover. */
  get times(): readonly StartedSource[] {
    return [...this.started.values()];
  }

  add(source: AudioBufferSourceNode, times: StartedSource): void {
    this.started.set(source, times);
  }

  delete(source: AudioBufferSourceNode): void {
    this.started.delete(source);
  }

  /** Stops every source at `when` (context time), or now, and forgets it, without one. */
  stop(when: number | undefined, trackId: TrackId): void {
    for (const source of [...this.started.keys()]) this.stopSource(source, when, trackId);
  }

  /** Stops each source at `when`, and at once one that `playsOn` refuses. */
  handOver(when: number, playsOn: (times: StartedSource) => boolean, trackId: TrackId): void {
    for (const [source, times] of [...this.started]) {
      this.stopSource(source, playsOn(times) ? when : undefined, trackId);
    }
  }

  private stopSource(
    source: AudioBufferSourceNode,
    when: number | undefined,
    trackId: TrackId
  ): void {
    const times = this.started.get(source);
    if (!times || (when !== undefined && times.stopsAt <= when)) return;
    try {
      if (when === undefined) source.stop();
      else source.stop(when);
    } catch (err) {
      console.warn(
        '[waveform-playlist] Error stopping source on track "' + trackId + '": ' + String(err)
      );
    }
    if (when === undefined) this.started.delete(source);
    else this.started.set(source, { ...times, stopsAt: when });
  }
}
