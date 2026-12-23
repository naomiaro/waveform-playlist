import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { Track } from '@waveform-playlist/core';

// Repro for #759: SoundFontToneTrack renders silence in an offline export
// because triggerNote reads getContext() when the note fires — by then
// renderToneOffline has restored the live context, so the note's nodes are
// created on the live context and never reach the offline render. The track
// must keep the raw context it was constructed on.

const { mockPartInstances, contexts } = vi.hoisted(() => {
  const makeRawContext = (label: string) => ({
    label,
    currentTime: 0,
    createGain: vi.fn(() => ({
      gain: {
        value: 1,
        setValueAtTime: vi.fn(),
        linearRampToValueAtTime: vi.fn(),
        cancelScheduledValues: vi.fn(),
      },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      playbackRate: { value: 1 },
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      onended: null,
    })),
  });
  return {
    mockPartInstances: [] as Array<{
      callback: (time: number, event: unknown) => void;
      events: unknown[];
      start: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }>,
    contexts: {
      construction: makeRawContext('construction'),
      later: makeRawContext('later'),
    },
  };
});

const mockPanStage = {
  input: { name: 'pan-in' },
  output: { name: 'pan-out', connect: vi.fn() },
  setPan: vi.fn(),
  setPanLaw: vi.fn(),
  dispose: vi.fn(),
};
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn(() => mockPanStage),
}));

const { getContextMock } = vi.hoisted(() => ({ getContextMock: vi.fn() }));
vi.mock('tone', () => ({
  getTransport: () => ({ state: 'started', toTicks: (seconds: number) => seconds * 384 }),
  connect: vi.fn((src: { connect: (dst: unknown) => void }, dst: unknown) => src.connect(dst)),
  Volume: vi.fn().mockImplementation(function () {
    return {
      chain: vi.fn(),
      connect: vi.fn(),
      dispose: vi.fn(),
      volume: { value: 0 },
      input: { input: {} },
    };
  }),
  Gain: vi.fn().mockImplementation(function () {
    return {
      connect: vi.fn(),
      dispose: vi.fn(),
      gain: { value: 1 },
      input: { gain: { setValueAtTime: vi.fn() } },
    };
  }),
  Part: vi.fn().mockImplementation(function (
    callback: (time: number, event: unknown) => void,
    events: unknown[]
  ) {
    const instance = { callback, events, start: vi.fn(), dispose: vi.fn() };
    mockPartInstances.push(instance);
    return instance;
  }),
  getDestination: vi.fn(() => ({})),
  getContext: (...a: unknown[]) => getContextMock(...a),
  ToneAudioNode: vi.fn(),
}));

import { SoundFontToneTrack } from '../SoundFontToneTrack';
import type { SoundFontCache } from '../SoundFontCache';

function makeTrack(): Track {
  return {
    id: 'sf-ctx',
    name: 'SF Context',
    gain: 1,
    muted: false,
    soloed: false,
    stereoPan: 0,
    startTime: 0,
    endTime: 1,
  };
}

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

describe('SoundFontToneTrack keeps its construction context (#759)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPartInstances.length = 0;
    getContextMock.mockReturnValue({ rawContext: contexts.construction });
  });

  it('creates note nodes on the construction context even after the global context changes', () => {
    const track = new SoundFontToneTrack({
      clips: [
        {
          notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.4, velocity: 0.8, channel: 0 }],
          startTime: 0,
          duration: 1,
          offset: 0,
        },
      ],
      track: makeTrack(),
      soundFontCache: fakeCache,
    });

    // The global Tone context is swapped (offline build ends, live restored)
    getContextMock.mockReturnValue({ rawContext: contexts.later });

    const part = mockPartInstances[0];
    part.callback(0, { midi: 60, note: 'C4', duration: 0.4, velocity: 0.8, channel: 0 });

    expect(contexts.construction.createBufferSource).toHaveBeenCalled();
    expect(contexts.later.createBufferSource).not.toHaveBeenCalled();
    track.dispose();
  });
});
