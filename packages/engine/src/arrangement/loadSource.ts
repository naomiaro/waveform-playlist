/**
 * The default way an arrangement turns a clip's source into an `AudioBuffer`:
 * fetch and decode for a URL, `arrayBuffer()` and decode for a Blob or File.
 * The abort signal is checked before the work starts and after each await, so
 * a cancelled load never decodes or resolves.
 *
 * A fetch that stops arriving fails: no response, or no new bytes of the
 * body, for `stallTimeout` milliseconds. A download that keeps arriving is
 * never cut off. Reading a Blob and decoding are not timed.
 */

import type { ClipSource } from '@waveform-playlist/core';
import {
  DEFAULT_SOURCE_STALL_TIMEOUT,
  assertLimit,
  followSignal,
  isLimit,
  secondsText,
  timeoutError,
} from './loadLimits';

export type LoadSource = (
  src: ClipSource,
  context: {
    signal: AbortSignal;
    audioContext: BaseAudioContext;
    /**
     * The arrangement's `sourceStallTimeout`, in milliseconds (`Infinity`: no
     * limit): how long a load may go without receiving data. The arrangement
     * does not enforce it. `defaultLoadSource` applies it to a fetch, and
     * takes 30 seconds when it is not given: a loader that calls
     * `defaultLoadSource` passes this whole argument on to keep the setting.
     */
    stallTimeout?: number;
  }
) => Promise<AudioBuffer>;

/** `scheme://user:password@` or `//user@`: the part up to the `@`, when it comes before any `/`. */
const USERINFO = /^((?:[a-z][a-z0-9+.-]*:)?\/\/)[^/@]*@/i;

/**
 * What an error message calls a source. A URL loses its query string and
 * fragment and the user name and password before its host (each can hold a
 * secret, and messages reach the app); a `data:` or `blob:` URL is not echoed
 * at all.
 */
function urlLabel(url: string): string {
  const plain = url.split(/[?#]/)[0];
  const cut = plain.replace(USERINFO, '$1');
  if (cut !== plain) return cut;
  // Forms the pattern does not see but a browser reads as a URL with a user
  // name (white space in front, one slash, backslashes): ask the URL parser.
  try {
    const parsed = new URL(url, 'http://relative.invalid/');
    if (parsed.username !== '' || parsed.password !== '') {
      parsed.username = '';
      parsed.password = '';
      parsed.search = '';
      parsed.hash = '';
      return parsed.href;
    }
  } catch {
    // Not a URL the parser accepts: the text without query and fragment is all there is.
  }
  return plain;
}

export function sourceLabel(src: ClipSource): string {
  if (typeof src === 'string') {
    if (/^data:/i.test(src)) return 'data: URL';
    if (/^blob:/i.test(src)) return 'blob: URL';
    return urlLabel(src);
  }
  if (typeof File !== 'undefined' && src instanceof File) return src.name;
  return 'Blob';
}

/**
 * Watches one fetch for a stall. `signal` is what the fetch is given: it
 * follows the load's own signal and is also aborted when no `progress()`
 * came for `stallTimeout` milliseconds.
 */
function watchForStall(signal: AbortSignal, stallTimeout: number, label: string) {
  const { controller, release } = followSignal(signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stalled: Error | undefined;
  const progress = () => {
    clearTimeout(timer);
    if (!isLimit(stallTimeout)) return;
    timer = setTimeout(() => {
      stalled = timeoutError(`No data arrived from ${label} for ${secondsText(stallTimeout)}`);
      controller.abort(stalled);
    }, stallTimeout);
  };
  progress();
  return {
    signal: controller.signal,
    /** Data arrived: the wait starts again. */
    progress,
    /** Throws the abort of the load's own signal, else the stall, else nothing. */
    throwIfEnded() {
      signal.throwIfAborted();
      if (stalled) throw stalled;
    },
    /** Stops timing; the fetch still follows the load's signal. */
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

async function fetchBytes(
  src: string,
  label: string,
  signal: AbortSignal,
  stallTimeout: number
): Promise<ArrayBuffer> {
  const watch = watchForStall(signal, stallTimeout, label);
  try {
    let response: Response;
    try {
      response = await fetch(src, { signal: watch.signal });
    } catch (error) {
      watch.throwIfEnded();
      // fetch reports a network failure or a refused cross-origin request as a
      // bare TypeError ("Failed to fetch", "Load failed"): say which source.
      if (error instanceof TypeError) {
        const failure = new Error('Failed to fetch ' + label);
        // The browser's own message can quote the whole URL (Chromium does for
        // one with credentials). It is kept as the cause only when the label
        // left nothing of the source out.
        throw label === src ? Object.assign(failure, { cause: error }) : failure;
      }
      throw error;
    }
    watch.throwIfEnded();
    // The response has started: the wait for the first bytes of the body starts now.
    watch.progress();
    if (!response.ok) {
      throw new Error(`Failed to fetch ${label}: ${response.status} ${response.statusText}`);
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

async function readBytes(
  src: ClipSource,
  label: string,
  signal: AbortSignal,
  stallTimeout: number
): Promise<ArrayBuffer> {
  if (typeof src === 'string') return fetchBytes(src, label, signal, stallTimeout);
  const bytes = await src.arrayBuffer();
  signal.throwIfAborted();
  return bytes;
}

function isUsable(buffer: AudioBuffer | null | undefined): buffer is AudioBuffer {
  return (
    !!buffer && buffer.length > 0 && typeof buffer.sampleRate === 'number' && buffer.sampleRate > 0
  );
}

export const defaultLoadSource: LoadSource = async (
  src,
  { signal, audioContext, stallTimeout }
) => {
  const stallLimit = stallTimeout ?? DEFAULT_SOURCE_STALL_TIMEOUT;
  assertLimit(stallLimit, 'stallTimeout');
  signal.throwIfAborted();
  const label = sourceLabel(src);
  const bytes = await readBytes(src, label, signal, stallLimit);
  let buffer: AudioBuffer;
  try {
    buffer = await audioContext.decodeAudioData(bytes);
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof Error) throw error;
    throw new Error('Failed to decode audio: ' + label);
  }
  signal.throwIfAborted();
  if (!isUsable(buffer)) throw new Error('Decoded audio is empty: ' + label);
  return buffer;
};
