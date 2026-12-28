import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock audioContext module
vi.mock('../audioContext', async (importOriginal) => ({
  browserOutputLatency: (await importOriginal<typeof import('../audioContext')>())
    .browserOutputLatency,
  getGlobalAudioContext: vi.fn().mockReturnValue({
    sampleRate: 48000,
  } as unknown as AudioContext),
  getGlobalContext: vi.fn().mockReturnValue({ lookAhead: 0.1 }),
  isNativeGlobalContext: vi.fn(() => true),
}));

// Mock TonePlayout before importing adapter
vi.mock('../TonePlayout', () => {
  return {
    TonePlayout: vi.fn().mockImplementation(function () {
      return {
        init: vi.fn().mockResolvedValue(undefined),
        addTrack: vi.fn(),
        addMidiTrack: vi.fn(),
        addSoundFontTrack: vi.fn(),
        applyInitialSoloState: vi.fn(),
        play: vi.fn(),
        setPlayEnd: vi.fn(),
        pause: vi.fn(),
        stop: vi.fn(),
        seekTo: vi.fn(),
        getCurrentTime: vi.fn().mockReturnValue(0),
        setMasterGain: vi.fn(),
        setMute: vi.fn(),
        setSolo: vi.fn(),
        getTrack: vi.fn().mockReturnValue({
          setVolume: vi.fn(),
          setPan: vi.fn(),
        }),
        heldTrackIds: vi.fn().mockReturnValue([]),
        removeTrack: vi.fn(),
        takeOutTrack: vi.fn(),
        replaceTrackClips: vi.fn().mockReturnValue(false),
        resumeTrackMidPlayback: vi.fn(),
        dispose: vi.fn(),
        setOnPlaybackComplete: vi.fn(),
        setLoop: vi.fn(),
        connectTrackEffects: vi.fn(),
        disconnectTrackEffects: vi.fn(),
        connectMasterOutput: vi.fn(),
        disconnectMasterOutput: vi.fn(),
        masterBusInputNode: { nodeType: 1 },
      };
    }),
  };
});

// Mock Tone.js now() function
vi.mock('../songTempo', async () => (await import('./helpers/fakeSong')).fakeSongTempo);
vi.mock('tone', () => ({
  now: vi.fn().mockReturnValue(0.1),
  OfflineContext: class {},
  // The length of a synth's release.
  Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
}));

import { createToneAdapter, isToneAdapter } from '../TonePlayoutAdapter';
import { TonePlayout } from '../TonePlayout';
import { getGlobalAudioContext, getGlobalContext, isNativeGlobalContext } from '../audioContext';
import { createMidiClip, tempoOf } from '@waveform-playlist/core';
import type {
  AudioClip,
  ClipTrack,
  MidiClip,
  MusicalTime,
  TrackClip,
  TrackKind,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type PlayoutAdapter } from '@waveform-playlist/engine';
import type { SoundFontCache } from '../SoundFontCache';
import { inBeats } from './helpers/notes';

/** The cases count in samples at 44.1 kHz; a clip holds seconds. */
type ClipCase<T extends TrackClip = AudioClip> = Partial<T> & {
  id: string;
  startSample: number;
  durationSamples: number;
  offsetSamples?: number;
};

const inSeconds = (samples: number) => samples / 44100;

function makeClip(overrides: ClipCase): AudioClip {
  const { startSample, durationSamples, offsetSamples = 0, ...rest } = overrides;
  return {
    audioBuffer: {} as AudioBuffer, // Fake buffer so clip is "playable"
    start: inSeconds(startSample),
    duration: inSeconds(durationSamples),
    offset: inSeconds(offsetSamples),
    sourceDuration: 10,
    gain: 1,
    ...rest,
  };
}

function makeTrack(
  id: string,
  clips: TrackClip[],
  kind: TrackKind = clips[0]?.midiNotes ? 'midi' : 'audio'
): ClipTrack {
  return { id, kind, name: `Track ${id}`, clips, muted: false, soloed: false, volume: 1, pan: 0 };
}

function makeMidiClip(overrides: ClipCase<MidiClip>): MidiClip {
  const { startSample, durationSamples, offsetSamples = 0, ...rest } = overrides;
  return {
    midiNotes: [inBeats({ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 })],
    midiChannel: 0,
    midiProgram: 5,
    start: inSeconds(startSample),
    duration: inSeconds(durationSamples),
    offset: inSeconds(offsetSamples),
    sourceDuration: 10,
    ...rest,
  };
}

const loadedCache = { isLoaded: true } as unknown as SoundFontCache;
const unloadedCache = { isLoaded: false } as unknown as SoundFontCache;

