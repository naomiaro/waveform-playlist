import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { exportAudioImpl, type ExportAudioHost } from '../interactions/export-audio';
import type { SerializedEffectEntry } from '../effects/types';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import type { MidiRenderWindow, PlayoutAdapter } from '@waveform-playlist/engine';
import { DEFAULT_FADE_TYPE, exportRenderFrames, registerEffect } from '@waveform-playlist/core';
import { _resetEffectRegistryForTests } from '../effects/effect-registry';

const { ensureWamHost, createWamInstance, createWamInstanceFromFactory } = vi.hoisted(() => ({
  ensureWamHost: vi.fn(),
  createWamInstance: vi.fn(),
  createWamInstanceFromFactory: vi.fn(),
}));

const { compileFaustToWam } = vi.hoisted(() => ({
  compileFaustToWam: vi.fn(),
}));

vi.mock('@dawcore/wam', () => ({
  ensureWamHost,
  createWamInstance,
  createWamInstanceFromFactory,
}));

vi.mock('@dawcore/faust', () => ({ compileFaustToWam }));

// The pan stage has its own unit tests in core and is verified against real
// audio in a browser; here it is one opaque node per track.
const panStages: Array<{
  node: ReturnType<typeof mockNode>;
  pan: number;
  panLaw: string;
  dispose: ReturnType<typeof vi.fn>;
}> = [];

vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn((_ctx: unknown, pan: number, panLaw: string) => {
    const node = mockNode();
    const dispose = vi.fn();
    panStages.push({ node, pan, panLaw, dispose });
    return { input: node, output: node, setPan: vi.fn(), setPanLaw: vi.fn(), dispose };
  }),
}));

function mockParam(value = 0) {
  return {
    value,
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
  };
}

function mockNode(extra: Record<string, unknown> = {}) {
  return { connect: vi.fn(), disconnect: vi.fn(), ...extra };
}

class FakeAudioBuffer {
  readonly length: number;
  readonly sampleRate: number;
  readonly numberOfChannels: number;
  private readonly channels: Float32Array[];
  constructor(options: { length: number; sampleRate: number; numberOfChannels: number }) {
    this.length = options.length;
    this.sampleRate = options.sampleRate;
    this.numberOfChannels = options.numberOfChannels;
    this.channels = Array.from(
      { length: options.numberOfChannels },
      () => new Float32Array(options.length)
    );
  }
  getChannelData(channel: number) {
    return this.channels[channel];
  }
  copyToChannel(source: Float32Array, channel: number) {
    this.channels[channel].set(source);
  }
}

/** The frame the output of the next render sounds until (an effect's tail). */
let soundsUntil = 0;

const offlineInstances: MockOfflineContext[] = [];

class MockOfflineContext {
  options: { numberOfChannels: number; length: number; sampleRate: number };
  sampleRate: number;
  destination = mockNode();
  renderedBuffer: AudioBuffer;
  sources: Array<ReturnType<typeof mockNode> & { start: ReturnType<typeof vi.fn> }> = [];
  gains: Array<ReturnType<typeof mockNode> & { gain: ReturnType<typeof mockParam> }> = [];
  startRendering = vi.fn(async () => this.renderedBuffer);

  constructor(options: { numberOfChannels: number; length: number; sampleRate: number }) {
    this.options = options;
    this.sampleRate = options.sampleRate;
    const rendered = new FakeAudioBuffer(options);
    for (let i = 0; i < Math.min(soundsUntil, options.length); i++) {
      rendered.getChannelData(0)[i] = i % 2 ? 0.5 : -0.5;
    }
    this.renderedBuffer = rendered as unknown as AudioBuffer;
    offlineInstances.push(this);
  }

