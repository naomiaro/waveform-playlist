/**
 * `fetchArrayBuffer` fails a download that stops arriving (#840, #1074): no
 * response, or no new bytes, for `stallTimeout` milliseconds. A download that
 * keeps arriving is never cut off, whatever its total time.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { fetchArrayBuffer } from '../fetchArrayBuffer';
import { followSignal, isAbortSignal, isTimeLimit } from '../timeLimits';

/** A fetch the test answers by hand. It rejects with the signal's reason when aborted, as fetch does. */
function heldFetch() {
  const calls: Array<{ signal: AbortSignal; respond(response: unknown): void }> = [];
  const fetchMock = vi.fn((_url: string, init: { signal: AbortSignal }) => {
    return new Promise((resolve, reject) => {
      calls.push({ signal: init.signal, respond: resolve });
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
  });
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return calls;
}

/** A real Response over a stream the test feeds chunk by chunk. */
function streamedResponse(init: ResponseInit = { status: 200 }) {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel: cancelled,
  });
  return {
    response: new Response(body, init),
    push: (...bytes: number[]) => controller.enqueue(new Uint8Array(bytes)),
    close: () => controller.close(),
    cancelled,
    fail: (error: unknown) => controller.error(error),
  };
}

/** The outcome of a promise, read without awaiting it. */
function watch<T>(promise: Promise<T>) {
  const seen: { state: 'pending' | 'resolved' | 'rejected'; value?: T; error?: unknown } = {
    state: 'pending',
  };
  promise.then(
    (value) => Object.assign(seen, { state: 'resolved', value }),
    (error: unknown) => Object.assign(seen, { state: 'rejected', error })
  );
  return seen;
}

const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const originalFetch = globalThis.fetch;
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = originalFetch;
});

const load = (src: string, extra: { stallTimeout?: number | null; signal?: AbortSignal }) =>
  fetchArrayBuffer(src, {
    ...(extra.signal ? { signal: extra.signal } : {}),
    ...('stallTimeout' in extra ? { stallTimeout: extra.stallTimeout as number } : {}),
  });

const bytesOf = (value: unknown) => [...new Uint8Array(value as ArrayBuffer)];

