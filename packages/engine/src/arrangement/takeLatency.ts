/**
 * How late the musician hears the playback a take runs with (#1294). They play
 * to what they hear, so this much is skipped at the take's start
 * (core's `latencySamples`), in its preview and its clip.
 */

export interface PlaybackLatency {
  /** How far ahead of its context's clock the adapter's position runs, in seconds. */
  readonly lookAhead: number;
  /** The device's latency the app gave, in seconds; `undefined` when it gave none. */
  readonly given: number | undefined;
  /** What the browser says now, in seconds; 0 while it does not know. */
  reported(): number;
}

/** In seconds, with the app's value as the adapter has it now. */
export function playbackLatencySeconds({ lookAhead, given, reported }: PlaybackLatency): number {
  return lookAhead + (given ?? reported());
}

/**
 * One value for a take. The app's is the one the adapter had as the playback
 * began, none included: what the app gives or takes away after that is for the
 * next take. With none, the browser's counts, which can come later: a context
 * that has just started or resumed reports an `outputLatency` of 0 at first, so
 * the latest reading counts until one is above 0. That one stands, also after
 * playback has stopped. What plays while the take is being saved is not its
 * playback.
 */
export class TakeLatency {
  private _seconds = 0;
  private _isFinal = false;
  /** What the app had given as the playback began; `null` before it does. */
  private _app: { readonly given: number | undefined } | null = null;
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
    if (this._isOver || this._isFinal) return this._seconds;
    try {
      const now = this._read();
      if (now === null) return this._seconds;
      this._app ??= { given: now.given };
      const { given } = this._app;
      const device = given ?? now.reported();
      this._seconds = now.lookAhead + device;
      this._isFinal = given !== undefined || device > 0;
    } catch (error) {
      // An adapter that cannot say it: neither a stop of its playback nor the
      // end of the take may fail for that. Once per take, not with each message.
      if (!this._hasWarned) {
        console.warn('[waveform-playlist] The latency of the playback could not be read:', error);
      }
      this._hasWarned = true;
    }
    return this._seconds;
  }
}
