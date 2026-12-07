import { describe, it, expect, vi, afterEach } from 'vitest';
import { fetchWamLibrary } from '../src/library';

const MANIFEST_URL = 'https://plugins.example.com/collection/library.json';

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
 * Faithful copy of the first four entries of the WAM community registry
 * (burns-audio plugin pack). Source (fetched 2026-06-10):
 * https://www.webaudiomodules.com/community/plugins.json
 *
 * Note the shape: top-level array, plugin URL in "path" (relative), relative
 * "thumbnail", plus extra fields ("identifier", "website", "category",
 * "thumbnailDimensions") that the parser must tolerate.
 */
const COMMUNITY_PLUGINS_JSON = [
  {
    identifier: 'com.sequencerParty.audioInput',
    name: 'Audio Input',
    vendor: 'Sequencer Party',
    website: 'https://sequencer.party',
    description: 'Provides audio from external sound card input or microphone.',
    keywords: ['utility', 'input'],
    category: ['Effect', 'Utility'],
    thumbnail: 'burns-audio/audio_input/screenshot.png',
    thumbnailDimensions: { width: 642, height: 482 },
    path: 'burns-audio/audio_input/index.js',
  },
  {
    identifier: 'com.sequencerParty.simpleDistortion',
    name: 'Simple Distortion',
    vendor: 'Sequencer Party',
    website: 'https://sequencer.party',
    description: 'Simple waveshaper-based distortion with variable curve and gain',
    keywords: ['effect', 'distortion'],
    category: ['Effect', 'Distortion'],
    thumbnail: 'burns-audio/distortion/screenshot.png',
    thumbnailDimensions: { width: 316, height: 260 },
    path: 'burns-audio/distortion/index.js',
  },
  {
    identifier: 'com.sequencerParty.envmod',
    name: 'Envelope Follower',
    vendor: 'Sequencer Party',
    website: 'https://sequencer.party',
    description: 'Modulate a destination parameter with an audio signal.',
    keywords: ['modulator', 'envelope', 'follower'],
    category: ['Modulation', 'Modulator'],
    thumbnail: 'burns-audio/envmod/screenshot.png',
    thumbnailDimensions: { width: 580, height: 202 },
    path: 'burns-audio/envmod/index.js',
  },
  {
    identifier: 'com.sequencerParty.functionSeq',
    name: 'Function Sequencer',
    vendor: 'Sequencer Party',
    website: 'https://sequencer.party',
    description: 'Collaborative live-coding javascript sequencer.',
    keywords: ['sequencer', 'javascript', 'midi'],
    category: ['MIDI', 'Sequencer'],
    thumbnail: 'burns-audio/functionseq/screenshot.png',
    thumbnailDimensions: { width: 1870, height: 586 },
    path: 'burns-audio/functionseq/index.js',
  },
];

const COMMUNITY_MANIFEST_URL = 'https://www.webaudiomodules.com/community/plugins.json';

/**
 * Faithful copy of wam-studio's Pedalboard2 library manifest, which lists
 * plugins from both webaudiomodules/wam-examples (wimmics, mainline.i3s
 * builds) and the burns-audio pack. Source:
 * https://github.com/Brotherta/wam-studio/blob/master/bank/pedalboard2/static/wamstudio_library.t.json
 *
 * Note the shape: top-level object with a "plugins" array of bare URL
 * strings, plus extra fields ("$schema", "id", "version", "permissive",
 * "presets", "includes") that the parser must tolerate. The "{{BANKURL}}"
 * placeholders are part of the upstream template and live only in fields
 * the parser ignores.
 */
