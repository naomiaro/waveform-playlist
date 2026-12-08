import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchPeaksFile } from '../fetchPeaksFile';

const originalFetch = globalThis.fetch;
/** Answers of fetches `holdFetches` still holds; a failed test must not leave the queue full. */
const heldAnswers: Array<() => void> = [];
afterEach(async () => {
  vi.useRealTimers();
  // Answering two starts the next two waiting, whose answers arrive in the
  // tick after: drain until none is left.
  do {
    while (heldAnswers.length > 0) heldAnswers.shift()!();
    await new Promise((resolve) => setTimeout(resolve, 0));
  } while (heldAnswers.length > 0);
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

  it('takes null options, and a null stallTimeout, as not given (plain JavaScript)', async () => {
    respondWith(new Uint8Array([1]));
    const fromNull = fetchPeaksFile('/p/a.dat', null as unknown as undefined);
    await expect(fromNull).resolves.toBeInstanceOf(ArrayBuffer);
    const nullLimit = fetchPeaksFile('/p/a.dat', { stallTimeout: null as unknown as undefined });
    await expect(nullLimit).resolves.toBeInstanceOf(ArrayBuffer);
  });

  it('rejects a wrong stallTimeout at once, also when the queue is full', async () => {
    const { end } = holdFetches();
    const held = [fetchPeaksFile('/p/1.dat'), fetchPeaksFile('/p/2.dat')];
    await expect(fetchPeaksFile('/p/3.dat', { stallTimeout: 0 })).rejects.toThrow(RangeError);
    end();
    await Promise.all(held);
  });
});

/** Every fetch waits until `end()` answers all of them; `urls` lists the fetches started. */
function holdFetches() {
  const urls: string[] = [];
  const answers = heldAnswers;
  globalThis.fetch = vi.fn(
    (url: string, init: { signal: AbortSignal }) =>
      new Promise<Response>((resolve, reject) => {
        urls.push(url);
        answers.push(() => resolve(new Response(new Uint8Array([1]))));
        init.signal.addEventListener('abort', () => reject(init.signal.reason));
      })
  ) as unknown as typeof fetch;
  return {
    urls,
    end: () => {
      while (answers.length > 0) answers.shift()!();
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('fetchPeaksFile: at most two at once on the page (#1151)', () => {
  it('starts a third peaks file when one of the first two ends', async () => {
    const { urls, end } = holdFetches();
    const all = ['/p/1.dat', '/p/2.dat', '/p/3.dat', '/p/4.dat'].map((src) => fetchPeaksFile(src));
    await flush();
    expect(urls).toEqual(['/p/1.dat', '/p/2.dat']);
    end();
    await flush();
    expect(urls).toEqual(['/p/1.dat', '/p/2.dat', '/p/3.dat', '/p/4.dat']);
    end();
    await Promise.all(all);
  });

  it("starts a waiting file's stall limit when its fetch starts, not when it is called", async () => {
    vi.useFakeTimers();
    const { urls, end } = holdFetches();
    const held = [fetchPeaksFile('/p/1.dat'), fetchPeaksFile('/p/2.dat')];
    let error: unknown;
    const waiting = fetchPeaksFile('/p/3.dat', { stallTimeout: 1000 }).catch(
      (e: unknown) => (error = e)
    );
    await vi.advanceTimersByTimeAsync(5000);
    expect(error).toBeUndefined();
    end();
    await Promise.all(held);
    await vi.advanceTimersByTimeAsync(0);
    expect(urls).toContain('/p/3.dat');
    await vi.advanceTimersByTimeAsync(1000);
    expect(error).toMatchObject({ name: 'TimeoutError' });
    await waiting;
  });

  it('does not count a fetch with no stall limit: two that hang stop no later file', async () => {
    const { urls, end } = holdFetches();
    const unlimited = [
      fetchPeaksFile('/p/1.dat', { stallTimeout: Infinity }),
      // Longer than a timer holds: no limit either.
      fetchPeaksFile('/p/2.dat', { stallTimeout: 2 ** 31 }),
    ];
    const limited = [fetchPeaksFile('/p/3.dat'), fetchPeaksFile('/p/4.dat')];
    const waiting = fetchPeaksFile('/p/5.dat');
    await flush();
    expect(urls).toEqual(['/p/1.dat', '/p/2.dat', '/p/3.dat', '/p/4.dat']);
    end();
    await Promise.all([...unlimited, ...limited]);
    await flush();
    expect(urls).toContain('/p/5.dat');
    end();
    await waiting;
  });

  it('rejects a waiting call whose signal aborts, without fetching it', async () => {
    const { urls, end } = holdFetches();
    const held = [fetchPeaksFile('/p/1.dat'), fetchPeaksFile('/p/2.dat')];
    const controller = new AbortController();
    const waiting = fetchPeaksFile('/p/3.dat', { signal: controller.signal });
    controller.abort(new DOMException('swap', 'AbortError'));
    await expect(waiting).rejects.toMatchObject({ name: 'AbortError' });
    end();
    await Promise.all(held);
    expect(urls).toEqual(['/p/1.dat', '/p/2.dat']);
  });
});
