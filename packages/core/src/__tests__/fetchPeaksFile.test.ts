import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchPeaksFile } from '../fetchPeaksFile';

const originalFetch = globalThis.fetch;
afterEach(() => {
  vi.useRealTimers();
  globalThis.fetch = originalFetch;
});

const respondWith = (body: BodyInit) => {
  const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => new Response(body));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  return fetchMock;
};

describe('fetchPeaksFile', () => {
  it('returns the bytes of a .dat file', async () => {
    respondWith(new Uint8Array([1, 2, 3]));
    const data = await fetchPeaksFile('/peaks/a.dat');
    expect(data).toBeInstanceOf(ArrayBuffer);
    expect([...new Uint8Array(data as ArrayBuffer)]).toEqual([1, 2, 3]);
  });

  it.each([
    ['upper case', '/peaks/A.DAT'],
    ['a query string', '/peaks/a.dat?v=2'],
    ['a fragment', 'https://x/a.dat#t'],
  ])('reads the format from the path alone (%s)', async (_name, src) => {
    respondWith(new Uint8Array([7]));
    expect(await fetchPeaksFile(src)).toBeInstanceOf(ArrayBuffer);
  });

  it('parses anything else as JSON', async () => {
    respondWith(JSON.stringify({ version: 2, data: [1, -1] }));
    expect(await fetchPeaksFile('/peaks/a.json?dat=1')).toEqual({ version: 2, data: [1, -1] });
  });

  it('rejects with a SyntaxError for a body that is not JSON', async () => {
    respondWith('not json');
    await expect(fetchPeaksFile('/peaks/a.json')).rejects.toBeInstanceOf(SyntaxError);
  });

  it.each([
    ['an array', '[1, 2]'],
    ['null', 'null'],
    ['a number', '3'],
  ])(
    'rejects JSON that is not an object (%s), naming the file without its query',
    async (_name, body) => {
      respondWith(body);
      await expect(fetchPeaksFile('/peaks/a.json?token=SECRET')).rejects.toThrow(
        /^The peaks file \/peaks\/a\.json is not a JSON object$/
      );
    }
  );

  it('passes the signal on, and a stall fails after 30 seconds by default', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        })
    ) as unknown as typeof fetch;
    let error: unknown;
    fetchPeaksFile('/peaks/a.dat').catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from /peaks/a.dat for 30 s',
    });
  });

  it('uses the stallTimeout it is given', async () => {
    vi.useFakeTimers();
    globalThis.fetch = vi.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => reject(init.signal.reason));
        })
    ) as unknown as typeof fetch;
    let error: unknown;
    fetchPeaksFile('/a.json', { stallTimeout: 500 }).catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(500);
    expect(error).toMatchObject({ name: 'TimeoutError' });
  });
});
