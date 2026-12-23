/**
 * How late the musician hears the playback a take runs with (#1294). They play
 * to what they hear, so this much is skipped at the take's start
 * (core's `resolveRecordingOffsetSamples`), in its preview and its clip.
 */

/** In seconds. */
export interface PlaybackLatency {
  /** How far ahead of what is heard the adapter's position is (`PlayoutAdapter.lookAhead`). */
  readonly lookAhead: number;
  /** The `outputLatency` of the adapter's context; 0 while the browser has none to say. */
  readonly outputLatency: number;
}

/** Nothing plays: nothing is heard late. */
export const NOTHING_HEARD: PlaybackLatency = Object.freeze({ lookAhead: 0, outputLatency: 0 });

/**
 * One value for a take, read while it runs. A context that has just started or
 * resumed reports an `outputLatency` of 0 at first, so the latest reading
 * counts until one is above 0. That one stands, also after playback has
 * stopped. What plays while the take is being saved is not its playback.
 */
export class TakeLatency {
  private _heard = NOTHING_HEARD;
  private _isOver = false;
  private _hasWarned = false;

  /** `read`: the latency of what plays now, `null` while nothing does. */
  constructor(private readonly _read: () => PlaybackLatency | null) {}

  /** The take captures nothing more: read a last time. */
  end(): void {
    this.get();
    this._isOver = true;
  }

  get(): PlaybackLatency {
    if (this._isOver || this._heard.outputLatency > 0) return this._heard;
    try {
      this._heard = this._read() ?? this._heard;
    } catch (error) {
      // An adapter that cannot say it: neither a stop of its playback nor the
      // end of the take may fail for that. Once per take, not with each message.
      if (!this._hasWarned) {
        console.warn('[waveform-playlist] The latency of the playback could not be read:', error);
      }
      this._hasWarned = true;
    }
    return this._heard;
  }
}