const WAMSTUDIO_LIBRARY_JSON = {
  $schema: '../../bank/pedalboard2/static/library_schema.json',
  name: 'Wamstudio Official Pedalboard2 Library',
  id: 'wamstudio.base',
  version: [0, 0],
  permissive: true,
  plugins: [
    'https://mainline.i3s.unice.fr/PedalEditor/Back-End/functional-pedals/published/clarinetMIDI/indexGUIStandard.js',
    'https://mainline.i3s.unice.fr/PedalEditor/Back-End/functional-pedals/published/JUNO6v2/indexGUIStandard.js',
    'https://wam-4tt.pages.dev/Pro54/index.js',
    'https://mainline.i3s.unice.fr/WAMViktorNV1/viktorNV1/index.js',
    'https://wam-4tt.pages.dev/TX81Z/index.js',
    'https://mainline.i3s.unice.fr/WAMChorusMB/index.js',
    'https://mainline.i3s.unice.fr/WAMAutoWahMB/index.js',
    'https://mainline.i3s.unice.fr/WAMfreeverbMB/index.js',
    'https://mainline.i3s.unice.fr/WAMCollisionDriveMB/index.js',
    'https://mainline.i3s.unice.fr/PedalEditor/Back-End/functional-pedals/published/fluteForIS2/index.js',
    'https://mainline.i3s.unice.fr/wam2/packages/faustPingPongDelay/plugin/index.js',
    'https://mainline.i3s.unice.fr/wam2/packages/obxd/index.js',
    'https://mainline.i3s.unice.fr/wam2/packages/pingpongdelay/dist/index.js',
    'https://mainline.i3s.unice.fr/wam2/packages/quadrafuzz/dist/index.js',
    'https://mainline.i3s.unice.fr/WamSampler/src/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/distortion/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/drumsampler/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/envmod/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/jx3p_editor/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/modal/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/soundfont/index.js',
    'https://www.webaudiomodules.com/community/plugins/burns-audio/synth101/index.js',
    'https://www.webaudiomodules.com/community/plugins/wimmics/csoundPitchShifter/dist/index.js',
    'https://mainline.i3s.unice.fr/PedalEditor/Back-End/functional-pedals/published/untitled6/index.js',
  ],
  presets: {
    'Piano Echo': {
      description: 'A MIDI Piano with an echo effect',
      category: 'instrument',
      state: {
        plugins: [
          {
            wam_id: 'com.sequencerParty.soundfont',
            state: { instrument: 'acoustic_grand_piano' },
          },
          {
            wam_id: 'Shihong Ren.Faust PingPongDelay',
            state: {
              '/PingPongDelayFaust/bypass': 0,
              '/PingPongDelayFaust/mix': 0.5,
              '/PingPongDelayFaust/time': 0.10000000149011612,
              '/PingPongDelayFaust/feedback': 0.30000001192092896,
            },
          },
        ],
      },
    },
    'Wam API Library': {
      description: 'A library fetching its WAM from the WAM API',
      category: 'library',
      state: { library: '{{BANKURL}}/wam_api_library.json', plugins: [] },
    },
    'Legacy Library': {
      description: 'A library of the plugins hosted in the wam bank',
      category: 'library',
      state: { library: '{{BANKURL}}/plugins/library.json', plugins: [] },
    },
  },
  includes: [
    { id: 'wamstudio.pedalboard2.legacy', version: [0, 0], url: '{{BANKURL}}/local_library.json' },
  ],
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('fetchWamLibrary — manifest shapes', () => {
  it('parses a top-level array of entry objects', async () => {
    const fetchFn = makeFetchFn([
      { name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' },
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(fetchFn).toHaveBeenCalledWith(MANIFEST_URL);
    expect(warnings).toEqual([]);
    expect(entries).toEqual([
      { name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' },
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);
  });

  it('parses an object with a "plugins" array (pedalboard2 library shape)', async () => {
    const fetchFn = makeFetchFn({
      name: 'My Library',
      plugins: [{ name: 'Chorus', url: 'https://plugins.example.com/chorus/index.js' }],
    });

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(warnings).toEqual([]);
    expect(entries).toEqual([
      { name: 'Chorus', url: 'https://plugins.example.com/chorus/index.js' },
    ]);
  });

  it('accepts bare URL strings as entries, deriving a name from the URL', async () => {
    const fetchFn = makeFetchFn({
      plugins: [
        'https://plugins.example.com/synth101/index.js',
        'https://plugins.example.com/quadrafuzz/dist/index.js',
      ],
    });

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(warnings).toEqual([]);
    expect(entries).toEqual([
      { name: 'synth101', url: 'https://plugins.example.com/synth101/index.js' },
      { name: 'quadrafuzz', url: 'https://plugins.example.com/quadrafuzz/dist/index.js' },
    ]);
  });

  it('accepts "path" as the plugin URL field (community registry shape)', async () => {
    const fetchFn = makeFetchFn([{ name: 'Distortion', path: 'burns-audio/distortion/index.js' }]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries).toEqual([
      {
        name: 'Distortion',
        url: 'https://plugins.example.com/collection/burns-audio/distortion/index.js',
      },
    ]);
  });
});

describe('fetchWamLibrary — URL resolution', () => {
  it('resolves relative plugin URLs against the manifest URL', async () => {
    const fetchFn = makeFetchFn([
      { name: 'Reverb', url: 'reverb/index.js' },
      { name: 'Phaser', url: '../shared/phaser/index.js' },
      { name: 'Flanger', url: '/root/flanger/index.js' },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries.map((e) => e.url)).toEqual([
      'https://plugins.example.com/collection/reverb/index.js',
      'https://plugins.example.com/shared/phaser/index.js',
      'https://plugins.example.com/root/flanger/index.js',
    ]);
  });

  it('leaves absolute plugin URLs untouched', async () => {
    const fetchFn = makeFetchFn([{ name: 'Reverb', url: 'https://other.example.org/reverb.js' }]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].url).toBe('https://other.example.org/reverb.js');
  });

  it('resolves relative URLs against options.baseUrl when provided', async () => {
    const fetchFn = makeFetchFn([{ name: 'Distortion', path: 'burns-audio/distortion/index.js' }]);

    const { entries } = await fetchWamLibrary(COMMUNITY_MANIFEST_URL, {
      fetchFn,
      baseUrl: 'https://www.webaudiomodules.com/community/plugins/',
    });

    expect(entries[0].url).toBe(
      'https://www.webaudiomodules.com/community/plugins/burns-audio/distortion/index.js'
    );
  });

  it('resolves a relative thumbnail against the same base as the plugin URL', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Distortion',
        path: 'burns-audio/distortion/index.js',
        thumbnail: 'burns-audio/distortion/screenshot.png',
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].thumbnail).toBe(
      'https://plugins.example.com/collection/burns-audio/distortion/screenshot.png'
    );
  });
});

describe('fetchWamLibrary — optional fields', () => {
  it('passes through description, vendor, thumbnail, and keywords', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        description: 'A lush hall reverb',
        vendor: 'Example Audio',
        thumbnail: 'https://plugins.example.com/reverb/thumb.png',
        keywords: ['effect', 'reverb'],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0]).toEqual({
      name: 'Reverb',
      url: 'https://plugins.example.com/reverb/index.js',
      description: 'A lush hall reverb',
      vendor: 'Example Audio',
      thumbnail: 'https://plugins.example.com/reverb/thumb.png',
      keywords: ['effect', 'reverb'],
    });
  });

  it('drops malformed optional fields without skipping the entry', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        description: 42,
        vendor: { name: 'nested' },
        thumbnail: false,
        keywords: 'effect',
        category: 42,
      },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(warnings).toEqual([]);
    expect(entries).toEqual([
      { name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' },
    ]);
  });

  it('filters non-string items out of keywords', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        keywords: ['effect', 5, 'reverb', null],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].keywords).toEqual(['effect', 'reverb']);
  });

  it('passes through category as a string array', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: ['Effect', 'Reverb'],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toEqual(['Effect', 'Reverb']);
  });

  it('wraps a bare-string category in an array', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: 'Effect',
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toEqual(['Effect']);
  });

  it('filters non-string items out of category', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: ['Effect', 7, null, 'Reverb'],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toEqual(['Effect', 'Reverb']);
  });

  it('omits category when no array items are strings', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: [7, null],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toBeUndefined();
  });

  it('trims category strings in both bare-string and array forms', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: '  Effect  ',
      },
      {
        name: 'Delay',
        url: 'https://plugins.example.com/delay/index.js',
        category: ['  Effect ', 'Delay'],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toEqual(['Effect']);
    expect(entries[1].category).toEqual(['Effect', 'Delay']);
  });

  it('drops empty and whitespace-only strings from category arrays', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: ['', '  ', 'Effect'],
      },
      {
        name: 'Delay',
        url: 'https://plugins.example.com/delay/index.js',
        category: ['', '  '],
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toEqual(['Effect']);
    expect(entries[1].category).toBeUndefined();
  });

  it('omits a bare empty-string category', async () => {
    const fetchFn = makeFetchFn([
      {
        name: 'Reverb',
        url: 'https://plugins.example.com/reverb/index.js',
        category: '  ',
      },
    ]);

    const { entries } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries[0].category).toBeUndefined();
  });
});

