/**
 * The library's one fetch with a stall limit (#840, #1074): the audio loader,
 * the pre-computed peaks of both editors, MIDI files, SoundFonts and WAM
 * manifests all read their bytes through it.
 *
 * A fetch that stops arriving fails: no response, or no new bytes of the
 * body, for `stallTimeout` milliseconds. A download that keeps arriving is
 * never cut off.
 */

import { sourceLabel } from './sourceLabel';
import { refuseSignalAsOptions } from './utils/abort';
import {
  DEFAULT_STALL_TIMEOUT,
  assertTimeLimit,
  followSignal,
  isTimeLimit,
  timeoutError,
} from './timeLimits';

/** Options of `fetchArrayBuffer` and of the loaders built on it. */
export interface FetchArrayBufferOptions {
  /** Aborts the fetch; the call rejects with the signal's `reason`, as `fetch()` does. */
  signal?: AbortSignal;
  /**
   * How long the fetch may go without receiving data, in milliseconds: no
   * response yet, or no new bytes of the body. Default 30000
   * (`DEFAULT_STALL_TIMEOUT`); `Infinity` for no limit. A value that is not a
   * number above 0 rejects (`TypeError`, or `RangeError` for 0 or less);
   * `undefined` and `null` take the default.
   */
  stallTimeout?: number;
}

/**
 * Watches one fetch for a stall. `signal` is what the fetch is given: it
 * follows the caller's signal and is also aborted when no `progress()` came
 * for `stallTimeout` milliseconds.
 */
function watchForStall(signal: AbortSignal, stallTimeout: number, label: string) {
  const { controller, release } = followSignal(signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stalled: Error | undefined;
  const progress = () => {
    clearTimeout(timer);
    if (!isTimeLimit(stallTimeout)) return;
    timer = setTimeout(() => {
      stalled = timeoutError(`No data arrived from ${label} for ${stallTimeout / 1000} s`);
      controller.abort(stalled);
    }, stallTimeout);
  };
  progress();
  return {
    signal: controller.signal,
    /** Data arrived: the wait starts again. */
    progress,
    /** Throws the abort of the caller's signal, else the stall, else nothing. */
    throwIfEnded() {
      signal.throwIfAborted();
      if (stalled) throw stalled;
    },
    /** Stops timing; the fetch still follows the caller's signal. */
    pause() {
      clearTimeout(timer);
    },
    stop() {
      clearTimeout(timer);
      release();
    },
  };
}

type StallWatch = ReturnType<typeof watchForStall>;

/** The whole body, read chunk by chunk so that each chunk counts as progress. */
async function readBody(body: ReadableStream<Uint8Array>, watch: StallWatch): Promise<ArrayBuffer> {
  const reader = body.getReader();
  // A body is not always ended by the abort of its fetch: end it here, which
  // also settles a read that is waiting.
  const cancel = () => {
    reader.cancel(watch.signal.reason).catch(() => {});
  };
  watch.signal.addEventListener('abort', cancel, { once: true });
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (;;) {
      let result: ReadableStreamReadResult<Uint8Array>;
      try {
        result = await reader.read();
      } catch (error) {
        watch.throwIfEnded();
        throw error;
      }
      watch.throwIfEnded();
      if (result.done) break;
      watch.progress();
      chunks.push(result.value);
      length += result.value.byteLength;
    }
  } finally {
    watch.signal.removeEventListener('abort', cancel);
  }
  const bytes = new ArrayBuffer(length);
  const view = new Uint8Array(bytes);
  let at = 0;
  for (const chunk of chunks) {
    view.set(chunk, at);
    at += chunk.byteLength;
  }
  return bytes;
}

/**
 * Fetches `url` and reads its whole body as an `ArrayBuffer`.
 *
 * Rejects with:
 * - an `Error` named `'TimeoutError'` ("No data arrived from … for 30 s")
 *   when no response, or no new bytes, arrived for `stallTimeout`;
 * - `Error('Failed to fetch <url>: <status> <statusText>')` for a response
 *   that is not ok (the status alone when the text is empty, as on HTTP/2);
 * - `Error('Failed to fetch <url>')` for a network failure or a refused
 *   cross-origin request (`fetch`'s bare `TypeError`);
 * - the `reason` of `signal` when it aborts (an `AbortError` by default).
 *
 * Messages name the URL without its query string, fragment, user name and
 * password (`sourceLabel`); the fetch itself gets the URL as given.
 */
export async function fetchArrayBuffer(
  url: string,
  options: FetchArrayBufferOptions = {}
): Promise<ArrayBuffer> {
  refuseSignalAsOptions(options, 'fetchArrayBuffer', 'fetchArrayBuffer(url, { signal })');
  // `null` from plain JavaScript is options not given, as `undefined` is.
  const given = options ?? {};
  const stallTimeout = given.stallTimeout ?? DEFAULT_STALL_TIMEOUT;
  assertTimeLimit(stallTimeout, 'stallTimeout');
  const signal = given.signal ?? new AbortController().signal;
  signal.throwIfAborted();
  const label = sourceLabel(url);
  const watch = watchForStall(signal, stallTimeout, label);
  try {
    let response: Response;
    try {
      response = await fetch(url, { signal: watch.signal });
    } catch (error) {
      watch.throwIfEnded();
      // fetch reports a network failure or a refused cross-origin request as a
      // bare TypeError ("Failed to fetch", "Load failed"): say which source.
      if (error instanceof TypeError) {
        const failure = new Error('Failed to fetch ' + label);
        // The browser's own message can quote the whole URL (Chromium does for
        // one with credentials). It is kept as the cause only when the label
        // left nothing of the source out.
        throw label === url ? Object.assign(failure, { cause: error }) : failure;
      }
      throw error;
    }
    watch.throwIfEnded();
    // The response has started: the wait for the first bytes of the body starts now.
    watch.progress();
    if (!response.ok) {
      // statusText is often empty on HTTP/2: the code is always there.
      const status = response.statusText
        ? `${response.status} ${response.statusText}`
        : String(response.status);
      // The body is not read: end it, so the connection is not held for it.
      response.body?.cancel().catch(() => {});
      throw new Error(`Failed to fetch ${label}: ${status}`);
    }
    if (response.body) return await readBody(response.body, watch);
    // No stream to follow the body by: its arrival cannot be seen, so it is not timed.
    watch.pause();
    const bytes = await response.arrayBuffer();
    signal.throwIfAborted();
    return bytes;
  } finally {
    watch.stop();
  }
}
