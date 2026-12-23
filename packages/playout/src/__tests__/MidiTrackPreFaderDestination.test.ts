import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Track } from '@waveform-playlist/core';
import type { ToneAudioNode } from 'tone';

// Offline export creates a playout MIDI track whose destination is the
// export's pre-fader track input. With `preFaderDestination`, the voices
// feed that destination directly from the summing gain: the playout track's
// own volume/pan/mute chain must not be wired in, or the export's pan stage
// would apply pan a second time.

const { mockPanStage, gains, volumes, getContextMock } = vi.hoisted(() => {
  const gains: Array<{
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    gain: { value: number };
    input: { gain: { setValueAtTime: ReturnType<typeof vi.fn> } };
  }> = [];
  const volumes: Array<{
    chain: ReturnType<typeof vi.fn>;
    connect: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    volume: { value: number };
    input: { input: Record<string, unknown> };
  }> = [];
  const mockPanStage = {
    input: { name: 'pan-in' },
    output: { name: 'pan-out', connect: vi.fn() },
    setPan: vi.fn(),
    setPanLaw: vi.fn(),
    dispose: vi.fn(),
  };
  const getContextMock = vi.fn();
  return { mockPanStage, gains, volumes, getContextMock };
});

vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn(() => mockPanStage),
}));

vi.mock('tone', () => {
  const makeSynth = () => ({
    connect: vi.fn(),
    triggerAttackRelease: vi.fn(),
    releaseAll: vi.fn(),
    dispose: vi.fn(),
  });
  return {
    getTransport: () => ({ toTicks: (seconds: number) => seconds * 384 }),
    connect: vi.fn((src: { connect: (dst: unknown) => void }, dst: unknown) => src.connect(dst)),
    Volume: vi.fn().mockImplementation(function () {
      const instance = {
        chain: vi.fn(),
        connect: vi.fn(),
        dispose: vi.fn(),
        volume: { value: 0 },
        input: { input: {} },
      };
      volumes.push(instance);
      return instance;
    }),
    Gain: vi.fn().mockImplementation(function () {
      const instance = {
        connect: vi.fn(),
        dispose: vi.fn(),
        gain: { value: 1 },
        input: { gain: { setValueAtTime: vi.fn() } },
      };
      gains.push(instance);
      return instance;
    }),
    PolySynth: vi.fn().mockImplementation(function () {
      return makeSynth();
    }),
    Synth: vi.fn(),
    MembraneSynth: vi.fn(),
    MetalSynth: vi.fn(),
    NoiseSynth: vi.fn().mockImplementation(function () {
      return makeSynth();
    }),
    Part: vi.fn().mockImplementation(function () {
      return { start: vi.fn(), dispose: vi.fn() };
    }),
    getDestination: vi.fn(() => ({})),
    getContext: (...args: unknown[]) => getContextMock(...args),
    ToneAudioNode: vi.fn(),
  };
});

import { MidiToneTrack } from '../MidiToneTrack';
import { SoundFontToneTrack } from '../SoundFontToneTrack';
import type { SoundFontCache } from '../SoundFontCache';

const NOTE = { midi: 60, name: 'C4', time: 0, duration: 0.4, velocity: 0.8, channel: 0 };

const fakeCache = {
  getAudioBuffer: vi.fn(() => ({
    buffer: { duration: 0.5 },
    playbackRate: 1,
    loopMode: 0,
    loopStart: 0,
    loopEnd: 0,
    attackVolEnv: 0.01,
    holdVolEnv: 0,
    decayVolEnv: 0.1,
    sustainVolEnv: 0.5,
    releaseVolEnv: 0.05,
  })),
} as unknown as SoundFontCache;

function makeTrack(): Track {
  return {
    id: 'track',
    name: 'Track',
    gain: 1,
    muted: false,
    soloed: false,
    stereoPan: 0,
    startTime: 0,
    endTime: 1,
  };
}

type Kind = 'midi' | 'soundfont';

interface BuildOptions {
  destination?: ToneAudioNode;
  preFaderDestination?: boolean;
}

function buildTrack(kind: Kind, options: BuildOptions): void {
  const clips = [{ notes: [NOTE], startTime: 0, duration: 1, offset: 0 }];
  if (kind === 'midi') {
    new MidiToneTrack({ clips, track: makeTrack(), ...options });
  } else {
    new SoundFontToneTrack({ clips, track: makeTrack(), soundFontCache: fakeCache, ...options });
  }
}

describe.each(['midi', 'soundfont'] as const)('%s track pre-fader destination', (kind) => {
  beforeEach(() => {
    vi.clearAllMocks();
    gains.length = 0;
    volumes.length = 0;
    getContextMock.mockReturnValue({ rawContext: {} });
  });

  it('feeds the summing Gain straight to the destination when preFaderDestination is true', () => {
    const sentinel = { name: 'sentinel-destination' } as unknown as ToneAudioNode;
    buildTrack(kind, { preFaderDestination: true, destination: sentinel });

    // Gain instances: the summing inputGain, then muteGain.
    expect(gains).toHaveLength(2);
    const [summingGain, muteGain] = gains;
    expect(volumes).toHaveLength(1);

    // The summing Gain connects directly to the caller's destination.
    expect(summingGain.connect).toHaveBeenCalledTimes(1);
    expect(summingGain.connect).toHaveBeenCalledWith(sentinel);
    // The internal fader chain is not in the signal path.
    expect(mockPanStage.output.connect).not.toHaveBeenCalled();
    expect(volumes[0].connect).not.toHaveBeenCalled();
    // No other Gain (in particular the mute Gain) connects to the destination.
    expect(muteGain.connect).not.toHaveBeenCalledWith(sentinel);
    for (const gain of gains.slice(1)) {
      expect(gain.connect).not.toHaveBeenCalledWith(sentinel);
    }
  });

  it('wires the internal fader chain to the destination without the option', () => {
    const sentinel = { name: 'sentinel-destination' } as unknown as ToneAudioNode;
    buildTrack(kind, { destination: sentinel });

    expect(gains).toHaveLength(2);
    const [summingGain, muteGain] = gains;
    expect(volumes).toHaveLength(1);

    expect(volumes[0].connect).toHaveBeenCalledWith(mockPanStage.input);
    expect(mockPanStage.output.connect).toHaveBeenCalledTimes(1);
    expect(mockPanStage.output.connect).toHaveBeenCalledWith(muteGain);
    expect(muteGain.connect).toHaveBeenCalledWith(sentinel);
    expect(summingGain.connect).toHaveBeenCalledWith(volumes[0]);
    expect(summingGain.connect).not.toHaveBeenCalledWith(sentinel);
  });
});
