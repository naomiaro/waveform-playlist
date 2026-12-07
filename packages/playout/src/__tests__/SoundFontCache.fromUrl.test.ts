import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Parsing arbitrary bytes with the real soundfont2 parser throws, so mock it.
// Kept in its own file: SoundFontCache.test.ts imports the REAL GeneratorType.
vi.mock('soundfont2', () => ({
  SoundFont2: vi.fn().mockImplementation(function () {
    return {};
  }),
}));

import { SoundFontCache } from '../SoundFontCache';

function okResponse(): Response {
  return {
    ok: true,
    arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
  } as unknown as Response;
}

/** A fetch that never answers; it rejects with its signal's reason when aborted, as fetch does. */
function stubHangingFetch(): AbortSignal[] {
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

describe('SoundFontCache.fromUrl', () => {
  beforeEach(() => {
    // Node has no OfflineAudioContext; the no-context constructor path needs it.
    vi.stubGlobal(
      'OfflineAudioContext',
      vi.fn().mockImplementation(function () {
        return {};
      })
    );
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it('resolves to a cache that is already loaded', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    vi.stubGlobal('fetch', fetchMock);

    const cache = await SoundFontCache.fromUrl('/media/soundfont/A320U.sf2');

    expect(cache).toBeInstanceOf(SoundFontCache);
    expect(cache.isLoaded).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('/media/soundfont/A320U.sf2');
  });

  it('rejects when the fetch fails, with the status code in the message', async () => {
    // statusText is frequently empty on HTTP/2 — the numeric status must
    // always appear so failures stay diagnosable.
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
        statusText: 'Not Found',
      } as unknown as Response)
    );

    await expect(SoundFontCache.fromUrl('/missing.sf2')).rejects.toThrow(
      'Failed to fetch /missing.sf2: 404 Not Found'
    );
  });

  it('names the URL without its query string or credentials (#1074)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({ ok: false, status: 403, statusText: '' } as unknown as Response)
    );
    await expect(
      SoundFontCache.fromUrl('https://alice:pw@cdn.example/a.sf2?token=SECRET')
    ).rejects.toThrow(/^Failed to fetch https:\/\/cdn\.example\/a\.sf2: 403$/);
  });

  it('an abort of its signal cancels the fetch and rejects with the reason', async () => {
    const seen = stubHangingFetch();
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const pending = SoundFontCache.fromUrl('/a.sf2', { signal: controller.signal });
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(seen[0].aborted).toBe(true);
  });

  it('a fetch that receives no data fails with a TimeoutError after 30 seconds by default (#1074)', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    let error: unknown;
    SoundFontCache.fromUrl('/a.sf2').catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from /a.sf2 for 30 s',
    });
  });

  it('fromUrl and load take stallTimeout; Infinity waits for ever (#1074)', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    const errors: unknown[] = [];
    SoundFontCache.fromUrl('/a.sf2', { stallTimeout: 200 }).catch((e: unknown) => errors.push(e));
    new SoundFontCache()
      .load('/b.sf2', { stallTimeout: 200 })
      .catch((e: unknown) => errors.push(e));
    new SoundFontCache()
      .load('/c.sf2', { stallTimeout: Infinity })
      .catch((e: unknown) => errors.push(e));
    await vi.advanceTimersByTimeAsync(200);
    expect(errors).toHaveLength(2);
    expect(errors.every((e) => (e as Error).name === 'TimeoutError')).toBe(true);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(errors).toHaveLength(2);
  });

  it('load takes the signal in its options', async () => {
    const seen = stubHangingFetch();
    const controller = new AbortController();
    const pending = new SoundFontCache().load('/a.sf2', { signal: controller.signal });
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
    expect(seen[0].aborted).toBe(true);
  });

  it.each([
    ['an AbortSignal', () => new AbortController().signal],
    // A signal from another realm (an iframe) fails instanceof: it is told by its shape.
    ['an object shaped like a signal', () => ({ aborted: false, addEventListener() {} })],
  ])(
    'load(url, signal), the old shape, with %s rejects with a TypeError that names the new one',
    async (_name, signal) => {
      const fetchMock = vi.fn();
      vi.stubGlobal('fetch', fetchMock);
      const cache = new SoundFontCache();
      const load = cache.load.bind(cache) as unknown as (url: string, s: unknown) => Promise<void>;
      const error = await load('/a.sf2', signal()).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toMatch(/load\(url, \{ signal \}\)/);
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['an AbortSignal', () => new AbortController().signal],
    ['an object shaped like a signal', () => ({ aborted: false, addEventListener() {} })],
  ])('fromUrl(url, signal) with %s rejects with a TypeError', async (_name, signal) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const fromUrl = SoundFontCache.fromUrl as unknown as (
      url: string,
      s: unknown
    ) => Promise<unknown>;
    const error = await fromUrl('/a.sf2', signal()).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TypeError);
    expect((error as Error).message).toContain(
      'SoundFontCache.fromUrl takes the signal in its options: fromUrl(url, { signal }), not fromUrl(url, signal)'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('null options are options not given, in load and fromUrl', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse()));
    const cache = new SoundFontCache();
    await (cache.load.bind(cache) as unknown as (url: string, o: null) => Promise<void>)(
      '/a.sf2',
      null
    );
    expect(cache.isLoaded).toBe(true);
    const fromUrl = SoundFontCache.fromUrl as unknown as (
      url: string,
      o: null
    ) => Promise<SoundFontCache>;
    await expect(fromUrl('/a.sf2', null)).resolves.toBeInstanceOf(SoundFontCache);
  });

  it('passes a provided context through to the constructor', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(okResponse()));
    const ctx = { sampleRate: 48000 } as unknown as BaseAudioContext;

    const cache = await SoundFontCache.fromUrl('/a.sf2', { context: ctx });

    // White-box: context is private; reach in rather than exercising the full
    // getAudioBuffer pipeline, which needs real SF2 sample data.
    expect((cache as unknown as { context: BaseAudioContext }).context).toBe(ctx);
  });

  it('rejects when the SF2 fails to parse', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        arrayBuffer: () => Promise.resolve(new ArrayBuffer(8)),
      } as unknown as Response)
    );
    const { SoundFont2 } = await import('soundfont2');
    (SoundFont2 as unknown as ReturnType<typeof vi.fn>).mockImplementationOnce(function () {
      throw new Error('bad RIFF header');
    });

    await expect(SoundFontCache.fromUrl('/corrupt.sf2?token=SECRET')).rejects.toThrow(
      /^Failed to parse SoundFont \/corrupt\.sf2: bad RIFF header$/
    );
  });
});
