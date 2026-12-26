import { describe, it, expect, vi } from 'vitest';
import { addRecordedClip, type RecordingClipHost } from '../interactions/recording-clip';
import {
  clipTimeUnits,
  createAnnouncer,
  createClipFromSeconds,
  createTrack,
  createValueSource,
  isLoadingClip,
} from '@waveform-playlist/core';
import type { AudioClip, LoadingClip, PeakData } from '@waveform-playlist/core';
import { announceArrangement, createArrangement } from '@waveform-playlist/engine';
import type { TakePhase } from '@waveform-playlist/engine';
import { editPastAdapter } from './helpers/edit-past-adapter';
import { makePipelineStub } from './helpers/editor-harness';

/** An arrangement holding track 't1' with these clips (#848: the take goes into it). */
function arrangementWith(clips: (AudioClip | LoadingClip)[] = []) {
  return createArrangement({
    tracks: [{ ...createTrack({ name: 't1', clips: [] }), id: 't1', clips }],
  });
}

function trackOf(host: RecordingClipHost, id = 't1') {
  return host._arrangement.getTracks().find((t) => t.id === id)!;
}

function makeHost(overrides: Partial<RecordingClipHost> = {}): RecordingClipHost {
  return {
    samplesPerPixel: 1024,
    renderSamplesPerPixel: 1024,
    mono: false,
    isConnected: true,
    effectiveSampleRate: 48000,
    _arrangement: createArrangement(),
    _peaksData: new Map(),
    _clipSources: new Map(),
    _clipOffsets: new Map(),
    _peakPipeline: makePipelineStub({
      generatePeaks: vi.fn(async () => ({ data: [], length: 0, bits: 16 }) as unknown as PeakData),
    }) as unknown as RecordingClipHost['_peakPipeline'],
    _editPastAdapter: (_during: string, edit: () => void) => edit(),
    dispatchEvent: vi.fn(() => true),
    ...overrides,
  } as RecordingClipHost;
}

function heldTake(now: TakePhase = 'stopping') {
  const { source: phase } = createValueSource(now);
  return { trackId: 't1', phase, stop: async () => {} };
}

/** The rate of the test buffers, and the rate the tests' sample counts are in. */
const RATE = 48000;

function makeBuffer(length: number, sampleRate = RATE): AudioBuffer {
  return {
    length,
    numberOfChannels: 1,
    sampleRate,
    duration: length / sampleRate,
    getChannelData: () => new Float32Array(length),
  } as unknown as AudioBuffer;
}

/**
 * A loading clip and a take over [1 s, 2 s): the clip's peaks end one grid
 * unit after 2 s, so the tail left after the take has less than a unit of
 * them, and the carve drops it (#1067).
 */
function droppedTailClip(): LoadingClip {
  return {
    id: 'L',
    src: '/l.wav',
    start: 0.5661378698889166,
    offset: 1.0236433413811028,
    waveformData: { sample_rate: RATE, duration: 2.4575054751194543 } as never,
  };
}

