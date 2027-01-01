/** More than it takes to tell every source of a play when to start, on a slow device too. */
const MARGIN_SECONDS = 0.01;
/** The buffer of a context that does not tell its own (Firefox reports 0). */
const UNTOLD_BUFFER_SECONDS = 0.015;

/**
 * How long after `play()` its sound begins, in seconds: every source of the play
 * is told one time, a little ahead. Told "now", a source whose start reaches
 * the audio thread after the next block of 128 samples is as much late until it
 * ends, and the one beside it is not.
 *
 * The audio thread renders a whole buffer (`baseLatency`) at once, so the lead is
 * that and the time the starts take. Measured in Chromium, WebKit and Firefox
 * (packages/transport/CLAUDE.md, "A Play Starts a Little Ahead").
 */
export function startLead({ baseLatency }: { readonly baseLatency?: number }): number {
  return (baseLatency || UNTOLD_BUFFER_SECONDS) + MARGIN_SECONDS;
}
