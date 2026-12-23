import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Tone.js before importing MidiToneTrack
const mockReleaseAll = vi.fn();
const mockTriggerAttackRelease = vi.fn();
const mockSynthConnect = vi.fn();
const mockSynthDispose = vi.fn();

// Separate mocks for percussion synths to verify per-note routing
const mockPercTriggerAttackRelease = vi.fn();
const mockPercReleaseAll = vi.fn();
const mockPercConnect = vi.fn();
const mockPercDispose = vi.fn();

// NoiseSynth (monophonic, not wrapped in PolySynth)
const mockNoiseTriggerAttackRelease = vi.fn();
const mockNoiseConnect = vi.fn();
const mockNoiseDispose = vi.fn();

const mockPartStart = vi.fn();
const mockPartDispose = vi.fn();
const mockPartInstances: Array<{
  callback: (...args: unknown[]) => void;
  events: unknown[];
  start: typeof mockPartStart;
  dispose: typeof mockPartDispose;
}> = [];

const mockVolumeChain = vi.fn();
const mockVolumeConnect = vi.fn();
const mockVolumeDispose = vi.fn();
const mockGainDispose = vi.fn();
const mockPannerDispose = vi.fn();
const mockMuteGainValue = { value: 1 };
const mockMuteGainGain = { ...mockMuteGainValue, value: 1 };
const mockMuteNativeGain = { setValueAtTime: vi.fn() };
const mockConnect = vi.fn();

// Track which PolySynth gets which voice class to differentiate melodic vs percussion
let polySynthCallCount = 0;
// The (voice, options) pairs PolySynth was constructed with, in call order.
const polySynthCtorArgs: Array<[unknown, unknown]> = [];

// The pan stage has its own unit tests in core (panStage.test.ts) and is
// verified against the real Tone graph in a browser; here it is a stub.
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

vi.mock('tone', () => ({
  getTransport: () => ({ state: 'started', toTicks: (seconds: number) => seconds * 384 }),
  // Tone's connect(src, dst) helper — used for the native → Tone edge.
  connect: vi.fn((src: { connect: (dst: unknown) => void }, dst: unknown) => src.connect(dst)),
  PolySynth: vi.fn().mockImplementation(function (voice: unknown, options: unknown) {
    polySynthCtorArgs.push([voice, options]);
    polySynthCallCount++;
    // First call = melodic synth, subsequent = percussion PolySynth wrappers
    if (polySynthCallCount === 1) {
      return {
        connect: mockSynthConnect,
        releaseAll: mockReleaseAll,
        triggerAttackRelease: mockTriggerAttackRelease,
        dispose: mockSynthDispose,
      };
    }
    return {
      connect: mockPercConnect,
      releaseAll: mockPercReleaseAll,
      triggerAttackRelease: mockPercTriggerAttackRelease,
      dispose: mockPercDispose,
    };
  }),
  Synth: Object.assign(vi.fn(), {
    getDefaults: () => ({ envelope: { release: 0.1 } }),
  }),
  MembraneSynth: Object.assign(vi.fn(), {
    getDefaults: () => ({ envelope: { release: 1.4 } }),
  }),
  MetalSynth: Object.assign(vi.fn(), {
    getDefaults: () => ({ envelope: { release: 0.2 } }),
  }),
  NoiseSynth: vi.fn().mockImplementation(function () {
    return {
      connect: mockNoiseConnect,
      triggerAttackRelease: mockNoiseTriggerAttackRelease,
      dispose: mockNoiseDispose,
    };
  }),
  Part: vi.fn().mockImplementation(function (
    callback: (...args: unknown[]) => void,
    events: unknown[]
  ) {
    const instance = {
      callback,
      events,
      start: mockPartStart.mockReturnThis(),
      dispose: mockPartDispose,
    };
    mockPartInstances.push(instance);
    return instance;
  }),
  Volume: vi.fn().mockImplementation(function () {
    return {
      chain: mockVolumeChain,
      connect: mockVolumeConnect,
      dispose: mockVolumeDispose,
      volume: { value: 0 },
    };
  }),
  Gain: vi.fn().mockImplementation(function () {
    return {
      connect: mockConnect,
      dispose: mockGainDispose,
      gain: mockMuteGainGain,
      // The native GainNode behind a Tone Gain (public API).
      input: { gain: mockMuteNativeGain },
    };
  }),
  Panner: vi.fn().mockImplementation(function () {
    return {
      dispose: mockPannerDispose,
      pan: { value: 0 },
    };
  }),
  ToneAudioNode: vi.fn(),
  getDestination: vi.fn().mockReturnValue({}),
  getContext: vi.fn().mockReturnValue({
    rawContext: { currentTime: 0 },
  }),
}));

