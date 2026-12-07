/**
 * The default source loader fails a download that stops arriving (#840).
 * The stall watch itself is core's `fetchArrayBuffer` (#1074; its tests are in
 * core): here, what `defaultLoadSource` adds around it.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { defaultLoadSource } from '../arrangement/loadSource';

const goodBuffer = { length: 100, sampleRate: 48000, duration: 100 / 48000 } as AudioBuffer;

const contextWith = (decode: ReturnType<typeof vi.fn>) =>
  ({ decodeAudioData: decode }) as unknown as BaseAudioContext;

/** A fetch the test answers by hand. It rejects with the signal's reason when aborted, as fetch does. */
function heldFetch() {
  const calls: Array<{ signal: AbortSignal; respond(response: unknown): void }> = [];
  globalThis.fetch = vi.fn((_url: string, init: { signal: AbortSignal }) => {
    return new Promise((resolve, reject) => {
      calls.push({ signal: init.signal, respond: resolve });
      init.signal.addEventListener('abort', () => reject(init.signal.reason));
    });
  }) as unknown as typeof fetch;
  return calls;
}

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
  it('fails with a TimeoutError after 30 seconds without a response by default', async () => {
    const calls = heldFetch();
    const seen = watch(load('https://x.test/a.mp3?token=secret', {}));
    await advance(29_999);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from https://x.test/a.mp3 for 30 s',
    });
    expect(calls[0].signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the stallTimeout it is given', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: 1500 }));
    await advance(1499);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.error).toMatchObject({ message: 'No data arrived from a.mp3 for 1.5 s' });
  });

  it('takes the default for a stallTimeout of null', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: null }));
    await advance(29_999);
    expect(seen.state).toBe('pending');
    await advance(1);
    expect(seen.state).toBe('rejected');
  });

  it('has no limit for Infinity', async () => {
    heldFetch();
    const seen = watch(load('a.mp3', { stallTimeout: Infinity }));
    await advance(24 * 60 * 60 * 1000);
    expect(seen.state).toBe('pending');
  });

  it('does not time the decode', async () => {
    const calls = heldFetch();
    let decoded!: (buffer: AudioBuffer) => void;
    const decode = vi.fn(() => new Promise<AudioBuffer>((resolve) => (decoded = resolve)));
    const seen = watch(load('a.mp3', { decode }));
    calls[0].respond(new Response(new Uint8Array([1]), { status: 200 }));
    await advance(0);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(0);
    await advance(10 * 60 * 1000);
    expect(seen.state).toBe('pending');
    decoded(goodBuffer);
    await advance(0);
    expect(seen.value).toBe(goodBuffer);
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

  it('a bad stallTimeout is reported also when the signal is already aborted, and for a Blob', async () => {
    const controller = new AbortController();
    controller.abort();
    const aborted = watch(load('a.mp3', { signal: controller.signal, stallTimeout: 0 }));
    const blob = watch(load(new Blob(['x']), { stallTimeout: -1 }));
    await advance(0);
    expect(aborted.error).toBeInstanceOf(RangeError);
    expect(blob.error).toBeInstanceOf(RangeError);
  });
});
