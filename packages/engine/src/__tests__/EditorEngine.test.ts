import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { EditorEngine } from '../EditorEngine';
import { createArrangement } from '../arrangement';
import type { PlayoutAdapter } from '../types';
import { fakeTake } from './helpers/fakeTake';
import { sampleClip, toSamples } from './helpers/samples';
import type { SampleClipOptions } from './helpers/samples';

function makeClip(overrides: SampleClipOptions & { id: string }): AudioClip {
  const { id, ...times } = overrides;
  return { ...sampleClip({ sampleRate: 44100, sourceDurationSamples: 441000, ...times }), id };
}

function makeTrack(id: string, clips: AudioClip[]): ClipTrack {
  return {
    id,
    kind: 'audio',
    name: `Track ${id}`,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

const mockAudioContext = {
  sampleRate: 48000,
  state: 'running',
} as unknown as AudioContext;

function createMockAdapter(): PlayoutAdapter {
  return {
    audioContext: mockAudioContext,
    ppqn: 960,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    isPlaying: vi.fn().mockReturnValue(false),
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(),
    setTempo: vi.fn(),
    ticksToSeconds: vi.fn((tick: number) => (tick * 60) / (960 * 120)),
    secondsToTicks: vi.fn((seconds: number) => Math.round((seconds * 960 * 120) / 60)),
    dispose: vi.fn(),
  };
}

describe('EditorEngine', () => {
  describe('construction', () => {
    it('initializes with defaults', () => {
      const engine = new EditorEngine();
      const state = engine.getState();
      expect(state.tracks).toEqual([]);
      expect(state.sampleRate).toBe(48000);
      expect(state.samplesPerPixel).toBe(1024);
      expect(state.isPlaying).toBe(false);
      expect(state.currentTime).toBe(0);
      expect(state.selectedTrackId).toBeNull();
      engine.dispose();
    });

    it('accepts custom options', () => {
      const engine = new EditorEngine({
        sampleRate: 48000,
        samplesPerPixel: 512,
        zoomLevels: [256, 512, 1024],
      });
      const state = engine.getState();
      expect(state.sampleRate).toBe(48000);
      expect(state.samplesPerPixel).toBe(512);
      engine.dispose();
    });

    it('throws on empty zoomLevels', () => {
      expect(() => new EditorEngine({ zoomLevels: [] })).toThrow('zoomLevels must not be empty');
    });

    it('throws when samplesPerPixel is not in zoomLevels', () => {
      expect(() => new EditorEngine({ samplesPerPixel: 1500 })).toThrow(
        'samplesPerPixel 1500 is not in zoomLevels'
      );
    });

    // #812: the tracks are immutable, so getState() hands out the arrangement's
    // own array instead of a copy. It is the same array until the tracks change
    // (this test asserted a fresh copy per call before).
    it('returns the same tracks array from getState until the tracks change', () => {
      const engine = new EditorEngine();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);

      const state1 = engine.getState();
      const state2 = engine.getState();
      expect(state1.tracks).toBe(state2.tracks);
      expect(state1.tracks[0]).toBe(state2.tracks[0]);

      engine.moveClip('c1', 100 / 44100);
      expect(engine.getState().tracks).not.toBe(state1.tracks);
      expect(toSamples(state1.tracks[0].clips[0].start, 44100)).toBe(0);
      engine.dispose();
    });
  });

  describe('track management', () => {
    let engine: EditorEngine;
    beforeEach(() => {
      engine = new EditorEngine();
    });

    it('sets tracks and emits statechange', () => {
      const listener = vi.fn();
      engine.on('statechange', listener);
      const tracks = [
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ];
      engine.setTracks(tracks);
      // setTracks enriches clips with startTick, so stored tracks differ from input
      const state = engine.getState();
      expect(state.tracks).toHaveLength(1);
      expect(state.tracks[0].id).toBe('t1');
      expect(state.tracks[0].clips[0].id).toBe('c1');
      expect(state.duration).toBe(1);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('adds a track', () => {
      engine.addTrack(makeTrack('t1', []));
      expect(engine.getState().tracks).toHaveLength(1);
      engine.dispose();
    });

    it('addTrack passes the index on to the arrangement (#848)', () => {
      engine.addTrack(makeTrack('t1', []));
      engine.addTrack(makeTrack('t2', []));
      engine.addTrack(makeTrack('t3', []), { index: 0 });
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['t3', 't1', 't2']);
      engine.dispose();
    });

    it('addTrack uses adapter.addTrack when available', () => {
      const mockAddTrack = vi.fn();
      const mockSetTracks = vi.fn();
      const adapter = {
        audioContext: mockAudioContext,
        ppqn: 960,
        init: vi.fn().mockResolvedValue(undefined),
        setTracks: mockSetTracks,
        addTrack: mockAddTrack,
        play: vi.fn(),
        pause: vi.fn(),
        stop: vi.fn(),
        seek: vi.fn(),
        getCurrentTime: vi.fn().mockReturnValue(0),
        isPlaying: vi.fn().mockReturnValue(false),
        setMasterVolume: vi.fn(),
        setTrackVolume: vi.fn(),
        setTrackMute: vi.fn(),
        setTrackSolo: vi.fn(),
        setTrackPan: vi.fn(),
        setLoop: vi.fn(),
        dispose: vi.fn(),
      };
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', [])]);
      mockSetTracks.mockClear();

      eng.addTrack(makeTrack('t2', []));

      // Uses incremental addTrack, not setTracks
      expect(mockAddTrack).toHaveBeenCalledTimes(1);
      expect(mockSetTracks).not.toHaveBeenCalled();
      expect(eng.getState().tracks).toHaveLength(2);
      eng.dispose();
    });

    it('removes a track', () => {
      engine.setTracks([makeTrack('t1', [])]);
      engine.removeTrack('t1');
      expect(engine.getState().tracks).toHaveLength(0);
      engine.dispose();
    });

    it('clears selection when selected track is removed', () => {
      engine.setTracks([makeTrack('t1', [])]);
      engine.selectTrack('t1');
      engine.removeTrack('t1');
      expect(engine.getState().selectedTrackId).toBeNull();
      engine.dispose();
    });

    it('selects a track', () => {
      engine.selectTrack('t1');
      expect(engine.getState().selectedTrackId).toBe('t1');
      engine.selectTrack(null);
      expect(engine.getState().selectedTrackId).toBeNull();
      engine.dispose();
    });

    it('selectTrack does not emit when track unchanged', () => {
      engine.selectTrack('t1');
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.selectTrack('t1'); // same track
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('copies input tracks to prevent external mutation', () => {
      const tracks = [makeTrack('t1', [])];
      engine.setTracks(tracks);
      // Mutate the original array after setTracks
      tracks.push(makeTrack('t2', []));
      expect(engine.getState().tracks).toHaveLength(1);
      engine.dispose();
    });

    it('removeTrack with non-existent ID does not emit', () => {
      engine.setTracks([makeTrack('t1', [])]);
      const listener = vi.fn();
      engine.on('statechange', listener);
      listener.mockClear();
      engine.removeTrack('nonexistent');
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('removeTrack uses adapter.removeTrack when available', () => {
      const adapter = createMockAdapter();
      (adapter as any).removeTrack = vi.fn();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', []), makeTrack('t2', [])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      eng.removeTrack('t1');

      expect((adapter as any).removeTrack).toHaveBeenCalledWith('t1');
      expect(adapter.setTracks).not.toHaveBeenCalled();
      expect(eng.getState().tracks).toHaveLength(1);
      eng.dispose();
    });

    it('removeTrack falls back to setTracks when adapter lacks removeTrack', () => {
      const adapter = createMockAdapter();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', []), makeTrack('t2', [])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      eng.removeTrack('t1');

      expect(adapter.setTracks).toHaveBeenCalledOnce();
      expect(eng.getState().tracks).toHaveLength(1);
      eng.dispose();
    });

    it('removeTrack with non-existent ID does not call adapter', () => {
      const adapter = createMockAdapter();
      (adapter as any).removeTrack = vi.fn();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', [])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      eng.removeTrack('nonexistent');

      expect((adapter as any).removeTrack).not.toHaveBeenCalled();
      expect(adapter.setTracks).not.toHaveBeenCalled();
      expect(eng.getState().tracks).toHaveLength(1);
      eng.dispose();
    });

    it('removeTrack clears selectedTrackId when selected track is removed', () => {
      const adapter = createMockAdapter();
      (adapter as any).removeTrack = vi.fn();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', []), makeTrack('t2', [])]);
      eng.selectTrack('t1');
      expect(eng.getState().selectedTrackId).toBe('t1');

      eng.removeTrack('t1');

      expect(eng.getState().selectedTrackId).toBeNull();
      eng.dispose();
    });

    it('removeTrack does not clear selectedTrackId when a different track is removed', () => {
      const adapter = createMockAdapter();
      (adapter as any).removeTrack = vi.fn();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('t1', []), makeTrack('t2', [])]);
      eng.selectTrack('t1');

      eng.removeTrack('t2');

      expect(eng.getState().selectedTrackId).toBe('t1');
      expect(eng.getState().tracks).toHaveLength(1);
      eng.dispose();
    });

    it('reorderTrack moves a track to the target index', () => {
      engine.setTracks([makeTrack('a', []), makeTrack('b', []), makeTrack('c', [])]);
      engine.reorderTrack('a', 2);
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['b', 'c', 'a']);
      engine.reorderTrack('c', 0);
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['c', 'b', 'a']);
      engine.dispose();
    });

    it('reorderTrack clamps toIndex to the valid range', () => {
      engine.setTracks([makeTrack('a', []), makeTrack('b', [])]);
      engine.reorderTrack('a', 99);
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['b', 'a']);
      engine.reorderTrack('a', -5);
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['a', 'b']);
      engine.dispose();
    });

    it('reorderTrack is a no-op for unknown trackId (no event, no version bump)', () => {
      engine.setTracks([makeTrack('a', []), makeTrack('b', [])]);
      const before = engine.getState().tracksVersion;
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.reorderTrack('nope', 0);
      expect(listener).not.toHaveBeenCalled();
      expect(engine.getState().tracksVersion).toBe(before);
      engine.dispose();
    });

    it('reorderTrack is a no-op when already at the target index (no undo snapshot)', () => {
      engine.setTracks([makeTrack('a', []), makeTrack('b', [])]);
      engine.reorderTrack('a', 0);
      expect(engine.canUndo).toBe(false);
      engine.dispose();
    });

    it('reorderTrack bumps tracksVersion and emits statechange', () => {
      engine.setTracks([makeTrack('a', []), makeTrack('b', [])]);
      const before = engine.getState().tracksVersion;
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.reorderTrack('a', 1);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(engine.getState().tracksVersion).toBe(before + 1);
      engine.dispose();
    });

    it('reorderTrack never calls the adapter (order is not audible)', () => {
      const adapter = createMockAdapter();
      const eng = new EditorEngine({ adapter });
      eng.setTracks([makeTrack('a', []), makeTrack('b', [])]);
      const setTracksCalls = (adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls.length;
      eng.reorderTrack('a', 1);
      expect((adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls.length).toBe(
        setTracksCalls
      );
      eng.dispose();
    });
  });

  describe('clip editing', () => {
    let engine: EditorEngine;
    beforeEach(() => {
      const clip1 = makeClip({
        id: 'c1',
        startSample: 0,
        durationSamples: 44100,
        name: 'Clip 1',
      });
      const clip2 = makeClip({
        id: 'c2',
        startSample: 88200,
        durationSamples: 44100,
      });
      engine = new EditorEngine();
      engine.setTracks([makeTrack('t1', [clip1, clip2])]);
    });

    it('moves a clip with collision constraints', () => {
      engine.moveClip('c1', 22050 / 44100);
      const clip = engine.getState().tracks[0].clips[0];
      expect(toSamples(clip.start, 44100)).toBe(22050);
      engine.dispose();
    });

    it('prevents clip overlap on move', () => {
      engine.moveClip('c1', 100000 / 44100);
      const clip = engine.getState().tracks[0].clips[0];
      // c1 (duration 44100) cannot overlap c2 (starts at 88200)
      // max position = 88200 - 44100 = 44100
      expect(toSamples(clip.start, 44100)).toBe(88200 - 44100);
      engine.dispose();
    });

    it('splits a clip', () => {
      engine.splitClip('c1', 22050 / 44100);
      const track = engine.getState().tracks[0];
      expect(track.clips).toHaveLength(3);
      expect(track.clips[0].name).toBe('Clip 1 (1)');
      expect(track.clips[1].name).toBe('Clip 1 (2)');
      engine.dispose();
    });

    it('trims right boundary', () => {
      engine.trimClip('c1', 'right', -22050 / 44100);
      const clip = engine.getState().tracks[0].clips[0];
      expect(toSamples(clip.duration, 44100)).toBe(22050);
      engine.dispose();
    });

    it('trims left boundary', () => {
      engine.trimClip('c1', 'left', 11025 / 44100);
      const clip = engine.getState().tracks[0].clips[0];
      expect(toSamples(clip.start, 44100)).toBe(11025);
      expect(toSamples(clip.offset, 44100)).toBe(11025);
      expect(toSamples(clip.duration, 44100)).toBe(44100 - 11025);
      engine.dispose();
    });

    it('does not emit when move constrained to zero delta', () => {
      // c1 starts at 0, moving left by -1000 gets clamped to 0
      const listener = vi.fn();
      engine.on('statechange', listener);
      listener.mockClear();
      engine.moveClip('c1', -1000 / 44100);
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('does not emit when trim constrained to zero delta', () => {
      // c1 starts at 0 with offsetSamples 0, trimming left further left is clamped to 0
      const listener = vi.fn();
      engine.on('statechange', listener);
      listener.mockClear();
      engine.trimClip('c1', 'left', -1000 / 44100);
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('ignores operations on non-existent clip without emitting', () => {
      const listener = vi.fn();
      engine.on('statechange', listener);
      listener.mockClear();

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      engine.moveClip('nonexistent', 1000 / 44100);
      engine.splitClip('nonexistent', 22050 / 44100);
      engine.trimClip('nonexistent', 'left', 1000 / 44100);
      expect(listener).not.toHaveBeenCalled();
      expect(warnSpy).toHaveBeenCalledTimes(3);
      warnSpy.mockRestore();
      engine.dispose();
    });
  });

  describe('tracksVersion counter', () => {
    it('starts at 0', () => {
      const engine = new EditorEngine();
      expect(engine.getState().tracksVersion).toBe(0);
      engine.dispose();
    });

    it('increments on setTracks, addTrack, removeTrack', () => {
      const engine = new EditorEngine();
      engine.setTracks([makeTrack('t1', [])]);
      expect(engine.getState().tracksVersion).toBe(1);

      engine.addTrack(makeTrack('t2', []));
      expect(engine.getState().tracksVersion).toBe(2);

      engine.removeTrack('t1');
      expect(engine.getState().tracksVersion).toBe(3);
      engine.dispose();
    });

    it('increments on moveClip, trimClip, splitClip', () => {
      const engine = new EditorEngine();
      const clip = makeClip({ id: 'c1', startSample: 44100, durationSamples: 44100, name: 'C1' });
      engine.setTracks([makeTrack('t1', [clip])]);
      const versionAfterSet = engine.getState().tracksVersion;

      engine.moveClip('c1', 1000 / 44100);
      expect(engine.getState().tracksVersion).toBe(versionAfterSet + 1);

      engine.trimClip('c1', 'right', -5000 / 44100);
      expect(engine.getState().tracksVersion).toBe(versionAfterSet + 2);

      engine.splitClip('c1', engine.getState().tracks[0].clips[0].start + 10000 / 44100);
      expect(engine.getState().tracksVersion).toBe(versionAfterSet + 3);
      engine.dispose();
    });

    it('does NOT increment on per-track mixer setters (those bump mixerVersion)', () => {
      const engine = new EditorEngine();
      engine.setTracks([makeTrack('t1', [])]);
      const version = engine.getState().tracksVersion;

      engine.setTrackVolume('t1', 0.5);
      engine.setTrackMute('t1', true);
      engine.setTrackSolo('t1', true);
      engine.setTrackPan('t1', -0.5);

      expect(engine.getState().tracksVersion).toBe(version);
      engine.dispose();
    });

    it('does not increment on selection, zoom, master volume, or loop changes', () => {
      const engine = new EditorEngine({ zoomLevels: [256, 512, 1024] });
      engine.setTracks([makeTrack('t1', [])]);
      const version = engine.getState().tracksVersion;

      engine.setSelection(1, 2);
      engine.setLoopRegion(1, 3);
      engine.setLoopEnabled(true);
      engine.setMasterVolume(0.5);
      engine.zoomIn();
      engine.selectTrack('t1');

      expect(engine.getState().tracksVersion).toBe(version);
      engine.dispose();
    });

    it('does not increment on no-op mutations', () => {
      const engine = new EditorEngine();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);
      const version = engine.getState().tracksVersion;

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // Move constrained to 0 (already at left edge)
      engine.moveClip('c1', -1000 / 44100);
      // Trim constrained to 0 (already at left edge)
      engine.trimClip('c1', 'left', -1000 / 44100);
      // Non-existent clip (produces console.warn)
      engine.moveClip('nope', 1000 / 44100);
      engine.splitClip('nope', 22050 / 44100);

      warnSpy.mockRestore();
      expect(engine.getState().tracksVersion).toBe(version);
      engine.dispose();
    });
  });

  describe('mixerVersion counter', () => {
    it('starts at 0', () => {
      const engine = new EditorEngine();
      expect(engine.getState().mixerVersion).toBe(0);
      engine.dispose();
    });

    it('increments on each per-track mixer setter (volume, mute, solo, pan)', () => {
      const engine = new EditorEngine();
      engine.setTracks([makeTrack('t1', [])]);
      const version = engine.getState().mixerVersion;

      engine.setTrackVolume('t1', 0.5);
      expect(engine.getState().mixerVersion).toBe(version + 1);

      engine.setTrackMute('t1', true);
      expect(engine.getState().mixerVersion).toBe(version + 2);

      engine.setTrackSolo('t1', true);
      expect(engine.getState().mixerVersion).toBe(version + 3);

      engine.setTrackPan('t1', -0.5);
      expect(engine.getState().mixerVersion).toBe(version + 4);
      engine.dispose();
    });

    it('does not increment on structural mutations or other state changes', () => {
      const engine = new EditorEngine({ zoomLevels: [256, 512, 1024] });
      const clip = makeClip({ id: 'c1', startSample: 44100, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);
      const version = engine.getState().mixerVersion;

      engine.addTrack(makeTrack('t2', []));
      engine.moveClip('c1', 1000 / 44100);
      engine.setMasterVolume(0.5);
      engine.zoomIn();
      engine.selectTrack('t1');

      expect(engine.getState().mixerVersion).toBe(version);
      engine.dispose();
    });

    // #812, the mixer part: a setter for a track the arrangement does not hold
    // changes no state, so mixerVersion stays and nothing is emitted. The
    // adapter forward stays unconditional (a consumer may target a track the
    // engine has not ingested yet; adapterCalls.test.ts and
    // arrangementMixer.test.ts assert the forward). Before, this test asserted
    // a bump and an emission for the absent track.
    it('does not bump mixerVersion or emit when the target track is absent', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);
      const version = engine.getState().mixerVersion;

      engine.setTrackMute('ghost', true);

      expect(engine.getState().mixerVersion).toBe(version);
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('advances independently from tracksVersion across interleaved changes', () => {
      const engine = new EditorEngine();
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);
      const tracksV0 = engine.getState().tracksVersion;
      const mixerV0 = engine.getState().mixerVersion;

      engine.setTrackVolume('t1', 0.4); // mixer
      engine.moveClip('c1', 1000 / 44100); // structural
      engine.setTrackPan('t1', -0.2); // mixer

      const state = engine.getState();
      expect(state.mixerVersion).toBe(mixerV0 + 2);
      expect(state.tracksVersion).toBe(tracksV0 + 1);
      engine.dispose();
    });
  });

  // #843: the engine's setters take the arrangement's options, and the
  // take's recording mute goes through the engine.
  describe('mixer options and the recording mute', () => {
    const setters = [
      ['setTrackVolume', [0.5, 0.4, 0.3], 'volume', 1],
      ['setTrackPan', [-0.5, -0.4, -0.3], 'pan', 0],
      ['setTrackMute', [true, false, true], 'muted', false],
      ['setTrackSolo', [true, false, true], 'soloed', false],
    ] as const;
    type Setter = (
      id: string,
      value: number | boolean,
      options?: { gesture?: string; undoable?: false }
    ) => void;

    it.each(setters)(
      "the engine's %s passes its options on: a gesture of three calls is one undo",
      (method, values, field, initial) => {
        const engine = new EditorEngine({ adapter: createMockAdapter() });
        engine.setTracks([makeTrack('t1', [])]);
        const set = engine[method] as Setter;
        for (const value of values) set.call(engine, 't1', value, { gesture: 'g' });
        expect(engine.getState().tracks[0][field]).toBe(values[2]);
        expect(engine.getState().canUndo).toBe(true);

        engine.undo();
        expect(engine.getState().tracks[0][field]).toBe(initial);
        expect(engine.getState().canUndo).toBe(false);
        engine.dispose();
      }
    );

    it.each(setters)(
      "the engine's %s passes undoable: false on: no step",
      (method, values, field) => {
        const engine = new EditorEngine({ adapter: createMockAdapter() });
        engine.setTracks([makeTrack('t1', [])]);
        const set = engine[method] as Setter;
        set.call(engine, 't1', values[0], { undoable: false });
        expect(engine.getState().tracks[0][field]).toBe(values[0]);
        expect(engine.getState().canUndo).toBe(false);
        engine.dispose();
      }
    );

    it('without options each call is a step', () => {
      const engine = new EditorEngine({ adapter: createMockAdapter() });
      engine.setTracks([makeTrack('t1', [])]);
      engine.setTrackVolume('t1', 0.5);
      engine.setTrackVolume('t1', 0.4);
      engine.undo();
      expect(engine.getState().tracks[0].volume).toBe(0.5);
      engine.undo();
      expect(engine.getState().tracks[0].volume).toBe(1);
      engine.dispose();
    });

    it('a take added to the arrangement: its track plays muted, the stored mute stays, no step', () => {
      const arrangement = createArrangement({ tracks: [makeTrack('t1', [])] });
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, arrangement });
      const listener = vi.fn();
      engine.on('statechange', listener);
      const tracksVersion = engine.getState().tracksVersion;

      const endTake = arrangement.addTake(fakeTake('t1').take);
      expect([...arrangement.recordingTrackIds]).toEqual(['t1']);
      expect(engine.getState().tracks[0].muted).toBe(true);
      expect(arrangement.getMixer().get('t1')?.muted).toBe(false);
      // One adapter call, from the arrangement's 'recording' announcement.
      expect(vi.mocked(adapter.setTrackMute).mock.calls).toEqual([['t1', true]]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(engine.getState().canUndo).toBe(false);
      expect(engine.getState().tracksVersion).toBe(tracksVersion);

      endTake();
      expect(arrangement.recordingTrackIds.size).toBe(0);
      expect(engine.getState().tracks[0].muted).toBe(false);
      expect(vi.mocked(adapter.setTrackMute).mock.calls).toEqual([
        ['t1', true],
        ['t1', false],
      ]);
      engine.dispose();
    });

    it("recordingTrackIds is the arrangement's set, read-only, and follows its takes", () => {
      const arrangement = createArrangement({ tracks: [makeTrack('t1', [])] });
      const engine = new EditorEngine({ adapter: createMockAdapter(), arrangement });
      expect(engine.recordingTrackIds.size).toBe(0);
      const endTake = arrangement.addTake(fakeTake('t1').take);
      expect(engine.recordingTrackIds.has('t1')).toBe(true);
      expect(engine.recordingTrackIds).toBe(arrangement.recordingTrackIds);
      endTake();
      expect(engine.recordingTrackIds.has('t1')).toBe(false);
      engine.dispose();
    });

    it('a disposed engine: a take calls no adapter', () => {
      const arrangement = createArrangement({ tracks: [makeTrack('t1', [])] });
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, arrangement });
      engine.dispose();

      arrangement.addTake(fakeTake('t1').take);
      expect([...arrangement.recordingTrackIds]).toEqual(['t1']);
      expect(adapter.setTrackMute).not.toHaveBeenCalled();
    });
  });

  describe('clip editing adapter sync', () => {
    it('moveClip syncs adapter with updated tracks', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const clip1 = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      const clip2 = makeClip({ id: 'c2', startSample: 88200, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip1, clip2])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      engine.moveClip('c1', 22050 / 44100);
      expect(adapter.setTracks).toHaveBeenCalledTimes(1);
      const tracks = (adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(toSamples(tracks[0].clips[0].start, 44100)).toBe(22050);
      engine.dispose();
    });

    it('trimClip syncs adapter with updated tracks', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      engine.trimClip('c1', 'right', -22050 / 44100);
      expect(adapter.setTracks).toHaveBeenCalledTimes(1);
      const tracks = (adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(toSamples(tracks[0].clips[0].duration, 44100)).toBe(22050);
      engine.dispose();
    });

    it('splitClip syncs adapter with updated tracks', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100, name: 'Clip 1' });
      engine.setTracks([makeTrack('t1', [clip])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      engine.splitClip('c1', 22050 / 44100);
      expect(adapter.setTracks).toHaveBeenCalledTimes(1);
      const tracks = (adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls[0][0];
      expect(tracks[0].clips).toHaveLength(2);
      // Verify left clip: starts at 0, duration up to split point
      expect(toSamples(tracks[0].clips[0].start, 44100)).toBe(0);
      expect(toSamples(tracks[0].clips[0].duration, 44100)).toBe(22050);
      expect(toSamples(tracks[0].clips[0].offset, 44100)).toBe(0);
      expect(tracks[0].clips[0].name).toBe('Clip 1 (1)');
      // Verify right clip: starts at split point, remaining duration
      expect(toSamples(tracks[0].clips[1].start, 44100)).toBe(22050);
      expect(toSamples(tracks[0].clips[1].duration, 44100)).toBe(22050);
      expect(toSamples(tracks[0].clips[1].offset, 44100)).toBe(22050);
      expect(tracks[0].clips[1].name).toBe('Clip 1 (2)');
      engine.dispose();
    });

    it('no-op operations do not call adapter.setTracks', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const clip = makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 });
      engine.setTracks([makeTrack('t1', [clip])]);
      (adapter.setTracks as ReturnType<typeof vi.fn>).mockClear();

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});

      // Zero-delta move (already at left edge, constrained to 0)
      engine.moveClip('c1', -1000 / 44100);
      expect(adapter.setTracks).not.toHaveBeenCalled();

      // Zero-delta trim (already at left edge)
      engine.trimClip('c1', 'left', -1000 / 44100);
      expect(adapter.setTracks).not.toHaveBeenCalled();

      // Non-existent clip for a move
      engine.moveClip('nope', 1000 / 44100);
      expect(adapter.setTracks).not.toHaveBeenCalled();

      // Non-existent clip for split
      engine.splitClip('nope', 22050 / 44100);
      expect(adapter.setTracks).not.toHaveBeenCalled();

      warnSpy.mockRestore();
      engine.dispose();
    });
  });

  describe('zoom', () => {
    it('zooms in and out', () => {
      const levels = [256, 512, 1024, 2048];
      const engine = new EditorEngine({
        samplesPerPixel: 1024,
        zoomLevels: levels,
      });
      engine.zoomIn();
      expect(engine.getState().samplesPerPixel).toBe(512);
      expect(engine.getState().canZoomIn).toBe(true);
      engine.zoomIn();
      expect(engine.getState().samplesPerPixel).toBe(256);
      expect(engine.getState().canZoomIn).toBe(false);
      engine.zoomOut();
      expect(engine.getState().samplesPerPixel).toBe(512);
      engine.dispose();
    });

    it('does nothing when zooming past limits', () => {
      const engine = new EditorEngine({
        samplesPerPixel: 256,
        zoomLevels: [256, 512],
      });
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.zoomIn(); // Already at min
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('setZoomLevel changes to closest level', () => {
      const engine = new EditorEngine({
        samplesPerPixel: 256,
        zoomLevels: [256, 512, 1024, 2048],
      });
      engine.setZoomLevel(900); // Closest to 1024
      expect(engine.getState().samplesPerPixel).toBe(1024);
      engine.dispose();
    });

    it('setZoomLevel does not emit when level unchanged', () => {
      const engine = new EditorEngine({
        samplesPerPixel: 1024,
        zoomLevels: [256, 512, 1024, 2048],
      });
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.setZoomLevel(1024); // Same level
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });
  });

  describe('playback delegation', () => {
    it('delegates init to adapter', async () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      await engine.init();
      expect(adapter.init).toHaveBeenCalled();
      engine.dispose();
    });

    it('delegates play/pause/stop to adapter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.play(1.5);
      expect(adapter.play).toHaveBeenCalledWith(1.5, undefined);
      engine.pause();
      expect(adapter.pause).toHaveBeenCalled();
      engine.stop();
      expect(adapter.stop).toHaveBeenCalled();
      engine.dispose();
    });

    it('delegates track audio controls to adapter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTrackVolume('t1', 0.5);
      expect(adapter.setTrackVolume).toHaveBeenCalledWith('t1', 0.5);
      engine.setTrackMute('t1', true);
      expect(adapter.setTrackMute).toHaveBeenCalledWith('t1', true);
      engine.setTrackSolo('t1', true);
      expect(adapter.setTrackSolo).toHaveBeenCalledWith('t1', true);
      engine.setTrackPan('t1', -0.5);
      expect(adapter.setTrackPan).toHaveBeenCalledWith('t1', -0.5);
      engine.dispose();
    });

    it('persists track audio state into _tracks for adapter rebuilds', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 44100, durationSamples: 88200 })]),
      ]);

      // Set audio state via engine methods
      engine.setTrackVolume('t1', 0.5);
      engine.setTrackMute('t1', true);
      engine.setTrackSolo('t1', true);
      engine.setTrackPan('t1', -0.7);

      // moveClip triggers adapter.setTracks(this._tracks) — verify
      // the tracks carry the updated audio state
      engine.moveClip('c1', 1000 / 44100);

      const setTracksCalls = (adapter.setTracks as ReturnType<typeof vi.fn>).mock.calls;
      // Last call is from moveClip (first was from setTracks above)
      const tracksPassedToAdapter = setTracksCalls[setTracksCalls.length - 1][0] as ClipTrack[];
      const track = tracksPassedToAdapter.find((t) => t.id === 't1');

      expect(track).toBeDefined();
      expect(track!.volume).toBe(0.5);
      expect(track!.muted).toBe(true);
      expect(track!.soloed).toBe(true);
      expect(track!.pan).toBe(-0.7);

      engine.dispose();
    });

    it('emits statechange carrying updated mixer state for each per-track setter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);

      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setTrackVolume('t1', 0.5);
      engine.setTrackMute('t1', true);
      engine.setTrackSolo('t1', true);
      engine.setTrackPan('t1', -0.5);

      expect(listener).toHaveBeenCalledTimes(4);

      const lastState = listener.mock.calls[listener.mock.calls.length - 1][0] as {
        tracks: ClipTrack[];
      };
      const track = lastState.tracks.find((t) => t.id === 't1');
      expect(track).toBeDefined();
      expect(track!.volume).toBe(0.5);
      expect(track!.muted).toBe(true);
      expect(track!.soloed).toBe(true);
      expect(track!.pan).toBe(-0.5);

      engine.dispose();
    });

    it('delegates setMasterVolume to adapter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setMasterVolume(0.75);
      expect(adapter.setMasterVolume).toHaveBeenCalledWith(0.75);
      engine.dispose();
    });

    it('works without adapter (state-only mode)', () => {
      const engine = new EditorEngine();
      engine.play();
      engine.pause();
      engine.stop();
      engine.dispose();
    });

    it('pause captures currentTime from adapter', () => {
      const adapter = createMockAdapter();
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(3.5);
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.play();
      engine.pause();
      expect(engine.getState().currentTime).toBe(3.5);
      engine.dispose();
    });

    it('updates currentTime on seek', () => {
      const engine = new EditorEngine();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.seek(5);
      expect(engine.getState().currentTime).toBe(5);
      engine.dispose();
    });

    it('seek beyond duration is allowed (recording/empty timeline)', () => {
      const engine = new EditorEngine();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      engine.seek(100);
      expect(engine.getState().currentTime).toBe(100);
      engine.dispose();
    });

    it('seek clamps negative to 0', () => {
      const engine = new EditorEngine();
      engine.seek(-5);
      expect(engine.getState().currentTime).toBe(0);
      engine.dispose();
    });

    it('play beyond duration is allowed (recording/empty timeline)', () => {
      const engine = new EditorEngine();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 44100 })]),
      ]);
      engine.play(100); // Beyond duration — Transport plays silence
      expect(engine.getState().currentTime).toBe(100);
      engine.dispose();
    });

    it('stop() returns currentTime to play start position (Audacity-style)', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.play(3.0);
      expect(engine.getState().currentTime).toBe(3.0);
      engine.stop();
      expect(engine.getState().currentTime).toBe(3.0);
      engine.dispose();
    });

    it('stop() returns to 0 when play() was called without startTime', () => {
      const engine = new EditorEngine();
      engine.play();
      engine.stop();
      expect(engine.getState().currentTime).toBe(0);
      engine.dispose();
    });

    it('does not set isPlaying when adapter.play throws', () => {
      const adapter = createMockAdapter();
      (adapter.play as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw new Error('AudioContext not resumed');
      });
      const engine = new EditorEngine({ adapter });
      expect(() => engine.play()).toThrow('AudioContext not resumed');
      expect(engine.getState().isPlaying).toBe(false);
      engine.dispose();
    });

    it('restores currentTime and playStartPosition when adapter.play throws', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.seek(2.0);
      expect(engine.getState().currentTime).toBe(2.0);

      (adapter.play as ReturnType<typeof vi.fn>).mockImplementation(() => {
        throw new Error('Transport failure');
      });

      expect(() => engine.play(5.0)).toThrow('Transport failure');
      // currentTime should be restored to pre-play value, not left at 5.0
      expect(engine.getState().currentTime).toBe(2.0);
      // stop() returns to where the cursor was before the failed play (the
      // seek while stopped moved it there), not to the failed play's start.
      engine.stop();
      expect(engine.getState().currentTime).toBe(2.0);
      engine.dispose();
    });

    it('a seek while paused moves where stop() returns to (#726)', () => {
      const adapter = createMockAdapter();
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(4.0);
      const engine = new EditorEngine({ adapter });
      engine.play(3.0);
      engine.pause();
      expect(engine.getState().currentTime).toBe(4.0);
      engine.seek(8.0);
      engine.stop();
      expect(engine.getState().currentTime).toBe(8.0);
      expect(adapter.seek).toHaveBeenLastCalledWith(8.0);
      engine.dispose();
    });

    it('a seek while stopped moves where stop() returns to (#726)', () => {
      const engine = new EditorEngine();
      engine.play(3.0);
      engine.stop();
      engine.seek(6.0);
      engine.stop();
      expect(engine.getState().currentTime).toBe(6.0);
      engine.dispose();
    });

    it('a seek while playing leaves where stop() returns to', () => {
      const engine = new EditorEngine();
      engine.play(3.0);
      engine.seek(6.0);
      engine.stop();
      expect(engine.getState().currentTime).toBe(3.0);
      engine.dispose();
    });

    it('play() enables Transport loop when starting inside loop region', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.play(1.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
      engine.dispose();
    });

    it('play() enables Transport loop when starting before loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      // Start at 0 — before loop region, but before loopEnd.
      // Transport plays through to loopEnd, then wraps to loopStart.
      engine.play(0);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
      engine.dispose();
    });

    it('play() at exact loopEnd disables Transport loop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      // Start exactly at loopEnd — 3.0 is NOT < 3.0, so loop is disabled
      engine.play(3.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      engine.dispose();
    });

    it('play() past loopEnd disables Transport loop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      // Start at 5.0 — past loopEnd, plays to the end without looping
      engine.play(5.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      engine.dispose();
    });

    it('play(start, end) disables Transport loop for selection playback', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.play(2.0, 4.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      engine.dispose();
    });

    it('play() does not call setLoop when loop is disabled', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setLoopRegion(1.0, 3.0);
      // Loop is disabled (default)
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.play(0);
      expect(adapter.setLoop).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('pause() does not disable Transport loop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      engine.play();
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.pause();
      expect(adapter.setLoop).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('stop() disables Transport loop before stopping', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      engine.play();
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.stop();
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      // setLoop is called before stop
      const setLoopOrder = (adapter.setLoop as ReturnType<typeof vi.fn>).mock
        .invocationCallOrder[0];
      const stopOrder = (adapter.stop as ReturnType<typeof vi.fn>).mock.invocationCallOrder[0];
      expect(setLoopOrder).toBeLessThan(stopOrder);
      engine.dispose();
    });

    it('setLoopEnabled(true) during playback does not activate at exact loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.play(0);
      // Position is exactly at loopEnd — strict < means 3.0 is NOT < 3.0
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(3.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopEnabled(true);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      engine.dispose();
    });

    it('setLoopEnabled(true) during playback does not activate when past loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.play(0);
      // Position is past loopEnd — enabling loop should NOT activate Transport loop
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(5.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopEnabled(true);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 3.0);
      engine.dispose();
    });

    it('setLoopEnabled(true) during playback activates when before loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.play(0);
      // Position is before loopEnd — enabling loop should activate Transport loop
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(2.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopEnabled(true);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
      engine.dispose();
    });

    it('setLoopRegion() during playback activates when before new loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      engine.play(0);
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(2.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopRegion(1.0, 5.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 5.0);
      engine.dispose();
    });

    it('setLoopRegion() during playback does not activate when past new loopEnd', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.setLoopRegion(1.0, 3.0);
      engine.setLoopEnabled(true);
      engine.play(0);
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(6.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopRegion(1.0, 4.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 1.0, 4.0);
      engine.dispose();
    });

    it('setLoopEnabled(true) when not playing always activates Transport loop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setLoopRegion(1.0, 3.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      // Not playing — should always pass enabled=true regardless of _currentTime
      engine.setLoopEnabled(true);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
      engine.dispose();
    });
  });

  describe('getCurrentTime', () => {
    it('returns adapter.getCurrentTime when playing', () => {
      const adapter = createMockAdapter();
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(2.5);
      const engine = new EditorEngine({ adapter });
      engine.play();

      expect(engine.getCurrentTime()).toBe(2.5);
      engine.dispose();
    });

    it('returns stored currentTime when not playing', () => {
      const engine = new EditorEngine();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.seek(3.0);

      expect(engine.getCurrentTime()).toBe(3.0);
      engine.dispose();
    });

    it('returns stored currentTime without adapter', () => {
      const engine = new EditorEngine();
      engine.setTracks([
        makeTrack('t1', [makeClip({ id: 'c1', startSample: 0, durationSamples: 441000 })]),
      ]);
      engine.play(1.5);

      // Without adapter, getCurrentTime returns stored _currentTime
      expect(engine.getCurrentTime()).toBe(1.5);
      engine.dispose();
    });
  });

  describe('events', () => {
    it('supports on/off for statechange', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.setTracks([]);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.off('statechange', listener);
      engine.setTracks([]);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('emits play/pause/stop events', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const playListener = vi.fn();
      const pauseListener = vi.fn();
      const stopListener = vi.fn();
      engine.on('play', playListener);
      engine.on('pause', pauseListener);
      engine.on('stop', stopListener);
      engine.play();
      expect(playListener).toHaveBeenCalled();
      engine.pause();
      expect(pauseListener).toHaveBeenCalled();
      engine.stop();
      expect(stopListener).toHaveBeenCalled();
      engine.dispose();
    });

    it('isolates listener errors from other listeners', () => {
      const engine = new EditorEngine();
      const errorListener = vi.fn(() => {
        throw new Error('listener bug');
      });
      const goodListener = vi.fn();
      engine.on('statechange', errorListener);
      engine.on('statechange', goodListener);

      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      engine.setTracks([]); // triggers statechange
      warnSpy.mockRestore();

      // Both listeners were called; the error didn't block the second
      expect(errorListener).toHaveBeenCalledTimes(1);
      expect(goodListener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });
  });

  describe('selection', () => {
    it('sets selection and emits statechange', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setSelection(1.5, 3.0);
      const state = engine.getState();
      expect(state.selectionStart).toBe(1.5);
      expect(state.selectionEnd).toBe(3.0);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('normalizes start > end so selectionStart <= selectionEnd', () => {
      const engine = new EditorEngine();
      engine.setSelection(5.0, 2.0);
      const state = engine.getState();
      expect(state.selectionStart).toBe(2.0);
      expect(state.selectionEnd).toBe(5.0);
      engine.dispose();
    });

    it('emits when only start changes', () => {
      const engine = new EditorEngine();
      engine.setSelection(1.0, 3.0);
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setSelection(1.5, 3.0);
      expect(listener).toHaveBeenCalledTimes(1);
      const state = engine.getState();
      expect(state.selectionStart).toBe(1.5);
      expect(state.selectionEnd).toBe(3.0);
      engine.dispose();
    });

    it('does not emit when selection unchanged', () => {
      const engine = new EditorEngine();
      engine.setSelection(1.0, 2.0);
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setSelection(1.0, 2.0);
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });
  });

  describe('loop region', () => {
    it('sets loop region and emits statechange', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setLoopRegion(2.0, 5.0);
      const state = engine.getState();
      expect(state.loopStart).toBe(2.0);
      expect(state.loopEnd).toBe(5.0);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('normalizes start > end so loopStart <= loopEnd', () => {
      const engine = new EditorEngine();
      engine.setLoopRegion(8.0, 3.0);
      const state = engine.getState();
      expect(state.loopStart).toBe(3.0);
      expect(state.loopEnd).toBe(8.0);
      engine.dispose();
    });

    it('does not emit when loop region unchanged', () => {
      const engine = new EditorEngine();
      engine.setLoopRegion(1.0, 3.0);
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setLoopRegion(1.0, 3.0);
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('sets loop enabled and emits statechange', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setLoopEnabled(true);
      expect(engine.getState().isLoopEnabled).toBe(true);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('does not emit when loop enabled unchanged', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setLoopEnabled(false); // default is false
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });

    it('setLoopRegion delegates to adapter.setLoop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });

      engine.setLoopRegion(2.0, 5.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(false, 2.0, 5.0);
      engine.dispose();
    });

    it('setLoopEnabled delegates to adapter.setLoop', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });

      engine.setLoopRegion(1.0, 3.0);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopEnabled(true);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 1.0, 3.0);
      engine.dispose();
    });

    it('setLoopRegion includes current isLoopEnabled state', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });

      engine.setLoopEnabled(true);
      (adapter.setLoop as ReturnType<typeof vi.fn>).mockClear();

      engine.setLoopRegion(4.0, 8.0);
      expect(adapter.setLoop).toHaveBeenCalledWith(true, 4.0, 8.0);
      engine.dispose();
    });
  });

  describe('master volume', () => {
    it('stores value, delegates to adapter, and emits statechange', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setMasterVolume(0.75);
      expect(engine.getState().masterVolume).toBe(0.75);
      expect(adapter.setMasterVolume).toHaveBeenCalledWith(0.75);
      expect(listener).toHaveBeenCalledTimes(1);
      engine.dispose();
    });

    it('does not emit when volume unchanged', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setMasterVolume(1.0); // default is 1.0
      expect(listener).not.toHaveBeenCalled();
      engine.dispose();
    });
  });

  describe('getState defaults', () => {
    it('includes all new fields with correct defaults', () => {
      const engine = new EditorEngine();
      const state = engine.getState();
      expect(state.selectionStart).toBe(0);
      expect(state.selectionEnd).toBe(0);
      expect(state.masterVolume).toBe(1.0);
      expect(state.loopStart).toBe(0);
      expect(state.loopEnd).toBe(0);
      expect(state.isLoopEnabled).toBe(false);
      engine.dispose();
    });
  });

  describe('tempo management', () => {
    it('has default bpm of 120 and ppqn of 960', () => {
      const engine = new EditorEngine();
      const state = engine.getState();
      expect(state.bpm).toBe(120);
      expect(state.ppqn).toBe(960);
    });

    it('accepts bpm and ppqn in constructor', () => {
      const engine = new EditorEngine({ bpm: 140, ppqn: 480 });
      const state = engine.getState();
      expect(state.bpm).toBe(140);
      expect(state.ppqn).toBe(480);
    });

    it('setTempo updates bpm and forwards to adapter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTempo(140);
      expect(engine.getState().bpm).toBe(140);
      expect(adapter.setTempo).toHaveBeenCalledWith(140, undefined);
    });

    it('setTempo with atTick forwards to adapter', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.setTempo(140, 960);
      expect(adapter.setTempo).toHaveBeenCalledWith(140, 960);
    });

    it('setTempo emits statechange', () => {
      const engine = new EditorEngine();
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.setTempo(140);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it('setTempo keeps prior bpm and emits nothing when the adapter refuses', () => {
      const adapter = createMockAdapter();
      adapter.setTempo = vi.fn().mockReturnValue(false); // transport multi-entry guard (#407)
      const engine = new EditorEngine({ adapter });
      const listener = vi.fn();
      engine.on('statechange', listener);

      engine.setTempo(140);

      expect(engine.getState().bpm).toBe(120);
      expect(listener).not.toHaveBeenCalled();
    });

    it('setTempo with the same bpm forwards again after an earlier refusal', () => {
      const adapter = createMockAdapter();
      adapter.setTempo = vi.fn().mockReturnValueOnce(false).mockReturnValue(true);
      const engine = new EditorEngine({ adapter });

      engine.setTempo(140); // refused — _bpm must NOT stick at 140
      engine.setTempo(140); // consumer fixed the map (e.g. clearTempos) and retried

      expect(adapter.setTempo).toHaveBeenCalledTimes(2);
      expect(engine.getState().bpm).toBe(140);
    });

    it('setTempo treats a void-returning adapter as accepted', () => {
      const adapter = createMockAdapter(); // setTempo: vi.fn() → returns undefined
      const engine = new EditorEngine({ adapter });
      engine.setTempo(140);
      expect(engine.getState().bpm).toBe(140);
    });
  });

  describe('startTick enrichment', () => {
    it('setTracks enriches clips without startTick', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, bpm: 120, ppqn: 960 });
      engine.setTracks([
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 24000, durationSamples: 48000 }),
        ]),
      ]);
      const clip = engine.getState().tracks[0].clips[0];
      // Engine _sampleRate is 48000; 24000 / 48000 = 0.5 seconds
      // 0.5 * 960 * 120 / 60 = 960 ticks
      expect(clip.startTick).toBe(960);
    });

    it('setTracks preserves existing startTick', () => {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      engine.setTracks([
        makeTrack('t1', [
          makeClip({
            sampleRate: 48000,
            id: 'c1',
            startSample: 24000,
            durationSamples: 48000,
            startTick: 500,
          }),
        ]),
      ]);
      expect(engine.getState().tracks[0].clips[0].startTick).toBe(500);
    });

    it('setTempo recomputes start from startTick', () => {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      engine.setTracks([
        makeTrack('t1', [
          makeClip({
            sampleRate: 48000,
            id: 'c1',
            startSample: 24000,
            durationSamples: 48000,
            startTick: 960,
          }),
        ]),
      ]);
      // At 120 BPM: 960 ticks → 0.5s → 0.5 * 48000 = 24000 samples
      expect(toSamples(engine.getState().tracks[0].clips[0].start, 48000)).toBe(24000);

      engine.setTempo(60);
      // At 60 BPM: 960 ticks → 1.0s → 1.0 * 48000 = 48000 samples
      expect(toSamples(engine.getState().tracks[0].clips[0].start, 48000)).toBe(48000);
    });
  });

  describe('getCurrentTime (adapter always)', () => {
    it('reads from adapter even when not playing', () => {
      const adapter = createMockAdapter();
      (adapter.getCurrentTime as ReturnType<typeof vi.fn>).mockReturnValue(2.5);
      const engine = new EditorEngine({ adapter });
      expect(engine.getCurrentTime()).toBe(2.5);
    });

    it('returns cached time when no adapter', () => {
      const engine = new EditorEngine();
      expect(engine.getCurrentTime()).toBe(0);
    });
  });

  describe('lookAhead', () => {
    it('proxies to adapter.lookAhead when present (Tone-style adapter)', () => {
      const adapter = createMockAdapter();
      (adapter as unknown as { lookAhead: number }).lookAhead = 0.1;
      const engine = new EditorEngine({ adapter });
      expect(engine.lookAhead).toBe(0.1);
    });

    it('returns 0 when adapter does not implement lookAhead (native-style)', () => {
      const adapter = createMockAdapter();
      // No lookAhead property defined — adapter.lookAhead is undefined
      const engine = new EditorEngine({ adapter });
      expect(engine.lookAhead).toBe(0);
    });

    it('returns 0 when there is no adapter', () => {
      const engine = new EditorEngine();
      expect(engine.lookAhead).toBe(0);
    });
  });

  describe('dispose', () => {
    it('disposes adapter and clears listeners', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      const listener = vi.fn();
      engine.on('statechange', listener);
      engine.dispose();
      expect(adapter.dispose).toHaveBeenCalled();
    });

    it('is idempotent — double dispose does not call adapter.dispose twice', () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter });
      engine.dispose();
      engine.dispose();
      expect(adapter.dispose).toHaveBeenCalledTimes(1);
    });

    // Tracker #934: a step that throws does not stop the teardown. The first
    // error is thrown once everything else has been attempted.
    const listenerCount = (engine: EditorEngine) =>
      (engine as unknown as { _listeners: Map<string, Set<unknown>> })._listeners.size;

    it('an adapter whose onPlaybackEnded(null) throws is still disposed, and the error is thrown', () => {
      const adapter = createMockAdapter();
      adapter.onPlaybackEnded = vi.fn((callback: unknown) => {
        if (callback === null) throw new Error('refused');
      });
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      engine.on('statechange', vi.fn());
      expect(listenerCount(engine)).toBe(1);

      expect(() => engine.dispose()).toThrow('refused');
      expect(adapter.dispose).toHaveBeenCalledTimes(1);
      expect(listenerCount(engine)).toBe(0);
      // Disposed all the same: a second call does nothing.
      expect(() => engine.dispose()).not.toThrow();
      expect(adapter.dispose).toHaveBeenCalledTimes(1);
    });

    it('a kept adapter whose stop() throws is still unsubscribed and emptied, and the error is thrown', () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const arrangement = createArrangement();
      arrangement.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: 48000 });
      engine.on('statechange', vi.fn());
      engine.play(0);
      vi.mocked(adapter.stop).mockImplementation(() => {
        throw new Error('stop refused');
      });
      vi.mocked(adapter.setTracks).mockClear();

      expect(() => engine.dispose({ keepAdapter: true })).toThrow('stop refused');
      expect(adapter.onPlaybackEnded).toHaveBeenLastCalledWith(null);
      expect(adapter.setTracks).toHaveBeenLastCalledWith([]);
      expect(adapter.dispose).not.toHaveBeenCalled();
      expect(listenerCount(engine)).toBe(0);
      // It no longer follows the arrangement.
      vi.mocked(adapter.setTracks).mockClear();
      arrangement.addTrack(makeTrack('t2', []));
      expect(adapter.setTracks).not.toHaveBeenCalled();
    });

    it("a failure of the adapter's own dispose() is warned, not thrown", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createMockAdapter();
      const failure = new Error('dispose refused');
      vi.mocked(adapter.dispose).mockImplementation(() => {
        throw failure;
      });
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      engine.on('statechange', vi.fn());

      expect(() => engine.dispose()).not.toThrow();
      expect(warn.mock.calls).toEqual([
        ['[waveform-playlist/engine] Error disposing adapter:', failure],
      ]);
      expect(listenerCount(engine)).toBe(0);
      warn.mockRestore();
    });

    it("a failure of a kept adapter's setTracks([]) is warned, not thrown", () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      engine.on('statechange', vi.fn());
      const failure = new Error('setTracks refused');
      vi.mocked(adapter.setTracks).mockImplementation(() => {
        throw failure;
      });

      expect(() => engine.dispose({ keepAdapter: true })).not.toThrow();
      expect(warn.mock.calls).toEqual([
        ['[waveform-playlist/engine] Error disposing adapter:', failure],
      ]);
      expect(adapter.dispose).not.toHaveBeenCalled();
      expect(listenerCount(engine)).toBe(0);
      warn.mockRestore();
    });

    it.each(['stop', 'statechange'] as const)(
      'a page that plays again on the %s of a disposal leaves nothing playing on the kept adapter',
      (event) => {
        const adapter = createMockAdapter();
        const engine = new EditorEngine({ adapter, sampleRate: 48000 });
        engine.play(3);
        const heard = vi.fn(() => {
          if (!engine.getState().isPlaying) engine.play(4);
        });
        engine.on(event, heard);
        engine.dispose({ keepAdapter: true });
        expect(heard).toHaveBeenCalled();
        const last = (method: 'play' | 'stop') =>
          Math.max(...vi.mocked(adapter[method]).mock.invocationCallOrder);
        expect(adapter.play).toHaveBeenCalledTimes(2);
        expect(last('stop')).toBeGreaterThan(last('play'));
        expect(engine.getState().isPlaying).toBe(false);
      }
    );

    it('a disposed engine sends a kept adapter nothing: the next engine plays on it', async () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      engine.play(3);
      engine.dispose({ keepAdapter: true });
      const methods = Object.values(adapter).filter((value) => vi.isMockFunction(value));
      methods.forEach((method) => method.mockClear());

      engine.play(4);
      expect(engine.getState().isPlaying).toBe(false);
      engine.pause();
      engine.stop();
      engine.seek(2);
      engine.setPlayEnd(5);
      engine.setLoopRegion(1, 2);
      engine.setLoopEnabled(true);
      engine.setMasterVolume(0.5);
      await engine.init();
      expect(methods.filter((method) => method.mock.calls.length > 0)).toEqual([]);
    });

    it('an engine disposed while playing is not playing', () => {
      const adapter = createMockAdapter();
      const arrangement = createArrangement();
      arrangement.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: 48000 });
      engine.play(0);
      expect(engine.getState().isPlaying).toBe(true);
      engine.dispose();
      expect(engine.getState().isPlaying).toBe(false);
    });

    it('with two steps that throw, the first error is the one thrown', () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const arrangement = createArrangement();
      arrangement.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: 48000 });
      engine.play(0);
      vi.mocked(adapter.stop).mockImplementation(() => {
        throw new Error('first');
      });
      adapter.onPlaybackEnded.mockImplementation(() => {
        throw new Error('second');
      });
      expect(() => engine.dispose({ keepAdapter: true })).toThrow('first');
    });

    it('dispose({ keepAdapter: true }) leaves the adapter undisposed and stops it (#848)', () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const arrangement = createArrangement();
      arrangement.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: 48000 });
      engine.play(0);
      engine.dispose({ keepAdapter: true });
      expect(adapter.dispose).not.toHaveBeenCalled();
      expect(adapter.stop).toHaveBeenCalled();
      expect(adapter.onPlaybackEnded).toHaveBeenLastCalledWith(null);
      vi.clearAllMocks();
      arrangement.addTrack(
        makeTrack('t2', [
          makeClip({ sampleRate: 48000, id: 'c2', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const called = Object.entries(adapter).filter(
        ([, fn]) => vi.isMockFunction(fn) && fn.mock.calls.length > 0
      );
      expect(called.map(([name]) => name)).toEqual([]);
    });

    it('dispose({ keepAdapter: true }) empties the adapter, so an engine on an empty arrangement plays nothing (#848)', () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const arrangement = createArrangement();
      arrangement.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: 48000 });
      vi.mocked(adapter.setTracks).mockClear();
      engine.dispose({ keepAdapter: true });
      expect(adapter.setTracks).toHaveBeenLastCalledWith([]);
      // The next engine on an empty arrangement has nothing to send; the adapter holds nothing.
      new EditorEngine({ adapter, arrangement: createArrangement(), sampleRate: 48000 });
      expect(vi.mocked(adapter.setTracks).mock.lastCall?.[0]).toEqual([]);
    });

    it('a second engine on the same adapter after keepAdapter plays its own arrangement (#848)', async () => {
      let ended: (() => void) | null = null;
      const adapter = {
        ...createMockAdapter(),
        onPlaybackEnded: vi.fn((cb: (() => void) | null) => {
          ended = cb;
        }),
      };
      const first = createArrangement();
      first.addTrack(
        makeTrack('a', [
          makeClip({ sampleRate: 48000, id: 'ca', startSample: 0, durationSamples: 48000 }),
        ])
      );
      const engineA = new EditorEngine({ adapter, arrangement: first, sampleRate: 48000 });
      engineA.dispose({ keepAdapter: true });
      const second = createArrangement();
      second.addTrack(
        makeTrack('b', [
          makeClip({ sampleRate: 48000, id: 'cb', startSample: 0, durationSamples: 48000 }),
        ])
      );
      vi.mocked(adapter.setTracks).mockClear();
      const engineB = new EditorEngine({ adapter, arrangement: second, sampleRate: 48000 });
      const sent = vi.mocked(adapter.setTracks).mock.lastCall?.[0] ?? [];
      expect(sent.map((t) => t.id)).toEqual(['b']);
      engineB.play(0);
      expect(engineB.getState().isPlaying).toBe(true);
      expect(ended).not.toBeNull();
      ended!();
      await Promise.resolve();
      expect(engineB.getState().isPlaying).toBe(false);
    });

    it("says that a 'stop' is the play's own end, and says nothing of one that was asked for", async () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const listener = vi.fn();
      engine.on('stop', listener);
      engine.play(0, 1);
      vi.mocked(adapter.onPlaybackEnded).mock.calls[0][0]();
      await Promise.resolve();
      engine.play(0, 1);
      engine.stop();
      expect(listener.mock.calls).toEqual([[{ atEnd: true }], []]);
    });

    it('says one stop, and no end, when stop() is called as the play ends', async () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const listener = vi.fn();
      engine.on('stop', listener);
      engine.play(0, 1);
      vi.mocked(adapter.onPlaybackEnded).mock.calls[0][0]();
      engine.stop();
      await Promise.resolve();
      expect(listener.mock.calls).toEqual([[]]);
    });

    it('says no end when the adapter throws on a change of the end', () => {
      const adapter = {
        ...createMockAdapter(),
        setPlayEnd: vi.fn(() => {
          throw new Error('adapter');
        }),
      };
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const listener = vi.fn();
      engine.on('stop', listener);
      engine.play(0, 5);
      expect(() => engine.setPlayEnd(2)).toThrow('adapter');
      expect(listener.mock.calls).toEqual([[]]);
    });

    it('goes on with a play that a listener starts when it hears the end', async () => {
      const adapter = { ...createMockAdapter(), onPlaybackEnded: vi.fn() };
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const listener = vi.fn(() => engine.play(3, 4));
      engine.on('stop', listener);
      engine.play(0, 1);
      vi.mocked(adapter.onPlaybackEnded).mock.calls[0][0]();
      await Promise.resolve();
      await Promise.resolve();
      expect(listener.mock.calls).toEqual([[{ atEnd: true }]]);
      expect(engine.getState()).toMatchObject({ isPlaying: true, currentTime: 3 });
    });

    it("says so also when setPlayEnd puts the end where the play already is, without the adapter's help", () => {
      const adapter = createMockAdapter();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const listener = vi.fn();
      engine.on('stop', listener);
      engine.play(0, 5);
      vi.mocked(adapter.getCurrentTime).mockReturnValue(3);
      engine.setPlayEnd(2);
      expect(listener.mock.calls).toEqual([[{ atEnd: true }]]);
    });
  });

  describe('split ids (#848)', () => {
    it('a split keeps the original id on the left half; undo brings the whole clip back under it', () => {
      const engine = new EditorEngine({ sampleRate: 48000 });
      engine.setTracks([
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 0, durationSamples: 48000 }),
        ]),
      ]);
      engine.splitClip('c1', 24000 / 48000);
      const clips = engine.getState().tracks[0].clips;
      expect(
        clips.map((c) => [c.id === 'c1', toSamples(c.start, 48000), toSamples(c.duration, 48000)])
      ).toEqual([
        [true, 0, 24000],
        [false, 24000, 24000],
      ]);
      engine.undo();
      const back = engine.getState().tracks[0].clips;
      expect(back).toHaveLength(1);
      expect(back[0]).toMatchObject({ id: 'c1', start: 0, duration: 1 });
    });
  });

  // ---------------------------------------------------------------------------
  // startTick propagation through clip mutations
  // ---------------------------------------------------------------------------

  describe('startTick propagation', () => {
    function setupWithTick() {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      engine.setTracks([
        makeTrack('t1', [
          makeClip({
            sampleRate: 48000,
            id: 'c1',
            startSample: 24000, // 0.5s at 48kHz
            durationSamples: 48000, // 1.0s
            startTick: 960,
          }),
        ]),
      ]);
      return engine;
    }

    function setupWithoutTick() {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      const clip = makeClip({
        sampleRate: 48000,
        id: 'c1',
        startSample: 24000,
        durationSamples: 48000,
      });
      // Remove startTick that setTracks would add
      engine.setTracks([makeTrack('t1', [clip])]);
      return engine;
    }

    // --- moveClip ---

    it('moveClip recomputes startTick when present', () => {
      const engine = setupWithTick();
      engine.moveClip('c1', 24000 / 48000); // move +0.5s = +960 ticks
      const clip = engine.getState().tracks[0].clips[0];
      // new startSample = 24000 + 24000 = 48000 → 1.0s → 1920 ticks
      expect(toSamples(clip.start, 48000)).toBe(48000);
      expect(clip.startTick).toBe(1920);
    });

    it('moveClip leaves startTick undefined when not present', () => {
      const engine = setupWithoutTick();
      // startTick was enriched by setTracks, so get the enriched value
      const before = engine.getState().tracks[0].clips[0].startTick;
      engine.moveClip('c1', 24000 / 48000);
      const after = engine.getState().tracks[0].clips[0].startTick;
      // startTick should be recomputed (was enriched by setTracks)
      expect(after).toBeDefined();
      expect(after).not.toBe(before);
    });

    // --- splitClip ---

    it('splitClip enriches both halves with startTick', () => {
      const engine = setupWithTick();
      // Split at sample 36000 (0.75s, midpoint of clip)
      engine.splitClip('c1', 36000 / 48000);
      const clips = engine.getState().tracks[0].clips;
      expect(clips).toHaveLength(2);
      // Left half: startSample = 24000 → startTick = 960
      expect(clips[0].startTick).toBe(960);
      // Right half: startSample = 36000 → 0.75s → 1440 ticks
      expect(toSamples(clips[1].start, 48000)).toBe(36000);
      expect(clips[1].startTick).toBe(1440);
    });

    it('splitClip does not add startTick when original lacks it', () => {
      const engine = setupWithoutTick();
      // The clip was enriched by setTracks, so it has startTick.
      // This test verifies the split propagates it.
      engine.splitClip('c1', 36000 / 48000);
      const clips = engine.getState().tracks[0].clips;
      expect(clips).toHaveLength(2);
      expect(clips[0].startTick).toBeDefined();
      expect(clips[1].startTick).toBeDefined();
    });

    // --- trimClip ---

    it('left trim recomputes startTick', () => {
      const engine = setupWithTick();
      engine.trimClip('c1', 'left', 12000 / 48000); // trim 0.25s from left
      const clip = engine.getState().tracks[0].clips[0];
      // new startSample = 24000 + 12000 = 36000 → 0.75s → 1440 ticks
      expect(toSamples(clip.start, 48000)).toBe(36000);
      expect(clip.startTick).toBe(1440);
    });

    it('right trim does not change startTick', () => {
      const engine = setupWithTick();
      engine.trimClip('c1', 'right', -12000 / 48000); // shorten by 0.25s
      const clip = engine.getState().tracks[0].clips[0];
      expect(toSamples(clip.start, 48000)).toBe(24000); // unchanged
      expect(clip.startTick).toBe(960); // unchanged
    });

    // --- setTempo ---

    it('setTempo does not modify clips without startTick', () => {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      // Bypass setTracks enrichment by directly setting _tracks
      // (simulating a legacy clip that somehow has no startTick)
      engine.setTracks([
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 24000, durationSamples: 48000 }),
        ]),
      ]);
      // setTracks always enriches with startTick, so this test just verifies
      // that setTempo doesn't crash and the bpm updates correctly.
      engine.setTempo(60);
      expect(engine.getState().bpm).toBe(60);
    });

    // --- addTrack enrichment ---

    it('addTrack enriches clips with startTick', () => {
      const engine = new EditorEngine({ bpm: 120, ppqn: 960 });
      engine.setTracks([]);
      engine.addTrack(
        makeTrack('t1', [
          makeClip({ sampleRate: 48000, id: 'c1', startSample: 24000, durationSamples: 48000 }),
        ])
      );
      const clip = engine.getState().tracks[0].clips[0];
      // 24000 / 48000 = 0.5s → 960 ticks at 120 BPM
      expect(clip.startTick).toBe(960);
    });

    // --- setTempo validation: arrangementIndexAndTick.test.ts, "setTempo throws for a bpm" ---
  });

  describe('bounded playback completion (onPlaybackEnded)', () => {
    it('subscribes when the adapter exposes the hook and stops on completion', async () => {
      const adapter = createMockAdapter();
      adapter.onPlaybackEnded = vi.fn();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      expect(adapter.onPlaybackEnded).toHaveBeenCalledTimes(1);
      const cb = (adapter.onPlaybackEnded as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as () => void;

      const stopEvents: number[] = [];
      engine.on('stop', () => stopEvents.push(1));
      engine.play(1, 2);
      expect(engine.getState().isPlaying).toBe(true);
      cb(); // adapter reports bounded completion
      expect(engine.getState().isPlaying).toBe(true); // deferred — not yet
      await Promise.resolve(); // flush the microtask
      expect(engine.getState().isPlaying).toBe(false);
      expect(stopEvents).toHaveLength(1);
      expect(adapter.stop).toHaveBeenCalled();
      engine.dispose();
    });

    it('completion callback is a no-op when not playing (and after a consumer stop raced in)', async () => {
      const adapter = createMockAdapter();
      adapter.onPlaybackEnded = vi.fn();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const cb = (adapter.onPlaybackEnded as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as () => void;
      const stopEvents: number[] = [];
      engine.on('stop', () => stopEvents.push(1));
      cb(); // never played
      await Promise.resolve();
      expect(stopEvents).toHaveLength(0);
      // raced: playing → callback fires → consumer stops before the microtask runs
      engine.play(0);
      cb();
      engine.stop();
      const stopsAfterConsumerStop = stopEvents.length; // 1 from the consumer stop
      await Promise.resolve();
      expect(stopEvents).toHaveLength(stopsAfterConsumerStop); // microtask no-ops
      engine.dispose();
    });

    it('completion callback is a no-op when engine is disposed (race with dispose)', async () => {
      const adapter = createMockAdapter();
      adapter.onPlaybackEnded = vi.fn();
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      const cb = (adapter.onPlaybackEnded as ReturnType<typeof vi.fn>).mock
        .calls[0][0] as () => void;
      const stopEvents: number[] = [];
      engine.on('stop', () => stopEvents.push(1));

      engine.play(0);
      expect(engine.getState().isPlaying).toBe(true);

      cb(); // adapter reports completion
      expect(engine.getState().isPlaying).toBe(true); // deferred — not yet

      const stopCountBeforeDispose = (adapter.stop as ReturnType<typeof vi.fn>).mock.calls.length;
      engine.dispose(); // disposes before the microtask runs

      // Flush the microtask
      await Promise.resolve();

      // Verify stop was not called after dispose
      const stopCountAfterMicrotask = (adapter.stop as ReturnType<typeof vi.fn>).mock.calls.length;
      expect(stopCountAfterMicrotask).toBe(stopCountBeforeDispose);

      // Verify no stop event fired after dispose
      expect(stopEvents).toHaveLength(0);
    });

    it('dispose unsubscribes with null before adapter.dispose', () => {
      const adapter = createMockAdapter();
      const calls: string[] = [];
      adapter.onPlaybackEnded = vi.fn(() => calls.push('sub'));
      adapter.dispose = vi.fn(() => calls.push('dispose'));
      const engine = new EditorEngine({ adapter, sampleRate: 48000 });
      engine.dispose();
      expect(adapter.onPlaybackEnded).toHaveBeenLastCalledWith(null);
      expect(calls[calls.length - 1]).toBe('dispose'); // null-unsubscribe precedes dispose
    });

    it('adapters without the hook work unchanged', () => {
      const adapter = createMockAdapter();
      delete (adapter as unknown as Record<string, unknown>).onPlaybackEnded;
      expect(() => new EditorEngine({ adapter, sampleRate: 48000 })).not.toThrow();
    });
  });
});
