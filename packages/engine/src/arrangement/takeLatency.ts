/**
 * How late the musician hears the playback a take runs with (#1294). They play
 * to what they hear, so this much is skipped at the take's start
 * (core's `latencySamples`), in its preview and its clip.
 */

export interface PlaybackLatency {
  /** The adapter's `lookAhead` and the device's latency together. */
  readonly seconds: number;
  /** Not one the browser may still have to say: it stands for the take. */
  readonly isFinal: boolean;
}

/** Nothing plays: nothing is heard late. */
const NOTHING_HEARD: PlaybackLatency = Object.freeze({ seconds: 0, isFinal: false });

/**
 * One value for a take, read while it runs. A context that has just started or
 * resumed reports an `outputLatency` of 0 at first, so the latest reading
 * counts until one is above 0, or is the app's own. That one stands, also after
 * playback has stopped, and a value the app gives after it is for the next
 * take. What plays while the take is being saved is not its playback.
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

  /** In seconds. */
  get(): number {
    if (this._isOver || this._heard.isFinal) return this._heard.seconds;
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
    return this._heard.seconds;
  }
}
