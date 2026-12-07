import { describe, it, expect, vi, afterEach } from 'vitest';
import { probeRangeSupport } from '../probeRangeSupport';

/**
 * Minimal fetch stub: resolves to a Response-shaped object with the given
 * status, capturing each call's init so tests can assert the Range header and
 * that the request signal was aborted. No real network.
 */
function fetchReturning(status: number) {
  const calls: { url: string; init?: RequestInit }[] = [];
  const impl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    return { status } as unknown as Response;
  });
  return { impl, calls };
}

describe('probeRangeSupport', () => {
  it('returns "supported" on 206 (host honored Range)', async () => {
    const { impl } = fetchReturning(206);
    await expect(probeRangeSupport('https://host/audio.mp3', impl)).resolves.toBe('supported');
  });

  it('sends a cache-bypassing GET with Range: bytes=0-1, and aborts (206 path)', async () => {
    const { impl, calls } = fetchReturning(206);
    await probeRangeSupport('https://host/audio.mp3', impl);
    expect(calls).toHaveLength(1);
    const init = calls[0].init!;
    expect(init.method).toBe('GET');
    expect((init.headers as Record<string, string>).Range).toBe('bytes=0-1');
    // Bypass the HTTP cache — a cached full 200 must not be mistaken for the
    // server ignoring Range (RFC 7234 allows satisfying a range from a cached 200).
    expect(init.cache).toBe('no-store');
    // Abort runs on every path (here the 206 / 'supported' path), not just 200.
    expect((init.signal as AbortSignal).aborted).toBe(true);
  });

  it('null options are options not given', async () => {
    const { impl } = fetchReturning(206);
    await expect(probeRangeSupport('https://host/audio.mp3', impl, null as never)).resolves.toBe(
      'supported'
    );
  });

  it('returns "unsupported" on 200 (host ignored Range, returned full body)', async () => {
    const { impl } = fetchReturning(200);
    await expect(probeRangeSupport('https://host/audio.mp3', impl)).resolves.toBe('unsupported');
  });

  it('aborts the request so a non-range full file is never downloaded', async () => {
    const { impl, calls } = fetchReturning(200);
    await probeRangeSupport('https://host/audio.mp3', impl);
    const signal = calls[0].init!.signal as AbortSignal;
    expect(signal.aborted).toBe(true);
  });

  it('returns "unknown" when fetch throws (network error / CORS-opaque cross-origin)', async () => {
    const impl = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(probeRangeSupport('https://other-origin/audio.mp3', impl)).resolves.toBe(
      'unknown'
    );
  });

  it('returns "unknown" on other statuses (e.g. 404)', async () => {
    const { impl } = fetchReturning(404);
    await expect(probeRangeSupport('https://host/missing.mp3', impl)).resolves.toBe('unknown');
  });
});

describe('probeRangeSupport: response headers that never arrive (#1074)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A fetch whose response never starts; it rejects when its signal aborts, as fetch does. */
  function hangingFetch() {
    const signals: AbortSignal[] = [];
    const impl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init!.signal as AbortSignal;
          signals.push(signal);
          signal.addEventListener('abort', () => reject(signal.reason));
        })
    );
    return { impl, signals };
  }

  const outcome = (promise: Promise<string>) => {
    const seen: { value?: string; error?: unknown } = {};
    promise.then(
      (value) => (seen.value = value),
      (error: unknown) => (seen.error = error)
    );
    return seen;
  };

  it('answers "unknown" after 30 seconds without a response by default, and aborts the request', async () => {
    vi.useFakeTimers();
    const { impl, signals } = hangingFetch();
    const seen = outcome(probeRangeSupport('https://host/a.mp3', impl));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(seen.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(seen.value).toBe('unknown');
    expect(signals[0].aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('answers "unknown" also for a fetch that ignores its signal', async () => {
    vi.useFakeTimers();
    const impl = vi.fn(() => new Promise<Response>(() => {}));
    const seen = outcome(probeRangeSupport('https://host/a.mp3', impl, { stallTimeout: 1000 }));
    await vi.advanceTimersByTimeAsync(1000);
    expect(seen.value).toBe('unknown');
  });

  it('uses the stallTimeout it is given, and Infinity waits for ever', async () => {
    vi.useFakeTimers();
    const first = outcome(probeRangeSupport('a.mp3', hangingFetch().impl, { stallTimeout: 500 }));
    await vi.advanceTimersByTimeAsync(499);
    expect(first.value).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(first.value).toBe('unknown');

    const forever = outcome(
      probeRangeSupport('a.mp3', hangingFetch().impl, { stallTimeout: Infinity })
    );
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(forever.value).toBeUndefined();
  });

  it('leaves no timer after an answer', async () => {
    vi.useFakeTimers();
    const { impl } = fetchReturning(206);
    await expect(probeRangeSupport('a.mp3', impl)).resolves.toBe('supported');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('rejects a stallTimeout that is not a number above 0, without fetching', async () => {
    const { impl } = fetchReturning(206);
    await expect(probeRangeSupport('a.mp3', impl, { stallTimeout: 0 })).rejects.toBeInstanceOf(
      RangeError
    );
    expect(impl).not.toHaveBeenCalled();
  });
});
