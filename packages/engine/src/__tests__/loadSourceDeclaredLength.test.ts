/**
 * A fetched body whose response declares its length is read into one buffer of
 * that length (#1073): the bytes are written where they stay, so the file is
 * held once. The declared length is a first guess only: a body that is shorter
 * or longer is still returned whole, and a length that cannot be used falls
 * back to the read by chunks.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { defaultLoadSource } from '../arrangement/loadSource';

const goodBuffer = { length: 100, sampleRate: 48000, duration: 100 / 48000 } as AudioBuffer;

/** A decode that keeps a copy of the bytes it was given. */
function recordingDecode() {
  const seen: number[][] = [];
  const decode = vi.fn((bytes: ArrayBuffer) => {
    seen.push(Array.from(new Uint8Array(bytes)));
    return Promise.resolve(goodBuffer);
  });
  return { decode, seen };
}

/**
 * A real Response over a byte stream the test feeds by hand. `requested` holds
 * the size of the view each pending read offered, which is how a test sees
 * that the loader reads into a buffer of its own.
 */
function byteResponse(contentLength?: string) {
  let controller!: ReadableByteStreamController;
  const requested: number[] = [];
  const cancelled = vi.fn();
  const body = new ReadableStream({
    type: 'bytes',
    start(c) {
      controller = c;
    },
    pull(c) {
      const view = c.byobRequest?.view;
      if (view) requested.push(view.byteLength);
    },
    cancel: cancelled,
  });
  const pushAll = (bytes: number[]) => {
    const request = controller.byobRequest;
    const view = request?.view;
    if (!request || !view || view.byteLength < bytes.length) {
      controller.enqueue(new Uint8Array(bytes));
      return;
    }
    const target = new Uint8Array(view.buffer, view.byteOffset, view.byteLength);
    for (let i = 0; i < bytes.length; i += 1) target[i] = bytes[i];
    request.respond(bytes.length);
  };
  const push = (...bytes: number[]) => pushAll(bytes);
  return {
    response: new Response(body, {
      status: 200,
      headers: contentLength === undefined ? {} : { 'content-length': contentLength },
    }),
    requested,
    push,
    pushAll,
    close: () => {
      controller.close();
      // A pending read into a view is settled by an answer of no bytes.
      controller.byobRequest?.respond(0);
    },
    cancelled,
  };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const originalFetch = globalThis.fetch;
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  globalThis.fetch = originalFetch;
});

function load(
  response: Response,
  decode: (bytes: ArrayBuffer) => Promise<AudioBuffer>,
  extra: { signal?: AbortSignal; stallTimeout?: number } = {}
) {
  globalThis.fetch = vi.fn().mockResolvedValue(response) as unknown as typeof fetch;
  return defaultLoadSource('a.wav', {
    signal: extra.signal ?? new AbortController().signal,
    audioContext: { decodeAudioData: decode } as unknown as BaseAudioContext,
    ...(extra.stallTimeout === undefined ? {} : { stallTimeout: extra.stallTimeout }),
  });
}

