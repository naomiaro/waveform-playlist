import type { StartedSource, TrackId } from '@waveform-playlist/core';

interface TimedSource {
  readonly times: StartedSource;
  /** The time its `stop()` was given; `Infinity` when it was not called. */
  readonly toldToStopAt: number;
}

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
  private started = new Map<AudioBufferSourceNode, TimedSource>();

  get size(): number {
    return this.started.size;
  }

  /** What each source was told, for core's rules of a handover. */
  get times(): readonly StartedSource[] {
    return [...this.started.values()].map(({ times }) => times);
  }

  /** `toldToStopAt`: when the caller has given the source a `stop()` of its own. */
  add(source: AudioBufferSourceNode, times: StartedSource, toldToStopAt = Infinity): void {
    this.started.set(source, { times, toldToStopAt });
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
    for (const [source, { times }] of [...this.started]) {
      this.stopSource(source, playsOn(times) ? when : undefined, trackId);
    }
  }

  private stopSource(
    source: AudioBufferSourceNode,
    when: number | undefined,
    trackId: TrackId
  ): void {
    const told = this.started.get(source);
    // An earlier stop holds. The end of its audio does not count: that is not
    // known so exactly, and a stop after it changes nothing.
    if (!told || (when !== undefined && told.toldToStopAt <= when)) return;
    try {
      if (when === undefined) source.stop();
      else source.stop(when);
    } catch (err) {
      console.warn(
        '[waveform-playlist] Error stopping source on track "' + trackId + '": ' + String(err)
      );
    }
    if (when === undefined) this.started.delete(source);
    else {
      const stopsAt = Math.min(when, told.times.stopsAt);
      this.started.set(source, { times: { ...told.times, stopsAt }, toldToStopAt: when });
    }
  }
}