  createGain() {
    const node = mockNode({ gain: mockParam(1) });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.gains.push(node as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return node as any;
  }
  createDynamicsCompressor() {
    return mockNode({
      threshold: mockParam(-24),
      knee: mockParam(30),
      ratio: mockParam(12),
      attack: mockParam(0.003),
      release: mockParam(0.25),
    });
  }
  createDelay() {
    return mockNode({ delayTime: mockParam(0) });
  }
  createBiquadFilter() {
    return mockNode({ type: 'lowpass', frequency: mockParam(350), Q: mockParam(1) });
  }
  createBufferSource() {
    const node = mockNode({ buffer: null, start: vi.fn() });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    this.sources.push(node as any);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return node as any;
  }
}

function makeBuffer(): AudioBuffer {
  return { duration: 4, sampleRate: 48000 } as unknown as AudioBuffer;
}

function makeClip(overrides: Record<string, unknown> = {}) {
  return {
    id: 'clip-1',
    start: 1,
    duration: 2,
    offset: 0.5, // into the file
    sourceDuration: 4,
    gain: 0.5,
    audioBuffer: makeBuffer(),
    ...overrides,
  };
}

function makeHost(overrides: Partial<ExportAudioHost> = {}): ExportAudioHost {
  return {
    effectiveSampleRate: 48000,
    duration: 4,
    tracks: [
      {
        id: 'track-1',
        name: 'track-1',
        kind: 'audio',
        volume: 0.8,
        pan: 0,
        muted: false,
        soloed: false,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        clips: [makeClip() as any],
      },
    ],
    getMasterEffectsState: vi.fn(async () => [] as SerializedEffectEntry[]),
    getTrackEffectsState: vi.fn(async () => [] as SerializedEffectEntry[]),
    ...overrides,
  };
}

beforeEach(() => {
  _resetEffectRegistryForTests();
  offlineInstances.length = 0;
  soundsUntil = 0;
  panStages.length = 0;
  ensureWamHost.mockReset().mockResolvedValue({ hostGroupId: 'off-group', hostGroupKey: 'k' });
  createWamInstance.mockReset();
  createWamInstanceFromFactory.mockReset();
  compileFaustToWam.mockReset();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  vi.stubGlobal('OfflineAudioContext', MockOfflineContext as any);
  vi.stubGlobal('AudioBuffer', FakeAudioBuffer);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('exportAudioImpl', () => {
  it("names a refused sampleRate or duration with core's shownValue (#1156)", async () => {
    await expect(exportAudioImpl(makeHost(), { sampleRate: '48000' as never })).rejects.toThrow(
      'invalid sampleRate the string "48000"'
    );
    await expect(exportAudioImpl(makeHost(), { duration: '5' as never })).rejects.toThrow(
      'duration must be a finite number of seconds above 0, got the string "5"'
    );
    await expect(exportAudioImpl(makeHost(), { startTime: 1000 })).rejects.toThrow(
      'nothing to render (duration 0)'
    );
  });

  it('renders through an OfflineAudioContext sized from options and host', async () => {
    const host = makeHost();
    const buffer = await exportAudioImpl(host, { sampleRate: 44100, channels: 1, duration: 2 });

    expect(offlineInstances).toHaveLength(1);
    expect(offlineInstances[0].options).toEqual({
      numberOfChannels: 1,
      length: 2 * 44100,
      sampleRate: 44100,
    });
    expect(buffer).toBe(offlineInstances[0].renderedBuffer);
  });

  it('takes channels as 1 or 2, null as not given, and refuses the rest (#942)', async () => {
    await exportAudioImpl(makeHost(), { channels: null as never });
    expect(offlineInstances[0].options.numberOfChannels).toBe(2);
    offlineInstances.length = 0;
    for (const [channels, shown] of [
      [0, '0'],
      [3, '3'],
      ['1', 'the string "1"'],
    ]) {
      await expect(exportAudioImpl(makeHost(), { channels: channels as never })).rejects.toThrow(
        new TypeError('[waveform-playlist] export: channels must be 1 or 2, got ' + shown)
      );
    }
    expect(offlineInstances).toHaveLength(0);
  });

  it('checks channels first: before the rate and an empty session, as in React (#942)', async () => {
    const empty = makeHost({ tracks: [], duration: 0 });
    await expect(exportAudioImpl(empty, { channels: 3 as never, sampleRate: 0 })).rejects.toThrow(
      /channels must be 1 or 2, got 3/
    );
  });

  it('defaults to host duration, stereo, and the host sample rate', async () => {
    await exportAudioImpl(makeHost());
    expect(offlineInstances[0].options).toEqual({
      numberOfChannels: 2,
      length: 4 * 48000,
      sampleRate: 48000,
    });
  });

  it('schedules clip sources with when/offset/duration and clip gain', async () => {
    await exportAudioImpl(makeHost());

    const ctx = offlineInstances[0];
    expect(ctx.sources).toHaveLength(1);
    // start at 1s, 0.5s into the file, for 2s
    expect(ctx.sources[0].start).toHaveBeenCalledWith(1, 0.5, 2);
    // clip gain 0.5 applied somewhere in the source chain
    expect(ctx.gains.some((g) => g.gain.value === 0.5)).toBe(true);
    // track volume 0.8 applied
    expect(ctx.gains.some((g) => g.gain.value === 0.8)).toBe(true);
  });

  it('a clip whose buffer is at another rate than the export starts where the clip says (#1059)', async () => {
    // A 48 kHz buffer in an export at 44.1 kHz, four seconds in.
    const host = makeHost({
      effectiveSampleRate: 44100,
      tracks: [
        {
          id: 'track-1',
          name: 'track-1',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: false,
          soloed: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          clips: [makeClip({ start: 4, offset: 0.5, duration: 1 }) as any],
        },
      ],
      duration: 6,
    });

    await exportAudioImpl(host);

    expect(offlineInstances[0].sources[0].start).toHaveBeenCalledWith(4, 0.5, 1);
  });

  it('clips the render window: startTime mid-clip shifts offset, pre-window clips are skipped', async () => {
    const host = makeHost({
      tracks: [
        {
          id: 'track-1',
          name: 'track-1',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: false,
          soloed: false,
          clips: [
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            makeClip() as any, // 1s..3s
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            makeClip({ id: 'clip-2', start: 0, duration: 1 }) as any, // 0..1s
          ],
        },
      ],
    });

    await exportAudioImpl(host, { startTime: 2, duration: 2 });

    const ctx = offlineInstances[0];
    // clip-2 ends exactly at the window start — skipped entirely
    expect(ctx.sources).toHaveLength(1);
    // clip-1: window starts 1s into it → when 0, offset 0.5+1, remaining 1s
    expect(ctx.sources[0].start).toHaveBeenCalledWith(0, 1.5, 1);
  });

  it('skips muted tracks and honors solo', async () => {
    const host = makeHost({
      tracks: [
        {
          id: 'a',
          name: 'a',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: true,
          soloed: false,
          clips: [makeClip()],
        },
        {
          id: 'b',
          name: 'b',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: false,
          soloed: true,
          clips: [makeClip()],
        },
        {
          id: 'c',
          name: 'c',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: false,
          soloed: false,
          clips: [makeClip()],
        },
      ],
    });

    await exportAudioImpl(host);

    // Only the soloed track renders (a is muted; c is non-soloed while b solos).
    expect(offlineInstances[0].sources).toHaveLength(1);
  });

  it('rebuilds native chains offline, reproducing both bypass modes', async () => {
    const master: SerializedEffectEntry[] = [
      { kind: 'native', type: 'native-delay', params: { wet: 0.4 }, bypassed: true }, // wet-bypass
      { kind: 'native', type: 'native-compressor', params: {}, bypassed: true }, // disconnect-bypass
      { kind: 'native', type: 'native-filter', params: { frequency: 800 }, bypassed: false },
    ];
    const host = makeHost({ getMasterEffectsState: vi.fn(async () => master) });

    await exportAudioImpl(host);
    const ctx = offlineInstances[0];

    // Active filter created with its params applied.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyCtx = ctx as any;
    expect(anyCtx.sources.length).toBe(1);
    // wet-bypassed delay exists but with wet zeroed → some gain at 0
    expect(ctx.gains.some((g) => g.gain.value === 0)).toBe(true);
  });

  it('re-instantiates WAM entries on the offline context with saved state and destroys them after render', async () => {
    const destroy = vi.fn();
    createWamInstance.mockResolvedValue({
      url: 'https://x/p.js',
      descriptor: { name: 'P' },
      audioNode: mockNode(),
      destroy,
    });
    const master: SerializedEffectEntry[] = [
      { kind: 'wam', url: 'https://x/p.js', bypassed: false, state: { preset: 'big' } },
    ];
    const host = makeHost({ getMasterEffectsState: vi.fn(async () => master) });

    await exportAudioImpl(host);

    const ctx = offlineInstances[0];
    expect(ensureWamHost).toHaveBeenCalledWith(ctx);
    expect(createWamInstance).toHaveBeenCalledWith('https://x/p.js', ctx, 'off-group', {
      initialState: { preset: 'big' },
    });
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys offline WAM instances even when rendering fails', async () => {
    const destroy = vi.fn();
    createWamInstance.mockResolvedValue({
      url: 'https://x/p.js',
      descriptor: { name: 'P' },
      audioNode: mockNode(),
      destroy,
    });
    const host = makeHost({
      getMasterEffectsState: vi.fn(
        async () =>
          [{ kind: 'wam', url: 'https://x/p.js', bypassed: false }] as SerializedEffectEntry[]
      ),
    });
    vi.stubGlobal(
      'OfflineAudioContext',
      class extends MockOfflineContext {
        startRendering = vi.fn(async () => {
          throw new Error('render blew up');
        });
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any
    );

    await expect(exportAudioImpl(host)).rejects.toThrow('render blew up');
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('destroys already-created plugins when a later chain entry fails to build', async () => {
    const destroyA = vi.fn();
    const destroyB = vi.fn();
    createWamInstance
      .mockResolvedValueOnce({
        url: 'https://x/a.js',
        descriptor: { name: 'A' },
        audioNode: mockNode(),
        destroy: destroyA,
      })
      .mockResolvedValueOnce({
        url: 'https://x/b.js',
        descriptor: { name: 'B' },
        audioNode: mockNode(),
        destroy: destroyB,
      })
      .mockRejectedValueOnce(new Error('third plugin unreachable'));
    const master: SerializedEffectEntry[] = [
      { kind: 'wam', url: 'https://x/a.js', bypassed: false },
      { kind: 'wam', url: 'https://x/b.js', bypassed: false },
      { kind: 'wam', url: 'https://x/c.js', bypassed: false },
    ];
    const host = makeHost({ getMasterEffectsState: vi.fn(async () => master) });

    await expect(exportAudioImpl(host)).rejects.toThrow('third plugin unreachable');

    expect(destroyA).toHaveBeenCalledTimes(1);
    expect(destroyB).toHaveBeenCalledTimes(1);
  });

  it('skips bypassed WAM entries without instantiating them', async () => {
    const host = makeHost({
      getMasterEffectsState: vi.fn(
        async () =>
          [{ kind: 'wam', url: 'https://x/p.js', bypassed: true }] as SerializedEffectEntry[]
      ),
    });

    await exportAudioImpl(host);

    expect(createWamInstance).not.toHaveBeenCalled();
  });

  it('recompiles Faust entries on the offline context and destroys them after render', async () => {
    const destroy = vi.fn();
    const factory = { createInstance: vi.fn() };
    compileFaustToWam.mockResolvedValue({
      factory,
      name: 'My LP',
      dspCode: 'process = _;',
    });
    createWamInstanceFromFactory.mockResolvedValue({
      descriptor: { name: 'My LP' },
      audioNode: mockNode(),
      destroy,
    });
    const master: SerializedEffectEntry[] = [
      {
        kind: 'wam',
        faustDsp: 'process = _;',
        faustName: 'My LP',
        bypassed: false,
        state: { '/My LP/cutoff': 500 },
      },
    ];
    const host = makeHost({ getMasterEffectsState: vi.fn(async () => master) });

    await exportAudioImpl(host);

    const ctx = offlineInstances[0];
    expect(compileFaustToWam).toHaveBeenCalledWith(
      'process = _;',
      expect.objectContaining({ name: 'My LP' })
    );
    expect(createWamInstanceFromFactory).toHaveBeenCalledWith(
      factory,
      ctx,
      'off-group',
      expect.objectContaining({ initialState: { '/My LP/cutoff': 500 } })
    );
    expect(createWamInstance).not.toHaveBeenCalled();
    expect(destroy).toHaveBeenCalledTimes(1);
  });

  it('skips bypassed Faust entries without compiling them', async () => {
    const host = makeHost({
      getMasterEffectsState: vi.fn(
        async () =>
          [{ kind: 'wam', faustDsp: 'process = _;', bypassed: true }] as SerializedEffectEntry[]
      ),
    });

    await exportAudioImpl(host);

    expect(compileFaustToWam).not.toHaveBeenCalled();
    expect(createWamInstanceFromFactory).not.toHaveBeenCalled();
  });
});

describe('exportAudioImpl — audit wave 3', () => {
  it('skips failed-plugin placeholder entries even when their saved state was not bypassed', async () => {
    createWamInstance.mockRejectedValue(new Error('unreachable'));
    const host = makeHost({
      getMasterEffectsState: vi.fn(
        async () =>
          [
            { kind: 'wam', url: 'https://x/dead.js', bypassed: false, placeholder: true },
          ] as SerializedEffectEntry[]
      ),
    });

    // Live playback silently skips placeholders — export must match, not
    // retry the dead URL (which would reject the whole export) or render an
    // effect that is absent from what the user hears.
    await expect(exportAudioImpl(host)).resolves.toBeTruthy();
    expect(createWamInstance).not.toHaveBeenCalled();
  });

  it('skips native placeholder entries without instantiating them', async () => {
    const host = makeHost({
      getMasterEffectsState: vi.fn(
        async () =>
          [
            {
              kind: 'native',
              type: 'not-registered-anywhere',
              params: {},
              bypassed: false,
              placeholder: true,
            },
          ] as SerializedEffectEntry[]
      ),
    });

    await expect(exportAudioImpl(host)).resolves.toBeTruthy();
  });

  it('applies the host master volume BEFORE the master chain (live MasterNode order)', async () => {
    const host = makeHost({ masterVolume: 0.5 });

    await exportAudioImpl(host);

    const ctx = offlineInstances[0];
    const masterGain = ctx.gains.find((g) => g.gain.value === 0.5);
    expect(masterGain).toBeTruthy();
    // Volume feeds the master chain input, never the destination directly —
    // volume→chain vs chain→volume changes what nonlinear master effects
    // (compressor) see, so the order must match live playback.
    expect(masterGain!.connect).toHaveBeenCalled();
    expect(masterGain!.connect).not.toHaveBeenCalledWith(ctx.destination);
    // The track's panner (post-fader) routes into the master volume stage
    const feedsMasterVolume = panStages.some((p) =>
      p.node.connect.mock.calls.some((call) => call[0] === masterGain)
    );
    expect(feedsMasterVolume).toBe(true);
  });
});

// #660: track effects are PRE-FADER inserts, live and offline alike.
describe('exportAudioImpl — track signal order (#660)', () => {
  /** Follow connect() edges from `start`; returns node labels in path order. */
  function pathFrom(start: { connect: ReturnType<typeof vi.fn> }, label: (n: unknown) => string) {
    const path: string[] = [];
    let node: { connect: ReturnType<typeof vi.fn> } | undefined = start;
    const seen = new Set<unknown>();
    while (node && !seen.has(node)) {
      seen.add(node);
      path.push(label(node));
      node = node.connect.mock.calls[0]?.[0];
    }
    return path;
  }

  it('renders clip → effects chain → volume → pan → master', async () => {
    const compressor = mockNode({
      threshold: mockParam(-24),
      knee: mockParam(30),
      ratio: mockParam(12),
      attack: mockParam(0.003),
      release: mockParam(0.25),
    });
    const host = makeHost({
      masterVolume: 0.9,
      getTrackEffectsState: vi.fn(async () => [
        { kind: 'native', type: 'native-compressor', params: {}, bypassed: false } as const,
      ]),
    });
    // makeHost's track: volume 0.8, clip gain 0.5.
    const original = MockOfflineContext.prototype.createDynamicsCompressor;
    MockOfflineContext.prototype.createDynamicsCompressor = () => compressor;
    try {
      await exportAudioImpl(host);
    } finally {
      MockOfflineContext.prototype.createDynamicsCompressor = original;
    }

    const ctx = offlineInstances[0];
    const label = (n: unknown): string => {
      if (n === compressor) return 'compressor';
      if (n === ctx.destination) return 'destination';
      if (ctx.sources.includes(n as never)) return 'source';
      if (panStages.some((p) => p.node === n)) return 'pan';
      const gain = ctx.gains.find((g) => g === n);
      if (!gain) return '?';
      if (gain.gain.value === 0.5) return 'clipGain';
      if (gain.gain.value === 0.8) return 'trackVolume';
      if (gain.gain.value === 0.9) return 'masterVolume';
      return 'gain';
    };

    const path = pathFrom(ctx.sources[0], label);

    // Unlabelled 'gain' nodes are chain input/output plumbing.
    expect(path.filter((p) => p !== 'gain')).toEqual([
      'source',
      'clipGain',
      'compressor',
      'trackVolume',
      'pan',
      'masterVolume',
      'destination',
    ]);
  });

  it('a track without effects still passes through volume and pan', async () => {
    const host = makeHost({ masterVolume: 0.9 });

    await exportAudioImpl(host);

    const ctx = offlineInstances[0];
    const volume = ctx.gains.find((g) => g.gain.value === 0.8)!;
    expect(panStages).toHaveLength(1);
    expect(volume.connect).toHaveBeenCalledWith(panStages[0].node);
  });
});

// #669: the offline render pans with the same stage and law as live playback.
describe('exportAudioImpl — pan stage (#669)', () => {
  const stereoBuffer = { duration: 4, sampleRate: 48000, numberOfChannels: 2 };
  const monoBuffer = { duration: 4, sampleRate: 48000, numberOfChannels: 1 };
  function hostWith(clips: unknown[], pan = 0, panLaw?: 'auto' | 'mono' | 'stereo') {
    return makeHost({
      tracks: [
        {
          id: 't',
          name: 't',
          kind: 'audio',
          volume: 1,
          pan,
          muted: false,
          soloed: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          clips: clips as any,
          ...(panLaw && { panLaw }),
        },
      ],
    });
  }

  it("the track's own law wins over its clips (#684)", async () => {
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: monoBuffer })], 0, 'stereo'));
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: stereoBuffer })], 0, 'mono'));
    expect(panStages.map((stage) => stage.panLaw)).toEqual(['stereo', 'mono']);
  });

  it("a track whose law is 'auto' takes it from its clips", async () => {
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: stereoBuffer })], 0, 'auto'));
    expect(panStages[0].panLaw).toBe('stereo');
  });

  it('passes the track pan to the stage', async () => {
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: monoBuffer })], -0.25));
    expect(panStages[0].pan).toBe(-0.25);
  });

  it('a track of mono clips gets the mono law', async () => {
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: monoBuffer })]));
    expect(panStages[0].panLaw).toBe('mono');
  });

  it('a track with any stereo clip gets the stereo law', async () => {
    await exportAudioImpl(
      hostWith([makeClip({ audioBuffer: monoBuffer }), makeClip({ audioBuffer: stereoBuffer })])
    );
    expect(panStages[0].panLaw).toBe('stereo');
  });

  it('releases the stage after rendering', async () => {
    await exportAudioImpl(hostWith([makeClip({ audioBuffer: monoBuffer })]));
    expect(panStages[0].dispose).toHaveBeenCalledTimes(1);
  });
});

