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

/**
 * Reads the stream to its end. Every read counts as progress for the stall
 * watch, and a watch that ends (an abort, a stall) ends the stream.
 */
async function readToEnd<R extends { done: boolean }>(
  reader: { cancel(reason?: unknown): Promise<void> },
  watch: StallWatch,
  read: () => Promise<R>,
  take: (result: R) => void
): Promise<void> {
  // A body is not always ended by the abort of its fetch: end it here, which
  // also settles a read that is waiting.
  const cancel = () => {
    reader.cancel(watch.signal.reason).catch(() => {});
  };
  watch.signal.addEventListener('abort', cancel, { once: true });
  try {
    for (;;) {
      let result: R;
      try {
        result = await read();
      } catch (error) {
        watch.throwIfEnded();
        throw error;
      }
      watch.throwIfEnded();
      take(result);
      if (result.done) return;
      watch.progress();
    }
  } finally {
    watch.signal.removeEventListener('abort', cancel);
  }
}

/** The parts as one buffer. A single part that fills its own buffer is returned as it is. */
function joinParts(parts: readonly Uint8Array[]): ArrayBuffer {
  if (parts.length === 1) {
    const [only] = parts;
    const whole = only.buffer;
    if (whole instanceof ArrayBuffer && only.byteLength === whole.byteLength) return whole;
  }
  const length = parts.reduce((sum, part) => sum + part.byteLength, 0);
  const bytes = new ArrayBuffer(length);
  const view = new Uint8Array(bytes);
  let at = 0;
  for (const part of parts) {
    view.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

/** The whole body, read chunk by chunk so that each chunk counts as progress. */
async function readChunks(
  body: ReadableStream<Uint8Array>,
  watch: StallWatch
): Promise<ArrayBuffer> {
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  await readToEnd(
    reader,
    watch,
    () => reader.read(),
    (result) => {
      if (result.value) chunks.push(result.value);
    }
  );
  return joinParts(chunks);
}

/**
 * The size of each buffer read into after the declared length was reached.
 * The first one usually only receives the end of the body.
 */
const OVERFLOW_BYTES = 64 * 1024;

/** The response's `Content-Length` when it is a whole number above 0, else 0. */
function declaredLength(response: Response): number {
  const header = response.headers.get('content-length');
  if (header === null || !/^\d+$/.test(header)) return 0;
  const length = Number(header);
  return Number.isSafeInteger(length) ? length : 0;
}

/** A buffer of the declared length and a reader that fills buffers, when the body allows both. */
function bufferAndReader(
  body: ReadableStream<Uint8Array>,
  length: number
): { buffer: ArrayBuffer; reader: ReadableStreamBYOBReader } | undefined {
  if (length === 0) return undefined;
  let buffer: ArrayBuffer;
  try {
    buffer = new ArrayBuffer(length);
  } catch (error) {
    // A length no buffer can have: the header is not what the body is.
    if (error instanceof RangeError) return undefined;
    throw error;
  }
  try {
    return { buffer, reader: body.getReader({ mode: 'byob' }) };
  } catch (error) {
    // Not a byte stream: it has no reader that fills a buffer, and is still unlocked.
    if (error instanceof TypeError) return undefined;
    throw error;
  }
}

/**
 * The whole body, read into one buffer of the length the response declares, so
 * that the file is held once: a read by chunks holds the chunks and then the
 * buffer they are joined into. The declared length is a first guess (it is the
 * encoded length for a response with `Content-Encoding`): a shorter body is
 * cut to what arrived, and a longer one goes on into further buffers that are
 * joined at the end.
 */
async function readBody(response: Response, watch: StallWatch): Promise<ArrayBuffer> {
  const body = response.body as ReadableStream<Uint8Array>;
  const own = bufferAndReader(body, declaredLength(response));
  if (!own) return readChunks(body, watch);
  const { reader } = own;
  // A read hands its buffer to the stream and gets it back in the result:
  // `buffer` is always the one the next read may use.
  let { buffer } = own;
  let filled = 0;
  const full: Uint8Array[] = [];
  await readToEnd(
    reader,
    watch,
    () => {
      if (filled === buffer.byteLength) {
        full.push(new Uint8Array(buffer));
        buffer = new ArrayBuffer(OVERFLOW_BYTES);
        filled = 0;
      }
      return reader.read(new Uint8Array(buffer, filled));
    },
    (result) => {
      if (!result.value) return;
      buffer = result.value.buffer;
      filled += result.value.byteLength;
    }
  );
  return joinParts(filled > 0 ? [...full, new Uint8Array(buffer, 0, filled)] : full);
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
    if (response.body) return await readBody(response, watch);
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