describe('addRecordedClip', () => {
  it('punch-in: carves overlapped content out of the track before inserting the clip (#579)', async () => {
    const existing = {
      ...createClipFromSeconds({
        start: 0,
        duration: 2048 / RATE,
        offset: 0,
        sourceDuration: 2048 / RATE,
        gain: 1,
      }),
      id: 'existing',
    };
    const host = makeHost({ _arrangement: arrangementWith([existing]) });

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0);
    await vi.waitFor(() => {
      expect(host._peakPipeline.generatePeaks).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 0));

    const track = trackOf(host);
    expect(track.clips).toHaveLength(2);

    const carved = track.clips.find((c) => c.id === 'existing') as AudioClip;
    const recorded = track.clips.find((c) => c.id !== 'existing') as AudioClip;

    // The recorded clip owns [0, 1024) — matching the React provider's
    // punch-in replace semantics.
    expect(recorded.start).toBe(0);
    expect(recorded.duration).toBe(1024 / RATE);
    expect(carved.start).toBe(1024 / RATE);
    expect(carved.offset).toBe(1024 / RATE);
    expect(carved.duration).toBe(1024 / RATE);
  });

  // #848: the track is in the arrangement while its audio loads.
  // Rule (#859): until #859 the loading clip was kept as it was, under the
  // take; clips do not overlap now, so the take carves it too, in seconds.
  it('a take on a track with a loading clip carves the loading clip, as one undo step', async () => {
    const loading: LoadingClip = { id: 'later', src: '/later.wav', start: 0, duration: 1 };
    const host = makeHost({ _arrangement: arrangementWith([loading]) });

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0);
    await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(2));

    const [kept, take] = trackOf(host).clips;
    expect(isLoadingClip(kept)).toBe(true);
    expect(kept).toMatchObject({ id: 'later', start: 1024 / 48000, offset: 1024 / 48000 });
    expect((kept as LoadingClip).duration).toBeCloseTo(1 - 1024 / 48000, 12);
    expect(isLoadingClip(take)).toBe(false);
    host._arrangement.undo();
    expect(trackOf(host).clips.map((c) => c.id)).toEqual(['later']);
    expect(host._arrangement.canUndo).toBe(false);
  });

  it('a loading tail the carve drops is listed in the change as removed, under its own id (#1067)', async () => {
    const loading = droppedTailClip();
    const host = makeHost({ _arrangement: arrangementWith([loading]) });
    const changes: unknown[] = [];
    host._arrangement.subscribe(({ edit: _, ...change }) => changes.push(change));
    addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    await vi.waitFor(() => expect(changes).toHaveLength(1));

    const tailId = `L-carve-${clipTimeUnits(2)}`;
    expect(changes).toEqual([
      { type: 'update', removedClips: [{ trackId: 't1', clipId: tailId, cause: 'requested' }] },
    ]);
    // The take reports its own drop, with its own message (#1067 ruling 5).
    const clipErrors = (host.dispatchEvent as ReturnType<typeof vi.fn>).mock.calls
      .map(([event]) => event as CustomEvent)
      .filter((event) => event.type === 'daw-clip-error')
      .map((event) => ({ ...event.detail, error: String(event.detail.error.message) }));
    expect(clipErrors).toEqual([
      {
        trackId: 't1',
        clipId: tailId,
        error:
          'clip "' +
          tailId +
          '": a recording covered the rest of this clip\'s audio (its peaks end where the take ends); the part after the take is removed',
      },
    ]);
    expect(trackOf(host).clips.map((c) => c.id)).toEqual(['L', expect.any(String)]);
    // One undo step: the loading clip whole again.
    host._arrangement.undo();
    expect(trackOf(host).clips).toEqual([loading]);
  });

  it('a take the playout adapter throws on stands: kept with its caches, its dropped tail reported, one daw-error (#1118)', async () => {
    const arrangement = arrangementWith([droppedTailClip()]);
    const report = vi.fn();
    const pastAdapter = editPastAdapter(arrangement, report);
    const host = makeHost({
      _arrangement: arrangement,
      _editPastAdapter: (_during, edit) => pastAdapter(edit),
    });
    const down = new Error('adapter down');
    // A listener that throws after the change, as the engine's does when its adapter throws.
    (host._arrangement as unknown as { onChange(listener: () => void): void }).onChange(() => {
      throw down;
    });
    addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 0));

    const take = trackOf(host).clips.find((c) => c.id !== 'L')!;
    expect(host._clipSources.has(take.id)).toBe(true);
    expect(host._clipOffsets.has(take.id)).toBe(true);
    expect(host._peaksData.has(take.id)).toBe(true);
    expect(report.mock.calls).toEqual([[down]]);
    const types = vi
      .mocked(host.dispatchEvent)
      .mock.calls.map(([event]) => (event as CustomEvent).type);
    expect(types).toEqual(['daw-clip-error', 'daw-recording-clip-add']);
  });

  it('a take the arrangement refuses reports no dropped tail, only the recording error (#1067)', async () => {
    // The carve drops the tail, and another track already holds the id the
    // take gets (core's ids are the time and random bytes, pinned here):
    // the arrangement refuses the update, so the take is lost and no tail is
    // reported.
    const now = vi.spyOn(Date, 'now').mockReturnValue(1);
    const random = vi.spyOn(crypto, 'getRandomValues').mockImplementation((bytes) => bytes);
    const takeId = createClipFromSeconds({ start: 0, duration: 1, sourceDuration: 1 }).id;
    const holder = {
      ...createClipFromSeconds({ start: 0, duration: 1, offset: 0, sourceDuration: 1, gain: 1 }),
      id: takeId,
    };
    const host = makeHost({
      _arrangement: createArrangement({
        tracks: [
          { ...createTrack({ name: 't1', clips: [] }), id: 't1', clips: [droppedTailClip()] },
          { ...createTrack({ name: 't2', clips: [] }), id: 't2', clips: [holder] },
        ],
      }),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      // The take's id is made here, synchronously.
      addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    } finally {
      now.mockRestore();
      random.mockRestore();
    }
    await vi.waitFor(() => expect(host.dispatchEvent).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 0));
    const events = vi.mocked(host.dispatchEvent).mock.calls.map(([event]) => event as CustomEvent);
    expect(events.map((event) => event.type)).toEqual(['daw-recording-error']);
    expect(String(events[0].detail.error.cause.message)).toContain(`"${takeId}"`);
    expect(trackOf(host).clips).toEqual([droppedTailClip()]);
  });

  it('a dropped tail whose id a clip of the track holds takes a free one, and the take is kept (#1119)', async () => {
    const takenId = `L-carve-${clipTimeUnits(2)}`;
    const other = {
      ...createClipFromSeconds({ start: 10, duration: 1, offset: 0, sourceDuration: 1, gain: 1 }),
      id: takenId,
    };
    const host = makeHost({ _arrangement: arrangementWith([droppedTailClip(), other]) });
    const changes: unknown[] = [];
    host._arrangement.subscribe(({ edit: _, ...change }) => changes.push(change));
    addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    await vi.waitFor(() => expect(changes).toHaveLength(1));

    expect(changes).toEqual([
      {
        type: 'update',
        removedClips: [{ trackId: 't1', clipId: `${takenId}-2`, cause: 'requested' }],
      },
    ]);
    expect(trackOf(host).clips.map((c) => c.id)).toEqual(['L', takenId, expect.any(String)]);
    const types = vi.mocked(host.dispatchEvent).mock.calls.map(([event]) => event.type);
    expect(types).not.toContain('daw-recording-error');
  });

  it('a kept tail whose id another track holds takes a free one, and the take is kept (#1119)', async () => {
    const whole = createClipFromSeconds({
      start: 0,
      duration: 3,
      offset: 0,
      sourceDuration: 3,
      gain: 1,
    });
    const tailId = `${whole.id}-carve-${clipTimeUnits(2)}`;
    const holder = {
      ...createClipFromSeconds({ start: 0, duration: 1, offset: 0, sourceDuration: 1, gain: 1 }),
      id: tailId,
    };
    const host = makeHost({
      _arrangement: createArrangement({
        tracks: [
          { ...createTrack({ name: 't1', clips: [] }), id: 't1', clips: [whole] },
          { ...createTrack({ name: 't2', clips: [] }), id: 't2', clips: [holder] },
        ],
      }),
    });
    const changes: unknown[] = [];
    host._arrangement.subscribe(({ edit: _, ...change }) => changes.push(change));
    addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    await vi.waitFor(() => expect(changes).toHaveLength(1));

    expect(trackOf(host).clips.map((c) => c.id)).toEqual([
      whole.id,
      `${tailId}-2`,
      expect.any(String),
    ]);
    expect(trackOf(host, 't2').clips.map((c) => c.id)).toEqual([tailId]);
  });

  it('a disconnected editor reports no dropped tail', async () => {
    const host = makeHost({
      _arrangement: arrangementWith([droppedTailClip()]),
      isConnected: false,
    });
    const changes: unknown[] = [];
    host._arrangement.subscribe(({ edit: _, ...change }) => changes.push(change));
    addRecordedClip(host, 't1', makeBuffer(RATE), 1, 1, 0);
    await vi.waitFor(() => expect(changes).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));
    // The tail was dropped and listed; nothing is dispatched from a detached editor.
    expect(changes).toEqual([
      {
        type: 'update',
        removedClips: [
          { trackId: 't1', clipId: `L-carve-${clipTimeUnits(2)}`, cause: 'requested' },
        ],
      },
    ]);
    expect(host.dispatchEvent).not.toHaveBeenCalled();
  });

  it('does not orphan a _peaksData entry when the track was removed during peak generation', async () => {
    const host = makeHost(); // the arrangement has no such track — simulates removal mid-generation

    addRecordedClip(host, 'gone-track', makeBuffer(1000), 0, 1000 / RATE, 0);
    await vi.waitFor(() => {
      expect(host._peakPipeline.generatePeaks).toHaveBeenCalled();
    });
    // Let the .then() continuation settle
    await new Promise((r) => setTimeout(r, 0));

    // Cleanup must cover every per-clip cache, not just _clipSources — the
    // clip never enters the engine, so nothing else ever deletes this entry.
    expect(host._clipSources.size).toBe(0);
    expect(host._peaksData.size).toBe(0);
  });
});