// #657: a registered effect backed by an AudioWorklet needs its module added
// to the OfflineAudioContext, which only exportAudio ever holds.
describe('exportAudioImpl — EffectDefinition.prepare (#657)', () => {
  function registerWorkletEffect(log: string[]) {
    registerEffect('worklet-fx', {
      label: 'Worklet FX',
      category: 'dynamics',
      defaults: {},
      params: {},
      prepare: vi.fn(async (ctx: BaseAudioContext) => {
        await Promise.resolve();
        log.push('prepare:' + offlineInstances.indexOf(ctx as unknown as MockOfflineContext));
      }),
      create: (ctx) => {
        log.push('create');
        const node = ctx.createGain();
        return { input: node, output: node, applyParams: () => {} };
      },
    });
  }

  it('awaits prepare on the offline context before create, once per type', async () => {
    const log: string[] = [];
    registerWorkletEffect(log);
    const entry: SerializedEffectEntry = {
      kind: 'native',
      type: 'worklet-fx',
      params: {},
      bypassed: false,
    };
    const host = makeHost({
      getMasterEffectsState: vi.fn(async () => [entry]),
      getTrackEffectsState: vi.fn(async () => [entry, entry]),
    });

    await exportAudioImpl(host);

    // One prepare (on THE offline context, index 0) ahead of all three creates.
    expect(log).toEqual(['prepare:0', 'create', 'create', 'create']);
  });

  it('prepares again for each export — every export has a fresh context', async () => {
    const log: string[] = [];
    registerWorkletEffect(log);
    const host = makeHost({
      getMasterEffectsState: vi.fn(async () => [
        { kind: 'native', type: 'worklet-fx', params: {}, bypassed: false } as const,
      ]),
    });

    await exportAudioImpl(host);
    await exportAudioImpl(host);

    expect(log).toEqual(['prepare:0', 'create', 'prepare:1', 'create']);
  });

  it('a failing prepare fails the export with the original error', async () => {
    const boom = new Error('module 404');
    registerEffect('worklet-fx', {
      label: 'Worklet FX',
      category: 'dynamics',
      defaults: {},
      params: {},
      prepare: async () => {
        throw boom;
      },
      create: (ctx) => {
        const node = ctx.createGain();
        return { input: node, output: node, applyParams: () => {} };
      },
    });
    const host = makeHost({
      getMasterEffectsState: vi.fn(async () => [
        { kind: 'native', type: 'worklet-fx', params: {}, bypassed: false } as const,
      ]),
    });

    await expect(exportAudioImpl(host)).rejects.toBe(boom);
    expect(offlineInstances[0].startRendering).not.toHaveBeenCalled();
  });

  it('skips a bypassed effect without a wet param before preparing it', async () => {
    // Live, a disconnect-bypassed effect is out of the series. A worklet
    // module that 404s must not fail an export the effect takes no part in.
    const prepare = vi.fn(async () => {
      throw new Error('module 404');
    });
    const create = vi.fn();
    registerEffect('worklet-fx', {
      label: 'Worklet FX',
      category: 'dynamics',
      defaults: {},
      params: {},
      prepare,
      create,
    });
    const host = makeHost({
      getMasterEffectsState: vi.fn(async () => [
        { kind: 'native', type: 'worklet-fx', params: {}, bypassed: true } as const,
      ]),
    });

    await expect(exportAudioImpl(host)).resolves.toBeDefined();
    expect(prepare).not.toHaveBeenCalled();
    expect(create).not.toHaveBeenCalled();
  });

  it('does not prepare placeholder entries (they are skipped)', async () => {
    const log: string[] = [];
    registerWorkletEffect(log);
    const host = makeHost({
      getMasterEffectsState: vi.fn(async () => [
        {
          kind: 'native',
          type: 'worklet-fx',
          params: {},
          bypassed: false,
          placeholder: true,
        } as const,
      ]),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await exportAudioImpl(host);

    expect(log).toEqual([]);
  });
});

// #1049: the export rendered no clip fades, while playback applies them.
describe('exportAudioImpl clip fades', () => {
  function hostWithClip(clip: Record<string, unknown>): ExportAudioHost {
    return makeHost({
      tracks: [
        {
          id: 'track-1',
          name: 'track-1',
          kind: 'audio',
          volume: 1,
          pan: 0,
          muted: false,
          soloed: false,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          clips: [makeClip(clip) as any],
        },
      ],
    });
  }

  /** The gain node the clip's source is connected to. */
  function clipGain(ctx: MockOfflineContext) {
    const target = ctx.sources[0].connect.mock.calls[0][0];
    const node = ctx.gains.find((g) => g === target);
    if (!node) throw new Error('the clip source is not connected to a gain node');
    return node.gain;
  }

  it('renders a clip fade-in and fade-out, each with its own curve', async () => {
    // The clip: 1s to 3s on the timeline, gain 0.5.
    await exportAudioImpl(
      hostWithClip({
        fadeIn: { duration: 0.5, type: 'sCurve' },
        fadeOut: { duration: 0.25, type: 'linear' },
      })
    );

    const gain = clipGain(offlineInstances[0]);
    const [curve, time, duration] = gain.setValueCurveAtTime.mock.calls[0];
    expect(time).toBe(1);
    expect(duration).toBeCloseTo(0.5, 9);
    // A quarter of the way through an sCurve: about 0.146 of the gain.
    expect(curve[Math.floor(curve.length / 4)]).toBeCloseTo(0.5 * 0.1464, 3);
    expect(gain.setValueAtTime.mock.calls).toContainEqual([0.5, 2.75]);
    expect(gain.linearRampToValueAtTime.mock.calls).toEqual([[0, 3]]);
  });

  it('a clip with fades and gain 1 still gets a gain node for them', async () => {
    await exportAudioImpl(hostWithClip({ gain: 1, fadeIn: { duration: 0.5, type: 'linear' } }));

    const gain = clipGain(offlineInstances[0]);
    expect(gain.setValueAtTime.mock.calls[0]).toEqual([0, 1]);
    expect(gain.linearRampToValueAtTime.mock.calls).toEqual([[1, 1.5]]);
  });

  it('a window that starts inside the fade-in continues the fade', async () => {
    // Window from 1.25s: a quarter of the way through a 1s fade-in.
    await exportAudioImpl(hostWithClip({ gain: 0.8, fadeIn: { duration: 1, type: 'linear' } }), {
      startTime: 1.25,
      duration: 1,
    });

    const gain = clipGain(offlineInstances[0]);
    const [value, time] = gain.setValueAtTime.mock.calls[0];
    expect(value).toBeCloseTo(0.2, 9);
    expect(time).toBe(0);
    const [rampTo, rampEnd] = gain.linearRampToValueAtTime.mock.calls[0];
    expect(rampTo).toBe(0.8);
    expect(rampEnd).toBeCloseTo(0.75, 9);
  });

  it('a window that ends before the clip does not move the fade-out to the window end', async () => {
    // Window 0..2s; the clip runs 1s..3s and fades out from 2.5s.
    await exportAudioImpl(hostWithClip({ gain: 1, fadeOut: { duration: 0.5, type: 'linear' } }), {
      duration: 2,
    });

    const gain = clipGain(offlineInstances[0]);
    expect(gain.linearRampToValueAtTime.mock.calls).toEqual([[0, 3]]);
    expect(gain.setValueAtTime.mock.calls).not.toContainEqual([1, 1.5]);
  });

  it('an untyped fade renders the default curve (DEFAULT_FADE_TYPE), also from a window inside it', async () => {
    const window = { startTime: 1.25, duration: 1 };
    await exportAudioImpl(hostWithClip({ gain: 0.8, fadeIn: { duration: 1 } }), window);
    await exportAudioImpl(
      hostWithClip({ gain: 0.8, fadeIn: { duration: 1, type: DEFAULT_FADE_TYPE } }),
      window
    );
    const untyped = clipGain(offlineInstances[0]).setValueCurveAtTime.mock.calls;
    const typed = clipGain(offlineInstances[1]).setValueCurveAtTime.mock.calls;
    expect(untyped.length).toBe(1);
    expect(untyped).toEqual(typed);
    expect(clipGain(offlineInstances[0]).linearRampToValueAtTime).not.toHaveBeenCalled();
  });
});

describe('exportAudioImpl with MIDI tracks (#759)', () => {
  const RATE = 1000;
  const clip = (fields: Partial<AudioClip> = {}) =>
    ({
      id: 'c',
      start: 0,
      duration: 2,
      offset: 0,
      sourceDuration: 2,
      gain: 1,
      midiNotes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9 }],
      ...fields,
    }) satisfies AudioClip;
  const midiTrack = (fields: Partial<ClipTrack> = {}) =>
    ({
      id: 'midi-1',
      name: 'midi-1',
      kind: 'midi',
      volume: 1,
      pan: 0,
      muted: false,
      soloed: false,
      clips: [clip()],
      ...fields,
    }) satisfies ClipTrack;

  /** An adapter that renders MIDI; its notes end where `ends` says, else at 2 s. */
  const midiAdapter = (ends: Record<string, number> = {}) => {
    const windows: Array<{ id: string } & MidiRenderWindow> = [];
    /** The constant 1 on the left and 0.5 on the right. */
    const rendered: AudioBuffer[] = [];
    const prepareMidiRender = vi.fn((track: { id: string }) => ({
      endTime: ends[track.id] ?? 2,
      render: async (window: MidiRenderWindow) => {
        windows.push({ id: track.id, ...window });
        const notes = new AudioBuffer({
          numberOfChannels: 2,
          length: Math.round(window.duration * window.sampleRate),
          sampleRate: window.sampleRate,
        });
        notes.getChannelData(0).fill(1);
        notes.getChannelData(1).fill(0.5);
        rendered.push(notes);
        return notes;
      },
    }));
    return { adapter: { prepareMidiRender } as unknown as PlayoutAdapter, windows, rendered };
  };
  const exportOf = (
    tracks: ClipTrack[],
    adapter: PlayoutAdapter | null,
    options: Parameters<typeof exportAudioImpl>[1] = {},
    overrides: Partial<ExportAudioHost> = {}
  ) =>
    exportAudioImpl(
      makeHost({ effectiveSampleRate: RATE, duration: 4, tracks, adapter, ...overrides }),
      options
    );

  /** Both sides of a source's buffer at its start. */
  const levels = ({ buffer }: { buffer?: unknown }) =>
    [0, 1].map((channel) => (buffer as AudioBuffer).getChannelData(channel)[0]);
  const near = (...values: number[]) => values.map((value) => expect.closeTo(value, 6));

  it('plays one mix of all MIDI tracks into the master volume, panned as playback does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { adapter, windows } = midiAdapter();
    const quiet = midiTrack({ panLaw: 'stereo', pan: -1, volume: 0.5 });
    await exportOf([quiet, midiTrack({ id: 'midi-2', volume: 3 })], adapter);
    // The notes end at 2 s, the session at 4 s.
    const window = { startTime: 0, duration: 2, sampleRate: RATE };
    expect(windows).toEqual(['midi-1', 'midi-2'].map((id) => ({ id, ...window })));
    expect(offlineInstances).toHaveLength(1);
    const [ctx] = offlineInstances;
    expect(ctx.sources).toHaveLength(1);
    expect(levels(ctx.sources[0] as never)).toEqual(
      near(0.5 + 3 * Math.SQRT1_2, 1.5 * Math.SQRT1_2)
    );
    expect(ctx.sources[0].start).toHaveBeenCalledWith(0);
    // masterChain input, output, masterVolume.
    expect(ctx.sources[0].connect).toHaveBeenCalledWith(ctx.gains[2]);
    // Not in the graph a second time, as tracks.
    expect(panStages).toHaveLength(0);
    expect(warn).not.toHaveBeenCalled();
  });

  it('has the sound of one MIDI track in memory at a time', async () => {
    const effects = {
      getTrackEffectsState: async () => [
        { kind: 'native', type: 'native-delay', params: {}, bypassed: false } as never,
      ],
    };
    const { adapter, rendered } = midiAdapter();
    const tracks = ['a', 'b', 'c'].map((id) => midiTrack({ id }));
    await exportOf(tracks, adapter, { duration: 1, channels: 1 }, effects);
    // One context for the effects of each track, each with its notes, then the file.
    expect(offlineInstances.map(({ sources }) => sources.length)).toEqual([1, 1, 1, 1]);
    expect(offlineInstances.map(({ options }) => options.numberOfChannels)).toEqual([2, 2, 2, 1]);
    for (let i = 0; i < 3; i++) {
      expect(offlineInstances[i].sources[0]).toMatchObject({ buffer: rendered[i] });
      expect(offlineInstances[i].options.length).toBe(1000);
    }
  });

  const delay = (bypassed = false) => ({
    getTrackEffectsState: async () => [
      { kind: 'native', type: 'native-delay', params: {}, bypassed } as never,
    ],
  });

  it('runs the effects of a MIDI track that has no notes, as playback does', async () => {
    const adapter = { prepareMidiRender: () => null } as unknown as PlayoutAdapter;
    await exportOf([midiTrack({ panLaw: 'stereo' })], adapter, { duration: 1 }, delay());
    expect(offlineInstances).toHaveLength(1);
    expect(panStages.map(({ panLaw }) => panLaw)).toEqual(['mono']);
  });

  it('the effects reach the output of their render, and are let go after it', async () => {
    const dispose = vi.fn();
    registerEffect('midi-fx', {
      label: 'MIDI FX',
      category: 'dynamics',
      defaults: {},
      params: {},
      create: (ctx) => {
        const node = ctx.createGain();
        return { input: node, output: node, applyParams: () => {}, dispose };
      },
    });
    await exportOf(
      [midiTrack()],
      midiAdapter().adapter,
      { duration: 1 },
      {
        getTrackEffectsState: async () => [
          { kind: 'native', type: 'midi-fx', params: {}, bypassed: false } as never,
        ],
      }
    );
    const [own] = offlineInstances;
    expect(own.gains.some(({ connect }) => connect.mock.calls[0]?.[0] === own.destination)).toBe(
      true
    );
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('renders no effects for a chain that is bypassed', async () => {
    await exportOf([midiTrack()], midiAdapter().adapter, { duration: 1 }, delay(true));
    expect(offlineInstances).toHaveLength(1);
  });

  it('lasts until the last note of any track has faded out, from the start asked for', async () => {
    const muted = midiTrack({ id: 'long', muted: true });
    const { adapter, windows } = midiAdapter({ long: 6 });
    expect((await exportOf([midiTrack(), muted], adapter)).length).toBe(6000);
    expect((await exportOf([midiTrack(), muted], adapter, { startTime: 5.5 })).length).toBe(500);
    const given = { startTime: 1, duration: 0.25 };
    expect((await exportOf([midiTrack(), muted], adapter, given)).length).toBe(250);
    // The muted track is not rendered.
    expect(windows.map(({ id, startTime, duration }) => [id, startTime, duration])).toEqual([
      ['midi-1', 0, 2],
      // From 5.5 s on its notes have faded out.
      ['midi-1', 1, 0.25],
    ]);
  });

  it('fails when the adapter gives a track an end that is not a time', async () => {
    const { adapter } = midiAdapter({ 'midi-1': NaN });
    await expect(exportOf([midiTrack()], adapter)).rejects.toThrow('endTime NaN');
  });

  it('takes the voices when it is called, not after the effects are read', async () => {
    const { adapter } = midiAdapter();
    const file = exportOf([midiTrack()], adapter);
    expect(adapter.prepareMidiRender).toHaveBeenCalledTimes(1);
    await file;
    expect(adapter.prepareMidiRender).toHaveBeenCalledTimes(1);
  });

  it('renders the tail of an effect that notes still sounding play into (#1305)', async () => {
    const effects = {
      getTrackEffectsState: async () => [
        { kind: 'native', type: 'native-delay', params: {}, bypassed: false } as never,
      ],
    };
    const { adapter } = midiAdapter({ 'midi-1': 5 });
    await exportOf([midiTrack()], adapter, { startTime: 4.5 }, effects);
    expect(offlineInstances[0].options.length).toBe(exportRenderFrames(500, RATE));
    // The mix has the tail too.
    expect(offlineInstances[1].sources[0]).toMatchObject({
      buffer: { length: exportRenderFrames(500, RATE) },
    });
    offlineInstances.length = 0;
    // Another track rings to 6 s; this one is silent from 5 s on.
    const other = midiTrack({ id: 'other', muted: true });
    const { adapter: both } = midiAdapter({ 'midi-1': 5, other: 6 });
    await exportOf([midiTrack(), other], both, { startTime: 5 }, effects);
    expect(offlineInstances.map(({ options }) => options.length)).toEqual([1000, 1000]);
  });

  it('a render that fails fails the export', async () => {
    const adapter = {
      prepareMidiRender: () => ({
        endTime: 1,
        render: async () => {
          throw new Error('no voice');
        },
      }),
    } as unknown as PlayoutAdapter;
    await expect(exportOf([midiTrack()], adapter)).rejects.toThrow('no voice');
  });

  const warningsOf = async (
    fields: Partial<ClipTrack>,
    adapter: PlayoutAdapter | null,
    options = {}
  ) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await exportOf([midiTrack(fields)], adapter, options);
    expect(offlineInstances[0].sources).toHaveLength(0);
    return warn.mock.calls.map(([message]) => String(message));
  };

  it.each([
    ['an adapter that renders none', {} as PlayoutAdapter, 'has no prepareMidiRender()'],
    ['no adapter', null, 'there is no playout adapter'],
  ])('warns once for a track with several clips: %s', async (_name, adapter, reason) => {
    const warnings = await warningsOf({ clips: [clip(), clip({ start: 2 })] }, adapter);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('"midi-1"');
    expect(warnings[0]).toContain(reason);
  });

  it.each([
    ['a muted track', { muted: true }, {}],
    ['a clip with no notes', { clips: [clip({ midiNotes: [] })] }, {}],
    ['a clip before the window', {}, { startTime: 2, duration: 1 }],
    ['a clip after the window', { clips: [clip({ start: 1 })] }, { duration: 1 }],
  ])('does not warn for %s: nothing is missing', async (_name, fields, options) => {
    expect(await warningsOf(fields, {} as PlayoutAdapter, options)).toEqual([]);
  });
});

