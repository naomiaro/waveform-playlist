import { fetchArrayBuffer, type FetchArrayBufferOptions } from './fetchArrayBuffer';
import { sourceLabel } from './sourceLabel';
import { refuseSignalAsOptions } from './utils/abort';
import { DEFAULT_STALL_TIMEOUT, assertTimeLimit, isTimeLimit } from './timeLimits';
import { createFetchQueue } from './fetchQueue';

/**
 * A pre-computed peaks file as fetched: the bytes of a binary `.dat`, or the
 * parsed object of a `.json` (the formats of BBC's audiowaveform). Either is
 * what `WaveformData.create()` of `waveform-data` takes.
 */
export type PeaksFileData = ArrayBuffer | { readonly [key: string]: unknown };

/**
 * Whether a peaks file URL names the binary format: its path ends in `.dat`,
 * whatever the case; the query string and fragment are ignored. Anything else
 * is read as JSON.
 */
function isBinaryPeaksFile(src: string): boolean {
  const { pathname } = new URL(src, globalThis.location?.href ?? 'http://localhost');
  return pathname.toLowerCase().endsWith('.dat');
}

/**
 * How many peaks files are fetched at once, for the whole page (#1151; one
 * queue per copy of core). A browser opens only a few connections to an
 * HTTP/1.1 host (Chromium at most six, in our runs), and a peaks file that
 * never arrives holds one until its stall limit: with no limit, peaks files
 * that hang take every connection and the audio waits behind them. Two leave
 * the rest to the audio. A peaks file is small, so the queue is short. A
 * fetch with no stall limit (`Infinity`, or more than a timer holds) is not
 * counted: it could hold a place for good and stop every later peaks file
 * on the page.
 */
const MAX_CONCURRENT_PEAKS_FETCHES = 2;
const peaksFetches = createFetchQueue(MAX_CONCURRENT_PEAKS_FETCHES);

/**
 * Fetch a pre-computed peaks file: a binary `.dat` (by the URL's path) as an
 * `ArrayBuffer`, anything else as JSON, which must be an object. The fetch has
 * `fetchArrayBuffer`'s stall limit (`stallTimeout`, 30 seconds without data by
 * default) and rejects as it does; a body that is not JSON rejects with the
 * parser's `SyntaxError`, and JSON that is not an object with an `Error`.
 *
 * At most two peaks files are fetched at once on the page; a call beyond
 * that waits for one to end, and its stall limit starts when its fetch does.
 * A `signal` that aborts while the call waits rejects it at once. A call with
 * no stall limit (`Infinity`, or more than a timer holds: about 24.8 days)
 * does not wait and is not counted.
 */
export async function fetchPeaksFile(
  src: string,
  options: FetchArrayBufferOptions = {}
): Promise<PeaksFileData> {
  refuseSignalAsOptions(options, 'fetchPeaksFile', 'fetchPeaksFile(src, { signal })');
  // Checked before the wait, so a wrong option rejects at once.
  // `null` from plain JavaScript is options not given, as in fetchArrayBuffer.
  const given = options ?? {};
  const stallTimeout = given.stallTimeout ?? DEFAULT_STALL_TIMEOUT;
  assertTimeLimit(stallTimeout, 'stallTimeout');
  const fetchFile = () => fetchArrayBuffer(src, given);
  const bytes = isTimeLimit(stallTimeout)
    ? await peaksFetches.run(fetchFile, given.signal)
    : await fetchFile();
  if (isBinaryPeaksFile(src)) return bytes;
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`The peaks file ${sourceLabel(src)} is not a JSON object`);
  }
  return parsed as { readonly [key: string]: unknown };
}