describe('createToneAdapter', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('prepares the MIDI of an export with the SoundFont it was given last (#759)', () => {
    // A sample of `seconds` that does not loop: it plays to its own end.
    const soundFont = (seconds: number) =>
      ({
        isLoaded: true,
        getAudioBuffer: () => ({
          buffer: { duration: seconds },
          playbackRate: 1,
          loopMode: 0,
          releaseVolEnv: 0,
        }),
      }) as unknown as SoundFontCache;
    const track = makeTrack('M', [
      makeMidiClip({ id: 'c', startSample: 44100, durationSamples: 44100 }),
    ]);
    const adapter = createToneAdapter({ soundFontCache: soundFont(3) });
    const ends = () => adapter.prepareMidiRender!(track)?.endTime;
    expect(ends()).toBeCloseTo(4, 9);
    adapter.setSoundFontCache(soundFont(5));
    expect(ends()).toBeCloseTo(6, 9);
    adapter.setSoundFontCache(undefined);
    // The note's 0.5 s and the synth's release of 1 s.
    expect(ends()).toBeCloseTo(2.5, 9);
    expect(adapter.prepareMidiRender!(makeTrack('A', [], 'midi'))).toBeNull();
  });

  it('prepares the MIDI of an export with the voices that play the track (#759)', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = {
      isLoaded: false,
      getAudioBuffer: () => ({
        buffer: { duration: 3 },
        playbackRate: 1,
        loopMode: 0,
        releaseVolEnv: 0,
      }),
    };
    const track = makeTrack('M', [
      makeMidiClip({ id: 'c', startSample: 0, durationSamples: 44100 }),
    ]);
    const adapter = createToneAdapter({ soundFontCache: cache as unknown as SoundFontCache });
    adapter.setTracks([track]);
    const ends = () => adapter.prepareMidiRender!(track)?.endTime;
    // Loaded later: the synths go on playing until it is given again.
    cache.isLoaded = true;
    expect(ends()).toBeCloseTo(1.5, 9);
    adapter.setSoundFontCache(cache as unknown as SoundFontCache);
    expect(ends()).toBeCloseTo(3, 9);
  });

  describe('init', () => {
    it('calls playout.init()', async () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      await adapter.init();
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.init).toHaveBeenCalled();
    });
  });

  describe('setTracks', () => {
    it('creates TonePlayout and adds tracks with real IDs', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('my-track', [clip])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack).toHaveBeenCalledTimes(1);

      const addTrackArg = mockInstance.addTrack.mock.calls[0][0];
      expect(addTrackArg.track.id).toBe('my-track');
    });

    it('converts clips from samples to seconds', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({
        id: 'c1',
        startSample: 44100,
        durationSamples: 22050,
        offsetSamples: 11025,
      });
      adapter.setTracks([makeTrack('t1', [clip])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const addTrackArg = mockInstance.addTrack.mock.calls[0][0];
      const clipInfo = addTrackArg.clips[0];

      // clipInfo.startTime is relative to track startTime (1.0)
      // clip starts at 1.0s, track starts at 1.0s, so relative = 0
      expect(clipInfo.startTime).toBe(0);
      expect(clipInfo.duration).toBeCloseTo(0.5);
      expect(clipInfo.offset).toBeCloseTo(0.25);
    });

    it('skips clips without audioBuffer', () => {
      const adapter = createToneAdapter();
      const playable = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      const { audioBuffer: _audioBuffer, ...peaksOnly } = makeClip({
        id: 'c2',
        startSample: 44100,
        durationSamples: 44100,
      });

      adapter.setTracks([makeTrack('t1', [playable, peaksOnly])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const addTrackArg = mockInstance.addTrack.mock.calls[0][0];
      expect(addTrackArg.clips).toHaveLength(1);
    });

    it('skips tracks with no playable clips', () => {
      const adapter = createToneAdapter();
      const { audioBuffer: _audioBuffer, ...peaksOnly } = makeClip({
        id: 'c1',
        startSample: 0,
        durationSamples: 44100,
      });

      adapter.setTracks([makeTrack('t1', [peaksOnly])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack).not.toHaveBeenCalled();
    });

    it('calls applyInitialSoloState after adding tracks', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.applyInitialSoloState).toHaveBeenCalled();
    });

    it('reuses playout on subsequent setTracks calls (incremental update)', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip])]);

      const firstInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;

      // Second setTracks should NOT dispose — incremental update
      firstInstance.heldTrackIds.mockReturnValue(['t1']);
      adapter.setTracks([makeTrack('t2', [clip])]);
      expect(firstInstance.dispose).not.toHaveBeenCalled();
      // Old track removed, new track added
      expect(firstInstance.takeOutTrack).toHaveBeenCalledWith('t1');
    });

    // #752: a track's effects come from the adapter's `trackEffects` lookup,
    // by track id. Tracks are plain data and carry no function.
    it('asks trackEffects for the function of each track it builds', () => {
      const effectsFn = vi.fn();
      const trackEffects = vi.fn((trackId: string) => (trackId === 't1' ? effectsFn : undefined));
      const adapter = createToneAdapter({ trackEffects });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip]), makeTrack('t2', [clip])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack.mock.calls[0][0].effects).toBe(effectsFn);
      expect(mockInstance.addTrack.mock.calls[1][0].effects).toBeUndefined();
      expect(trackEffects).toHaveBeenCalledWith('t1');
      expect(trackEffects).toHaveBeenCalledWith('t2');
    });

    it('asks trackEffects again for a track added later', () => {
      const effectsFn = vi.fn();
      const adapter = createToneAdapter({ trackEffects: () => effectsFn });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([]);
      adapter.addTrack!(makeTrack('t9', [clip]));

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack.mock.lastCall![0].effects).toBe(effectsFn);
    });

    it('asks again when updateTrack builds a track that had no audio (a filled placeholder)', () => {
      const effectsFn = vi.fn();
      const trackEffects = vi.fn(() => effectsFn);
      const adapter = createToneAdapter({ trackEffects });
      adapter.setTracks([makeTrack('t1', [])]);
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack).not.toHaveBeenCalled();

      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.updateTrack!('t1', makeTrack('t1', [clip]));

      expect(mockInstance.addTrack).toHaveBeenCalledTimes(1);
      expect(mockInstance.addTrack.mock.lastCall![0].effects).toBe(effectsFn);
    });

    it('does not ask when updateTrack only replaces the clips of an audio track', () => {
      const trackEffects = vi.fn(() => vi.fn());
      const adapter = createToneAdapter({ trackEffects });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip])]);
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      mockInstance.replaceTrackClips.mockReturnValue(true);
      trackEffects.mockClear();

      adapter.updateTrack!('t1', makeTrack('t1', [{ ...clip, start: 0.5 }]));

      expect(trackEffects).not.toHaveBeenCalled();
      expect(mockInstance.addTrack).toHaveBeenCalledTimes(1);
    });

    it('asks again when updateTrack rebuilds a MIDI-only track', () => {
      const effectsFn = vi.fn();
      const adapter = createToneAdapter({ trackEffects: () => effectsFn });
      const midiTrack = makeTrack('t1', [
        makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 }),
      ]);
      adapter.setTracks([midiTrack]);
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;

      adapter.updateTrack!('t1', midiTrack);

      expect(mockInstance.addMidiTrack).toHaveBeenCalledTimes(2);
      expect(mockInstance.addMidiTrack.mock.lastCall![0].effects).toBe(effectsFn);
    });

    it('asks again when a SoundFont swap rebuilds a MIDI track', () => {
      const effectsFn = vi.fn();
      const adapter = createToneAdapter({ trackEffects: () => effectsFn });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;

      adapter.setSoundFontCache(loadedCache);

      expect(mockInstance.addSoundFontTrack).toHaveBeenCalledTimes(1);
      expect(mockInstance.addSoundFontTrack.mock.lastCall![0].effects).toBe(effectsFn);
    });

    it('asks again for the playout built after dispose', () => {
      const effectsFn = vi.fn();
      const adapter = createToneAdapter({ trackEffects: () => effectsFn });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip])]);
      adapter.dispose();
      adapter.setTracks([makeTrack('t1', [clip])]);

      const results = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results;
      expect(results).toHaveLength(2);
      expect(results[1].value.addTrack.mock.lastCall![0].effects).toBe(effectsFn);
    });

    it('ignores an `effects` field left on a track object', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      const track = makeTrack('t1', [clip]);
      (track as unknown as Record<string, unknown>).effects = vi.fn();
      adapter.setTracks([track]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack.mock.calls[0][0].effects).toBeUndefined();
    });
  });

  describe('play', () => {
    it('calls playout.play with converted args', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      adapter.play(1.5);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      // play(when, offset, duration) -- when=now(), offset=startTime, duration=undefined
      expect(mockInstance.play).toHaveBeenCalledWith(expect.any(Number), 1.5, undefined);
    });

    it('computes duration from endTime - startTime', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      adapter.play(1.0, 3.0);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.play).toHaveBeenCalledWith(expect.any(Number), 1.0, 2.0);
    });

    it('sets isPlaying to true', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.play(0);
      expect(adapter.isPlaying()).toBe(true);
    });

    it('sets isPlaying to false on natural playback completion', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.play(0);
      expect(adapter.isPlaying()).toBe(true);

      // Simulate natural playback completion via the callback
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const completionCallback = mockInstance.setOnPlaybackComplete.mock.calls[0][0];
      completionCallback();

      expect(adapter.isPlaying()).toBe(false);
    });

    it('completion callback still works after incremental setTracks', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip])]);
      adapter.play(0);
      expect(adapter.isPlaying()).toBe(true);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      const callback = instance.setOnPlaybackComplete.mock.calls[0][0];

      // Incremental update — same playout, callback still valid
      instance.heldTrackIds.mockReturnValue(['t1']);
      adapter.setTracks([makeTrack('t1', [clip])]);

      // Callback fires — resets isPlaying (not stale, same playout)
      callback();
      expect(adapter.isPlaying()).toBe(false);
    });

    it('delegates init to playout.init', async () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      await adapter.init();

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.init).toHaveBeenCalled();
    });
  });

  describe('pause', () => {
    it('delegates to playout.pause and sets isPlaying false', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.play(0);
      adapter.pause();

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.pause).toHaveBeenCalled();
      expect(adapter.isPlaying()).toBe(false);
    });
  });

  describe('stop', () => {
    it('delegates to playout.stop and sets isPlaying false', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.play(0);
      adapter.stop();

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.stop).toHaveBeenCalled();
      expect(adapter.isPlaying()).toBe(false);
    });
  });

  describe('seek', () => {
    it('delegates to playout.seekTo', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.seek(2.5);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.seekTo).toHaveBeenCalledWith(2.5);
    });

    // The sources are on the audio context's clock: a Transport moved alone
    // leaves them playing where they were.
    it('while playing, plays from the new position, with no end', () => {
      const adapter = createToneAdapter();
      const playout = vi.mocked(TonePlayout).mock.results[0].value;
      adapter.play(1, 3);
      adapter.seek(2.5);
      expect(playout.play).toHaveBeenLastCalledWith(0.1, 2.5);
      expect(playout.seekTo).not.toHaveBeenCalled();
      expect(adapter.isPlaying()).toBe(true);
    });

    it('while playing, a refused seek leaves the adapter not playing', () => {
      const adapter = createToneAdapter();
      const playout = vi.mocked(TonePlayout).mock.results[0].value;
      adapter.play(1);
      playout.play.mockImplementationOnce(() => {
        throw new Error('refused');
      });
      expect(() => adapter.seek(2.5)).toThrow('refused');
      expect(adapter.isPlaying()).toBe(false);
    });
  });

  describe('setPlayEnd', () => {
    it('moves the end of the play that runs, and does not play again', () => {
      const adapter = createToneAdapter();
      const playout = vi.mocked(TonePlayout).mock.results[0].value;
      adapter.play(1, 3);
      adapter.setPlayEnd!(5);
      adapter.setPlayEnd!();
      expect(playout.setPlayEnd.mock.calls).toEqual([[5], [undefined]]);
      expect(playout.play).toHaveBeenCalledTimes(1);
    });

    it('does nothing while nothing plays', () => {
      const adapter = createToneAdapter();
      const playout = vi.mocked(TonePlayout).mock.results[0].value;
      adapter.setPlayEnd!(5);
      adapter.play(1, 3);
      adapter.pause();
      adapter.setPlayEnd!(5);
      expect(playout.setPlayEnd).not.toHaveBeenCalled();
    });
  });

  describe('getCurrentTime', () => {
    it('delegates to playout.getCurrentTime', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      (mockInstance.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(3.5);

      expect(adapter.getCurrentTime()).toBe(3.5);
    });
  });

  describe('track controls', () => {
    it('delegates setMasterVolume to playout.setMasterGain', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setMasterVolume(0.75);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.setMasterGain).toHaveBeenCalledWith(0.75);
    });

    it('delegates setTrackMute', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackMute('t1', true);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.setMute).toHaveBeenCalledWith('t1', true);
    });

    it('delegates setTrackSolo', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackSolo('t1', true);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.setSolo).toHaveBeenCalledWith('t1', true);
    });

    it('delegates setTrackVolume to track.setVolume', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackVolume('t1', 0.5);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.getTrack).toHaveBeenCalledWith('t1');
      const mockTrack = mockInstance.getTrack.mock.results[0].value;
      expect(mockTrack.setVolume).toHaveBeenCalledWith(0.5);
    });

    it('delegates setTrackPan to track.setPan', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackPan('t1', -0.5);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.getTrack).toHaveBeenCalledWith('t1');
      const mockTrack = mockInstance.getTrack.mock.results[0].value;
      expect(mockTrack.setPan).toHaveBeenCalledWith(-0.5);
    });

    // A track is one playout track under its own id (#756). There is no
    // companion id for any control to forward to.
    describe('one playout track per track', () => {
      function everyIdTouched(instance: Record<string, ReturnType<typeof vi.fn>>): string[] {
        return [
          'getTrack',
          'setMute',
          'setSolo',
          'removeTrack',
          'takeOutTrack',
          'resumeTrackMidPlayback',
        ].flatMap((method) => instance[method].mock.calls.map((call) => String(call[0])));
      }

      it.each(['audio', 'midi'] as const)('controls of a %s track address only its id', (kind) => {
        const adapter = createToneAdapter();
        const clip =
          kind === 'midi'
            ? makeMidiClip({ id: 'c1', startSample: 0, durationSamples: 44100 })
            : makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
        const track = makeTrack('t1', [clip]);
        adapter.setTracks([track]);
        adapter.play(0);

        adapter.setTrackMute('t1', true);
        adapter.setTrackSolo('t1', true);
        adapter.setTrackVolume('t1', 0.5);
        adapter.setTrackPan('t1', 0.25);
        adapter.updateTrack!('t1', track);
        adapter.setTracks([track]);
        adapter.removeTrack!('t1');

        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
        const ids = everyIdTouched(instance);
        expect(ids.length).toBeGreaterThan(0);
        expect(ids.filter((id) => id !== 't1')).toEqual([]);
      });

      it('a MIDI track runs the track effects closure itself', () => {
        const effects = vi.fn();
        const adapter = createToneAdapter({ trackEffects: () => effects });
        adapter.setTracks([
          makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
        ]);

        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
        expect(instance.addMidiTrack.mock.calls[0][0].effects).toBe(effects);
        expect(instance.addTrack).not.toHaveBeenCalled();
      });

      it('builds from the kind, not from the clips: an audio track never builds a MIDI track', () => {
        const adapter = createToneAdapter();
        // A track the engine would have rejected: the adapter follows `kind`.
        adapter.setTracks([
          makeTrack(
            't1',
            [
              makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 }),
              makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 }),
            ],
            'audio'
          ),
        ]);

        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
        expect(instance.addTrack).toHaveBeenCalledTimes(1);
        expect(instance.addTrack.mock.calls[0][0].clips).toHaveLength(1);
        expect(instance.addMidiTrack).not.toHaveBeenCalled();
      });

      it('updateTrack on a MIDI track rebuilds it without trying a clip-level audio update', () => {
        const adapter = createToneAdapter();
        const track = makeTrack('t1', [
          makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 }),
        ]);
        adapter.setTracks([track]);
        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;

        adapter.updateTrack!('t1', track);

        expect(instance.replaceTrackClips).not.toHaveBeenCalled();
        expect(instance.takeOutTrack).toHaveBeenCalledWith('t1');
        expect(instance.addMidiTrack).toHaveBeenCalledTimes(2);
      });

      it('updateTrack removes a MIDI track whose last clip was deleted', () => {
        const adapter = createToneAdapter();
        adapter.setTracks([
          makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
        ]);
        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;

        adapter.updateTrack!('t1', makeTrack('t1', [], 'midi'));

        expect(instance.takeOutTrack).toHaveBeenCalledWith('t1');
        expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);
      });
    });
  });

  describe('setLoop', () => {
    it('a tempo change gives Tone.js the loop where its beats are now', async () => {
      const adapter = createToneAdapter();
      const engine = new EditorEngine({ adapter });
      await engine.init();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      engine.setLoopRegion(2, 2.6);
      engine.setLoopEnabled(true);
      engine.setTempo(140);
      const { results } = vi.mocked(TonePlayout).mock;
      const playout = vi.mocked(results[results.length - 1].value as TonePlayout);
      const [enabled, start, end] = playout.setLoop.mock.lastCall!;
      expect(enabled).toBe(true);
      expect(start).toBeCloseTo((2 * 120) / 140, 8);
      expect(end).toBeCloseTo((2.6 * 120) / 140, 8);
      expect(engine.getState()).toMatchObject({ loopStart: start, loopEnd: end });
    });

    it('several tempos: the clips and the loop are given to Tone.js in the seconds of their beats', () => {
      const arrangement = createArrangement();
      const engine = new EditorEngine({
        adapter: createToneAdapter(),
        arrangement,
        audioTimebase: 'ticks',
      });
      arrangement.setTracks([
        makeTrack('t1', [
          makeClip({ id: 'c1', startSample: 44100, durationSamples: 4410 }), // beat 2
          makeClip({ id: 'c2', startSample: 44100 * 4, durationSamples: 4410 }), // beat 8
        ]),
      ]);
      engine.setLoopRegion(1, 4);
      const time: MusicalTime = {
        tempos: [
          { tick: 0, bpm: 120 },
          { tick: 192 * 4, bpm: 60 },
          { tick: 192 * 10, bpm: 90, interpolation: 'linear' },
        ],
        meters: [
          { tick: 0, numerator: 4, denominator: 4 },
          { tick: 192 * 8, numerator: 3, denominator: 4 },
        ],
      };
      arrangement.setMusicalTime(time);
      const { ticksToSeconds } = tempoOf(time, 192);
      const { results } = vi.mocked(TonePlayout).mock;
      const playout = vi.mocked(results[results.length - 1].value as TonePlayout);
      const { track, clips } = playout.addTrack.mock.lastCall![0];
      const starts = clips!.map((clip) => track.startTime + clip.startTime);
      [1, ticksToSeconds(192 * 8)].forEach((at, i) => expect(starts[i]).toBeCloseTo(at, 8));
      const [, start, end] = playout.setLoop.mock.lastCall!;
      expect(start).toBeCloseTo(1, 8);
      expect(end).toBeCloseTo(ticksToSeconds(192 * 8), 8);
      expect(arrangement.musicalTime).toMatchObject(time);
      engine.dispose();
    });

    describe('a note is at the seconds of its beat', () => {
      const note = (startBeat: number) => ({
        midi: 60,
        name: 'C4',
        startBeat,
        durationBeats: 0.5,
        velocity: 1,
      });
      /** The two beats of the clip are 1.5 s long either way round: only the notes move. */
      const tempos = (first: number, then: number): MusicalTime => ({
        ppqn: 192,
        tempos: [
          { tick: 0, bpm: first },
          { tick: 192, bpm: then },
        ],
        meters: [],
      });
      const setup = () => {
        const adapter = createToneAdapter();
        const arrangement = createArrangement({ musicalTime: tempos(120, 60) });
        const engine = new EditorEngine({ adapter, arrangement });
        const midiNotes = [note(0), note(1)];
        const clip = createMidiClip({ midiNotes, startTick: 0, durationTicks: 384 });
        arrangement.setTracks([{ ...makeTrack('t1', [], 'midi'), clips: [clip] }]);
        const { results } = vi.mocked(TonePlayout).mock;
        const playout = vi.mocked(results[results.length - 1].value as TonePlayout);
        return { adapter, arrangement, engine, playout };
      };
      type Subject = ReturnType<typeof setup>;
      const played = ({ playout }: Subject) =>
        playout.addMidiTrack.mock.lastCall![0].clips[0].notes.map((n) => [n.start, n.duration]);

      it('also after a tempo change that leaves the clip where it is', () => {
        const subject = setup();
        const [clip] = subject.arrangement.getTracks()[0].clips;
        expect(played(subject)).toEqual([
          [0, 0.25],
          [0.5, 0.5],
        ]);
        subject.arrangement.setMusicalTime(tempos(60, 120));
        const [moved] = subject.arrangement.getTracks()[0].clips;
        expect([moved.start, moved.duration]).toEqual([clip.start, clip.duration]);
        expect(played(subject)).toEqual([
          [0, 0.5],
          [1, 0.25],
        ]);
      });

      it('and an export has them there, at the tempo of now', () => {
        const { adapter, arrangement } = setup();
        const end = () => {
          const { clips } = arrangement.getTracks()[0];
          const track = makeTrack('t1', clips as TrackClip[]);
          return adapter.prepareMidiRender!(track)!.endTime;
        };
        expect(end()).toBe(2); // Beat 1.5 is 1 s, and a synth fades out in 1 s.
        arrangement.setMusicalTime(tempos(60, 120));
        expect(end()).toBe(2.25);
      });

      it('and an adapter the engine has let go of keeps them', () => {
        const subject = setup();
        subject.arrangement.setMusicalTime(tempos(60, 120));
        const before = played(subject);
        subject.adapter.setMusicalTime!(null);
        subject.adapter.setTracks([
          makeTrack('t1', [...(subject.arrangement.getTracks()[0].clips as MidiClip[])]),
        ]);
        expect(played(subject)).toEqual(before);
      });

      it('at 120 bpm for an adapter that is told no tempo', () => {
        const adapter = createToneAdapter();
        const clip = makeMidiClip({ id: 'm', startSample: 0, durationSamples: 88200 });
        adapter.setTracks([makeTrack('t1', [{ ...clip, midiNotes: [note(1)] }])]);
        const { results } = vi.mocked(TonePlayout).mock;
        const playout = vi.mocked(results[results.length - 1].value as TonePlayout);
        expect(playout.addMidiTrack.mock.lastCall![0].clips[0].notes[0].start).toBe(0.5);
      });
    });

    it('random tempos: every clip and the loop are where the arrangement has them', () => {
      let state = 5;
      const pick = (below: number) => (state = (state * 48271) % 2147483647) % below;
      for (let run = 0; run < 60; run++) {
        const arrangement = createArrangement();
        const engine = new EditorEngine({
          adapter: createToneAdapter(),
          arrangement,
          audioTimebase: 'ticks',
        });
        const { results } = vi.mocked(TonePlayout).mock;
        const playout = vi.mocked(results[results.length - 1].value as TonePlayout);
        const beats = [0, 1 + pick(8), 12 + pick(30)];
        arrangement.setTracks([
          makeTrack(
            't1',
            beats.map((beat, i) =>
              makeClip({ id: `c${i}`, startSample: beat * 22050, durationSamples: 441 })
            )
          ),
        ]);
        engine.setLoopRegion(beats[1] / 2, beats[2] / 2);
        for (let step = 0; step < 8; step++) {
          let tick = 0;
          const tempos = Array.from({ length: 1 + pick(5) }, (_, i) => ({
            tick: i === 0 ? 0 : (tick += 1 + pick(2000)),
            bpm: 40 + pick(200),
            interpolation: (['step', 'linear', { type: 'curve', slope: 0.3 }] as const)[pick(3)],
          }));
          if (pick(3) > 0) arrangement.setMusicalTime({ tempos, meters: [] });
          else if (pick(2) === 0) engine.setTempo(40 + pick(200), pick(3000));
          else {
            engine.play();
            engine.pause();
          }
          const { ticksToSeconds } = tempoOf(arrangement.musicalTime, 192);
          const at = beats.map((beat) => ticksToSeconds(beat * 192));
          const { track, clips } = playout.addTrack.mock.lastCall![0];
          clips!.forEach((clip, i) =>
            expect(track.startTime + clip.startTime, `run ${run}, step ${step}`).toBeCloseTo(
              at[i],
              7
            )
          );
          const [, start, end] = playout.setLoop.mock.lastCall!;
          expect(start, `run ${run}, step ${step}`).toBeCloseTo(at[1], 7);
          expect(end, `run ${run}, step ${step}`).toBeCloseTo(at[2], 7);
        }
        engine.dispose();
      }
    });

    it('delegates to playout.setLoop', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setLoop(true, 1.0, 3.0);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
    });

    it('is safe to call without setTracks', () => {
      const adapter = createToneAdapter();
      expect(() => adapter.setLoop(true, 0, 5)).not.toThrow();
    });

    it('preserves loop state across incremental setTracks', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });

      adapter.setTracks([makeTrack('t1', [clip])]);
      adapter.setLoop(true, 2.0, 6.0);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.heldTrackIds.mockReturnValue(['t1']);

      // Incremental update — same playout, loop state persists
      adapter.setTracks([makeTrack('t2', [clip])]);

      // Same instance — setLoop was called originally, no re-apply needed
      // (playout persists, Transport keeps its loop config)
      expect(instance.dispose).not.toHaveBeenCalled();
    });
  });

  describe('audioInitialized persistence', () => {
    it('playout stays initialized across incremental setTracks', async () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });

      adapter.setTracks([makeTrack('t1', [clip])]);
      await adapter.init();

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.init).toHaveBeenCalled();

      // Incremental update — no new playout, no re-init needed
      instance.heldTrackIds.mockReturnValue(['t1']);
      adapter.setTracks([makeTrack('t2', [clip])]);

      // Only one TonePlayout instance was ever created
      expect((TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results).toHaveLength(1);
    });

    it('incremental setTracks does not require init', () => {
      const adapter = createToneAdapter();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });

      adapter.setTracks([makeTrack('t1', [clip])]);
      // No init() call

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.heldTrackIds.mockReturnValue(['t1']);
      adapter.setTracks([makeTrack('t2', [clip])]);

      // Same playout, no re-init
      expect((TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results).toHaveLength(1);
    });
  });

  describe('play guards', () => {
    it('play() before setTracks works (playout created eagerly)', () => {
      const adapter = createToneAdapter();
      adapter.play(0);
      expect(adapter.isPlaying()).toBe(true);
    });
  });

  describe('dispose', () => {
    it('disposes playout', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.dispose();

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.dispose).toHaveBeenCalled();
    });

    it('is safe to call without setTracks', () => {
      const adapter = createToneAdapter();
      expect(() => adapter.dispose()).not.toThrow();
    });
  });

  describe('addTrack (incremental)', () => {
    it('adds a track to existing playout without rebuilding', () => {
      const adapter = createToneAdapter();
      const clip1 = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip1])]);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      expect(mockInstance.addTrack).toHaveBeenCalledTimes(1);

      // Incrementally add a second track
      const clip2 = makeClip({ id: 'c2', startSample: 0, durationSamples: 22050 });
      adapter.addTrack!(makeTrack('t2', [clip2]));

      // addTrack called twice total (once from setTracks, once from addTrack)
      expect(mockInstance.addTrack).toHaveBeenCalledTimes(2);
      // applyInitialSoloState called on addTrack
      expect(mockInstance.applyInitialSoloState).toHaveBeenCalled();

      const addTrackArg = mockInstance.addTrack.mock.calls[1][0];
      expect(addTrackArg.track.id).toBe('t2');
    });

    it('does not create a new TonePlayout instance', () => {
      const adapter = createToneAdapter();
      const clip1 = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [clip1])]);

      // One TonePlayout created by setTracks
      expect(TonePlayout).toHaveBeenCalledTimes(1);

      const clip2 = makeClip({ id: 'c2', startSample: 0, durationSamples: 22050 });
      adapter.addTrack!(makeTrack('t2', [clip2]));

      // Still only one TonePlayout — no rebuild
      expect(TonePlayout).toHaveBeenCalledTimes(1);
    });

    it('addTrack works before setTracks (playout created eagerly)', () => {
      const adapter = createToneAdapter();

      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });

      expect(() => adapter.addTrack!(makeTrack('t1', [clip]))).not.toThrow();
    });
  });

  describe('pan law (#669, #684)', () => {
    it('updateTrack: a track that carries no law is sent with the law of its clips', () => {
      const adapter = createToneAdapter();
      const mono = makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([makeTrack('t1', [mono])]);
      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.replaceTrackClips.mockReturnValue(true);

      // No law on the track (no arrangement): a stereo clip joining decides, as before #684.
      const stereo = makeClip({
        id: 'a2',
        startSample: 44100,
        durationSamples: 44100,
        audioBuffer: { numberOfChannels: 2, duration: 1, sampleRate: 44100 } as AudioBuffer,
      });
      adapter.updateTrack!('t1', makeTrack('t1', [mono, stereo]));

      expect(instance.replaceTrackClips).toHaveBeenLastCalledWith(
        't1',
        expect.any(Array),
        expect.any(Number),
        'stereo'
      );
    });

    it("updateTrack: the track's own law is sent, whatever its clips", () => {
      const adapter = createToneAdapter();
      const mono = makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 });
      adapter.setTracks([{ ...makeTrack('t1', [mono]), panLaw: 'mono' }]);
      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.replaceTrackClips.mockReturnValue(true);
      const stereo = makeClip({
        id: 'a2',
        startSample: 44100,
        durationSamples: 44100,
        audioBuffer: { numberOfChannels: 2, duration: 1, sampleRate: 44100 } as AudioBuffer,
      });

      adapter.updateTrack!('t1', { ...makeTrack('t1', [mono, stereo]), panLaw: 'mono' });

      expect(instance.replaceTrackClips).toHaveBeenLastCalledWith(
        't1',
        expect.any(Array),
        expect.any(Number),
        'mono'
      );
    });

    describe('setTrackPanLaw', () => {
      const stereoBuffer = { numberOfChannels: 2, duration: 1, sampleRate: 44100 } as AudioBuffer;
      function withToneTrack(
        track: Parameters<ReturnType<typeof createToneAdapter>['setTracks']>[0][number]
      ) {
        const adapter = createToneAdapter();
        adapter.setTracks([track]);
        const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
        const toneTrack = { setVolume: vi.fn(), setPan: vi.fn(), setPanLaw: vi.fn() };
        instance.getTrack.mockReturnValue(toneTrack);
        return { adapter, instance, toneTrack };
      }
      const clip = (audioBuffer?: AudioBuffer) =>
        makeClip({
          id: 'a1',
          startSample: 0,
          durationSamples: 44100,
          ...(audioBuffer && { audioBuffer }),
        });

      it('switches the law of the playout track, and replaces no clips', () => {
        const { adapter, instance, toneTrack } = withToneTrack(makeTrack('t1', [clip()]));

        adapter.setTrackPanLaw!('t1', 'stereo');

        expect(instance.getTrack).toHaveBeenCalledWith('t1');
        expect(toneTrack.setPanLaw).toHaveBeenCalledWith('stereo');
        expect(instance.replaceTrackClips).not.toHaveBeenCalled();
      });

      it("'auto' takes the law from the clips of the track it was last sent", () => {
        const { adapter, toneTrack } = withToneTrack(makeTrack('t1', [clip(stereoBuffer)]));

        adapter.setTrackPanLaw!('t1', 'mono');
        adapter.setTrackPanLaw!('t1', 'auto');

        expect(toneTrack.setPanLaw.mock.calls).toEqual([['mono'], ['stereo']]);
      });

      it('does nothing for an id it does not hold', () => {
        const { adapter, instance, toneTrack } = withToneTrack(makeTrack('t1', [clip()]));
        instance.getTrack.mockClear();

        expect(() => adapter.setTrackPanLaw!('nope', 'stereo')).not.toThrow();

        expect(toneTrack.setPanLaw).not.toHaveBeenCalled();
      });

      it('does nothing for a playout track that has no law to set (a MIDI track)', () => {
        const adapter = createToneAdapter();
        adapter.setTracks([
          makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
        ]);
        // The default mock track has setVolume and setPan only, as a MidiToneTrack has no setPanLaw.
        expect(() => adapter.setTrackPanLaw!('t1', 'stereo')).not.toThrow();
      });

      it('does nothing before any track was sent', () => {
        expect(() => createToneAdapter().setTrackPanLaw!('t1', 'stereo')).not.toThrow();
      });
    });

    it("setTracks: a track is built with its own law, or the law of its clips for 'auto'", () => {
      const adapter = createToneAdapter();
      const stereo = makeClip({
        id: 'a1',
        startSample: 0,
        durationSamples: 44100,
        audioBuffer: { numberOfChannels: 2, duration: 1, sampleRate: 44100 } as AudioBuffer,
      });
      adapter.setTracks([
        { ...makeTrack('t1', [stereo]), panLaw: 'mono' },
        { ...makeTrack('t2', [stereo]), panLaw: 'auto' },
      ]);
      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;

      const laws = instance.addTrack.mock.calls.map(
        ([options]: [{ panLaw: string }]) => options.panLaw
      );
      expect(laws).toEqual(['mono', 'stereo']);
    });
  });

  describe('audioContext', () => {
    it('exposes the global audio context', () => {
      const adapter = createToneAdapter();
      expect(adapter.audioContext).toBeDefined();
      expect(adapter.audioContext!.sampleRate).toBe(48000);
    });
  });

  describe('lookAhead', () => {
    it('exposes the Tone Context lookAhead so consumers can align the playhead with audible output', () => {
      const adapter = createToneAdapter();
      expect(adapter.lookAhead).toBe(0.1);
    });
  });

  describe('output latency', () => {
    /** The adapter on Tone's context, whose own (raw) context is this. */
    function adapterOn(raw: object) {
      const context = { sampleRate: 48000, ...raw } as unknown as AudioContext;
      vi.mocked(getGlobalAudioContext).mockReturnValue(context);
      return createToneAdapter();
    }

    it('reads what the browser says from the context under the wrapper, each time', () => {
      const under = { outputLatency: 0 };
      const adapter = adapterOn({ _nativeAudioContext: under });
      expect(adapter.contextOutputLatency).toBe(0);
      under.outputLatency = 0.024;
      expect(adapter.contextOutputLatency).toBe(0.024);
    });

    it('a context that reports it itself (native mode) is read first', () => {
      const adapter = adapterOn({
        outputLatency: 0.03,
        _nativeAudioContext: { outputLatency: 0.5 },
      });
      expect(adapter.contextOutputLatency).toBe(0.03);
    });

    it.each([
      ['no context under it', {}],
      ['a browser that reports none', { _nativeAudioContext: {} }],
      ['a field that holds something else', { _nativeAudioContext: null }],
    ])('is 0 with %s', (_name, raw) => {
      expect(adapterOn(raw).contextOutputLatency).toBe(0);
    });

    it('keeps what the app gives apart: options, then set and taken away at any time', () => {
      expect(createToneAdapter().outputLatency).toBeUndefined();
      expect(createToneAdapter().roundTripLatency).toBeUndefined();
      const adapter = createToneAdapter({ outputLatency: 0.2, roundTripLatency: 0.25 });
      expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([0.2, 0.25]);
      adapter.outputLatency = 0.03;
      adapter.roundTripLatency = undefined;
      expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([0.03, undefined]);
      adapter.outputLatency = undefined;
      adapter.roundTripLatency = 0.05;
      expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([undefined, 0.05]);
    });

    it('null options are none, as in plain JavaScript', () => {
      const adapter = createToneAdapter(null as unknown as undefined);
      expect([adapter.outputLatency, adapter.roundTripLatency]).toEqual([undefined, undefined]);
    });

    it('refuses one that is no latency, naming itself', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createToneAdapter({ roundTripLatency: -1 });
      expect(adapter.roundTripLatency).toBeUndefined();
      expect(warn.mock.calls).toEqual([
        [expect.stringContaining('createToneAdapter: roundTripLatency must be')],
      ]);
      warn.mockRestore();
    });
  });

  describe('ppqn', () => {
    it('defaults to 192', () => {
      const adapter = createToneAdapter();
      expect(adapter.ppqn).toBe(192);
    });

    it('uses custom ppqn from options', () => {
      const adapter = createToneAdapter({ ppqn: 960 });
      expect(adapter.ppqn).toBe(960);
    });

    it('takes 1 and 2^53 - 1, and reads a null ppqn as not given', () => {
      expect(createToneAdapter({ ppqn: 1 }).ppqn).toBe(1);
      expect(createToneAdapter({ ppqn: Number.MAX_SAFE_INTEGER }).ppqn).toBe(
        Number.MAX_SAFE_INTEGER
      );
      expect(createToneAdapter({ ppqn: null as unknown as number }).ppqn).toBe(192);
    });

    // The rule and the error of the native Transport (core's meterProblem): both
    // shipped adapters refuse the same ppqn the same way (#1147).
    it.each([0, -1, 1.5, NaN, Infinity, 2 ** 53, '960'])(
      'throws for a ppqn core refuses (%s), before building anything',
      (ppqn) => {
        vi.mocked(TonePlayout).mockClear();
        vi.mocked(getGlobalContext).mockClear();
        expect(() => createToneAdapter({ ppqn: ppqn as number })).toThrow(
          new Error(
            '[waveform-playlist] createToneAdapter: ppqn must be a whole number from 1 to 2^53 - 1, got ' +
              (typeof ppqn === 'string' ? 'the string "960"' : String(ppqn))
          )
        );
        expect(TonePlayout).not.toHaveBeenCalled();
        expect(getGlobalContext).not.toHaveBeenCalled();
      }
    );
  });

  describe('setSoundFontCache', () => {
    it('upgrades existing MIDI tracks from PolySynth to soundfont', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);

      adapter.setSoundFontCache(loadedCache);

      expect(instance.takeOutTrack).toHaveBeenCalledWith('t1');
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
      expect(instance.addSoundFontTrack.mock.calls[0][0].soundFontCache).toBe(loadedCache);
      expect(instance.applyInitialSoloState).toHaveBeenCalled();
    });

    it('leaves audio tracks untouched when swapping', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('audio', [makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 })]),
        makeTrack('midi', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addTrack).toHaveBeenCalledTimes(1);

      adapter.setSoundFontCache(loadedCache);

      // Audio track was not removed or re-added
      expect(instance.addTrack).toHaveBeenCalledTimes(1);
      expect(instance.takeOutTrack).not.toHaveBeenCalledWith('audio');
      expect(instance.takeOutTrack).toHaveBeenCalledWith('midi');
    });

    it('reverts to PolySynth when called with undefined', () => {
      const adapter = createToneAdapter({ soundFontCache: loadedCache });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);

      adapter.setSoundFontCache(undefined);

      expect(instance.takeOutTrack).toHaveBeenCalledWith('t1');
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);
    });

    it('is a no-op when effective routing is unchanged (same loaded cache)', () => {
      const adapter = createToneAdapter({ soundFontCache: loadedCache });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.takeOutTrack.mockClear();
      instance.addSoundFontTrack.mockClear();
      instance.applyInitialSoloState.mockClear();

      adapter.setSoundFontCache(loadedCache);

      expect(instance.takeOutTrack).not.toHaveBeenCalled();
      expect(instance.addSoundFontTrack).not.toHaveBeenCalled();
      expect(instance.applyInitialSoloState).not.toHaveBeenCalled();
    });

    it('rebuilds when the SAME cache object finishes loading late', () => {
      // The late-load race: cache passed at creation, tracks added before load completes
      const lateCache = { isLoaded: false } as unknown as SoundFontCache;
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createToneAdapter({ soundFontCache: lateCache });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      warnSpy.mockRestore();

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);

      // load() completes — same object, isLoaded flips
      (lateCache as unknown as { isLoaded: boolean }).isLoaded = true;
      adapter.setSoundFontCache(lateCache);

      expect(instance.takeOutTrack).toHaveBeenCalledWith('t1');
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
    });

    it('resumes mid-playback when swapping during playback', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.play(0);

      adapter.setSoundFontCache(loadedCache);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.resumeTrackMidPlayback).toHaveBeenCalledWith('t1');
    });

    it('rebuilt track reflects volume/mute changes made before the swap', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackVolume('t1', 0.5);
      adapter.setTrackMute('t1', true);

      adapter.setSoundFontCache(loadedCache);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      const arg = instance.addSoundFontTrack.mock.calls[0][0];
      expect(arg.track.gain).toBe(0.5);
      expect(arg.track.muted).toBe(true);
    });

    it('does not rebuild tracks removed via removeTrack', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.removeTrack!('t1');

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.takeOutTrack.mockClear();

      adapter.setSoundFontCache(loadedCache);

      expect(instance.takeOutTrack).not.toHaveBeenCalled();
      expect(instance.addSoundFontTrack).not.toHaveBeenCalled();
    });

    it('is safe to call before setTracks and applies on later adds', () => {
      const adapter = createToneAdapter();
      expect(() => adapter.setSoundFontCache(loadedCache)).not.toThrow();

      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
      expect(instance.addMidiTrack).not.toHaveBeenCalled();
    });

    it('is safe to call after dispose (stores only)', () => {
      const adapter = createToneAdapter();
      adapter.dispose();
      expect(() => adapter.setSoundFontCache(loadedCache)).not.toThrow();
    });

    it('rebuilt track reflects pan/solo changes made before the swap', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.setTrackPan('t1', -0.5);
      adapter.setTrackSolo('t1', true);

      adapter.setSoundFontCache(loadedCache);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      const arg = instance.addSoundFontTrack.mock.calls[0][0];
      expect(arg.track.stereoPan).toBe(-0.5);
      expect(arg.track.soloed).toBe(true);
    });

    it('upgrades every MIDI track in one swap, with a single solo-state reapply', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('m1', [makeMidiClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
        makeTrack('audio', [makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 })]),
        makeTrack('m2', [makeMidiClip({ id: 'c2', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.applyInitialSoloState.mockClear();

      adapter.setSoundFontCache(loadedCache);

      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(2);
      const swappedIds = instance.addSoundFontTrack.mock.calls.map(
        (call: [{ track: { id: string } }]) => call[0].track.id
      );
      expect(swappedIds).toEqual(['m1', 'm2']);
      expect(instance.addTrack).toHaveBeenCalledTimes(1);
      expect(instance.takeOutTrack).not.toHaveBeenCalledWith('audio');
      expect(instance.applyInitialSoloState).toHaveBeenCalledTimes(1);
    });

    it('warns and does not rebuild when the cache is not loaded (effective routing unchanged)', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.takeOutTrack.mockClear();
      instance.addMidiTrack.mockClear();
      instance.applyInitialSoloState.mockClear();

      adapter.setSoundFontCache(unloadedCache);

      expect(instance.takeOutTrack).not.toHaveBeenCalled();
      expect(instance.addMidiTrack).not.toHaveBeenCalled();
      expect(instance.addSoundFontTrack).not.toHaveBeenCalled();
      expect(instance.applyInitialSoloState).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('not'));
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Await cache.load()'));
      warnSpy.mockRestore();
    });

    it('isolates a per-track failure: remaining tracks still swap and solo state reapplies', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('m1', [makeMidiClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
        makeTrack('m2', [makeMidiClip({ id: 'c2', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      instance.takeOutTrack.mockImplementationOnce(() => {
        throw new Error('cross-context connect failure');
      });

      expect(() => adapter.setSoundFontCache(loadedCache)).not.toThrow();

      // m1 failed (caught + warned); m2 still upgraded; solo state reapplied
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
      expect(instance.addSoundFontTrack.mock.calls[0][0].track.id).toBe('m2');
      expect(instance.applyInitialSoloState).toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining('SoundFont swap failed for track')
      );
      warnSpy.mockRestore();
    });

    it('defaults programNumber to 0 when the clip has no midiProgram', () => {
      const adapter = createToneAdapter({ soundFontCache: loadedCache });
      adapter.setTracks([
        makeTrack('t1', [
          makeMidiClip({
            id: 'm1',
            startSample: 0,
            durationSamples: 44100,
            midiProgram: undefined,
          }),
        ]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addSoundFontTrack.mock.calls[0][0].programNumber).toBe(0);
    });

    it('upgrades tracks added via addTrack (incremental path)', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeClip({ id: 'a1', startSample: 0, durationSamples: 44100 })]),
      ]);
      adapter.addTrack!(
        makeTrack('t2', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })])
      );

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);

      adapter.setSoundFontCache(loadedCache);

      expect(instance.takeOutTrack).toHaveBeenCalledWith('t2');
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
    });

    it('rebuilds from the updated clips after updateTrack then swap', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const updated = makeTrack('t1', [
        makeMidiClip({ id: 'm1', startSample: 88200, durationSamples: 44100 }),
      ]);
      adapter.updateTrack!('t1', updated);

      adapter.setSoundFontCache(loadedCache);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      const arg = instance.addSoundFontTrack.mock.calls[0][0];
      // 88200 samples @44100Hz = 2s — proves the post-update snapshot was used
      expect(arg.track.startTime).toBe(2);
    });
  });

  describe('soundfont routing', () => {
    it('routes MIDI tracks to addSoundFontTrack when cache is loaded at creation', () => {
      const adapter = createToneAdapter({ soundFontCache: loadedCache });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addSoundFontTrack).toHaveBeenCalledTimes(1);
      expect(instance.addMidiTrack).not.toHaveBeenCalled();

      const arg = instance.addSoundFontTrack.mock.calls[0][0];
      expect(arg.track.id).toBe('t1');
      expect(arg.programNumber).toBe(5);
      expect(arg.isPercussion).toBe(false);
      expect(arg.soundFontCache).toBe(loadedCache);
    });

    it('sets isPercussion for MIDI channel 9', () => {
      const adapter = createToneAdapter({ soundFontCache: loadedCache });
      adapter.setTracks([
        makeTrack('t1', [
          makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100, midiChannel: 9 }),
        ]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addSoundFontTrack.mock.calls[0][0].isPercussion).toBe(true);
    });

    it('falls back to addMidiTrack when no cache is provided', () => {
      const adapter = createToneAdapter();
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);
      expect(instance.addSoundFontTrack).not.toHaveBeenCalled();
    });

    it('falls back to addMidiTrack (with warning) when cache is not loaded', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createToneAdapter({ soundFontCache: unloadedCache });
      adapter.setTracks([
        makeTrack('t1', [makeMidiClip({ id: 'm1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const instance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0].value;
      expect(instance.addMidiTrack).toHaveBeenCalledTimes(1);
      expect(instance.addSoundFontTrack).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('SoundFont not loaded'));
      warnSpy.mockRestore();
    });
  });

  describe('isToneAdapter', () => {
    it('narrows createToneAdapter output', () => {
      const adapter = createToneAdapter();
      expect(isToneAdapter(adapter)).toBe(true);
    });

    it('rejects null and undefined', () => {
      expect(isToneAdapter(null)).toBe(false);
      expect(isToneAdapter(undefined)).toBe(false);
    });

    it('rejects adapters without the soundfont capability', () => {
      const bare = { play: vi.fn(), pause: vi.fn() } as unknown as PlayoutAdapter;
      expect(isToneAdapter(bare)).toBe(false);
    });
  });

  describe('adapter.transport (effects hooks)', () => {
    it('is structurally compatible with dawcore EffectsTransportLike', () => {
      // Copied verbatim from packages/dawcore/src/effects/effects-manager.ts —
      // guards against the wrong-method-name trap (root CLAUDE.md pattern #11).
      interface EffectsTransportLike {
        connectTrackEffects(trackId: string, input: AudioNode, output: AudioNode): void;
        disconnectTrackEffects(trackId: string): void;
        connectMasterOutput(node: AudioNode): void;
        disconnectMasterOutput(): void;
        readonly masterOutputNode: AudioNode;
      }
      vi.mocked(isNativeGlobalContext).mockReturnValue(true);
      const adapter = createToneAdapter();
      const t: EffectsTransportLike = adapter.transport; // compile-time check
      expect(typeof t.connectTrackEffects).toBe('function');
    });

    it('delegates hooks to the playout when native mode is on', () => {
      vi.mocked(isNativeGlobalContext).mockReturnValue(true);
      const adapter = createToneAdapter();
      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const node = {} as AudioNode;

      const output = { name: 'out' } as unknown as AudioNode;
      adapter.transport.connectTrackEffects('t1', node, output);
      expect(mockInstance.connectTrackEffects).toHaveBeenCalledWith('t1', node, output);

      adapter.transport.connectMasterOutput(node);
      expect(mockInstance.connectMasterOutput).toHaveBeenCalledWith(node);

      expect(adapter.transport.masterOutputNode).toBe(mockInstance.masterBusInputNode);

      adapter.transport.disconnectTrackEffects('t1');
      adapter.transport.disconnectMasterOutput();
      expect(mockInstance.disconnectTrackEffects).toHaveBeenCalledWith('t1');
      expect(mockInstance.disconnectMasterOutput).toHaveBeenCalled();
    });

    it('throws a configure-native-context error when the global context is standardized', () => {
      vi.mocked(isNativeGlobalContext).mockReturnValue(false);
      const adapter = createToneAdapter();
      expect(() => adapter.transport.connectMasterOutput({} as AudioNode)).toThrow(
        /configureGlobalContext\(\{ nativeAudioContext: true \}\)/
      );
    });

    it('throws after dispose', () => {
      vi.mocked(isNativeGlobalContext).mockReturnValue(true);
      const adapter = createToneAdapter();
      adapter.dispose();
      expect(() => adapter.transport.connectMasterOutput({} as AudioNode)).toThrow(/dispose/);
    });
  });

  describe('onPlaybackEnded', () => {
    it('fires the subscribed callback when the playout reports completion', () => {
      const adapter = createToneAdapter();
      const ended = vi.fn();
      adapter.onPlaybackEnded!(ended);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const completion = mockInstance.setOnPlaybackComplete.mock.calls.at(-1)![0] as () => void;
      completion();

      expect(ended).toHaveBeenCalledTimes(1);
      expect(adapter.isPlaying()).toBe(false); // internal flag flipped before notifying
    });

    it('null unsubscribes', () => {
      const adapter = createToneAdapter();
      const ended = vi.fn();
      adapter.onPlaybackEnded!(ended);
      adapter.onPlaybackEnded!(null);

      const mockInstance = (TonePlayout as unknown as ReturnType<typeof vi.fn>).mock.results[0]
        .value;
      const completion = mockInstance.setOnPlaybackComplete.mock.calls.at(-1)![0] as () => void;
      completion();

      expect(ended).not.toHaveBeenCalled();
    });

    it('a fresh subscription is correctly wired after a real playout rebuild (dispose + setTracks)', () => {
      // createToneAdapter() eagerly constructs the first TonePlayout, and
      // setTracks() takes the INCREMENTAL path whenever a playout already
      // exists — buildPlayout() only runs when `playout` is null. dispose()
      // is the legitimate way to null it out (and — per the hygiene fix —
      // also clears any prior _onPlaybackEnded subscription), so the next
      // setTracks() call actually rebuilds and exercises the
      // generation-guarded wiring at buildPlayout()'s
      // `playout.setOnPlaybackComplete(...)` (~line 239). Subscribing after
      // the rebuild mirrors how a real consumer resubscribes post-dispose,
      // and still exercises the untested closure wiring: the NEW playout's
      // completion callback must read the CURRENT `_onPlaybackEnded`.
      const adapter = createToneAdapter();

      adapter.dispose();
      adapter.setTracks([]); // playout is null → buildPlayout() runs

      const ended = vi.fn();
      adapter.onPlaybackEnded!(ended);

      const mockCtor = TonePlayout as unknown as ReturnType<typeof vi.fn>;
      expect(mockCtor.mock.results).toHaveLength(2);
      const rebuiltInstance = mockCtor.mock.results[1].value;
      const completion = rebuiltInstance.setOnPlaybackComplete.mock.calls.at(-1)![0] as () => void;
      completion();

      expect(ended).toHaveBeenCalledTimes(1);
    });

    it('a stale completion callback from a superseded rebuild generation is swallowed by the generation guard', () => {
      // The eager (generation-1) playout created by createToneAdapter() wires
      // its completion callback with a hardcoded `_playoutGeneration === 1`
      // check — a DIFFERENT code path from buildPlayout()'s closure-captured
      // `generation === _playoutGeneration` guard (~line 240), which only
      // runs on rebuilds. To exercise THAT guard specifically, force TWO
      // rebuilds: capture the callback registered by the first rebuild
      // (generation 2), then force a second rebuild (generation 3) and fire
      // the now-stale generation-2 callback. Without the guard, this would
      // incorrectly flip isPlaying and fire the current onPlaybackEnded
      // subscriber.
      const adapter = createToneAdapter();
      const mockCtor = TonePlayout as unknown as ReturnType<typeof vi.fn>;

      adapter.dispose();
      adapter.setTracks([]); // rebuild #1 → generation 2, buildPlayout() wiring
      const generation2Instance = mockCtor.mock.results[1].value;
      const staleCompletion = generation2Instance.setOnPlaybackComplete.mock.calls.at(
        -1
      )![0] as () => void;

      adapter.dispose();
      adapter.setTracks([]); // rebuild #2 → generation 3, supersedes generation 2

      const ended = vi.fn();
      adapter.onPlaybackEnded!(ended);
      adapter.play(0);
      expect(adapter.isPlaying()).toBe(true);

      // Fire the stale generation-2 completion callback captured before rebuild #2.
      staleCompletion();

      expect(ended).not.toHaveBeenCalled();
      expect(adapter.isPlaying()).toBe(true);
    });
  });
});
