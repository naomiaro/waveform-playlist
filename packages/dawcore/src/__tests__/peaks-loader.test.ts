/**
 * `<daw-audio-clip peaks-src>` and `<daw-player peaks-src>` fetch through core's
 * `fetchPeaksFile` (#1074): a fixed stall limit of 30 seconds without data,
 * with no attribute to change it.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { loadWaveformDataFromUrl } from '../interactions/peaks-loader';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

/** A fetch that never answers; it rejects with its signal's reason when aborted, as fetch does. */
function stubHangingFetch() {
  const seen: AbortSignal[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn((_url: string, init: RequestInit) => {
      const signal = init.signal as AbortSignal;
      seen.push(signal);
      return new Promise((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    })
  );
  return seen;
}

describe('loadWaveformDataFromUrl', () => {
  it('fails with a TimeoutError after 30 seconds without data, and cancels the fetch', async () => {
    vi.useFakeTimers();
    const seen = stubHangingFetch();
    let error: unknown;
    loadWaveformDataFromUrl('/peaks/a.dat?token=SECRET').catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from /peaks/a.dat for 30 s',
    });
    expect(seen[0].aborted).toBe(true);
  });

  it('an abort of its signal rejects with the reason, not as a stall', async () => {
    stubHangingFetch();
    const controller = new AbortController();
    const reason = new DOMException('swap', 'AbortError');
    const promise = loadWaveformDataFromUrl('/a.dat', controller.signal);
    controller.abort(reason);
    await expect(promise).rejects.toBe(reason);
  });

  it('names the status of a response that is not ok', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404, statusText: 'Not Found' }))
    );
    await expect(loadWaveformDataFromUrl('/a.dat')).rejects.toThrow(
      'Failed to fetch /a.dat: 404 Not Found'
    );
  });
});
