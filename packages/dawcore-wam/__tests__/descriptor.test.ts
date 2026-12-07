import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchWamDescriptor } from '../src/descriptor';

function makeResponse(
  body: unknown,
  init: { ok?: boolean; status?: number; statusText?: string } = {}
) {
  return {
    ok: init.ok ?? true,
    status: init.status ?? 200,
    statusText: init.statusText ?? 'OK',
    json: async () => body,
  };
}

function makeFetchFn(
  body: unknown,
  init: { ok?: boolean; status?: number; statusText?: string } = {}
) {
  return vi.fn(async () => makeResponse(body, init));
}

/**
 * Faithful copy of Audio Input descriptor from burns-audio plugin pack.
 * Source (fetched 2026-06-11):
 * https://www.webaudiomodules.com/community/plugins/burns-audio/audio_input/descriptor.json
 */
const AUDIO_INPUT_DESCRIPTOR_JSON = {
  identifier: 'com.sequencerParty.audioInput',
  name: 'Audio Input',
  vendor: 'Sequencer Party',
  description: 'Provides audio from external sound card input or microphone.',
  version: '1.0.0',
  sdkVersion: '1.0.0',
  thumbnail: 'screenshot.png',
  keywords: ['utility', 'input'],
  isInstrument: false,
  hasAudioOutput: true,
  hasAudioInput: false,
  hasMidiInput: false,
  hasMidiOutput: false,
  website: 'https://sequencer.party',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchWamDescriptor — URL resolution', () => {
  it('resolves descriptor.json next to the plugin module', async () => {
    const fetchFn = makeFetchFn({});

    await fetchWamDescriptor('https://plugins.example.com/coll/audio_input/index.js', { fetchFn });

    expect(fetchFn).toHaveBeenCalledWith(
      'https://plugins.example.com/coll/audio_input/descriptor.json'
    );
  });

  it('returns null when the plugin URL cannot be parsed', async () => {
    const fetchFn = vi.fn();

    const result = await fetchWamDescriptor('not a url', { fetchFn });

    expect(result).toBeNull();
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it('resolves inside a directory-style plugin URL with a trailing slash', async () => {
    const fetchFn = makeFetchFn({});

    await fetchWamDescriptor('https://plugins.example.com/coll/reverb/', { fetchFn });

    expect(fetchFn).toHaveBeenCalledWith('https://plugins.example.com/coll/reverb/descriptor.json');
  });

  // Documented URL-spec behavior, not a feature: without a trailing slash the
  // last segment is treated as a file, so the probe hits the PARENT directory
  // and may find a different plugin's descriptor. Registries list module
  // files (".../index.js"), where resolution is correct — this test pins the
  // contract for directory-style URLs so a change in behavior is deliberate.
  it('resolves against the parent directory when a bare URL has no trailing slash', async () => {
    const fetchFn = makeFetchFn({});

    await fetchWamDescriptor('https://plugins.example.com/coll/reverb', { fetchFn });

    expect(fetchFn).toHaveBeenCalledWith('https://plugins.example.com/coll/descriptor.json');
  });
});

describe('fetchWamDescriptor — boolean flags', () => {
  it('returns boolean flags from a realistic descriptor payload', async () => {
    const fetchFn = makeFetchFn(AUDIO_INPUT_DESCRIPTOR_JSON);

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/audio_input/index.js',
      { fetchFn }
    );

    expect(result).toEqual({
      hasAudioInput: false,
      hasAudioOutput: true,
      hasMidiInput: false,
      hasMidiOutput: false,
      isInstrument: false,
    });
  });

  it('drops non-boolean flag values', async () => {
    const fetchFn = makeFetchFn({
      hasAudioInput: 'yes',
      hasAudioOutput: true,
      hasMidiInput: 1,
      hasMidiOutput: false,
      isInstrument: null,
      extraField: 'ignored',
    });

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/effect/index.js',
      { fetchFn }
    );

    expect(result).toEqual({
      hasAudioOutput: true,
      hasMidiOutput: false,
    });
  });

  it('returns empty object when descriptor exists but has no boolean flags', async () => {
    const fetchFn = makeFetchFn({
      identifier: 'some.plugin',
      name: 'Plugin',
      version: '1.0.0',
    });

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/plugin/index.js',
      { fetchFn }
    );

    expect(result).toEqual({});
  });
});

describe('fetchWamDescriptor — apiVersion', () => {
  it('returns apiVersion when the descriptor declares a legacy WAM 1.0 value', async () => {
    const fetchFn = makeFetchFn({ apiVersion: '1.0.0', hasAudioOutput: true });

    const result = await fetchWamDescriptor('https://plugins.example.com/legacy/index.js', {
      fetchFn,
    });

    expect(result).toEqual({ apiVersion: '1.0.0', hasAudioOutput: true });
  });

  it('omits apiVersion when the descriptor does not declare it (2.0 SDK build)', async () => {
    const fetchFn = makeFetchFn({ hasAudioOutput: true, hasAudioInput: true });

    const result = await fetchWamDescriptor('https://plugins.example.com/modern/index.js', {
      fetchFn,
    });

    expect(result).toEqual({ hasAudioOutput: true, hasAudioInput: true });
    expect(result).not.toHaveProperty('apiVersion');
  });

  it('returns empty object (distinct from null) when the descriptor declares neither apiVersion nor flags', async () => {
    const fetchFn = makeFetchFn({ identifier: 'some.plugin' });

    const result = await fetchWamDescriptor('https://plugins.example.com/bare/index.js', {
      fetchFn,
    });

    expect(result).toEqual({});
    expect(result).not.toBeNull();
  });

  it('drops a non-string apiVersion value', async () => {
    const fetchFn = makeFetchFn({ apiVersion: 2, hasAudioOutput: true });

    const result = await fetchWamDescriptor('https://plugins.example.com/malformed/index.js', {
      fetchFn,
    });

    expect(result).toEqual({ hasAudioOutput: true });
  });

  it('drops an empty-string apiVersion value', async () => {
    const fetchFn = makeFetchFn({ apiVersion: '', hasAudioOutput: true });

    const result = await fetchWamDescriptor('https://plugins.example.com/empty-version/index.js', {
      fetchFn,
    });

    expect(result).toEqual({ hasAudioOutput: true });
  });
});