describe('fetchArrayBuffer: a download that stops arriving', () => {
  it('fails with a TimeoutError when no response starts within 30 seconds by default', async () => {
    const calls = heldFetch();
    const seen = watch(load('https://x.test/a.mp3?token=secret', {}));
    await advance(29_999);
    expect(seen.state).toBe('pending');
    expect(calls[0].signal.aborted).toBe(false);

    await advance(1);
    expect(seen.state).toBe('rejected');
    expect(seen.error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from https://x.test/a.mp3 for 30 s',
    });
    expect(seen.error).toBeInstanceOf(Error);
    // The request is cancelled, not left running.
    expect(calls[0].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never cuts off a download that keeps arriving, and returns every byte in order', async () => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    const stream = streamedResponse();

    await advance(20_000);
    calls[0].respond(stream.response);
    await advance(20_000);
    stream.push(1, 2, 3);
    await advance(20_000);
    stream.push(4);
    await advance(20_000);
    stream.push(5, 6);
    await advance(20_000);
    expect(seen.state).toBe('pending');
    stream.close();
    await advance(0);

    expect(seen.state).toBe('resolved');
    expect(seen.value).toBeInstanceOf(ArrayBuffer);
    expect(bytesOf(seen.value)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails when the body stops in the middle, and cancels the body', async () => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    await advance(10_000);
    stream.push(1);
    await advance(29_999);
    expect(seen.state).toBe('pending');

    await advance(1);
    expect(seen.state).toBe('rejected');
    expect(seen.error).toMatchObject({ name: 'TimeoutError' });
    expect(calls[0].signal.aborted).toBe(true);
    expect(stream.cancelled).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("fails with the body's own error when the body breaks off", async () => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(1, 2, 3);
    await advance(0);
    const broken = new TypeError('network error');
    stream.fail(broken);
    await advance(0);
    expect(seen.error).toBe(broken);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('reports the stall when the abort of the fetch breaks the body with another error', async () => {
    // As a browser's fetch does: the abort errors the body stream, so the read
    // rejects and cancelling the body rejects too (vitest fails the run on an
    // unhandled rejection).
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    const stream = streamedResponse();
    calls[0].signal.addEventListener('abort', () => stream.fail(new TypeError('body gone')));
    calls[0].respond(stream.response);
    stream.push(1);
    await advance(30_000);
    expect(seen.error).toMatchObject({ name: 'TimeoutError' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('an abort in the same task as a stall is reported as the abort', async () => {
    heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    await advance(29_999);
    vi.advanceTimersByTime(1);
    controller.abort();
    await advance(0);
    expect(seen.error).toMatchObject({ name: 'AbortError' });
  });

  it('times a wait of exactly the longest delay a timer holds', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: 2 ** 31 - 1 }));
    expect(vi.getTimerCount()).toBe(1);
    await advance(2 ** 31 - 2);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.error).toMatchObject({ name: 'TimeoutError' });
  });

  it('uses the stallTimeout it is given, and says it in seconds', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: 1500 }));
    await advance(1499);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from a.mp3 for 1.5 s',
    });
  });

  it('takes the default for a stallTimeout of null', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: null }));
    await advance(29_999);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.state).toBe('rejected');
  });

  it.each([
    ['Infinity', Infinity],
    ['a number past what a timer can hold', 2 ** 31],
  ])('has no limit for %s', async (_name, stallTimeout) => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout }));
    expect(vi.getTimerCount()).toBe(0);
    await advance(24 * 60 * 60 * 1000);
    expect(seen.state).toBe('pending');
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(9);
    stream.close();
    await advance(0);
    expect(seen.state).toBe('resolved');
  });

  it('stops timing once the response has started when the response has no body stream', async () => {
    const calls = heldFetch();
    let read!: (bytes: ArrayBuffer) => void;
    const seen = watch(load('a.mp3', {}));
    await advance(10_000);
    calls[0].respond({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: null,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => (read = resolve)),
    });
    await advance(0);
    expect(vi.getTimerCount()).toBe(0);
    await advance(10 * 60 * 1000);
    expect(seen.state).toBe('pending');
    read(new ArrayBuffer(4));
    await advance(0);
    expect(seen.state).toBe('resolved');
  });

  it('an abort while a response without a body stream is read still aborts the fetch', async () => {
    const calls = heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    let failRead!: (error: unknown) => void;
    calls[0].respond({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: null,
      arrayBuffer: () => new Promise<ArrayBuffer>((_resolve, reject) => (failRead = reject)),
    });
    await advance(0);
    controller.abort();
    expect(calls[0].signal.aborted).toBe(true);
    failRead(calls[0].signal.reason);
    await advance(0);
    expect(seen.error).toMatchObject({ name: 'AbortError' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a bad stallTimeout is reported also when the signal is already aborted', async () => {
    const controller = new AbortController();
    controller.abort();
    const seen = watch(load('a.mp3', { signal: controller.signal, stallTimeout: 0 }));
    await advance(0);
    expect(seen.error).toBeInstanceOf(RangeError);
  });

  it('still rejects with the AbortError of the signal it was given, and leaves no timer', async () => {
    const calls = heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    await advance(5_000);
    controller.abort();
    await advance(0);
    expect(seen.state).toBe('rejected');
    expect(seen.error).toMatchObject({ name: 'AbortError' });
    expect(calls[0].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(seen.error).toMatchObject({ name: 'AbortError' });
  });

  it('an abort in the middle of the body cancels it', async () => {
    const calls = heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(1);
    await advance(1_000);
    const reason = new Error('the app gave up');
    controller.abort(reason);
    await advance(0);
    expect(seen.error).toBe(reason);
    // The fetch and the body are ended with the reason the load's signal carries.
    expect(calls[0].signal.reason).toBe(reason);
    expect(stream.cancelled).toHaveBeenCalledTimes(1);
    expect(stream.cancelled).toHaveBeenCalledWith(reason);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('leaves no timer after a response that is not ok', async () => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    calls[0].respond(new Response('nope', { status: 404, statusText: 'Not Found' }));
    await advance(0);
    expect(seen.error).toMatchObject({ message: 'Failed to fetch a.mp3: 404 Not Found' });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('cancels the body of a response that is not ok', async () => {
    const calls = heldFetch();
    const seen = watch(load('a.mp3', {}));
    const stream = streamedResponse({ status: 503, statusText: 'Service Unavailable' });
    calls[0].respond(stream.response);
    await advance(0);
    expect(seen.error).toMatchObject({ message: 'Failed to fetch a.mp3: 503 Service Unavailable' });
    expect(stream.cancelled).toHaveBeenCalledTimes(1);
  });

  it("stops following the caller's signal once the fetch is done", async () => {
    const calls = heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(1);
    stream.close();
    await advance(0);
    expect(seen.state).toBe('resolved');
    // A long-lived signal (one per playback, for example) is aborted later:
    // the finished fetch no longer listens to it.
    controller.abort();
    expect(calls[0].signal.aborted).toBe(false);
  });

  it('a response without a body stream that is read after an abort still rejects with the abort', async () => {
    const calls = heldFetch();
    const controller = new AbortController();
    const seen = watch(load('a.mp3', { signal: controller.signal }));
    let read!: (bytes: ArrayBuffer) => void;
    calls[0].respond({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: null,
      arrayBuffer: () => new Promise<ArrayBuffer>((resolve) => (read = resolve)),
    });
    await advance(0);
    controller.abort();
    read(new ArrayBuffer(4));
    await advance(0);
    expect(seen.error).toMatchObject({ name: 'AbortError' });
  });

  it.each([
    ['0', 0, RangeError, /stallTimeout must be > 0, got 0/],
    ['a negative number', -1, RangeError, /stallTimeout must be > 0, got -1/],
    ['NaN', NaN, TypeError, /stallTimeout must be a number of milliseconds/],
    ['a string', '30000' as unknown as number, TypeError, /stallTimeout must be a number/],
  ] as Array<[string, number, ErrorConstructor, RegExp]>)(
    'rejects for a stallTimeout of %s without fetching',
    async (_name, stallTimeout, type, message) => {
      const calls = heldFetch();
      const seen = watch(load('a.mp3', { stallTimeout }));
      await advance(0);
      expect(seen.state).toBe('rejected');
      expect(seen.error).toBeInstanceOf(type);
      expect((seen.error as Error).message).toMatch(message);
      expect(calls).toHaveLength(0);
    }
  );
});

describe('isTimeLimit', () => {
  it('is false for Infinity and for a time no timer holds, true up to the longest delay', () => {
    expect(isTimeLimit(Infinity)).toBe(false);
    expect(isTimeLimit(2 ** 31)).toBe(false);
    expect(isTimeLimit(2 ** 31 - 1)).toBe(true);
    expect(isTimeLimit(30_000)).toBe(true);
  });

  it('does not check the value: 0 and negatives answer true (assertTimeLimit runs first)', () => {
    expect(isTimeLimit(0)).toBe(true);
    expect(isTimeLimit(-1)).toBe(true);
  });
});

describe('isAbortSignal', () => {
  it('is true for a signal and for an object of its shape (a signal of another realm)', () => {
    expect(isAbortSignal(new AbortController().signal)).toBe(true);
    expect(isAbortSignal({ aborted: true, addEventListener() {} })).toBe(true);
  });

  it('is false for options and for what is not an object', () => {
    for (const value of [{}, { signal: new AbortController().signal }, null, undefined, 'x']) {
      expect(isAbortSignal(value)).toBe(false);
    }
    expect(isAbortSignal({ aborted: 'no', addEventListener() {} })).toBe(false);
    expect(isAbortSignal({ aborted: false })).toBe(false);
  });
});

describe('followSignal', () => {
  it('is aborted at once, with the same reason, for a signal that is already aborted', () => {
    const outer = new AbortController();
    const reason = new Error('gone');
    outer.abort(reason);
    const { controller } = followSignal(outer.signal);
    expect(controller.signal.aborted).toBe(true);
    expect(controller.signal.reason).toBe(reason);
  });
});

describe('fetchArrayBuffer: a fetch that throws, and a response that is not ok', () => {
  it('a TypeError (network failure, CORS) becomes an Error that names the source and keeps the cause', async () => {
    const original = new TypeError('Failed to fetch');
    globalThis.fetch = vi.fn().mockRejectedValue(original) as never;
    const error = (await fetchArrayBuffer('https://x/a.mp3').catch((e: Error) => e)) as Error & {
      cause?: unknown;
    };
    expect(error).toBeInstanceOf(Error);
    expect(error).not.toBeInstanceOf(TypeError);
    expect(error.message).toBe('Failed to fetch https://x/a.mp3');
    expect(error.cause).toBe(original);
  });

  // Chromium's own message for a URL with credentials quotes the whole URL.
  it.each([
    ['a user name and password', 'https://alice:s3cret@x.example/a.mp3'],
    ['a query string', 'https://x.example/a.mp3?token=SECRET'],
    ['a fragment', 'https://x.example/a.mp3#access_token=SECRET'],
    ['a data: URL', 'data:audio/wav;base64,AAAA'],
  ])(
    "when something was left out of the name (%s), the browser's error is not kept",
    async (_name, src) => {
      const original = new TypeError('Request cannot be constructed from a URL: ' + src);
      globalThis.fetch = vi.fn().mockRejectedValue(original) as never;
      const error = (await fetchArrayBuffer(src).catch((e: Error) => e)) as Error;
      expect(error.message).toMatch(/^Failed to fetch /);
      expect('cause' in error).toBe(false);
      expect(JSON.stringify([error.message, String(error.stack)])).not.toMatch(
        /s3cret|SECRET|AAAA/
      );
    }
  );

  it('an AbortError is left as it is', async () => {
    const abort = new DOMException('The operation was aborted.', 'AbortError');
    globalThis.fetch = vi.fn().mockRejectedValue(abort) as never;
    await expect(fetchArrayBuffer('a.mp3')).rejects.toBe(abort);
  });

  it('a TypeError after the signal was aborted is the abort', async () => {
    const controller = new AbortController();
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw new TypeError('Failed to fetch');
    }) as never;
    await expect(fetchArrayBuffer('a.mp3', { signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
  });

  it('any other error is left as it is', async () => {
    const other = new RangeError('odd');
    globalThis.fetch = vi.fn().mockRejectedValue(other) as never;
    await expect(fetchArrayBuffer('a.mp3')).rejects.toBe(other);
  });

  it('a response that is not ok names the URL without its secrets, and fetch gets it whole', async () => {
    const url = 'https://alice:pw@x/a.mid?token=SECRET#t=1';
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response('no', { status: 404, statusText: 'Not Found' }));
    globalThis.fetch = fetchMock as never;
    await expect(fetchArrayBuffer(url)).rejects.toThrow(
      /^Failed to fetch https:\/\/x\/a\.mid: 404 Not Found$/
    );
    expect(fetchMock.mock.calls[0][0]).toBe(url);
  });

  it('an empty status text (HTTP/2) leaves the status alone, with no trailing space', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response('no', { status: 404 })) as never;
    await expect(fetchArrayBuffer('a.sf2')).rejects.toThrow(/^Failed to fetch a\.sf2: 404$/);
  });

  it('null options are options not given', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(new Response(new Uint8Array([1, 2]))) as never;
    const bytes = await fetchArrayBuffer('a.mp3', null as never);
    expect(bytes.byteLength).toBe(2);
  });

  it('rejects at once for a signal that is already aborted, and does not fetch', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as never;
    const controller = new AbortController();
    const reason = new Error('gone');
    controller.abort(reason);
    await expect(fetchArrayBuffer('a.mp3', { signal: controller.signal })).rejects.toBe(reason);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
