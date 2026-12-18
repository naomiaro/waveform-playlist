/**
 * How often an editor asks the peaks worker for one audio buffer's peaks.
 *
 * A failed request is tried again at the editor's next change of the tracks,
 * and in the React editor also when another buffer's peaks arrive (a worker
 * that failed is replaced first), but a buffer that can never get its peaks (a
 * page whose Content Security Policy refuses `blob:` workers) must not be
 * copied and sent again on every change: after this many failed requests the
 * editor gives up on the buffer, and its clips draw no waveform from it.
 */
export const MAX_PEAK_GENERATION_ATTEMPTS = 3;

/**
 * The warning for one failed request, without the package's prefix. Each
 * failed request is warned once; the last one says the editor gives up.
 *
 * @param attempts the failed requests for the buffer so far, this one included
 */
export function peakGenerationFailureText(attempts: number, err: unknown): string {
  const givingUp =
    attempts >= MAX_PEAK_GENERATION_ATTEMPTS
      ? ' ' + attempts + ' times, giving up on this audio buffer: '
      : ': ';
  return 'Worker peak generation failed' + givingUp + String(err);
}