describe('fetchWamLibrary — invalid entries', () => {
  it('skips entries missing a name with a per-entry warning, keeping valid ones', async () => {
    const fetchFn = makeFetchFn([
      { url: 'https://plugins.example.com/anonymous/index.js' },
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries).toEqual([{ name: 'Delay', url: 'https://plugins.example.com/delay/index.js' }]);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('[waveform-playlist] ');
    expect(warnings[0]).toContain('entry 0');
    expect(warnings[0]).toContain('name');
  });

  it('skips entries missing a plugin URL with a per-entry warning', async () => {
    const fetchFn = makeFetchFn([
      { name: 'No URL Here' },
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries).toHaveLength(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('entry 0');
    expect(warnings[0]).toContain('"No URL Here"');
  });

  it('skips entries that are neither strings nor objects', async () => {
    const fetchFn = makeFetchFn([
      42,
      null,
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries).toHaveLength(1);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('entry 0');
    expect(warnings[1]).toContain('entry 1');
  });

  it('skips entries whose plugin URL cannot be resolved', async () => {
    const fetchFn = makeFetchFn([
      { name: 'Broken', url: 'https://' },
      { name: 'Delay', url: 'https://plugins.example.com/delay/index.js' },
    ]);

    const { entries, warnings } = await fetchWamLibrary(MANIFEST_URL, { fetchFn });

    expect(entries).toHaveLength(1);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('entry 0');
  });
});

describe('fetchWamLibrary — manifest errors', () => {
  it('rejects with a clear error when the manifest is unreachable', async () => {
    const fetchFn = vi.fn(async () => {
      throw new TypeError('Failed to fetch');
    });

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(
      new RegExp('\\[waveform-playlist\\][\\s\\S]*could not fetch[\\s\\S]*plugins\\.example\\.com')
    );
  });

  it('rejects with the HTTP status when the manifest request fails, in the words of the default fetch', async () => {
    const fetchFn = makeFetchFn(null, { ok: false, status: 404, statusText: 'Not Found' });

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(
      '[waveform-playlist] fetchWamLibrary: Failed to fetch ' + MANIFEST_URL + ': 404 Not Found'
    );
  });

  it('an empty status text (HTTP/2) leaves the status alone, with no trailing space', async () => {
    const fetchFn = makeFetchFn(null, { ok: false, status: 404, statusText: '' });

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(new RegExp(': 404$'));
  });

  it('rejects with a clear error when the manifest is not valid JSON', async () => {
    const fetchFn = vi.fn(async () => ({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: async () => {
        throw new SyntaxError('Unexpected token < in JSON at position 0');
      },
    }));

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(/not valid JSON/);
  });

  it('rejects when the manifest has an unrecognized shape', async () => {
    const fetchFn = makeFetchFn({ unexpected: true });

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(
      /top-level array|"plugins" array/
    );
  });

  it('rejects when no entries are valid, mentioning how many were skipped', async () => {
    const fetchFn = makeFetchFn([{ name: 'No URL' }, 42]);

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(
      /no valid plugin entries[\s\S]*2/
    );
  });

  it('rejects an empty manifest array as having no valid entries', async () => {
    const fetchFn = makeFetchFn([]);

    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toThrow(
      /no valid plugin entries/
    );
  });
});

describe('fetchWamLibrary — messages name the manifest without its secrets', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const SECRET_URL = 'https://alice:pw@plugins.example.com/library.json?token=SECRET#frag';
  const LABEL = 'https://plugins.example.com/library.json';

  const fetchWith = (response: ReturnType<typeof makeResponse>) => vi.fn(async () => response);

  it.each([
    [
      'a fetchFn that throws',
      () => ({ fetchFn: vi.fn(async () => Promise.reject(new Error('down'))) }),
    ],
    [
      'a fetchFn whose response is not ok',
      () => ({ fetchFn: makeFetchFn(null, { ok: false, status: 500 }) }),
    ],
    [
      'a body that is not JSON',
      () => ({
        fetchFn: fetchWith({
          ...makeResponse(null),
          json: () => Promise.reject(new SyntaxError('Unexpected token')),
        }),
      }),
    ],
    ['an unrecognized shape', () => ({ fetchFn: makeFetchFn({ nope: 1 }) })],
    ['no valid entries', () => ({ fetchFn: makeFetchFn([{ url: 'x.js' }]) })],
  ])('%s', async (_name, options) => {
    const error = (await fetchWamLibrary(SECRET_URL, options()).catch((e: Error) => e)) as Error;
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain(LABEL);
    expect(error.message).not.toMatch(/alice|pw@|SECRET|frag/);
  });

  it.each([
    [
      'a response that is not ok',
      async () => new Response('', { status: 404, statusText: 'Not Found' }),
      ': 404 Not Found',
    ],
    ['a network failure', async () => Promise.reject(new TypeError('Failed to fetch')), ''],
  ])('the default fetch, for %s, names it once', async (_name, answer, status) => {
    vi.stubGlobal('fetch', vi.fn(answer));
    await expect(fetchWamLibrary(SECRET_URL)).rejects.toThrow(
      new RegExp(
        '^' +
          escapeRegExp('[waveform-playlist] fetchWamLibrary: Failed to fetch ' + LABEL + status) +
          '$'
      )
    );
  });
});

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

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

describe('fetchWamLibrary — default fetch', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('uses global fetch when no fetchFn is provided', async () => {
    const stub = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(
          JSON.stringify([{ name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' }])
        )
    );
    vi.stubGlobal('fetch', stub);

    const { entries } = await fetchWamLibrary(MANIFEST_URL);

    expect(stub.mock.calls[0][0]).toBe(MANIFEST_URL);
    expect(entries).toHaveLength(1);
  });

  it('a manifest that receives no data fails with the TimeoutError, unwrapped, after 30 s (#1074)', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    let error: unknown;
    fetchWamLibrary(MANIFEST_URL).catch((e: unknown) => (error = e));
    await vi.advanceTimersByTimeAsync(29_999);
    expect(error).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    expect(error).toMatchObject({
      name: 'TimeoutError',
      message: 'No data arrived from ' + MANIFEST_URL + ' for 30 s',
    });
  });

  it('takes stallTimeout; Infinity waits for ever', async () => {
    vi.useFakeTimers();
    stubHangingFetch();
    const errors: unknown[] = [];
    fetchWamLibrary(MANIFEST_URL, { stallTimeout: 300 }).catch((e: unknown) => errors.push(e));
    fetchWamLibrary(MANIFEST_URL, { stallTimeout: Infinity }).catch((e: unknown) => errors.push(e));
    await vi.advanceTimersByTimeAsync(300);
    expect(errors).toEqual([expect.objectContaining({ name: 'TimeoutError' })]);
    await vi.advanceTimersByTimeAsync(24 * 60 * 60 * 1000);
    expect(errors).toHaveLength(1);
  });

  it('an abort of its signal cancels the fetch and rejects with the reason, unwrapped', async () => {
    const seen = stubHangingFetch();
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const pending = fetchWamLibrary(MANIFEST_URL, { signal: controller.signal });
    controller.abort(reason);
    await expect(pending).rejects.toBe(reason);
    expect(seen[0].aborted).toBe(true);
  });

  it('a response that is not ok still names the manifest and the status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('', { status: 404, statusText: 'Not Found' }))
    );
    await expect(fetchWamLibrary(MANIFEST_URL)).rejects.toThrow(
      /fetchWamLibrary[\s\S]*plugins\.example\.com[\s\S]*404/
    );
  });

  it('a body that is not JSON is reported as such', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('<html>'))
    );
    await expect(fetchWamLibrary(MANIFEST_URL)).rejects.toThrow(/not valid JSON/);
  });
});

