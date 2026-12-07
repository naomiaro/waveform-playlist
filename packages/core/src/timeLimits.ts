/**
 * Time limits on a load: the stall limit of `fetchArrayBuffer` (no data for a
 * time) and the engine's `sourceTimeout` (a total time) are built from these.
 *
 * A load that runs into a limit rejects with an `Error` whose `name` is
 * `'TimeoutError'`, the name `AbortSignal.timeout()` uses. It is aborted
 * through a controller of its own that follows the signal the load was given,
 * never through that signal, so an abort the caller asked for (`AbortError`,
 * or the reason it passed) is always told apart from a limit.
 */

/** How long a fetch waits without receiving data, unless told otherwise: 30 seconds. */
export const DEFAULT_STALL_TIMEOUT = 30_000;

/** The longest delay a timer holds: a longer one fires at once or too early. */
const MAX_TIMER_DELAY = 2 ** 31 - 1;

/**
 * Whether a number of milliseconds is a limit a timer can enforce. False for
 * `Infinity` and for a time no timer can hold (about 24.8 days): no limit.
 * It does not check the value (it answers true for 0 and for a negative
 * number): call it after `assertTimeLimit`.
 */
export function isTimeLimit(milliseconds: number): boolean {
  return milliseconds <= MAX_TIMER_DELAY;
}

/**
 * Throws unless `value` is a number of milliseconds above 0 (`Infinity` is
 * "no limit"): a `TypeError` for a value that is not a number or is NaN, a
 * `RangeError` for 0 or less. `label` names the option in the message.
 */
export function assertTimeLimit(value: number, label: string): void {
  if (typeof value !== 'number' || Number.isNaN(value)) {
    throw new TypeError(
      `[waveform-playlist] ${label} must be a number of milliseconds above 0 ` +
        `(Infinity for no limit), got ${String(value)}`
    );
  }
  if (value <= 0) {
    throw new RangeError(`[waveform-playlist] ${label} must be > 0, got ${String(value)}`);
  }
}

/**
 * An `Error` named `TimeoutError`. A plain `Error`, not a DOMException: under
 * jsdom a DOMException is not an `Error` of the caller's realm, and code that
 * wraps what is not an `Error` would lose the name.
 */
export function timeoutError(message: string): Error {
  return Object.assign(new Error(message), { name: 'TimeoutError' });
}

/**
 * Whether `value` looks like an `AbortSignal`: an `aborted` flag and
 * `addEventListener`. A duck test, not `instanceof`, so that a signal made in
 * another realm (an iframe) is recognised too. What a loader that takes an
 * options object uses to refuse a signal passed in the options' place.
 */
export function isAbortSignal(value: unknown): value is AbortSignal {
  const candidate = value as { aborted?: unknown; addEventListener?: unknown } | null | undefined;
  return (
    typeof candidate?.aborted === 'boolean' && typeof candidate.addEventListener === 'function'
  );
}

/**
 * A controller that is aborted when `signal` is, with the same reason, and
 * that its holder may abort for a reason of its own. `release()` stops
 * following.
 */
export function followSignal(signal: AbortSignal): {
  controller: AbortController;
  release(): void;
} {
  const controller = new AbortController();
  const follow = () => controller.abort(signal.reason);
  if (signal.aborted) follow();
  else signal.addEventListener('abort', follow, { once: true });
  return { controller, release: () => signal.removeEventListener('abort', follow) };
}
