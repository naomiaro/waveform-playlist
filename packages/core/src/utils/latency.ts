import { shownValue } from '../shownValue';

/** The latencies an app can give a playout adapter, in seconds. */
export interface LatencyOptions {
  /**
   * How long after the audio context has played a sound the listener hears it.
   * The playhead, and everything that follows what is heard, waits for it, and
   * a take skips it unless `roundTripLatency` is given. Left out: what the
   * browser reports.
   */
  outputLatency?: number | undefined;
  /**
   * How long after the audio context has played a sound it comes back in a
   * recording: output and input together, as a loopback measures it. For takes
   * and their preview only, in the place of the output latency. Do not count
   * the adapter's `lookAhead` in: it is added.
   */
  roundTripLatency?: number | undefined;
}

/**
 * Whether a value is a latency an app can give: a finite number of seconds, 0
 * or more. Anything else counts as not given.
 */
export function isLatency(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

const LATENCY_NAMES = ['outputLatency', 'roundTripLatency'] as const;
type LatencyName = (typeof LATENCY_NAMES)[number];

/**
 * What an app gave a playout adapter, for both adapters. `undefined` (or
 * `null`) is not given, and can be set again after a value. One that is not a
 * finite number of 0 or more is refused: it counts as not given, with one
 * warning for each of the two names.
 */
export class GivenLatencies {
  private _given: Partial<Record<LatencyName, number>> = {};
  private _warned: readonly LatencyName[] = [];

  /**
   * @param _owner The adapter, as its warnings name it.
   * @param given The adapter's options, if any (`null` in plain JavaScript).
   */
  constructor(
    private readonly _owner: string,
    given?: LatencyOptions | null
  ) {
    for (const name of LATENCY_NAMES) this._set(name, given?.[name]);
  }

  get outputLatency(): number | undefined {
    return this._given.outputLatency;
  }

  set outputLatency(seconds: number | undefined) {
    this._set('outputLatency', seconds);
  }

  get roundTripLatency(): number | undefined {
    return this._given.roundTripLatency;
  }

  set roundTripLatency(seconds: number | undefined) {
    this._set('roundTripLatency', seconds);
  }

  private _set(name: LatencyName, seconds: unknown): void {
    const isGiven = isLatency(seconds);
    this._given = { ...this._given, [name]: isGiven ? seconds : undefined };
    if (isGiven || seconds == null || this._warned.includes(name)) return;
    this._warned = [...this._warned, name];
    console.warn(
      `[waveform-playlist] ${this._owner}: ${name} must be a finite number of seconds, 0 or more, ` +
        `got ${shownValue(seconds)}. It counts as not given.`
    );
  }
}

/**
 * The whole samples of a latency (engine's `takeLatency`), to skip at the
 * start of a take: in its clip at the rate it was captured at, in its preview
 * at the rate it is drawn at. 0 for a latency or a rate that is not a finite
 * number above 0.
 */
export function latencySamples(seconds: number, sampleRate: number): number {
  if (!Number.isFinite(seconds) || !Number.isFinite(sampleRate)) return 0;
  if (seconds <= 0 || sampleRate <= 0) return 0;
  return Math.floor(seconds * sampleRate);
}
