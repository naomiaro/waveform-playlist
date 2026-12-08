/**
 * Signals passed where a loader takes its options. A loader of this library
 * takes its signal in an options object (`{ signal }`); a signal passed in
 * that place would be read as empty options and its abort lost, so it is
 * refused.
 */

/**
 * Whether `value` looks like an `AbortSignal`: an `aborted` flag and
 * `addEventListener`. A duck test, not `instanceof`, so that a signal made in
 * another realm (an iframe) is recognised too.
 */
export function isAbortSignal(value: unknown): value is AbortSignal {
  const candidate = value as { aborted?: unknown; addEventListener?: unknown } | null | undefined;
  return (
    typeof candidate?.aborted === 'boolean' && typeof candidate.addEventListener === 'function'
  );
}

/**
 * Throws a `TypeError` when `options` is a signal (`isAbortSignal`): the
 * signal goes in the options. `entry` names the call in the message and
 * `shape` its new form, e.g. `refuseSignalAsOptions(options, 'parseMidiUrl',
 * 'parseMidiUrl(url, { signal })')`. `shape` must contain `{ signal }`
 * exactly once: the message builds the old form by replacing it with
 * `signal`, so a shape without it gives the same text twice and a second one
 * is left as it is.
 */
export function refuseSignalAsOptions(options: unknown, entry: string, shape: string): void {
  if (!isAbortSignal(options)) return;
  throw new TypeError(
    `[waveform-playlist] ${entry} takes the signal in its options: ` +
      `${shape}, not ${shape.replace('{ signal }', 'signal')}`
  );
}