describe('exportAudioImpl: the tail of the effects (#1305)', () => {
  const RATE = 1000;
  const delay = (fields: Partial<SerializedEffectEntry> = {}) =>
    ({ kind: 'native', type: 'native-delay', params: {}, bypassed: false, ...fields }) as never;
  /** Four seconds of content at 1000 Hz. */
  const host = (overrides: Partial<ExportAudioHost> = {}) =>
    makeHost({ effectiveSampleRate: RATE, ...overrides });
  const master = (...entries: SerializedEffectEntry[]) => ({
    getMasterEffectsState: async () => entries,
  });
  const lengths = async (
    exportHost: ExportAudioHost,
    options?: Parameters<typeof exportAudioImpl>[1]
  ) => {
    offlineInstances.length = 0;
    const buffer = await exportAudioImpl(exportHost, options);
    return { rendered: offlineInstances[0].options.length, kept: buffer.length };
  };

  it('a master or a track effect: renders the longest tail and ends where it is quiet', async () => {
    soundsUntil = 6500;
    const expected = { rendered: exportRenderFrames(4000, RATE), kept: 6500 };
    expect(await lengths(host(master(delay())))).toEqual(expected);
    expect(await lengths(host({ getTrackEffectsState: async () => [delay()] }))).toEqual(expected);
  });

  it('no effect that is heard: renders the session and no more', async () => {
    soundsUntil = 6500;
    const plain = { rendered: 4000, kept: 4000 };
    expect(await lengths(host())).toEqual(plain);
    expect(await lengths(host(master(delay({ bypassed: true }))))).toEqual(plain);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await lengths(host(master(delay({ placeholder: true }))))).toEqual(plain);
    // The effects of a muted track.
    const muted = host({ getTrackEffectsState: async () => [delay()] });
    const tracks = muted.tracks.map((track) => ({ ...track, muted: true }));
    expect(await lengths({ ...muted, tracks })).toEqual(plain);
  });

  it('an effect with nothing to play into it adds no tail', async () => {
    soundsUntil = 6500;
    const plain = { rendered: 4000, kept: 4000 };
    const effects = { getTrackEffectsState: async () => [delay()] };
    const silent = (change: object) => {
      const base = host({ ...effects, ...master(delay()) });
      return { ...base, tracks: base.tracks.map((track) => ({ ...track, ...change })) };
    };
    expect(await lengths(silent({ clips: [] }))).toEqual(plain);
    expect(await lengths(silent({ muted: true }))).toEqual(plain);
    const unloaded = host().tracks[0].clips.map((clip) => ({ ...clip, audioBuffer: undefined }));
    expect(await lengths(silent({ clips: unloaded }))).toEqual(plain);
    // The clips end before the window does.
    const early = host().tracks[0].clips.map((clip) => ({ ...clip, start: 0, duration: 0.5 }));
    expect(await lengths(silent({ clips: early }), { startTime: 1 })).toEqual({
      rendered: 3000,
      kept: 3000,
    });
  });

  it('a length of less than half a sample is nothing to render', async () => {
    for (const [exportHost, options] of [
      [host({ duration: 0.0004 }), {}],
      [host(), { duration: 0.0004 }],
      [host(), { startTime: 3.9996 }],
    ] as const) {
      await expect(exportAudioImpl(exportHost, options)).rejects.toThrow('nothing to render');
    }
  });

  it('a window from startTime has the tail too; a given duration is exact', async () => {
    soundsUntil = 5500;
    expect((await lengths(host(master(delay())), { startTime: 1 })).kept).toBe(5500);
    expect(await lengths(host(master(delay())), { duration: 4 })).toEqual({
      rendered: 4000,
      kept: 4000,
    });
  });
});
