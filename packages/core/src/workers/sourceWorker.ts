/**
 * A Web Worker started from the text of its script, through a `blob:` URL.
 *
 * A script in a string works under every bundler, with no worker file to
 * copy. The URL is kept until the worker has answered (its first `message`),
 * has failed (`error`, `messageerror`) or is terminated, whichever comes
 * first, and is revoked then, once. It is not revoked straight after
 * `new Worker(url)`: an engine may fetch the script later than the
 * constructor (Playwright's WebKit does while a test intercepts requests),
 * and a revoked URL then fails to load.
 */

/** A worker started by {@link startSourceWorker}. */
export interface SourceWorker {
  /** The worker. Set its `onmessage` and `onerror` as usual. */
  readonly worker: Worker;
  /** Terminates the worker and revokes its URL if it is still held. */
  terminate(): void;
}

/** The events after which the worker's URL is no longer needed. */
const URL_RELEASING_EVENTS = ['message', 'error', 'messageerror'] as const;

/**
 * Starts a classic worker that runs `source`. Throws what `new Worker` throws
 * (a Content Security Policy without `worker-src blob:` refuses it), after
 * revoking the URL it made.
 */
export function startSourceWorker(source: string): SourceWorker {
  const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
  let held = true;
  const release = (): void => {
    if (!held) return;
    held = false;
    URL.revokeObjectURL(url);
  };
  let worker: Worker;
  try {
    worker = new Worker(url);
  } catch (err) {
    release();
    throw err;
  }
  for (const type of URL_RELEASING_EVENTS) {
    worker.addEventListener(type, release, { once: true });
  }
  return {
    worker,
    terminate() {
      worker.terminate();
      release();
    },
  };
}

/**
 * Text for a worker's `error` or `messageerror` event, for a warning or an
 * error message. An engine can give no message at all (a script that did not
 * load, in WebKit), which is said in words.
 */
export function workerErrorText(event: unknown): string {
  const e = (event ?? {}) as Partial<ErrorEvent> & { type?: string };
  const where = e.filename ? ' at ' + e.filename + ':' + (e.lineno ?? '?') : '';
  const message = e.message
    ? e.message
    : e.type === 'messageerror'
      ? 'an answer that could not be read'
      : 'no message (its script may not have loaded)';
  return 'worker ' + (e.type ?? 'error') + ': ' + message + where;
}
