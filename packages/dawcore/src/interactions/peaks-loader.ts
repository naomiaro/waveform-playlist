/**
 * Load pre-computed waveform data from a .dat or .json file (BBC audiowaveform format).
 */

import WaveformData from 'waveform-data';

/**
 * Maximum number of concurrent `.dat` / `.json` peaks fetches in `<daw-editor>`.
 * Keeps HTTP/1.1 connections (typically 6 per origin in browsers) free for audio
 * requests when peaks requests stall (#1151).
 */
export const MAX_CONCURRENT_PEAKS_FETCHES = 2;

/**
 * Yield to the next macrotask so microtasks in the current turn (such as
 * `ArrangementSources` initiating audio `fetch()` calls after decode-context
 * resolution) run before any peaks request enters the browser's queue.
 * Rejects with `signal.reason` if `signal` aborts while waiting.
 */
export function yieldToNextTask(signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason);
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, 0);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export interface FetchQueue {
  run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

interface Waiter {
  start: () => void;
  cancel: () => void;
}

/**
 * FIFO concurrency limiter for async fetches. A queued call whose `signal`
 * aborts before a slot opens rejects immediately without taking a slot.
 */
export function createFetchQueue(concurrency: number): FetchQueue {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError('concurrency must be a positive integer');
  }
  let active = 0;
  const waiters: Waiter[] = [];

  const pump = () => {
    while (active < concurrency && waiters.length > 0) {
      const next = waiters.shift()!;
      next.start();
    }
  };

  const execute = <T>(
    fn: () => Promise<T>,
    resolve: (value: T | PromiseLike<T>) => void,
    reject: (reason?: unknown) => void
  ) => {
    active++;
    let promise: Promise<T>;
    try {
      promise = Promise.resolve(fn());
    } catch (err) {
      promise = Promise.reject(err);
    }
    promise.then(resolve, reject).finally(() => {
      active--;
      pump();
    });
  };

  return {
    run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T> {
      if (signal?.aborted) return Promise.reject(signal.reason);
      return new Promise<T>((resolve, reject) => {
        if (active < concurrency) {
          execute(fn, resolve, reject);
          return;
        }
        const waiter: Waiter = {
          start: () => {
            signal?.removeEventListener('abort', onAbort);
            if (signal?.aborted) {
              reject(signal.reason);
              return;
            }
            execute(fn, resolve, reject);
          },
          cancel: () => {
            const idx = waiters.indexOf(waiter);
            if (idx !== -1) waiters.splice(idx, 1);
            reject(signal!.reason);
          },
        };
        const onAbort = () => waiter.cancel();
        waiters.push(waiter);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },
  };
}

/**
 * Fetch and parse a waveform data file (.dat binary or .json). An aborted
 * `signal` rejects with its reason (an `AbortError`), as `fetch()` does.
 */
export async function loadWaveformDataFromUrl(
  src: string,
  signal?: AbortSignal
): Promise<WaveformData> {
  const response = await fetch(src, signal ? { signal } : undefined);

  if (!response.ok) {
    throw new Error('[dawcore] Failed to fetch peaks data: ' + response.statusText);
  }

  // Detect binary format from pathname (ignores query string and fragment)
  const { pathname } = new URL(src, globalThis.location?.href ?? 'http://localhost');
  const isBinary = pathname.toLowerCase().endsWith('.dat');

  if (isBinary) {
    const arrayBuffer = await response.arrayBuffer();
    return WaveformData.create(arrayBuffer);
  } else {
    const json = await response.json();
    return WaveformData.create(json);
  }
}
