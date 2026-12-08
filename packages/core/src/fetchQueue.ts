import { shownValue } from './shownValue';
/**
 * A first-in, first-out limit on how many fetches run at once (#1151).
 * Internal to core: `fetchPeaksFile` holds one for every peaks file of the
 * page. Not exported from the package entry.
 */

export interface FetchQueue {
  /**
   * Runs `fn` when fewer than the limit are running, else when the calls
   * queued before it have started and one has ended. A call whose `signal`
   * aborts while it waits rejects with the signal's `reason` at once, without
   * taking a place, and `fn` is never called.
   */
  run<T>(fn: () => Promise<T>, signal?: AbortSignal): Promise<T>;
}

export function createFetchQueue(concurrency: number): FetchQueue {
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new RangeError(
      `concurrency must be a whole number from 1, got ${shownValue(concurrency)}`
    );
  }
  let active = 0;
  const waiting: Array<() => void> = [];

  const startNext = () => {
    while (active < concurrency && waiting.length > 0) waiting.shift()!();
  };

  const execute = <T>(
    fn: () => Promise<T>,
    resolve: (value: T) => void,
    reject: (reason: unknown) => void
  ) => {
    active++;
    let promise: Promise<T>;
    try {
      promise = fn();
    } catch (err) {
      promise = Promise.reject(err);
    }
    promise.then(resolve, reject).finally(() => {
      active--;
      startNext();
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
        const start = () => {
          signal?.removeEventListener('abort', onAbort);
          execute(fn, resolve, reject);
        };
        const onAbort = () => {
          const index = waiting.indexOf(start);
          if (index !== -1) waiting.splice(index, 1);
          reject(signal!.reason);
        };
        waiting.push(start);
        signal?.addEventListener('abort', onAbort, { once: true });
      });
    },
  };
}