describe('addRecordedClip peak scale (audit wave 5)', () => {
  it('generates finalized peaks at renderSamplesPerPixel and records clip offsets', async () => {
    // In beats mode renderSamplesPerPixel is tick-derived and differs from
    // samplesPerPixel — the container is laid out in render space, so peaks
    // at the temporal scale draw at the wrong width. And without a
    // _clipOffsets entry, the statechange sync treats the clip as uncached
    // and re-runs the worker after EVERY recording.
    const host = makeHost({ renderSamplesPerPixel: 237, _arrangement: arrangementWith() });
    const buf = makeBuffer(96000);

    addRecordedClip(host, 't1', buf, 1, 2, 0);
    await vi.waitFor(() => {
      expect(host._peakPipeline.generatePeaks).toHaveBeenCalled();
    });

    expect(host._peakPipeline.generatePeaks).toHaveBeenCalledWith(buf, 237, false);
    const [clipId] = [...host._clipSources.keys()];
    expect(host._clipOffsets.get(clipId)).toEqual({ offsetSamples: 0, durationSamples: 96000 });
    await new Promise((r) => setTimeout(r, 0));
  });
});

describe('addRecordedClip: the clip name (#1179)', () => {
  for (const [given, saved] of [
    [undefined, 'Recording'],
    ['   ', 'Recording'],
    ['  Take 1 ', 'Take 1'],
  ] as const) {
    it(`clipName ${JSON.stringify(given)} saves the clip as ${saved}, as the React editor does`, async () => {
      const host = makeHost({ _arrangement: arrangementWith() });
      addRecordedClip(host, 't1', makeBuffer(48000), 0, 1, 0, given);
      await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));
      expect(trackOf(host).clips[0].name).toBe(saved);
    });
  }
});

