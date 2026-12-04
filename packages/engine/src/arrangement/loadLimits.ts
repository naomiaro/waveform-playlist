/**
 * What the two limits on a loading source share: `sourceTimeout` (a total
 * time, enforced by the arrangement around any `loadSource`) and the stall
 * limit (no data for a time, applied by `defaultLoadSource`).
 *
 * A load that runs into a limit rejects with an `Error` whose `name` is
 * `'TimeoutError'`, the name `AbortSignal.timeout()` uses. It is aborted
 * through a controller of its own that follows the signal the load was given,
 * never through that signal:
 * the arrangement's loader ignores a rejection of a load it aborted itself,
 * and records any other as a failed source that `retry` starts again.
 */

/** How long the default loader waits without receiving data, unless told otherwise. */
export const DEFAULT_SOURCE_STALL_TIMEOUT = 30_000;

/** The longest delay a timer holds: a longer one fires at once or too early. */
const MAX_TIMER_DELAY = 2 ** 31 - 1;

/** False for `Infinity` and for a time no timer can hold (about 24.8 days): no limit. */
export function isLimit(milliseconds: number): boolean {
  return milliseconds <= MAX_TIMER_DELAY;
}

/** A limit, when given, is a number of milliseconds above 0; `Infinity` is "no limit". */
export function assertLimit(value: number, label: string): void {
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
 * A plain `Error` named `TimeoutError`, not a DOMException: under jsdom a
 * DOMException is not an `Error` of the caller's realm, and the loader would
 * wrap it in one that has lost the name.
 */
export function timeoutError(message: string): Error {
  return Object.assign(new Error(message), { name: 'TimeoutError' });
}

/** `1500` as `1.5 s`. */
export function secondsText(milliseconds: number): string {
  return `${milliseconds / 1000} s`;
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
