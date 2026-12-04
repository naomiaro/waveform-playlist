/**
 * The default source loader (#812, part 4). Ported from the provider-side
 * loader of the first design, with three additions at the end of the file.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { defaultLoadSource } from '../arrangement/loadSource';

const goodBuffer = { length: 100, sampleRate: 48000, duration: 100 / 48000 } as AudioBuffer;
const bytes = new ArrayBuffer(8);

const contextWith = (decode: ReturnType<typeof vi.fn>) =>
  ({ decodeAudioData: decode }) as unknown as BaseAudioContext;

const okResponse = () => ({
  ok: true,
  status: 200,
  statusText: 'OK',
  arrayBuffer: vi.fn().mockResolvedValue(bytes),
});

const originalFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = originalFetch;
});

describe('defaultLoadSource', () => {
  it('fetches a string with the signal and decodes it', async () => {
    const fetchMock = vi.fn().mockResolvedValue(okResponse());
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    const controller = new AbortController();
    const result = await defaultLoadSource('a.mp3', {
      signal: controller.signal,
      audioContext: contextWith(decode),
    });
    // The fetch gets a signal of its own (the stall limit can abort it too, #840).
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe('a.mp3');
    expect(fetchMock.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal);
    expect(decode).toHaveBeenCalledWith(bytes);
    expect(result).toBe(goodBuffer);
  });

  it('rejects a 404 with the status in the message', async () => {
    globalThis.fetch = vi
      .fn()
      .mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' }) as never;
    const decode = vi.fn();
    await expect(
      defaultLoadSource('a.mp3', {
        signal: new AbortController().signal,
        audioContext: contextWith(decode),
      })
    ).rejects.toThrow('Failed to fetch a.mp3: 404 Not Found');
    expect(decode).not.toHaveBeenCalled();
  });

  it('reads a Blob with arrayBuffer() and does not fetch', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as never;
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    const blob = new Blob(['x']);
    const result = await defaultLoadSource(blob, {
      signal: new AbortController().signal,
      audioContext: contextWith(decode),
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(result).toBe(goodBuffer);
  });

  it('rejects with AbortError when aborted before starting', async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as never;
    const controller = new AbortController();
    controller.abort();
    await expect(
      defaultLoadSource('a.mp3', {
        signal: controller.signal,
        audioContext: contextWith(vi.fn()),
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects with AbortError when aborted between the fetch and the decode', async () => {
    const controller = new AbortController();
    const response = okResponse();
    response.arrayBuffer = vi.fn().mockImplementation(async () => {
      controller.abort();
      return bytes;
    });
    globalThis.fetch = vi.fn().mockResolvedValue(response) as never;
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    await expect(
      defaultLoadSource('a.mp3', { signal: controller.signal, audioContext: contextWith(decode) })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(decode).not.toHaveBeenCalled();
  });

  it('rejects with AbortError when aborted during the decode', async () => {
    const controller = new AbortController();
    globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
    const decode = vi.fn().mockImplementation(async () => {
      controller.abort();
      return goodBuffer;
    });
    await expect(
      defaultLoadSource('a.mp3', { signal: controller.signal, audioContext: contextWith(decode) })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('propagates a decode Error as it is', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
    const error = new Error('bad data');
    const decode = vi.fn().mockRejectedValue(error);
    await expect(
      defaultLoadSource('a.mp3', {
        signal: new AbortController().signal,
        audioContext: contextWith(decode),
      })
    ).rejects.toBe(error);
  });

  it('wraps a non-Error decode rejection (old Safari rejects with null)', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
    const decode = vi.fn().mockRejectedValue(null);
    await expect(
      defaultLoadSource('a.mp3', {
        signal: new AbortController().signal,
        audioContext: contextWith(decode),
      })
    ).rejects.toThrow('Failed to decode audio: a.mp3');
  });

  it.each([
    ['falsy', null],
    ['zero length', { length: 0, sampleRate: 48000 }],
    ['bad sample rate', { length: 10, sampleRate: 0 }],
    ['NaN sample rate', { length: 10, sampleRate: NaN }],
  ])('rejects an empty decode (%s) naming the source', async (_name, buffer) => {
    globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
    const decode = vi.fn().mockResolvedValue(buffer);
    await expect(
      defaultLoadSource('a.mp3', {
        signal: new AbortController().signal,
        audioContext: contextWith(decode),
      })
    ).rejects.toThrow('Decoded audio is empty: a.mp3');
  });

  it('labels a Blob as Blob and a File by its name', async () => {
    const decode = vi.fn().mockResolvedValue(null);
    const context = { signal: new AbortController().signal, audioContext: contextWith(decode) };
    await expect(defaultLoadSource(new Blob(['x']), context)).rejects.toThrow(
      'Decoded audio is empty: Blob'
    );
    await expect(defaultLoadSource(new File(['x'], 'kick.wav'), context)).rejects.toThrow(
      'Decoded audio is empty: kick.wav'
    );
  });

  describe('messages never carry a query string or fragment', () => {
    const url = 'https://x/a.mp3?token=SECRET#t=1';
    const ctx = (decode: ReturnType<typeof vi.fn>) => ({
      signal: new AbortController().signal,
      audioContext: contextWith(decode),
    });

    it('a 404 names the URL without them, and fetch gets the full src', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 404, statusText: 'Not Found' });
      globalThis.fetch = fetchMock as never;
      const error = await defaultLoadSource(url, ctx(vi.fn())).catch((e: Error) => e);
      expect((error as Error).message).toBe('Failed to fetch https://x/a.mp3: 404 Not Found');
      expect((error as Error).message).not.toContain('SECRET');
      expect(fetchMock.mock.calls[0][0]).toBe(url);
    });

    it('a decode failure and an empty decode do not echo them', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
      await expect(defaultLoadSource(url, ctx(vi.fn().mockRejectedValue(null)))).rejects.toThrow(
        /^Failed to decode audio: https:\/\/x\/a\.mp3$/
      );
      await expect(defaultLoadSource(url, ctx(vi.fn().mockResolvedValue(null)))).rejects.toThrow(
        /^Decoded audio is empty: https:\/\/x\/a\.mp3$/
      );
    });

    it('labels data: and blob: URLs without echoing them', async () => {
      globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
      const decode = vi.fn().mockResolvedValue(null);
      await expect(defaultLoadSource('data:audio/wav;base64,AAAA', ctx(decode))).rejects.toThrow(
        'Decoded audio is empty: data: URL'
      );
      await expect(defaultLoadSource('blob:https://x/abc-123', ctx(decode))).rejects.toThrow(
        'Decoded audio is empty: blob: URL'
      );
    });
  });

  it('an abort wins over a decode failure', async () => {
    const controller = new AbortController();
    globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
    const decode = vi.fn().mockImplementation(async () => {
      controller.abort();
      throw new Error('x');
    });
    await expect(
      defaultLoadSource('a.mp3', { signal: controller.signal, audioContext: contextWith(decode) })
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('does not decode a Blob whose arrayBuffer() resolves after the abort', async () => {
    const controller = new AbortController();
    const blob = new Blob(['x']);
    blob.arrayBuffer = vi.fn().mockImplementation(async () => {
      controller.abort();
      return bytes;
    });
    const decode = vi.fn().mockResolvedValue(goodBuffer);
    await expect(
      defaultLoadSource(blob, { signal: controller.signal, audioContext: contextWith(decode) })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(decode).not.toHaveBeenCalled();
  });

  it('does not read the body when fetch resolves after the abort', async () => {
    const controller = new AbortController();
    const response = okResponse();
    globalThis.fetch = vi.fn().mockImplementation(async () => {
      controller.abort();
      return response;
    }) as never;
    await expect(
      defaultLoadSource('a.mp3', {
        signal: controller.signal,
        audioContext: contextWith(vi.fn()),
      })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(response.arrayBuffer).not.toHaveBeenCalled();
  });

  describe('a URL with a user name and password, or with a fragment only', () => {
    const url = 'https://alice:s3cret@x.example/a.mp3?token=T#t=1';
    const ctx = (decode: ReturnType<typeof vi.fn>) => ({
      signal: new AbortController().signal,
      audioContext: contextWith(decode),
    });

    it('is fetched as given, and no message carries the user name or the password', async () => {
      const fetchMock = vi
        .fn()
        .mockResolvedValue({ ok: false, status: 401, statusText: 'Unauthorized' });
      globalThis.fetch = fetchMock as never;
      const notFound = await defaultLoadSource(url, ctx(vi.fn())).catch((e: Error) => e);
      expect((notFound as Error).message).toBe(
        'Failed to fetch https://x.example/a.mp3: 401 Unauthorized'
      );
      expect(fetchMock.mock.calls[0][0]).toBe(url);

      globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
      await expect(defaultLoadSource(url, ctx(vi.fn().mockRejectedValue(null)))).rejects.toThrow(
        /^Failed to decode audio: https:\/\/x\.example\/a\.mp3$/
      );
      await expect(defaultLoadSource(url, ctx(vi.fn().mockResolvedValue(null)))).rejects.toThrow(
        /^Decoded audio is empty: https:\/\/x\.example\/a\.mp3$/
      );
    });

    it.each([
      ['a user name only', 'https://alice@x.example/a.mp3', 'https://x.example/a.mp3'],
      ['an @ in the path only', 'https://x.example/@alice/a.mp3', 'https://x.example/@alice/a.mp3'],
      ['an @ in the query only', 'https://x.example/a.mp3?to=a@b', 'https://x.example/a.mp3'],
      ['a relative URL with an @', 'media/@2x/a.mp3', 'media/@2x/a.mp3'],
      ['a protocol-relative URL', '//alice:pw@x.example/a.mp3', '//x.example/a.mp3'],
      ['leading white space', '  https://alice:pw@x.example/a.mp3', 'https://x.example/a.mp3'],
      ['one slash after the scheme', 'https:/alice:pw@x.example/a.mp3', 'https://x.example/a.mp3'],
      ['one slash and a user name only', 'https:/alice@x.example/a.mp3', 'https://x.example/a.mp3'],
      ['backslashes for slashes', 'https:\\\\alice:pw@x.example\\a.mp3', 'https://x.example/a.mp3'],
      [
        'a port and a path',
        ' https:/alice:pw@x.example:8443/m/a.mp3?t=1#f',
        'https://x.example:8443/m/a.mp3',
      ],
      [
        'a fragment and no query',
        'https://x.example/a.mp3#access_token=T',
        'https://x.example/a.mp3',
      ],
    ])('%s', async (_name, src, label) => {
      globalThis.fetch = vi.fn().mockResolvedValue(okResponse()) as never;
      const error = await defaultLoadSource(src, ctx(vi.fn().mockResolvedValue(null))).catch(
        (e: Error) => e
      );
      expect((error as Error).message).toBe('Decoded audio is empty: ' + label);
    });
  });

  describe('a fetch that throws', () => {
    const ctx = (signal = new AbortController().signal) => ({
      signal,
      audioContext: contextWith(vi.fn()),
    });

    it('a TypeError (network failure, CORS) becomes an Error that names the source and keeps the cause', async () => {
      const original = new TypeError('Failed to fetch');
      globalThis.fetch = vi.fn().mockRejectedValue(original) as never;
      const error = (await defaultLoadSource('https://x/a.mp3', ctx()).catch(
        (e: Error) => e
      )) as Error & { cause?: unknown };
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(TypeError);
      expect(error.message).toBe('Failed to fetch https://x/a.mp3');
      expect(error.cause).toBe(original);
    });

    // Chromium's own message for a URL with credentials quotes the whole URL
    // ("Request cannot be constructed from a URL that includes credentials: …").
    it.each([
      ['a user name and password', 'https://alice:s3cret@x.example/a.mp3'],
      ['a query string', 'https://x.example/a.mp3?token=SECRET'],
      ['a fragment', 'https://x.example/a.mp3#access_token=SECRET'],
      ['a data: URL', 'data:audio/wav;base64,AAAA'],
    ])(
      "when something was left out of the name (%s), the browser's error is not kept: it may quote the URL",
      async (_name, src) => {
        const original = new TypeError('Request cannot be constructed from a URL: ' + src);
        globalThis.fetch = vi.fn().mockRejectedValue(original) as never;
        const error = (await defaultLoadSource(src, ctx()).catch((e: Error) => e)) as Error & {
          cause?: unknown;
        };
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
      await expect(defaultLoadSource('a.mp3', ctx())).rejects.toBe(abort);
    });

    it('a TypeError after the signal was aborted is an AbortError', async () => {
      const controller = new AbortController();
      globalThis.fetch = vi.fn().mockImplementation(async () => {
        controller.abort();
        throw new TypeError('Failed to fetch');
      }) as never;
      await expect(defaultLoadSource('a.mp3', ctx(controller.signal))).rejects.toMatchObject({
        name: 'AbortError',
      });
    });

    it('any other error is left as it is', async () => {
      const other = new RangeError('odd');
      globalThis.fetch = vi.fn().mockRejectedValue(other) as never;
      await expect(defaultLoadSource('a.mp3', ctx())).rejects.toBe(other);
    });
  });
});