describe('defaultLoadSource: a body with a declared length', () => {
  it('reads into one buffer of the declared length and joins nothing', async () => {
    const stream = byteResponse('6');
    const { decode, seen } = recordingDecode();
    const joined = vi.spyOn(Uint8Array.prototype, 'set');
    const sliced = vi.spyOn(ArrayBuffer.prototype, 'slice');
    const loaded = load(stream.response, decode);

    await settle();
    // The first read offers the whole buffer, the next what is left of it.
    expect(stream.requested).toEqual([6]);
    stream.push(1, 2);
    await settle();
    expect(stream.requested).toEqual([6, 4]);
    stream.push(3, 4, 5, 6);
    await settle();
    stream.close();

    await expect(loaded).resolves.toBe(goodBuffer);
    expect(seen).toEqual([[1, 2, 3, 4, 5, 6]]);
    expect(decode.mock.calls[0][0]).toBeInstanceOf(ArrayBuffer);
    expect(joined).not.toHaveBeenCalled();
    expect(sliced).not.toHaveBeenCalled();
  });

  it('returns only the bytes that arrived when the body is shorter than declared', async () => {
    const stream = byteResponse('6');
    const { decode, seen } = recordingDecode();
    const loaded = load(stream.response, decode);

    await settle();
    stream.push(1, 2, 3);
    await settle();
    stream.close();

    await loaded;
    expect(seen).toEqual([[1, 2, 3]]);
  });

  it('returns every byte in order when the body is longer than declared', async () => {
    // What a response with Content-Encoding gives: the header is the encoded length.
    const stream = byteResponse('3');
    const { decode, seen } = recordingDecode();
    const loaded = load(stream.response, decode);

    await settle();
    stream.push(1, 2, 3);
    await settle();
    stream.push(4, 5);
    await settle();
    stream.push(6);
    await settle();
    stream.close();

    await loaded;
    expect(seen).toEqual([[1, 2, 3, 4, 5, 6]]);
  });

  it.each([
    ['one overflow buffer and 5 bytes', 3 + 65536 + 5],
    ['exactly two overflow buffers', 3 + 2 * 65536],
  ])(
    'keeps every buffer it fills when the body runs %s past the declared length',
    async (_n, total) => {
      const sent = Array.from({ length: total }, (_, i) => (i * 31 + (i >> 8)) & 255);
      for (const pieces of [
        [sent],
        [sent.slice(0, 40000), sent.slice(40000, 40001), sent.slice(40001)],
      ]) {
        const stream = byteResponse('3');
        const { decode, seen } = recordingDecode();
        const loaded = load(stream.response, decode);
        for (const piece of pieces) {
          await settle();
          stream.pushAll(piece);
        }
        await settle();
        stream.close();
        await loaded;
        expect(seen[0]).toHaveLength(total);
        expect(seen[0]).toEqual(sent);
      }
    }
  );

  it('offers one read no more than 1 GiB of a larger buffer', async () => {
    // Browsers refuse a read into a view of 2 GiB; the buffer under it may be larger.
    const declared = 2 ** 30 + 5;
    const stream = byteResponse(String(declared));
    const { decode, seen } = recordingDecode();
    const loaded = load(stream.response, decode);

    await settle();
    expect(stream.requested).toEqual([2 ** 30]);
    stream.push(1, 2, 3);
    await settle();
    expect(stream.requested).toEqual([2 ** 30, 2 ** 30]);
    stream.close();

    await loaded;
    expect(seen).toEqual([[1, 2, 3]]);
  });

  it('returns nothing to decode but an empty buffer when no byte arrives', async () => {
    const stream = byteResponse('4');
    const { decode, seen } = recordingDecode();
    const loaded = load(stream.response, decode);
    await settle();
    stream.close();
    await loaded;
    expect(seen).toEqual([[]]);
  });

  it.each([
    ['no header', undefined],
    ['zero', '0'],
    ['a negative number', '-6'],
    ['a fraction', '1.5'],
    ['text', 'six'],
    ['a list', '3, 3'],
    ['a hexadecimal number', '0x6'],
    ['a length no buffer can have', '9007199254740991'],
  ])('reads by chunks when the declared length is %s', async (_name, header) => {
    const stream = byteResponse(header);
    const { decode, seen } = recordingDecode();
    const loaded = load(stream.response, decode);

    await settle();
    stream.push(1, 2, 3);
    await settle();
    stream.push(4);
    await settle();
    stream.close();

    await loaded;
    expect(seen).toEqual([[1, 2, 3, 4]]);
    // No read offered a buffer of the loader's.
    expect(stream.requested).toEqual([]);
  });

  it('gives the decode a buffer of its own when the body arrives as one chunk', async () => {
    // The chunk belongs to whoever made the stream, and a decode detaches what it is given.
    const chunk = new Uint8Array([1, 2, 3]);
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk);
        controller.close();
      },
    });
    const { decode, seen } = recordingDecode();
    await load(new Response(body, { status: 200 }), decode);
    expect(seen).toEqual([[1, 2, 3]]);
    expect(decode.mock.calls[0][0]).not.toBe(chunk.buffer);
  });

  it('returns the bytes of a body that is not a byte stream', async () => {
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array([1, 2]));
        controller.enqueue(new Uint8Array([3]));
        controller.close();
      },
    });
    const { decode, seen } = recordingDecode();
    const readers = vi.spyOn(body, 'getReader');
    await load(new Response(body, { status: 200, headers: { 'content-length': '3' } }), decode);
    expect(seen).toEqual([[1, 2, 3]]);
    // A reader that fills buffers was asked for and refused, then the read by chunks ran.
    expect(readers.mock.calls).toEqual([[{ mode: 'byob' }], []]);
  });

  it('counts each read as progress and fails a body that stops arriving', async () => {
    vi.useFakeTimers();
    const stream = byteResponse('6');
    const { decode } = recordingDecode();
    const loaded = load(stream.response, decode, { stallTimeout: 1000 });
    const failure = expect(loaded).rejects.toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from a.wav for 1 s',
    });

    await vi.advanceTimersByTimeAsync(900);
    stream.push(1, 2);
    await vi.advanceTimersByTimeAsync(900);
    stream.push(3);
    await vi.advanceTimersByTimeAsync(999);
    expect(stream.cancelled).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    await failure;
    expect(stream.cancelled).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ends the body and rejects with the abort when the load is cancelled mid-read', async () => {
    const stream = byteResponse('6');
    const { decode } = recordingDecode();
    const controller = new AbortController();
    const loaded = load(stream.response, decode, { signal: controller.signal });

    await settle();
    stream.push(1, 2);
    await settle();
    controller.abort();

    await expect(loaded).rejects.toMatchObject({ name: 'AbortError' });
    expect(stream.cancelled).toHaveBeenCalledTimes(1);
    expect(decode).not.toHaveBeenCalled();
  });
});