describe('addRecordedClip: a take in seconds', () => {
  it('a buffer at another rate than the editor starts where the take started and is as long as the buffer', async () => {
    // The editor counts at 48000; the worklet captured at 44100.
    const host = makeHost({ effectiveSampleRate: 48000, _arrangement: arrangementWith() });
    const buf = makeBuffer(2 * 44100, 44100);

    addRecordedClip(host, 't1', buf, 4, 2, 0);
    await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));

    const take = trackOf(host).clips[0] as AudioClip;
    expect(take).toMatchObject({ start: 4, duration: 2, offset: 0, sourceDuration: 2 });
    expect(take).not.toHaveProperty('sampleRate');
    // The cache of what the peaks cover is in the buffer's own samples.
    expect(host._clipOffsets.get(take.id)).toEqual({ offsetSamples: 0, durationSamples: 88200 });
  });

  it("the latency to skip is cut from the buffer, in the buffer's samples", async () => {
    const host = makeHost({ _arrangement: arrangementWith() });
    const buf = makeBuffer(44100, 44100);
    const made: AudioBufferOptions[] = [];
    vi.stubGlobal(
      'AudioBuffer',
      class {
        length: number;
        sampleRate: number;
        numberOfChannels: number;
        duration: number;
        constructor(options: AudioBufferOptions) {
          made.push(options);
          this.length = options.length;
          this.sampleRate = options.sampleRate;
          this.numberOfChannels = options.numberOfChannels ?? 1;
          this.duration = options.length / options.sampleRate;
        }
        copyToChannel() {}
      }
    );
    try {
      // 0.1 s of latency at 44100 is 4410 samples; 0.9 s is left.
      addRecordedClip(host, 't1', buf, 1, 0.9, 0.1);
      await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));
    } finally {
      vi.unstubAllGlobals();
    }
    expect(made).toEqual([{ numberOfChannels: 1, length: 39690, sampleRate: 44100 }]);
    const take = trackOf(host).clips[0] as AudioClip;
    expect(take).toMatchObject({ start: 1, duration: 0.9, offset: 0, sourceDuration: 0.9 });
  });

  it("the take's part of the buffer ends where its end in the source is, counted from the parts (#1064)", async () => {
    const U = 282_240_000;
    const host = makeHost({ _arrangement: arrangementWith() });
    const buf = makeBuffer(96000);
    const made: AudioBufferOptions[] = [];
    vi.stubGlobal(
      'AudioBuffer',
      class {
        length: number;
        sampleRate: number;
        numberOfChannels: number;
        duration: number;
        constructor(options: AudioBufferOptions) {
          made.push(options);
          this.length = options.length;
          this.sampleRate = options.sampleRate;
          this.numberOfChannels = options.numberOfChannels ?? 1;
          this.duration = options.length / options.sampleRate;
        }
        copyToChannel() {}
      }
    );
    try {
      // From a start 0.45 of a unit past 1 s, an offset 0.3 of a unit past
      // 0.5 s (sample 24,000) and a duration 0.1 of a unit past 94,082,939
      // units: counted from the parts the end in the source is 235,202,940
      // units, half a sample past sample 40,000 (5,880 units a sample), so
      // sample 40,001. The unit of offset + duration, and the parts counted
      // from a start of 0, are a unit less: sample 40,000.
      addRecordedClip(host, 't1', buf, 1 + 0.45 / U, (94_082_939 + 0.1) / U, 0.5 + 0.3 / U);
      await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));
    } finally {
      vi.unstubAllGlobals();
    }
    expect(made).toEqual([{ numberOfChannels: 1, length: 16_001, sampleRate: RATE }]);
  });
});

