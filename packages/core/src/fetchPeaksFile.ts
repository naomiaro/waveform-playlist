import { fetchArrayBuffer, type FetchArrayBufferOptions } from './fetchArrayBuffer';
import { sourceLabel } from './sourceLabel';
import { refuseSignalAsOptions } from './utils/abort';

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
 * Fetch a pre-computed peaks file: a binary `.dat` (by the URL's path) as an
 * `ArrayBuffer`, anything else as JSON, which must be an object. The fetch has
 * `fetchArrayBuffer`'s stall limit (`stallTimeout`, 30 seconds without data by
 * default) and rejects as it does; a body that is not JSON rejects with the
 * parser's `SyntaxError`, and JSON that is not an object with an `Error`.
 */
export async function fetchPeaksFile(
  src: string,
  options: FetchArrayBufferOptions = {}
): Promise<PeaksFileData> {
  refuseSignalAsOptions(options, 'fetchPeaksFile', 'fetchPeaksFile(src, { signal })');
  const bytes = await fetchArrayBuffer(src, options);
  if (isBinaryPeaksFile(src)) return bytes;
  const parsed: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`The peaks file ${sourceLabel(src)} is not a JSON object`);
  }
  return parsed as { readonly [key: string]: unknown };
}