describe('fetchWamLibrary — a fetchFn of the app', () => {
  it('receives the signal; an abort rejects with its reason, also when the fetchFn ignores it', async () => {
    const controller = new AbortController();
    const fetchFn = vi.fn(async (_url: string, _init?: { signal?: AbortSignal }) => {
      controller.abort();
      return makeResponse([{ name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' }]);
    });
    await expect(
      fetchWamLibrary(MANIFEST_URL, { fetchFn, signal: controller.signal })
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(fetchFn.mock.calls[0][1]?.signal).toBe(controller.signal);
  });

  it('an abort with a reason of its own rejects with that reason, not a fetch failure', async () => {
    const controller = new AbortController();
    const reason = new Error('the user left the page');
    const fetchFn = vi.fn(async (_url: string, init?: { signal?: AbortSignal }) => {
      controller.abort(reason);
      throw init?.signal?.reason;
    });
    await expect(
      fetchWamLibrary(MANIFEST_URL, { fetchFn, signal: controller.signal })
    ).rejects.toBe(reason);
  });

  it('an abort while its response reads the body rejects with the reason, not "not valid JSON"', async () => {
    const controller = new AbortController();
    const reason = new DOMException('stop', 'AbortError');
    const fetchFn = vi.fn(async () => ({
      ...makeResponse(null),
      json: () => {
        controller.abort(reason);
        return Promise.reject(new DOMException('This operation was aborted', 'AbortError'));
      },
    }));
    await expect(
      fetchWamLibrary(MANIFEST_URL, { fetchFn, signal: controller.signal })
    ).rejects.toBe(reason);
  });

  it("a TimeoutError from its response's json() is passed on unwrapped", async () => {
    const stall = Object.assign(new Error('slow body'), { name: 'TimeoutError' });
    const fetchFn = vi.fn(async () => ({
      ...makeResponse(null),
      json: () => Promise.reject(stall),
    }));
    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toBe(stall);
  });

  it.each([
    ['an AbortSignal', () => new AbortController().signal],
    ['an object shaped like a signal', () => ({ aborted: false, addEventListener() {} })],
  ])("a signal in the options' place (%s) rejects with a TypeError", async (_name, signal) => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    try {
      const error = await fetchWamLibrary(MANIFEST_URL, signal() as never).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(TypeError);
      expect((error as Error).message).toContain(
        'fetchWamLibrary(url, { signal }), not fetchWamLibrary(url, signal)'
      );
      expect(fetchMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('null options are options not given', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response(
            JSON.stringify([{ name: 'Reverb', url: 'https://plugins.example.com/reverb/index.js' }])
          )
      )
    );
    try {
      const { entries } = await fetchWamLibrary(MANIFEST_URL, null as never);
      expect(entries).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is not called for a signal that is already aborted', async () => {
    const controller = new AbortController();
    const reason = new Error('gone');
    controller.abort(reason);
    const fetchFn = makeFetchFn([]);
    await expect(
      fetchWamLibrary(MANIFEST_URL, { fetchFn, signal: controller.signal })
    ).rejects.toBe(reason);
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it.each([
    ['0', 0, RangeError],
    ['NaN', NaN, TypeError],
    ['a string', '5' as unknown as number, TypeError],
  ] as Array<[string, number, ErrorConstructor]>)(
    'a stallTimeout of %s throws, also with a fetchFn of the app, before fetching',
    async (_name, stallTimeout, type) => {
      const fetchFn = makeFetchFn([]);
      const error = await fetchWamLibrary(MANIFEST_URL, { fetchFn, stallTimeout }).catch(
        (e: unknown) => e
      );
      expect(error).toBeInstanceOf(type);
      expect((error as Error).message).toMatch(/stallTimeout/);
      expect(fetchFn).not.toHaveBeenCalled();
    }
  );

  it('a TimeoutError it rejects with is passed on unwrapped', async () => {
    const stall = Object.assign(new Error('slow'), { name: 'TimeoutError' });
    const fetchFn = vi.fn(async () => {
      throw stall;
    });
    await expect(fetchWamLibrary(MANIFEST_URL, { fetchFn })).rejects.toBe(stall);
  });

  it('is not timed by stallTimeout', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn(() => new Promise<never>(() => {}));
      let settled = false;
      fetchWamLibrary(MANIFEST_URL, { fetchFn, stallTimeout: 10 }).finally(() => (settled = true));
      await vi.advanceTimersByTimeAsync(60_000);
      expect(settled).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('fetchWamLibrary — real-world manifests', () => {
  it('parses the webaudiomodules.com community registry (burns-audio pack)', async () => {
    const fetchFn = makeFetchFn(COMMUNITY_PLUGINS_JSON);

    const { entries, warnings } = await fetchWamLibrary(COMMUNITY_MANIFEST_URL, {
      fetchFn,
      baseUrl: 'https://www.webaudiomodules.com/community/plugins/',
    });

    expect(warnings).toEqual([]);
    expect(entries).toHaveLength(4);
    expect(entries[1]).toEqual({
      name: 'Simple Distortion',
      url: 'https://www.webaudiomodules.com/community/plugins/burns-audio/distortion/index.js',
      description: 'Simple waveshaper-based distortion with variable curve and gain',
      vendor: 'Sequencer Party',
      thumbnail:
        'https://www.webaudiomodules.com/community/plugins/burns-audio/distortion/screenshot.png',
      keywords: ['effect', 'distortion'],
      category: ['Effect', 'Distortion'],
    });
  });

  it('parses the wam-studio pedalboard2 library (wam-examples + burns-audio plugins)', async () => {
    const fetchFn = makeFetchFn(WAMSTUDIO_LIBRARY_JSON);

    const { entries, warnings } = await fetchWamLibrary(
      'https://wam-bank.example.com/wamstudio_library.json',
      { fetchFn }
    );

    expect(warnings).toEqual([]);
    expect(entries).toHaveLength(24);
    // Bare URL strings get names derived from the URL path.
    expect(entries[21]).toEqual({
      name: 'synth101',
      url: 'https://www.webaudiomodules.com/community/plugins/burns-audio/synth101/index.js',
    });
    // Generic segments like dist/src/plugin are skipped when deriving names.
    expect(entries[13].name).toBe('quadrafuzz');
    expect(entries[14].name).toBe('WamSampler');
    expect(entries[10].name).toBe('faustPingPongDelay');
    // index-prefixed filenames (indexGUIStandard.js) are generic too — the
    // name must come from the plugin's directory, and must not collide
    // across different plugins sharing the same entry filename.
    expect(entries[0].name).toBe('clarinetMIDI');
    expect(entries[1].name).toBe('JUNO6v2');
  });
});
