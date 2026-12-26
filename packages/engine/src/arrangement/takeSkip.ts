/**
 * How much is skipped at the start of a take, in its preview and its clip
 * (core's `latencySamples`), so that it lands where it was heard: what was
 * captured before the playback it runs with began, a count-in included, and
 * how late the musician heard that playback (#1294).
 */
import type { RecordingTake } from './takes';

export interface PlaybackLatency {
  /** How far ahead of its context's clock the adapter's position runs, in seconds. */
  readonly lookAhead: number;
  /** The device's latency the app gave, in seconds; `undefined` when it gave none. */
  readonly given: number | undefined;
  /** What the browser says now, in seconds; 0 while it does not know. */
  reported(): number;
  /** The position the playback was started at, in seconds. */
  readonly playedFrom: number;
  /** Where it is now, in seconds; `playedFrom` while it rests (a count-in). */
  position(): number;
}

/** In seconds, with the app's value as the adapter has it now. */
export function playbackLatencySeconds({
  lookAhead,
  given,
  reported,
}: Pick<PlaybackLatency, 'lookAhead' | 'given' | 'reported'>): number {
  return lookAhead + (given ?? reported());
}

/** A position that has moved by less rests: the noise of a sum of doubles. */
const RESTS_BELOW_SECONDS = 1e-6;
/** Added while the playback has not begun, so that audio which is still on its
 *  way when the take is stopped is skipped too. The stop waits 1.25 s at most. */
const NOT_BEGUN_MARGIN_SECONDS = 2;
/** How often the clock is read at most until two readings agree. It moves a block
 *  or more at a time, so the second try nearly always does. */
const CLOCK_READINGS = 10;

/**
 * One value for a take: the latency and the lead, each kept once it is known.
 *
 * The latency. The app's is the one the adapter had as the playback
 * began, none included: what the app gives or takes away after that is for the
 * next take. With none, the browser's counts, read from the take's first audio
 * on and not as the playback begins: a context that starts can report a figure
 * that is not its own (0.032, then 0, then 0.024: Chromium), and one that has
 * just started or resumed reports 0, so the latest reading counts until one is
 * above 0. That one stands, also after playback has stopped. What plays while
 * the take is being saved is not its playback.
 *
 * The lead: what was captured before the playback came to where the take is
 * placed. How long the capture has run less how far the playback has moved from
 * there, both read at one moment, so that they can be on two audio contexts:
 * each clock moves in blocks of its own, and the lead is then off by up to the
 * longer block (up to about 10 ms in our runs). Known from the first
 * reading in which the position has moved; a seek or a tempo after it changes
 * nothing. Below 0 when the capture began later than that, by the look-ahead at
 * most: an adapter that has one has scheduled its sound for the position. Without
 * one the clocks do not say which was late. The sound, in Firefox: it starts a
 * source when the task that started it has ended, up to 40 ms late in our runs.
 * Or the capture, in WebKit: it begins a block or more after a sound that is on
 * time.
 */
export class TakeSkip {
  private _latency = 0;
  private _isLatencyFinal = false;
  private _lead = 0;
  private _isLeadFinal = false;
  /** How far the playback had come from where it started, at the take's place. */
  private _placedAfter: number | null = null;
  /** What the app had given as the playback began; `null` before it does. */
  private _app: { readonly given: number | undefined } | null = null;
  private _isOver = false;
  private _hasWarned = false;

  /** `read`: the latency of what plays now, `null` while nothing does. */
  constructor(
    private readonly _read: () => PlaybackLatency | null,
    private readonly _captureStart: RecordingTake['captureStart']
  ) {}

  /** Playback has begun: the app's value of now is the take's, none included. */
  begin(): void {
    if (this._isOver || this._app !== null) return;
    this._attempt(() => {
      const now = this._read();
      if (now === null) return;
      this._app = { given: now.given };
      if (now.given !== undefined) this._takeLatency(now);
    });
  }

  /** The capture begins, and its clip starts at `position`: in the middle of a play, if there is one. */
  place(position: number): void {
    this._attempt(() => {
      const now = this._read();
      this._placedAfter = now === null ? 0 : position - now.playedFrom;
    });
  }

  /** It captures: placed at the position of now, unless it was placed. */
  capturing(): void {
    if (this._placedAfter !== null) return;
    this._attempt(() => {
      const now = this._read();
      this._placedAfter = now === null ? 0 : now.position() - now.playedFrom;
    });
  }

  /** The take captures nothing more: read a last time. */
  end(): void {
    this.get();
    this._isOver = true;
  }

  /** In seconds. While the playback has not begun, more than was captured. */
  get(): number {
    if (!this._isOver && !(this._isLatencyFinal && this._isLeadFinal)) {
      this._attempt(() => {
        const now = this._read();
        if (now === null) return;
        if (!this._isLatencyFinal) this._takeLatency(now);
        if (!this._isLeadFinal) this._takeLead(now);
      });
    }
    return this._latency + this._lead;
  }

  private _takeLatency(now: PlaybackLatency): void {
    this._app ??= { given: now.given };
    const { given } = this._app;
    const device = given ?? now.reported();
    this._latency = now.lookAhead + device;
    this._isLatencyFinal = given !== undefined || device > 0;
  }

  private _takeLead(now: PlaybackLatency): void {
    const reading = this._readBoth(now);
    // Not capturing yet, or a capture that does not say since when.
    if (reading === null) return;
    const played = reading.position - now.playedFrom;
    this._isLeadFinal = played >= RESTS_BELOW_SECONDS;
    this._lead = this._isLeadFinal
      ? Math.max(-now.lookAhead, reading.captured - (played - (this._placedAfter ?? 0)))
      : reading.captured + NOT_BEGUN_MARGIN_SECONDS;
  }

  /**
   * The capture and the position of one moment. The clock can move between two
   * reads, so it is read before and after the position until both agree; the
   * closest reading counts when they never do.
   */
  private _readBoth(now: PlaybackLatency): { captured: number; position: number } | null {
    let closest: { captured: number; position: number } | null = null;
    let apart = Infinity;
    let before = this._captured();
    for (let n = 0; n < CLOCK_READINGS && before !== null && apart > 0; n++) {
      const position = now.position();
      const captured = this._captured();
      if (captured === null) break;
      if (captured - before < apart) {
        apart = captured - before;
        closest = { captured, position };
      }
      before = captured;
    }
    return closest;
  }

  /** How long the take has captured, in seconds. */
  private _captured(): number | null {
    const start = this._captureStart();
    return start && start.context.currentTime - start.time;
  }

  private _attempt(read: () => void): void {
    try {
      read();
    } catch (error) {
      // An adapter that cannot say it: neither a stop of its playback nor the
      // end of the take may fail for that. Once per take, not with each message.
      if (!this._hasWarned) {
        console.warn('[waveform-playlist] What a take has to skip could not be read:', error);
      }
      this._hasWarned = true;
    }
  }
}
