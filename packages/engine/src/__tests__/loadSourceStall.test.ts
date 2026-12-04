/**
 * The default source loader fails a download that stops arriving (#840): no
 * response, or no new bytes, for `stallTimeout` milliseconds. A download that
 * keeps arriving is never cut off, whatever its total time.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defaultLoadSource } from '../arrangement/loadSource';
import { followSignal } from '../arrangement/loadLimits';

const goodBuffer = { length: 100, sampleRate: 48000, duration: 100 / 48000 } as AudioBuffer;

const contextWith = (decode: ReturnType<typeof vi.fn>) =>
  ({ decodeAudioData: decode }) as unknown as BaseAudioContext;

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
function streamedResponse() {
  let controller!: ReadableStreamDefaultController<Uint8Array>;
  const cancelled = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      controller = c;
    },
    cancel: cancelled,
  });
  return {
    response: new Response(body, { status: 200 }),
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

const load = (
  src: string | Blob,
  extra: { stallTimeout?: number | null; signal?: AbortSignal; decode?: ReturnType<typeof vi.fn> }
) =>
  defaultLoadSource(src, {
    signal: extra.signal ?? new AbortController().signal,
    audioContext: contextWith(extra.decode ?? vi.fn().mockResolvedValue(goodBuffer)),
    ...('stallTimeout' in extra ? { stallTimeout: extra.stallTimeout as number } : {}),
  });

describe('defaultLoadSource: a download that stops arriving', () => {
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
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    const seen = watch(load('a.mp3', { decode }));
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
    expect(seen.value).toBe(goodBuffer);
    const decoded = decode.mock.calls[0][0] as ArrayBuffer;
    expect(decoded).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(decoded)]).toEqual([1, 2, 3, 4, 5, 6]);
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

  it("fails with the body's own error when the body breaks off, and decodes nothing", async () => {
    const calls = heldFetch();
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    const seen = watch(load('a.mp3', { decode }));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(1, 2, 3);
    await advance(0);
    const broken = new TypeError('network error');
    stream.fail(broken);
    await advance(0);
    expect(seen.error).toBe(broken);
    expect(decode).not.toHaveBeenCalled();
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

  it('does not time the decode', async () => {
    const calls = heldFetch();
    let decoded!: (buffer: AudioBuffer) => void;
    const decode = vi.fn(() => new Promise<AudioBuffer>((resolve) => (decoded = resolve)));
    const seen = watch(load('a.mp3', { decode }));
    const stream = streamedResponse();
    calls[0].respond(stream.response);
    stream.push(1);
    stream.close();
    await advance(0);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);

    await advance(10 * 60 * 1000);
    expect(seen.state).toBe('pending');
    decoded(goodBuffer);
    await advance(0);
    expect(seen.state).toBe('resolved');
  });

  it('does not time a Blob', async () => {
    const blob = new Blob(['x']);
    let read!: (bytes: ArrayBuffer) => void;
    blob.arrayBuffer = () => new Promise<ArrayBuffer>((resolve) => (read = resolve));
    const seen = watch(load(blob, {}));
    await advance(0);
    expect(vi.getTimerCount()).toBe(0);
    await advance(10 * 60 * 1000);
    expect(seen.state).toBe('pending');
    read(new ArrayBuffer(4));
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