// #659: a recorded take has no <daw-clip> element, so its id used to be
// unreachable — absent from editor.tracks and from daw-recording-complete
// (which fires BEFORE the clip exists).
describe('addRecordedClip clip addressability (#659)', () => {
  function makeLoadedHost(overrides: Partial<RecordingClipHost> = {}) {
    return makeHost({
      _arrangement: arrangementWith(),
      ...overrides,
    });
  }

  async function settle(host: RecordingClipHost) {
    await vi.waitFor(() => {
      expect(host._peakPipeline.generatePeaks).toHaveBeenCalled();
    });
    await new Promise((r) => setTimeout(r, 0));
  }

  it('the take is in the arrangement under its name, where editor.tracks reads it (#848)', async () => {
    const host = makeLoadedHost();

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0, 'Take 1');
    await settle(host);

    expect(trackOf(host).clips[0]).toMatchObject({ name: 'Take 1' });
  });

  it('dispatches daw-recording-clip-add with trackId + clipId AFTER the clip reaches the arrangement', async () => {
    const order: string[] = [];
    const dispatchEvent = vi.fn((e: Event) => {
      order.push(e.type);
      return true;
    });
    const host = makeLoadedHost({ dispatchEvent });
    host._arrangement.subscribe(() => order.push('arrangement'));

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0);
    await settle(host);

    expect(order).toEqual(['arrangement', 'daw-recording-clip-add']);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.bubbles).toBe(true);
    expect(event.composed).toBe(true);
    expect(event.detail).toEqual({
      trackId: 't1',
      clipId: trackOf(host).clips[0].id,
    });
  });

  it('a track an Undo took during peak generation: the loss, with the audio of the take', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = makeHost();
    const release = vi.fn(() => expect(host.dispatchEvent).not.toHaveBeenCalled());
    const buf = makeBuffer(1000);
    const say = vi.fn();
    announceArrangement(host._arrangement, { ...createAnnouncer(), say });

    addRecordedClip(host, 'gone-track', buf, 2, 1000 / RATE, 0, undefined, {
      arrangement: host._arrangement,
      trackName: 'Vocals',
      held: heldTake(),
      release,
    });
    await settle(host);

    expect(host.dispatchEvent).toHaveBeenCalledTimes(1);
    const event = vi.mocked(host.dispatchEvent).mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('daw-recording-error');
    const message = 'The recording on "Vocals" could not be saved: the track is gone.';
    expect(event.detail).toEqual({
      trackId: 'gone-track',
      error: new Error(message),
      audioBuffer: buf,
      start: 2,
      duration: 1000 / RATE,
      offset: 0,
    });
    expect(warn).toHaveBeenCalledWith('[dawcore] ' + message);
    expect(say.mock.calls.map(([name, facts]) => [name, facts().error.message])).toEqual([
      ['recordingFailed', message],
    ]);
    expect(release).toHaveBeenCalled();
  });

  it('the take is let go once its clip is in, before the events that say so', async () => {
    const host = makeLoadedHost();
    const release = vi.fn(() => {
      expect(trackOf(host).clips).toHaveLength(1);
      expect(host.dispatchEvent).not.toHaveBeenCalled();
    });
    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0, undefined, {
      arrangement: host._arrangement,
      trackName: 't1',
      held: heldTake(),
      release,
    });
    expect(release).not.toHaveBeenCalled();
    await settle(host);
    expect(release).toHaveBeenCalledTimes(1);
    expect(host.dispatchEvent).toHaveBeenCalled();
  });

  it('does not dispatch on a disconnected editor', async () => {
    const host = makeLoadedHost({ isConnected: false });

    await addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0);

    expect(host.dispatchEvent).not.toHaveBeenCalled();
    // On its track, and no worker is started for its peaks.
    expect(host._arrangement.getTracks()[0].clips.length).toBeGreaterThan(0);
    expect(host._peakPipeline.generatePeaks).not.toHaveBeenCalled();
  });
});

