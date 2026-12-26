import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock Tone.js
const mockTransport = {
  schedule: vi.fn().mockReturnValue(1),
  clear: vi.fn(),
  seconds: 0,
  state: 'stopped' as string,
  toTicks: (seconds: number) => seconds * 384,
  getSecondsAtTime: () => mockTransport.seconds,
};

const mockGainNode = {
  gain: {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
  },
  connect: vi.fn(),
  disconnect: vi.fn(),
};

const mockContext = {
  rawContext: {
    createGain: vi.fn(() => ({ ...mockGainNode })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      disconnect: vi.fn(),
      onended: null,
    })),
  },
  currentTime: 0,
  lookAhead: 0.1,
  now: () => mockContext.currentTime + mockContext.lookAhead,
  sampleRate: 48000,
};

const faderNativeInput = { name: 'fader-native-input' };
const mockVolume = {
  input: { input: faderNativeInput }, // native GainNode mock
  connect: vi.fn(),
  dispose: vi.fn(),
  volume: { value: 0 },
};

// The pre-fader track input (#660): clip sources → inputGain → [effects] → volume.
const trackNativeInput = { name: 'track-native-input' };
const mockInputGain = {
  input: trackNativeInput,
  connect: vi.fn(),
  disconnect: vi.fn(),
  dispose: vi.fn(),
};

// `input` is the native GainNode behind a Tone Gain (public API): setMute
// writes its AudioParam directly, so mute lands on a suspended context too.
const mockMuteNativeGain = { setValueAtTime: vi.fn() };
const mockMuteGain = {
  gain: { value: 1 },
  input: { gain: mockMuteNativeGain },
  connect: vi.fn(),
  disconnect: vi.fn(),
  dispose: vi.fn(),
};

// The pan stage has its own unit tests in core (panStage.test.ts) and is
// verified against the real Tone graph in a browser; here it is a stub.
const mockPanStage = {
  input: { name: 'pan-in' },
  output: { name: 'pan-out', connect: vi.fn() },
  setPan: vi.fn(),
  setPanLaw: vi.fn(),
  dispose: vi.fn(),
};
vi.mock('tone', () => ({
  // Tone's connect(src, dst) helper — used for the native → Tone edge.
  connect: vi.fn((src: { connect: (dst: unknown) => void }, dst: unknown) => src.connect(dst)),
  Volume: vi.fn(function () {
    return mockVolume;
  }),
  // ToneTrack builds its input as `new Gain({ gain: 1 })` and its mute as
  // `new Gain(0 | 1)` — the argument shape tells the two apart.
  Gain: vi.fn(function (arg: unknown) {
    return typeof arg === 'object' ? mockInputGain : mockMuteGain;
  }),
  getTransport: vi.fn(() => mockTransport),
  getContext: vi.fn(() => mockContext),
  getDestination: vi.fn(() => ({})),
  ToneAudioNode: class {},
}));

// Core stays real (gainToDb, types, and the fade scheduler, whose calls on
// the mock gain param the fade tests read) but for the pan stage.
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn(() => mockPanStage),
}));

import { ToneTrack } from '../ToneTrack';
import type { ClipInfo } from '../ToneTrack';
import { createPanStage, DEFAULT_FADE_TYPE } from '@waveform-playlist/core'; // mocked above
import { Gain, getTransport, Volume } from 'tone'; // mocked above
import type { Track } from '@waveform-playlist/core';

function makeBuffer(length = 48000): AudioBuffer {
  return { length, duration: length / 48000, sampleRate: 48000 } as any;
}

function makeClipInfo(overrides: Partial<ClipInfo> = {}): ClipInfo {
  return {
    buffer: makeBuffer(),
    startTime: 0,
    duration: 1,
    offset: 0,
    gain: 1,
    ...overrides,
  };
}

function makeTrack(id = 't1'): Track {
  return {
    id,
    name: 'Test',
    gain: 1,
    muted: false,
    soloed: false,
    stereoPan: 0,
    startTime: 0,
    endTime: 1,
  };
}