import { getContext } from 'tone';
import { MidiToneTrack, synthReleaseSeconds } from '../MidiToneTrack';
import type { MidiClipInfo, MidiToneTrackOptions } from '../MidiToneTrack';
import type { Track } from '@waveform-playlist/core';

function makeTrack(overrides?: Partial<Track>): Track {
  return {
    id: 'midi-track-1',
    name: 'MIDI Track',
    gain: 1,
    muted: false,
    soloed: false,
    stereoPan: 0,
    startTime: 0,
    ...overrides,
  };
}

function makeMidiClip(overrides?: Partial<MidiClipInfo>): MidiClipInfo {
  return {
    notes: [
      { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 },
      { midi: 64, name: 'E4', time: 0.5, duration: 0.5, velocity: 0.6 },
      { midi: 67, name: 'G4', time: 1.0, duration: 0.5, velocity: 0.7 },
    ],
    startTime: 0,
    duration: 1.5,
    offset: 0,
    ...overrides,
  };
}

function createTrack(options?: Partial<MidiToneTrackOptions>): MidiToneTrack {
  return new MidiToneTrack({
    clips: [makeMidiClip()],
    track: makeTrack(),
    ...options,
  });
}

describe('MidiToneTrack', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPartInstances.length = 0;
    mockMuteGainGain.value = 1;
    polySynthCallCount = 0;
    polySynthCtorArgs.length = 0;
  });

  describe('construction', () => {
    it('creates melodic and percussion synths, connects to Volume node', () => {
      createTrack();

      // Melodic PolySynth connects
      expect(mockSynthConnect).toHaveBeenCalled();
      // Percussion synths connect (kick, snare, cymbal, tom)
      expect(mockPercConnect).toHaveBeenCalled();
      expect(mockNoiseConnect).toHaveBeenCalled();
      // Volume → pan stage → mute
      expect(mockVolumeConnect).toHaveBeenCalledWith(mockPanStage.input);
      expect(mockPanStage.output.connect).toHaveBeenCalled();
    });

    it('gives the percussion voices the settings written in the constructor (#1306)', () => {
      createTrack();

      // PolySynth order: melodic, kick, cymbal, tom.
      expect(polySynthCtorArgs[1][1]).toEqual({
        pitchDecay: 0.05,
        octaves: 6,
        envelope: { attack: 0.001, decay: 0.4, sustain: 0, release: 0.1 },
      });
      expect(polySynthCtorArgs[2][1]).toEqual({
        envelope: { attack: 0.001, decay: 0.3, release: 0.1 },
        harmonicity: 5.1,
        modulationIndex: 32,
        resonance: 4000,
        octaves: 1.5,
      });
      expect(polySynthCtorArgs[3][1]).toEqual({
        pitchDecay: 0.08,
        octaves: 4,
        envelope: { attack: 0.001, decay: 0.3, sustain: 0, release: 0.1 },
      });
    });

    it('counts the drum release the voices are built with (#1306)', () => {
      expect(synthReleaseSeconds(36, 9)).toBe(0.1); // kick
      expect(synthReleaseSeconds(42, 9)).toBe(0.1); // cymbal
      expect(synthReleaseSeconds(45, 9)).toBe(0.1); // tom
      expect(synthReleaseSeconds(38, 9)).toBe(0.05); // snare
    });

    it('creates a Part for each clip', () => {
      createTrack({
        clips: [makeMidiClip(), makeMidiClip({ startTime: 2 })],
        track: makeTrack(),
      });

      expect(mockPartInstances).toHaveLength(2);
      expect(mockPartStart).toHaveBeenCalledTimes(2);
    });

    it('schedules note events in the Part', () => {
      createTrack();

      expect(mockPartInstances).toHaveLength(1);
      const partEvents = mockPartInstances[0].events;
      expect(partEvents).toHaveLength(3);

      // First note: C4 at time 0
      expect(partEvents[0]).toMatchObject({
        time: 0,
        note: 'C4',
        duration: 0.5,
        velocity: 0.8,
      });
    });

    it('offsets note times by track.startTime + clip.startTime', () => {
      createTrack({
        clips: [makeMidiClip({ startTime: 1.0 })],
        track: makeTrack({ startTime: 2.0 }),
      });

      const partEvents = mockPartInstances[0].events;
      // First note at time 0 + track.startTime(2.0) + clip.startTime(1.0) = 3.0
      expect(partEvents[0]).toMatchObject({ time: 3.0 });
    });

    it('connects to destination when no effects provided', () => {
      createTrack();
      expect(mockConnect).toHaveBeenCalled();
    });

    it('applies effects chain when provided', () => {
      const effectsFn = vi.fn().mockReturnValue(() => {});
      createTrack({ effects: effectsFn });
      expect(effectsFn).toHaveBeenCalled();
    });

    it('inserts effects pre-fader: the closure gets the track input and the volume stage (#660)', () => {
      const effectsFn = vi.fn();
      createTrack({ effects: effectsFn });

      const [trackInput, faderInput, isOffline] = effectsFn.mock.calls[0];
      // faderInput is the Volume mock (it has `chain`); trackInput is a Gain.
      expect(typeof faderInput.chain).toBe('function');
      expect(trackInput.gain).toBeDefined();
      expect(isOffline).toBe(false);
      // Synth voices feed the track input, so they pass through the effects.
      expect(mockSynthConnect).toHaveBeenCalledWith(trackInput);
    });
  });

  describe('trim offset filtering', () => {
    it('filters notes outside clip offset window', () => {
      createTrack({
        clips: [
          makeMidiClip({
            notes: [
              { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 },
              { midi: 64, name: 'E4', time: 1.0, duration: 0.5, velocity: 0.6 },
              { midi: 67, name: 'G4', time: 2.0, duration: 0.5, velocity: 0.7 },
            ],
            offset: 0.8,
            duration: 1.0,
          }),
        ],
        track: makeTrack(),
      });

      const partEvents = mockPartInstances[0].events;
      // Note at time 0 (ends at 0.5) is before offset 0.8 — excluded
      // Note at time 1.0 is within [0.8, 1.8] — included
      // Note at time 2.0 is after offset + duration (1.8) — excluded
      expect(partEvents).toHaveLength(1);
      expect(partEvents[0]).toMatchObject({ note: 'E4' });
    });
  });

  describe('getters', () => {
    it('returns track id', () => {
      const track = createTrack({ track: makeTrack({ id: 'test-id' }) });
      expect(track.id).toBe('test-id');
    });

    it('returns duration from clips', () => {
      const track = createTrack({
        clips: [makeMidiClip({ startTime: 0, duration: 1.5 })],
      });
      expect(track.duration).toBe(1.5);
    });

    it('returns 0 duration for no clips', () => {
      const track = createTrack({ clips: [] });
      expect(track.duration).toBe(0);
    });

    it('returns muted state', () => {
      const track = createTrack({ track: makeTrack({ muted: true }) });
      expect(track.muted).toBe(true);
    });

    it('returns startTime', () => {
      const track = createTrack({ track: makeTrack({ startTime: 5.0 }) });
      expect(track.startTime).toBe(5.0);
    });
  });

  describe('stopAllSources', () => {
    it('calls releaseAll on melodic and percussion PolySynths', () => {
      const track = createTrack();
      track.stopAllSources();
      // Melodic synth
      expect(mockReleaseAll).toHaveBeenCalledWith(0);
      // Percussion PolySynths (kick, cymbal, tom)
      expect(mockPercReleaseAll).toHaveBeenCalledWith(0);
    });
  });

  describe('volume/pan/mute/solo controls', () => {
    it('setVolume updates volume node', () => {
      const track = createTrack();
      track.setVolume(0.5);
      // Verify the track accepted the volume change without error
      // (gainToDb converts 0.5 to ≈ -6.02 dB internally)
      expect(() => track.setVolume(0.5)).not.toThrow();
    });

    it('setPan updates pan node', () => {
      const track = createTrack();
      track.setPan(-0.5);
      // Verify the track accepted the pan change without error
      expect(() => track.setPan(-0.5)).not.toThrow();
    });

    it('setMute sets gain to 0 when muted', () => {
      const track = createTrack();
      track.setMute(true);
      expect(mockMuteGainGain.value).toBe(0);
      // Written to the native param too, so it lands on a suspended context.
      expect(mockMuteNativeGain.setValueAtTime).toHaveBeenLastCalledWith(0, 0);
    });

    it('setMute sets gain to 1 when unmuted', () => {
      const track = createTrack({ track: makeTrack({ muted: true }) });
      track.setMute(false);
      expect(mockMuteGainGain.value).toBe(1);
    });

    it('setSolo updates track state', () => {
      const trackObj = makeTrack();
      const track = createTrack({ track: trackObj });
      track.setSolo(true);
      expect(trackObj.soloed).toBe(true);
    });
  });

  describe('no-op methods', () => {
    it('prepareFades is a no-op', () => {
      const track = createTrack();
      expect(() => track.prepareFades(0, 0)).not.toThrow();
    });

    it('cancelFades is a no-op', () => {
      const track = createTrack();
      expect(() => track.cancelFades()).not.toThrow();
    });

    it('a note at the guard offset is started by hand, and not by its event as well', () => {
      const track = new MidiToneTrack({
        clips: [makeMidiClip()], // notes at 0, 0.5 and 1 s
        track: makeTrack(),
      });
      const { callback, events } = mockPartInstances[mockPartInstances.length - 1];
      track.setScheduleGuardOffset(0.5);
      mockTriggerAttackRelease.mockClear();
      track.startMidClipSources(0.5, 3);
      expect(mockTriggerAttackRelease).toHaveBeenCalledTimes(1);
      expect(mockTriggerAttackRelease).toHaveBeenLastCalledWith('E4', 0.5, 3, 0.6);
      callback(3, events[1]);
      expect(mockTriggerAttackRelease).toHaveBeenCalledTimes(1);
      callback(3.5, events[2]);
      expect(mockTriggerAttackRelease).toHaveBeenCalledTimes(2);
    });
  });

  describe('dispose', () => {
    it('releases all notes', () => {
      const track = createTrack();
      track.dispose();
      expect(mockReleaseAll).toHaveBeenCalled();
    });

    it('disposes all Parts', () => {
      createTrack({
        clips: [makeMidiClip(), makeMidiClip({ startTime: 2 })],
        track: makeTrack(),
      });

      const track = new MidiToneTrack({
        clips: [makeMidiClip()],
        track: makeTrack(),
      });
      // Clear mocks from constructor calls, then dispose
      mockPartDispose.mockClear();
      track.dispose();

      expect(mockPartDispose).toHaveBeenCalled();
    });

    it('disposes all synths and audio nodes', () => {
      const track = createTrack();
      track.dispose();

      // Melodic PolySynth
      expect(mockSynthDispose).toHaveBeenCalled();
      // Percussion PolySynths (kick, cymbal, tom)
      expect(mockPercDispose).toHaveBeenCalled();
      // NoiseSynth (snare)
      expect(mockNoiseDispose).toHaveBeenCalled();
      // Audio nodes
      expect(mockVolumeDispose).toHaveBeenCalled();
      expect(mockPanStage.dispose).toHaveBeenCalled();
      expect(mockGainDispose).toHaveBeenCalled();
    });

    it('calls effects cleanup on dispose', () => {
      const cleanup = vi.fn();
      const effectsFn = vi.fn().mockReturnValue(cleanup);
      const track = createTrack({ effects: effectsFn });
      track.dispose();
      expect(cleanup).toHaveBeenCalled();
    });
  });

  describe('percussion routing', () => {
    it('routes channel 9 notes to percussion synths', () => {
      createTrack({
        clips: [
          makeMidiClip({
            notes: [
              // Channel 9 kick drum (note 36)
              { midi: 36, name: 'C2', time: 0, duration: 0.1, velocity: 0.9, channel: 9 },
              // Channel 9 snare (note 38)
              { midi: 38, name: 'D2', time: 0.25, duration: 0.1, velocity: 0.8, channel: 9 },
              // Channel 9 hi-hat (note 42)
              { midi: 42, name: 'F#2', time: 0.5, duration: 0.06, velocity: 0.7, channel: 9 },
              // Non-percussion note (channel 0)
              { midi: 60, name: 'C4', time: 0, duration: 1.0, velocity: 0.8, channel: 0 },
            ],
            startTime: 0,
            duration: 1.0,
            offset: 0,
          }),
        ],
        track: makeTrack(),
      });

      // Trigger all notes via the Part callback
      const part = mockPartInstances[0];
      for (const event of part.events as Array<{
        time: number;
        note: string;
        midi: number;
        duration: number;
        velocity: number;
        channel?: number;
      }>) {
        part.callback(event.time, event);
      }

      // Channel 0 note → melodic synth
      expect(mockTriggerAttackRelease).toHaveBeenCalledWith(
        'C4',
        expect.any(Number),
        expect.any(Number),
        expect.any(Number)
      );

      // Channel 9 notes → percussion synths (kick/cymbal use PolySynth mocks)
      expect(mockPercTriggerAttackRelease).toHaveBeenCalled();
    });
  });

  describe('startMidClipSources', () => {
    it('triggers notes that should be sounding at given offset', () => {
      const track = createTrack({
        clips: [
          makeMidiClip({
            notes: [
              { midi: 60, name: 'C4', time: 0, duration: 1.0, velocity: 0.8 },
              { midi: 64, name: 'E4', time: 0.5, duration: 1.0, velocity: 0.6 },
            ],
            startTime: 0,
            duration: 2.0,
            offset: 0,
          }),
        ],
        track: makeTrack({ startTime: 0 }),
      });

      // Transport at 0.7s — both notes should be sounding
      // C4: started at 0, ends at 1.0, remaining = 0.3
      // E4: started at 0.5, ends at 1.5, remaining = 0.8
      track.setScheduleGuardOffset(0.7);
      track.startMidClipSources(0.7, 0.1);

      expect(mockTriggerAttackRelease).toHaveBeenCalledTimes(2);
      expect(mockTriggerAttackRelease).toHaveBeenCalledWith('C4', expect.closeTo(0.3, 1), 0.1, 0.8);
      expect(mockTriggerAttackRelease).toHaveBeenCalledWith('E4', expect.closeTo(0.8, 1), 0.1, 0.6);
    });

    it('does not trigger notes outside the transport offset', () => {
      const track = createTrack({
        clips: [
          makeMidiClip({
            notes: [
              { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 },
              { midi: 64, name: 'E4', time: 2.0, duration: 0.5, velocity: 0.6 },
            ],
            startTime: 0,
            duration: 3.0,
            offset: 0,
          }),
        ],
        track: makeTrack({ startTime: 0 }),
      });

      // Transport at 1.0 — C4 ended at 0.5, E4 starts at 2.0
      track.setScheduleGuardOffset(1.0);
      track.startMidClipSources(1.0, 0.1);
      expect(mockTriggerAttackRelease).not.toHaveBeenCalled();
    });
  });

  describe('startMidClipSources keeps to the clip window (#838)', () => {
    // A clip split at 1 s: both halves hold the same notes, each plays its window.
    const notes = [
      { midi: 60, name: 'C4', time: 0.25, duration: 0.5, velocity: 0.8 },
      { midi: 64, name: 'E4', time: 0.75, duration: 0.5, velocity: 0.6 },
      { midi: 67, name: 'G4', time: 1.5, duration: 0.25, velocity: 1 },
    ];
    const halves = () =>
      createTrack({
        clips: [
          makeMidiClip({ notes, startTime: 0, duration: 1, offset: 0 }),
          makeMidiClip({ notes, startTime: 1, duration: 1, offset: 1 }),
        ],
        track: makeTrack({ startTime: 0 }),
      });
    const triggered = () =>
      mockTriggerAttackRelease.mock.calls.map(([name, duration]) => [
        name,
        Number(duration.toFixed(6)),
      ]);

    it('the right half starts only the notes of its window, for what is left of them', () => {
      const track = halves();
      track.setScheduleGuardOffset(1.1);
      track.startMidClipSources(1.1, 0.1);
      // E4 sounds 1.0–1.25 in the right half; C4 ended at 0.75, before its window.
      expect(triggered()).toEqual([['E4', 0.15]]);
    });

    it('nothing is started where the window holds no sounding note', () => {
      const track = halves();
      track.setScheduleGuardOffset(1.3);
      track.startMidClipSources(1.3, 0.1);
      expect(mockTriggerAttackRelease).not.toHaveBeenCalled();
    });

    it('the left half cuts a crossing note at the split', () => {
      const track = halves();
      track.setScheduleGuardOffset(0.9);
      track.startMidClipSources(0.9, 0.1);
      // E4 runs to 1.25 in the source; the left half's window ends at 1.0.
      expect(triggered()).toEqual([['E4', 0.1]]);
    });

    it('a note that runs past the end of a clip is cut at its end, as the scheduled notes are', () => {
      const track = createTrack({
        clips: [
          makeMidiClip({
            notes: [{ midi: 60, name: 'C4', time: 0.5, duration: 2, velocity: 0.8 }],
            startTime: 0,
            duration: 1,
            offset: 0,
          }),
        ],
        track: makeTrack({ startTime: 0 }),
      });
      track.setScheduleGuardOffset(0.75);
      track.startMidClipSources(0.75, 0.1);
      expect(triggered()).toEqual([['C4', 0.25]]);
    });
  });

  describe('stopAllSources resilience', () => {
    it('releases at the time of the context it was built on, not of the current one', () => {
      const track = createTrack();
      const reads = vi.mocked(getContext).mock.calls.length;
      track.stopAllSources();
      expect(mockReleaseAll).toHaveBeenLastCalledWith(0);
      expect(vi.mocked(getContext).mock.calls.length).toBe(reads);
    });

    it('releases percussion synths even when the melodic releaseAll throws', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const track = createTrack();
      mockReleaseAll.mockImplementationOnce(() => {
        throw new Error('already disposed');
      });

      track.stopAllSources();

      // A melodic failure must not leave percussion voices stuck —
      // stopAllSources runs on every stop() and loop boundary.
      expect(mockPercReleaseAll).toHaveBeenCalled();
      warnSpy.mockRestore();
    });
  });

  describe('duration', () => {
    it('returns the max clip end time regardless of array order', () => {
      const track = createTrack({
        clips: [
          makeMidiClip({ startTime: 0, duration: 10 }),
          makeMidiClip({ startTime: 2, duration: 2 }), // array-last ends at 4
        ],
      });

      expect(track.duration).toBe(10);
    });
  });
});