describe('a take whose arrangement was swapped out while its peaks were made (#1294)', () => {
  it('is saved there, with nothing kept for the arrangement played now', async () => {
    const own = arrangementWith();
    const edit = vi.fn((_during: string, call: () => void) => call());
    const host = makeHost({ _arrangement: own, _editPastAdapter: edit });
    const added = addRecordedClip(host, 't1', makeBuffer(RATE), 0, 1, 0, undefined, {
      arrangement: own,
      trackName: 't1',
      held: heldTake(),
      release: vi.fn(),
    });
    const played = arrangementWith();
    Object.assign(host, { _arrangement: played });
    await added;
    expect(own.getTracks()[0].clips).toHaveLength(1);
    expect(played.getTracks()[0].clips).toEqual([]);
    // An adapter's error is heard on the arrangement that changed.
    expect(edit).toHaveBeenCalledWith(expect.any(String), expect.any(Function), own);
    expect([host._clipSources.size, host._clipOffsets.size, host._peaksData.size]).toEqual([
      0, 0, 0,
    ]);
  });
});

describe('a take the arrangement refuses (#859 review)', () => {
  it('is reported as daw-recording-error, not as a peaks failure, and leaves no cache', async () => {
    // A MIDI track refuses an audio take.
    const host = makeHost({
      _arrangement: createArrangement({
        tracks: [{ ...createTrack({ name: 't1', kind: 'midi', clips: [] }), id: 't1' }],
      }),
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const say = vi.fn();
    const release = vi.fn();
    announceArrangement(host._arrangement, { ...createAnnouncer(), say, hold: () => release });
    const held = heldTake('recording');
    const buf = makeBuffer(1024);
    addRecordedClip(host, 't1', buf, 0, 1024 / RATE, 0, undefined, {
      arrangement: host._arrangement,
      trackName: 't1',
      held,
      release: host._arrangement.addTake(held),
    });
    await vi.waitFor(() => expect(host.dispatchEvent).toHaveBeenCalled());
    // The take that was waited for is the one that failed.
    expect(release).toHaveBeenCalledTimes(1);
    say.mock.calls.splice(0, say.mock.calls.length - 1);
    const event = vi.mocked(host.dispatchEvent).mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('daw-recording-error');
    expect(say.mock.calls.map(([name, facts]) => [name, facts()])).toEqual([
      ['recordingFailed', { error: event.detail.error }],
    ]);
    expect(event.detail.trackId).toBe('t1');
    expect(event.detail.error.message).toBe(
      'The recording on "t1" could not be saved: the track does not take it.'
    );
    expect(event.detail.error.cause).toBeInstanceOf(Error);
    // The audio is the page's to keep.
    expect(event.detail).toMatchObject({ audioBuffer: buf, start: 0, duration: 1024 / RATE });
    expect(host._clipSources.size).toBe(0);
    expect(host._peaksData.size).toBe(0);
    expect(trackOf(host).clips).toEqual([]);
  });

  it('is announced by the arrangement the editor plays now, after a swap', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = createArrangement({
      tracks: [{ ...createTrack({ name: 't1', kind: 'midi', clips: [] }), id: 't1' }],
    });
    const host = makeHost({ _arrangement: own });
    const added = addRecordedClip(host, 't1', makeBuffer(RATE), 0, 1, 0, undefined, {
      arrangement: own,
      trackName: 't1',
      held: heldTake(),
      release: vi.fn(),
    });
    const played = arrangementWith();
    Object.assign(host, { _arrangement: played });
    const say = vi.fn();
    announceArrangement(played, { ...createAnnouncer(), say });
    await added;
    expect(say.mock.calls.map(([name]) => name)).toEqual(['recordingFailed']);
  });
});

describe("a take whose peaks the editor's own disconnect cut off (#683)", () => {
  function abortedHost(overrides: Partial<RecordingClipHost> = {}) {
    return makeHost({
      _arrangement: arrangementWith(),
      _peakPipeline: makePipelineStub({
        generatePeaks: vi.fn(() => Promise.reject(new DOMException('cancelled', 'AbortError'))),
      }) as unknown as RecordingClipHost['_peakPipeline'],
      ...overrides,
    });
  }

  it('is kept: it enters the arrangement with no peaks yet, and nothing is reported', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = abortedHost();

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0, 'Take 1');
    await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));

    const take = trackOf(host).clips[0];
    expect(take).toMatchObject({ name: 'Take 1' });
    // The next sync makes its peaks: the buffer and part are kept, the peaks are not there.
    expect(host._clipSources.get(take.id)).toBeDefined();
    expect(host._clipOffsets.get(take.id)).toEqual({ offsetSamples: 0, durationSamples: 1024 });
    expect(host._peaksData.has(take.id)).toBe(false);
    const types = vi.mocked(host.dispatchEvent).mock.calls.map((c) => (c[0] as Event).type);
    expect(types).toEqual(['daw-recording-clip-add']);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a real failure of its peaks keeps the take with no waveform, warned once, as any clip (#683)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const host = abortedHost({
      _peakPipeline: makePipelineStub({
        generatePeaks: vi.fn(() => Promise.reject(new Error('worker error'))),
        failedAttempts: vi.fn(() => 1),
      }) as unknown as RecordingClipHost['_peakPipeline'],
    });

    addRecordedClip(host, 't1', makeBuffer(1024), 0, 1024 / RATE, 0, 'Take 1');
    await vi.waitFor(() => expect(trackOf(host).clips).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 0));

    const take = trackOf(host).clips[0];
    expect(take).toMatchObject({ name: 'Take 1' });
    expect(host._clipSources.get(take.id)).toBeDefined();
    expect(host._peaksData.has(take.id)).toBe(false);
    const types = vi.mocked(host.dispatchEvent).mock.calls.map((c) => (c[0] as Event).type);
    expect(types).toEqual(['daw-recording-clip-add']);
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      '[dawcore] Worker peak generation failed: Error: worker error',
    ]);
    warn.mockRestore();
  });
});