describe('ToneTrack', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransport.seconds = 0;
    mockTransport.state = 'stopped';
    mockContext.currentTime = 0;
    mockContext.lookAhead = 0.1;
  });

  it("a clip's event asks the Transport it is on, not the page's current one", () => {
    // An offline render has a Transport of its own, and the page's is current
    // again while it runs.
    new ToneTrack({ clips: [makeClipInfo({ startTime: 1 })], track: makeTrack() });
    const fire = mockTransport.schedule.mock.lastCall![0] as (time: number) => void;
    const { createBufferSource } = mockContext.rawContext;
    const other = { ...mockTransport, state: 'started' };
    vi.mocked(getTransport).mockReturnValue(other as unknown as ReturnType<typeof getTransport>);
    try {
      fire(1);
      expect(createBufferSource).not.toHaveBeenCalled();
      mockTransport.state = 'started';
      other.state = 'stopped';
      fire(1);
      expect(createBufferSource).toHaveBeenCalledTimes(1);
    } finally {
      vi.mocked(getTransport).mockImplementation(
        () => mockTransport as unknown as ReturnType<typeof getTransport>
      );
    }
  });

  describe('replaceClips', () => {
    it('keeps unchanged clips and their Transport events', () => {
      const clip1 = makeClipInfo({ startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ startTime: 1, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      // 2 clips scheduled
      expect(mockTransport.schedule).toHaveBeenCalledTimes(2);
      mockTransport.clear.mockClear();

      // Replace with same clips — nothing should change
      track.replaceClips([clip1, clip2]);

      expect(mockTransport.clear).not.toHaveBeenCalled();
      // No new schedules (2 kept, 0 added)
      expect(mockTransport.schedule).toHaveBeenCalledTimes(2);
    });

    it('removes changed clips and adds new ones', () => {
      const clip1 = makeClipInfo({ startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ startTime: 1, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      expect(mockTransport.schedule).toHaveBeenCalledTimes(2);
      mockTransport.schedule.mockClear();

      // Replace clip2 with a trimmed version (different duration)
      const clip2Trimmed = makeClipInfo({ startTime: 1, duration: 0.5, buffer: clip2.buffer });
      track.replaceClips([clip1, clip2Trimmed]);

      // clip1 kept (no clear), clip2 cleared + new one scheduled
      expect(mockTransport.clear).toHaveBeenCalledTimes(1);
      expect(mockTransport.schedule).toHaveBeenCalledTimes(1);
    });

    it('removes clips not in the new list', () => {
      const clip1 = makeClipInfo({ startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ startTime: 1, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      mockTransport.clear.mockClear();

      // Replace with only clip1
      track.replaceClips([clip1]);

      // clip2 should be cleared
      expect(mockTransport.clear).toHaveBeenCalledTimes(1);
    });

    it('starts mid-clip source for new clip during playback', () => {
      const clip1 = makeClipInfo({ startTime: 0, duration: 2 });
      const track = new ToneTrack({
        clips: [clip1],
        track: makeTrack(),
      });

      mockTransport.schedule.mockClear();

      // Simulate mid-playback
      mockTransport.state = 'started';
      mockTransport.seconds = 1.0; // Transport at 1s
      mockContext.currentTime = 5.0; // AudioContext time

      // Replace with a different clip that spans position 1.0
      const newClip = makeClipInfo({ startTime: 0, duration: 2, offset: 0.1 });
      track.replaceClips([newClip]);

      // Should schedule new clip + start a mid-clip source
      expect(mockTransport.schedule).toHaveBeenCalledTimes(1);
      const createBufferSource = mockContext.rawContext.createBufferSource;
      expect(createBufferSource).toHaveBeenCalled();
    });

    it('accounts for lookAhead when starting mid-clip source', () => {
      const clip = makeClipInfo({ startTime: 0, duration: 2, offset: 0 });
      const track = new ToneTrack({
        clips: [clip],
        track: makeTrack(),
      });

      mockTransport.schedule.mockClear();
      mockContext.rawContext.createBufferSource.mockClear();

      // Simulate mid-playback: Transport at 1.0s, lookAhead 0.1s
      // Audible position = 1.0 - 0.1 = 0.9s
      mockTransport.state = 'started';
      mockTransport.seconds = 1.0;
      mockContext.currentTime = 5.0;
      mockContext.lookAhead = 0.1;

      // Replace with a modified clip
      const newClip = makeClipInfo({ startTime: 0, duration: 2, offset: 0.05 });
      track.replaceClips([newClip]);

      // Source should start — verify it was created
      const createBufferSource = mockContext.rawContext.createBufferSource;
      expect(createBufferSource).toHaveBeenCalled();

      // The source.start() call should use audible offset (0.9s elapsed, not 1.0s)
      const source = createBufferSource.mock.results[0]?.value;
      expect(source).toBeTruthy();
      const [time, offset, duration] = source.start.mock.calls[0];
      expect(time).toBeCloseTo(5.0, 10);
      // offset = clipInfo.offset + elapsed = 0.05 + 0.9 = 0.95
      expect(offset).toBeCloseTo(0.95, 10);
      // duration = clipInfo.duration - elapsed = 2 - 0.9 = 1.1
      expect(duration).toBeCloseTo(1.1, 10);
    });

    it('does not start mid-clip source when Transport is stopped', () => {
      const clip = makeClipInfo({ startTime: 0, duration: 2 });
      const track = new ToneTrack({
        clips: [clip],
        track: makeTrack(),
      });

      mockContext.rawContext.createBufferSource.mockClear();
      mockTransport.state = 'stopped';

      const newClip = makeClipInfo({ startTime: 0, duration: 1.5 });
      track.replaceClips([newClip]);

      // No mid-clip source — only the constructor's initial source creation
      // and the new schedule callback (not yet fired)
      const callCount = mockContext.rawContext.createBufferSource.mock.calls.length;
      expect(callCount).toBe(0);
    });

    it('uses buffer reference equality, not length', () => {
      const buf1 = makeBuffer(48000);
      const buf2 = makeBuffer(48000); // same length, different object
      const clip1 = makeClipInfo({ buffer: buf1, startTime: 0, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1],
        track: makeTrack(),
      });

      mockTransport.clear.mockClear();
      mockTransport.schedule.mockClear();

      // Replace with same timing but different buffer — should NOT match
      const clip2 = makeClipInfo({ buffer: buf2, startTime: 0, duration: 1 });
      track.replaceClips([clip2]);

      // Old clip cleared, new clip scheduled
      expect(mockTransport.clear).toHaveBeenCalledTimes(1);
      expect(mockTransport.schedule).toHaveBeenCalledTimes(1);
    });

    it('reschedules all clips when newStartTime changes', () => {
      const buf = makeBuffer();
      const clip1 = makeClipInfo({ buffer: buf, startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ buffer: buf, startTime: 2, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      // 2 clips scheduled initially
      expect(mockTransport.schedule).toHaveBeenCalledTimes(2);
      mockTransport.schedule.mockClear();
      mockTransport.clear.mockClear();

      // Move clip1 left: track.startTime shifts from 0 to -1
      // clip1 relative startTime stays 0, clip2 becomes 3
      // Without the fix, clip1 would be "kept" (same relStart=0) with stale Transport event
      track.replaceClips(
        [
          makeClipInfo({ buffer: buf, startTime: 0, duration: 1 }),
          makeClipInfo({ buffer: buf, startTime: 3, duration: 1 }),
        ],
        -1
      );

      // Both old clips cleared, both new clips scheduled
      expect(mockTransport.clear).toHaveBeenCalledTimes(2);
      expect(mockTransport.schedule).toHaveBeenCalledTimes(2);
    });

    it('does not force reschedule when newStartTime is the same', () => {
      const buf = makeBuffer();
      const clip1 = makeClipInfo({ buffer: buf, startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ buffer: buf, startTime: 2, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      mockTransport.schedule.mockClear();
      mockTransport.clear.mockClear();

      // Same startTime, same clips — nothing should change
      track.replaceClips(
        [
          makeClipInfo({ buffer: buf, startTime: 0, duration: 1 }),
          makeClipInfo({ buffer: buf, startTime: 2, duration: 1 }),
        ],
        0 // same as initial track.startTime
      );

      expect(mockTransport.clear).not.toHaveBeenCalled();
      expect(mockTransport.schedule).not.toHaveBeenCalled();
    });

    it('reschedules only changed clips when newStartTime is undefined', () => {
      const buf = makeBuffer();
      const clip1 = makeClipInfo({ buffer: buf, startTime: 0, duration: 1 });
      const clip2 = makeClipInfo({ buffer: buf, startTime: 2, duration: 1 });
      const track = new ToneTrack({
        clips: [clip1, clip2],
        track: makeTrack(),
      });

      mockTransport.schedule.mockClear();
      mockTransport.clear.mockClear();

      // No newStartTime, clip2 changed duration — only clip2 rescheduled
      track.replaceClips([
        makeClipInfo({ buffer: buf, startTime: 0, duration: 1 }),
        makeClipInfo({ buffer: buf, startTime: 2, duration: 0.5 }),
      ]);

      expect(mockTransport.clear).toHaveBeenCalledTimes(1);
      expect(mockTransport.schedule).toHaveBeenCalledTimes(1);
    });

    it('schedules clips at correct absolute time after startTime change', () => {
      const buf = makeBuffer();
      const clip = makeClipInfo({ buffer: buf, startTime: 0, duration: 1 });
      const t = makeTrack();
      t.startTime = 5;
      const track = new ToneTrack({
        clips: [clip],
        track: t,
      });

      // Initial schedule at absolute time 5 + 0 = 5
      expect(mockTransport.schedule).toHaveBeenLastCalledWith(expect.any(Function), 5);
      mockTransport.schedule.mockClear();

      // Move: startTime changes from 5 to 3, clip relStart stays 0
      track.replaceClips([makeClipInfo({ buffer: buf, startTime: 0, duration: 1 })], 3);

      // New schedule at absolute time 3 + 0 = 3
      expect(mockTransport.schedule).toHaveBeenCalledWith(expect.any(Function), 3);
    });
  });

  describe('addClip', () => {
    it('schedules a new clip on the Transport', () => {
      const track = new ToneTrack({
        clips: [],
        track: makeTrack(),
      });

      mockTransport.schedule.mockClear();
      const clip = makeClipInfo({ startTime: 0.5, duration: 1 });
      track.addClip(clip);

      expect(mockTransport.schedule).toHaveBeenCalledTimes(1);
      // Absolute time = track.startTime (0) + clip.startTime (0.5) = 0.5
      expect(mockTransport.schedule).toHaveBeenCalledWith(expect.any(Function), 0.5);
    });
  });

  describe('removeScheduledClip', () => {
    it('clears Transport event and disconnects fadeGainNode', () => {
      const clip = makeClipInfo();
      const track = new ToneTrack({
        clips: [clip],
        track: makeTrack(),
      });

      mockTransport.clear.mockClear();
      track.removeScheduledClip(0);

      expect(mockTransport.clear).toHaveBeenCalledTimes(1);
    });

    it('is a no-op for out-of-bounds index', () => {
      const track = new ToneTrack({
        clips: [],
        track: makeTrack(),
      });

      // Should not throw
      track.removeScheduledClip(5);
      expect(mockTransport.clear).not.toHaveBeenCalled();
    });
  });

  describe('pre-fader signal path (#660)', () => {
    beforeEach(() => {
      mockInputGain.connect.mockClear();
      mockInputGain.disconnect.mockClear();
      mockMuteGain.connect.mockClear();
      mockMuteGain.disconnect.mockClear();
    });

    it('builds the pan stage with the given pan law and wires volume → pan → mute', async () => {
      const { createPanStage } = await import('@waveform-playlist/core');
      mockVolume.connect.mockClear();
      mockPanStage.output.connect.mockClear();

      new ToneTrack({ clips: [], track: makeTrack(), panLaw: 'stereo' });

      // Built from native nodes on Tone's RAW context, never Tone nodes.
      expect(createPanStage).toHaveBeenLastCalledWith(
        mockContext.rawContext,
        makeTrack().stereoPan,
        'stereo'
      );
      expect(mockVolume.connect).toHaveBeenCalledWith(mockPanStage.input);
      expect(mockPanStage.output.connect).toHaveBeenCalledWith(mockMuteGain);
    });

    it('setMute writes the native gain param (no Tone private fields)', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });

      track.setMute(true);
      expect(mockMuteNativeGain.setValueAtTime).toHaveBeenLastCalledWith(0, 0);
      expect(mockMuteGain.gain.value).toBe(0);

      track.setMute(false);
      expect(mockMuteNativeGain.setValueAtTime).toHaveBeenLastCalledWith(1, 0);
      expect(mockMuteGain.gain.value).toBe(1);
    });

    it('setPan drives the pan stage', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      track.setPan(-0.4);
      expect(mockPanStage.setPan).toHaveBeenCalledWith(-0.4);
    });

    it('builds a mono-law pan stage when no law is given', async () => {
      const { createPanStage } = await import('@waveform-playlist/core');
      new ToneTrack({ clips: [], track: makeTrack() });
      expect(createPanStage).toHaveBeenLastCalledWith(
        mockContext.rawContext,
        makeTrack().stereoPan,
        'mono'
      );
    });

    it('setPanLaw switches the pan law', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      track.setPanLaw('stereo');
      expect(mockPanStage.setPanLaw).toHaveBeenCalledWith('stereo');
    });

    it('routes input → volume and mute → destination when there are no effects', () => {
      new ToneTrack({ clips: [], track: makeTrack() });

      expect(mockInputGain.connect).toHaveBeenCalledWith(mockVolume);
      expect(mockMuteGain.connect).toHaveBeenCalledTimes(1);
    });

    it('clip sources feed the track input, not the volume stage', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      const scheduled = track.addClip({
        buffer: { duration: 1 } as AudioBuffer,
        startTime: 0,
        duration: 1,
        offset: 0,
        gain: 1,
      });

      expect(scheduled.fadeGainNode.connect).toHaveBeenCalledWith(trackNativeInput);
      expect(scheduled.fadeGainNode.connect).not.toHaveBeenCalledWith(faderNativeInput);
    });

    it('hands a closure the track input and the FADER as its destination', () => {
      const effects = vi.fn();
      new ToneTrack({ clips: [], track: makeTrack(), effects });

      expect(effects).toHaveBeenCalledWith(mockInputGain, mockVolume, false);
      // The closure owns input → … → fader; the track must not also wire it
      // directly (that would bypass the effects).
      expect(mockInputGain.connect).not.toHaveBeenCalled();
      // Mute still reaches the destination — it is after the effects now.
      expect(mockMuteGain.connect).toHaveBeenCalledTimes(1);
    });
  });

  describe('a pan law the stage refuses', () => {
    it('throws before a Tone node is made', () => {
      // What core's createPanStage does with a law that is not 'mono' or 'stereo'.
      vi.mocked(createPanStage).mockImplementationOnce(() => {
        throw new TypeError('createPanStage: panLaw must be …');
      });

      expect(
        () => new ToneTrack({ clips: [], track: makeTrack(), panLaw: 'auto' as never })
      ).toThrow(TypeError);

      expect(Gain).not.toHaveBeenCalled();
      expect(Volume).not.toHaveBeenCalled();
    });

    it('null is a law that was not given: the mono law', () => {
      new ToneTrack({ clips: [], track: makeTrack(), panLaw: null as never });
      expect(vi.mocked(createPanStage).mock.calls[0][2]).toBe('mono');
    });
  });

  describe('connectEffects / disconnectEffects', () => {
    const chain = () => ({
      input: { name: 'chain-in' } as unknown as AudioNode,
      output: { name: 'chain-out', connect: vi.fn(), disconnect: vi.fn() },
    });

    beforeEach(() => {
      mockInputGain.connect.mockClear();
      mockInputGain.disconnect.mockClear();
      mockMuteGain.connect.mockClear();
      mockMuteGain.disconnect.mockClear();
    });

    it('inserts the chain between the track input and the fader', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      const { input, output } = chain();
      mockInputGain.connect.mockClear();

      track.connectEffects(input, output as unknown as AudioNode);

      expect(mockInputGain.disconnect).toHaveBeenCalledTimes(1);
      expect(mockInputGain.connect).toHaveBeenCalledWith(input);
      expect(output.connect).toHaveBeenCalledWith(faderNativeInput);
      // Post-fader nodes are untouched: mute keeps feeding the destination.
      expect(mockMuteGain.disconnect).not.toHaveBeenCalled();
    });

    it('disconnectEffects restores input → volume and releases the chain return', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      const { input, output } = chain();
      track.connectEffects(input, output as unknown as AudioNode);
      mockInputGain.connect.mockClear();
      mockInputGain.disconnect.mockClear();

      track.disconnectEffects();

      expect(output.disconnect).toHaveBeenCalledWith(faderNativeInput);
      expect(mockInputGain.disconnect).toHaveBeenCalledTimes(1);
      expect(mockInputGain.connect).toHaveBeenCalledWith(mockVolume);
    });

    it('disconnectEffects is a no-op when nothing is connected', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      mockInputGain.disconnect.mockClear();
      track.disconnectEffects();
      expect(mockInputGain.disconnect).not.toHaveBeenCalled();
    });

    it('throws when the track was built with an effects closure', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack(), effects: () => undefined });
      expect(() => track.connectEffects({} as AudioNode, {} as AudioNode)).toThrow(
        /TrackEffectsFunction/
      );
    });

    it('swaps chains when connectEffects is called twice', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      const a = chain();
      const b = chain();
      track.connectEffects(a.input, a.output as unknown as AudioNode);

      track.connectEffects(b.input, b.output as unknown as AudioNode);

      expect(a.output.disconnect).toHaveBeenCalledWith(faderNativeInput);
      expect(mockInputGain.connect).toHaveBeenLastCalledWith(b.input);
      expect(b.output.connect).toHaveBeenCalledWith(faderNativeInput);
    });

    it('still restores routing when the consumer disposed its chain first', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const track = new ToneTrack({ clips: [], track: makeTrack() });
        const { input, output } = chain();
        track.connectEffects(input, output as unknown as AudioNode);
        output.disconnect.mockImplementation(() => {
          throw new Error('not connected');
        });
        mockInputGain.connect.mockClear();

        expect(() => track.disconnectEffects()).not.toThrow();
        expect(mockInputGain.connect).toHaveBeenCalledWith(mockVolume);
      } finally {
        warn.mockRestore();
      }
    });

    it('dispose releases a connected chain return edge', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      const { input, output } = chain();
      track.connectEffects(input, output as unknown as AudioNode);

      track.dispose();

      expect(output.disconnect).toHaveBeenCalledWith(faderNativeInput);
    });
  });

  describe('duration', () => {
    it('returns the max clip end time regardless of array order', () => {
      const track = new ToneTrack({
        clips: [
          makeClipInfo({ startTime: 0, duration: 10 }),
          makeClipInfo({ startTime: 2, duration: 2 }), // array-last ends at 4
        ],
        track: makeTrack(),
      });

      expect(track.duration).toBe(10);
    });
  });

  describe("fades (core's scheduleLiveClipFades on the clip's gain param)", () => {
    const param = mockGainNode.gain;

    it('schedules the rest of the fade-in for a clip added during playback', () => {
      const track = new ToneTrack({ clips: [], track: makeTrack() });
      mockTransport.state = 'started';
      mockTransport.seconds = 1.0;

      track.replaceClips([
        makeClipInfo({
          startTime: 0,
          duration: 4,
          fadeIn: { duration: 1, type: 'linear' },
        }),
      ]);

      // The new clip is started mid-clip inside its fade-in window (0.9 s
      // in: the transport position less the look-ahead) — without the
      // envelope it plays at full gain until the next play().
      const [value, time] = param.setValueAtTime.mock.lastCall!;
      expect(value).toBeCloseTo(0.9, 9);
      expect(time).toBe(0);
      const [end, endTime] = param.linearRampToValueAtTime.mock.lastCall!;
      expect(end).toBe(1);
      expect(endTime).toBeCloseTo(0.1, 9);
    });

    it('a start inside a non-linear fade-in continues the same curve (#1058)', () => {
      const track = new ToneTrack({
        clips: [makeClipInfo({ duration: 4, gain: 0.5, fadeIn: { duration: 2, type: 'sCurve' } })],
        track: makeTrack(),
      });

      // A quarter of the way into the fade.
      track.prepareFades(10, 0.5);

      expect(param.setValueCurveAtTime).toHaveBeenCalledTimes(1);
      const [values, time, duration] = param.setValueCurveAtTime.mock.calls[0];
      expect(time).toBe(10);
      expect(duration).toBe(1.5);
      // The sCurve's level a quarter in is about 0.146 of the gain; a line
      // would be 0.25.
      expect(values[0] / 0.5).toBeCloseTo(0.1464, 3);
      expect(values[values.length - 1]).toBeCloseTo(0.5, 6);
    });

    it('a start inside a fade-out continues it', () => {
      const track = new ToneTrack({
        clips: [makeClipInfo({ duration: 4, fadeOut: { duration: 2, type: 'linear' } })],
        track: makeTrack(),
      });

      track.prepareFades(10, 3.5);

      expect(param.setValueAtTime.mock.lastCall).toEqual([0.25, 10]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[0, 10.5]]);
    });

    it('fades that together are longer than the clip are shortened, and do not overlap (#1058)', () => {
      const track = new ToneTrack({
        clips: [
          makeClipInfo({
            duration: 1,
            fadeIn: { duration: 1.5, type: 'sCurve' },
            fadeOut: { duration: 0.5, type: 'logarithmic' },
          }),
        ],
        track: makeTrack(),
      });

      track.prepareFades(10, 0);

      const curves = param.setValueCurveAtTime.mock.calls.map(([, time, duration]) => [
        time,
        duration,
      ]);
      expect(curves).toEqual([
        [10, 0.75],
        [10.75, 0.25],
      ]);
    });

    it('an untyped fade plays DEFAULT_FADE_TYPE, also from a start inside it', () => {
      const scheduled = (type?: typeof DEFAULT_FADE_TYPE) => {
        param.setValueCurveAtTime.mockClear();
        const track = new ToneTrack({
          clips: [
            makeClipInfo({
              duration: 4,
              gain: 0.5,
              fadeIn: { duration: 2, type },
              fadeOut: { duration: 1, type },
            }),
          ],
          track: makeTrack(),
        });
        track.prepareFades(10, 0.5);
        return param.setValueCurveAtTime.mock.calls.map(([values, time, duration]) => [
          Array.from(values as Float32Array),
          time,
          duration,
        ]);
      };
      const untyped = scheduled();
      expect(untyped).toHaveLength(2);
      expect(untyped).toEqual(scheduled(DEFAULT_FADE_TYPE));
    });

    it('a clip that starts later gets its whole envelope at its own start', () => {
      const track = new ToneTrack({
        clips: [
          makeClipInfo({ startTime: 3, duration: 2, fadeIn: { duration: 1, type: 'linear' } }),
        ],
        track: makeTrack(),
      });

      track.prepareFades(10, 1);

      expect(param.setValueAtTime.mock.lastCall).toEqual([0, 12]);
      expect(param.linearRampToValueAtTime.mock.calls).toEqual([[1, 13]]);
    });

    // Firefox: a value curve that has begun outlives cancelScheduledValues(),
    // and its param refuses every other value until the end of it.
    it('fades that cannot be cancelled are taken off with their gain node', () => {
      type Node = { gain: { isInCurve: boolean; value: number }; disconnect: () => void };
      const nodes: Node[] = [];
      vi.mocked(mockContext.rawContext.createGain).mockImplementation(() => {
        const add = () => {
          if (gain.isInCurve) throw new DOMException("Can't add events during a curve event");
        };
        const gain = {
          isInCurve: false,
          value: 1,
          cancelScheduledValues: vi.fn(),
          setValueAtTime: vi.fn(add),
          linearRampToValueAtTime: vi.fn(add),
          exponentialRampToValueAtTime: vi.fn(add),
          setValueCurveAtTime: vi.fn(() => {
            add();
            gain.isInCurve = true;
          }),
        };
        const node = { gain, connect: vi.fn(), disconnect: vi.fn() };
        nodes.push(node);
        return node;
      });
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const track = new ToneTrack({
        clips: [makeClipInfo({ duration: 10, fadeIn: { duration: 5, type: 'sCurve' }, gain: 0.5 })],
        track: makeTrack(),
      });
      track.prepareFades(10, 0);
      track.cancelFades();
      expect(nodes).toHaveLength(2);
      expect(nodes[1].gain).toMatchObject({ isInCurve: false, value: 0.5 });
      expect(nodes[0].disconnect).toHaveBeenCalled();
      // Nothing is on the new one.
      track.cancelFades();
      expect(nodes).toHaveLength(2);
      // What sounds keeps its node until it has ended.
      track.prepareFades(12, 0);
      track.setScheduleGuardOffset(0);
      track.startMidClipSources(0, 12);
      track.cancelFades();
      expect(nodes).toHaveLength(3);
      expect(nodes[1].disconnect).not.toHaveBeenCalled();
      const source = vi.mocked(mockContext.rawContext.createBufferSource).mock.results.slice(-1)[0]
        .value as { onended: () => void };
      source.onended();
      expect(nodes[1].disconnect).toHaveBeenCalled();
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
      vi.mocked(mockContext.rawContext.createGain).mockImplementation(() => ({ ...mockGainNode }));
    });

    it('clears the earlier envelope first, and skips a clip that has already ended', () => {
      const track = new ToneTrack({
        clips: [makeClipInfo({ duration: 1, fadeIn: { duration: 0.5, type: 'linear' } })],
        track: makeTrack(),
      });

      track.prepareFades(10, 5);
      expect(param.cancelScheduledValues).not.toHaveBeenCalled();

      track.prepareFades(10, 0);
      expect(param.cancelScheduledValues.mock.invocationCallOrder[0]).toBeLessThan(
        param.linearRampToValueAtTime.mock.invocationCallOrder[0]
      );
    });
  });
});