describe('fetchWamDescriptor — error handling', () => {
  it('returns null when HTTP response is not ok', async () => {
    const fetchFn = makeFetchFn(null, { ok: false, status: 404, statusText: 'Not Found' });

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/missing/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when fetchFn throws', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/unreachable/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when response.json() throws', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => {
        throw new SyntaxError('Invalid JSON');
      },
    }));

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/invalid/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when payload is an array', async () => {
    const fetchFn = makeFetchFn([]);

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/array/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when payload is a string', async () => {
    const fetchFn = makeFetchFn('not an object');

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/string/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when payload is null', async () => {
    const fetchFn = makeFetchFn(null);

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/null/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });

  it('returns null when payload is a number', async () => {
    const fetchFn = makeFetchFn(42);

    const result = await fetchWamDescriptor(
      'https://plugins.example.com/number/index.js',
      { fetchFn }
    );

    expect(result).toBeNull();
  });
});


/** A global fetch that never answers; it rejects with its signal's reason when aborted, as fetch does. */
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

describe('fetchWamDescriptor — default fetch', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('returns null for a descriptor that receives no data for 30 s, and cancels the fetch (#1074)', async () => {
    vi.useFakeTimers();
    const seen = stubHangingFetch();
    let result: unknown = 'pending';
    fetchWamDescriptor('https://plugins.example.com/effect/index.js').then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(result).toBe('pending');
    await vi.advanceTimersByTimeAsync(1);
    expect(result).toBeNull();
    expect(seen[0].aborted).toBe(true);
  });

  it('takes stallTimeout', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    let result: unknown = 'pending';
    fetchWamDescriptor('https://plugins.example.com/effect/index.js', { stallTimeout: 50 }).then(
      (r) => (result = r)
    );
    await vi.advanceTimersByTimeAsync(50);
    expect(result).toBeNull();
  });

  it('an abort of its signal rejects with the reason, not null', async () => {
    stubHangingFetch();
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const pending = fetchWamDescriptor('https://plugins.example.com/effect/index.js', {
      signal: controller.signal,
    });
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
  });

  it('an abort while the response of a fetchFn reads the body rejects with the reason, not null', async () => {
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const fetchFn = vi.fn(async () => ({
      ...makeResponse({}),
      json: () => {
        controller.abort(reason);
        return Promise.reject(new DOMException('This operation was aborted', 'AbortError'));
      },
    }));
    await expect(
      fetchWamDescriptor('https://plugins.example.com/effect/index.js', {
        fetchFn,
        signal: controller.signal,
      })
    ).rejects.toBe(reason);
  });

  it('a fetchFn that ignores the signal and answers after the abort still gives the abort', async () => {
    const controller = new AbortController();
    const reason = new Error('gone');
    const fetchFn = vi.fn(async () => {
      controller.abort(reason);
      return makeResponse({ hasAudioInput: true });
    });
    await expect(
      fetchWamDescriptor('https://plugins.example.com/effect/index.js', {
        fetchFn,
        signal: controller.signal,
      })
    ).rejects.toBe(reason);
  });

  it.each([
    ['0', 0, RangeError],
    ['NaN', NaN, TypeError],
    ['a string', '5' as unknown as number, TypeError],
  ] as Array<[string, number, ErrorConstructor]>)(
    'a stallTimeout of %s throws before fetching, not null',
    async (_name, stallTimeout, type) => {
      const fetchFn = makeFetchFn({});
      const error = await fetchWamDescriptor('https://plugins.example.com/effect/index.js', {
        fetchFn,
        stallTimeout,
      }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(type);
      expect(fetchFn).not.toHaveBeenCalled();
    }
  );

  it("a signal in the options' place rejects with a TypeError, not null", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      for (const signal of [
        new AbortController().signal,
        { aborted: false, addEventListener() {} },
      ]) {
        const error = await fetchWamDescriptor(
          'https://plugins.example.com/effect/index.js',
          signal as never
        ).catch((e: unknown) => e);
        expect(error).toBeInstanceOf(TypeError);
        expect((error as Error).message).toContain(
          'fetchWamDescriptor(pluginUrl, { signal }), not fetchWamDescriptor(pluginUrl, signal)'
        );
      }
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('null options are options not given', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ hasAudioInput: true })))
    );
    try {
      const result = await fetchWamDescriptor(
        'https://plugins.example.com/effect/index.js',
        null as never
      );
      expect(result).toEqual({ hasAudioInput: true });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a fetchFn of the app receives the signal', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn(async (_url: string, _init?: { signal?: AbortSignal }) => makeResponse({}));
    await fetchWamDescriptor('https://plugins.example.com/effect/index.js', {
      fetchFn,
      signal: controller.signal,
    });
    expect(fetchFn.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('uses global fetch when no fetchFn is provided', async () => {
    const stub = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ hasAudioOutput: true, hasAudioInput: false }))
    );
    vi.stubGlobal('fetch', stub);

    const result = await fetchWamDescriptor('https://plugins.example.com/effect/index.js');

    expect(stub.mock.calls[0][0]).toBe('https://plugins.example.com/effect/descriptor.json');
    expect(result).toEqual({
      hasAudioOutput: true,
      hasAudioInput: false,
    });
  });
});
