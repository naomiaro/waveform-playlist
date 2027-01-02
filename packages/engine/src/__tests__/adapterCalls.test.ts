/**
 * What the adapter is called with, and how often `statechange` is emitted,
 * for every operation that touches tracks (#812).
 *
 * These tests pin the engine as it is. An expectation here changes only
 * when a rule of the arrangement changes it, with a comment naming the rule.
 */
import { describe, it, expect, vi, afterEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';
import { BeatsEngine as EditorEngine } from './helpers/beatsEngine';
import type { EngineState } from '../types';
import { recordingAdapter } from './helpers/recordingAdapter';
import { withoutViewFields } from './helpers/viewFields';
import type {
  AdapterCall,
  RecordingAdapterOptions,
  TrackSummary,
} from './helpers/recordingAdapter';
import { sampleClip, toSamples } from './helpers/samples';

const SAMPLE_RATE = 48000;

function clip(id: string, startSample: number) {
  return {
    ...sampleClip({
      startSample,
      durationSamples: 48000,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 96000,
    }),
    id,
  };
}

function track(id: string, clips: ReturnType<typeof clip>[]): ClipTrack {
  return { ...createTrack({ name: id, clips }), id };
}

/** A: a1 at 0 s and a2 at 2 s, one second each. B: b1 at 0 s. */
function fixture(): ClipTrack[] {
  return [track('A', [clip('a1', 0), clip('a2', 96000)]), track('B', [clip('b1', 0)])];
}

const A: TrackSummary = { id: 'A', clips: ['a1', 'a2'] };
const B: TrackSummary = { id: 'B', clips: ['b1'] };

const setTracksCall = (tracks: TrackSummary[]): AdapterCall => ({
  method: 'setTracks',
  args: [tracks],
});
const addTrackCall = (summary: TrackSummary): AdapterCall => ({
  method: 'addTrack',
  args: [summary],
});
const removeTrackCall = (id: string): AdapterCall => ({ method: 'removeTrack', args: [id] });
const updateTrackCall = (summary: TrackSummary): AdapterCall => ({
  method: 'updateTrack',
  args: [summary.id, summary],
});

function setup(options: RecordingAdapterOptions = {}) {
  const adapter = recordingAdapter(options);
  const engine = new EditorEngine({ adapter, sampleRate: SAMPLE_RATE });
  const states: EngineState[] = [];
  engine.on('statechange', (state) => states.push(state));
  engine.setTracks(fixture());
  adapter.reset();
  states.length = 0;
  const startOf = (trackId: string, clipId: string): number => {
    const found = engine
      .getState()
      .tracks.find((t) => t.id === trackId)
      ?.clips.find((c) => c.id === clipId);
    if (!found) throw new Error(`no clip ${clipId} on ${trackId}`);
    return toSamples(found.start, SAMPLE_RATE);
  };
  const summaries = (): TrackSummary[] =>
    engine.getState().tracks.map((t) => ({ id: t.id, clips: t.clips.map((c) => c.id) }));
  return { adapter, engine, states, startOf, summaries };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each([
  { name: 'an adapter with addTrack, removeTrack and updateTrack', incremental: true },
  { name: 'an adapter with setTracks only', incremental: false },
])('adapter calls with $name', ({ incremental }) => {
  /** One track sent to the adapter: `updateTrack`, or every track through `setTracks`. */
  const oneTrack = (summary: TrackSummary, all: TrackSummary[]): AdapterCall[] =>
    incremental ? [updateTrackCall(summary)] : [setTracksCall(all)];
  /** Every track sent one by one, as an undo with the same number of tracks does. */
  const everyTrack = (all: TrackSummary[]): AdapterCall[] =>
    all.flatMap((summary) => oneTrack(summary, all));

  describe('track operations', () => {
    it('setTracks: what differs (one setTracks without the track methods), one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.setTracks([
        track('A', [clip('a1', 48000), clip('a2', 96000)]),
        track('B', [clip('b1', 0)]),
      ]);
      expect(adapter.calls).toEqual(incremental ? [updateTrackCall(A)] : [setTracksCall([A, B])]);
      expect(states).toHaveLength(1);
    });

    it('addTrack: the new track only, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.addTrack(track('C', [clip('c1', 0)]));
      const C = { id: 'C', clips: ['c1'] };
      expect(adapter.calls).toEqual(
        incremental ? [{ method: 'addTrack', args: [C] }] : [setTracksCall([A, B, C])]
      );
      expect(states).toHaveLength(1);
    });

    it('removeTrack: the id only, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.removeTrack('A');
      expect(adapter.calls).toEqual(
        incremental ? [{ method: 'removeTrack', args: ['A'] }] : [setTracksCall([B])]
      );
      expect(states).toHaveLength(1);
    });

    it('removeTrack of an unknown id: no call, no emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.removeTrack('nope');
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
    });

    it('removeTrack of the selected track: the next state has no selected track', () => {
      const { engine, states } = setup({ incremental });
      engine.selectTrack('A');
      states.length = 0;
      engine.removeTrack('A');
      expect(states).toHaveLength(1);
      expect(states[0].selectedTrackId).toBeNull();
    });

    it('updateTrack(id, track): that track, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.updateTrack('A', track('A', [clip('a3', 0)]));
      const next = { id: 'A', clips: ['a3'] };
      expect(adapter.calls).toEqual(oneTrack(next, [next, B]));
      expect(states).toHaveLength(1);
    });

    it('updateTrack(id): forwards the current track, no emission, no undo step', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.updateTrack('A');
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(0);
      expect(engine.canUndo).toBe(false);
    });

    // Rule (#812): updateTrack with an id no track has does nothing. (Before:
    // an undo step, a version bump, an adapter call and an emission.)
    it('updateTrack(id, track) with an unknown id: nothing', () => {
      const { adapter, engine, states, summaries } = setup({ incremental });
      const before = engine.getState().tracksVersion;
      engine.updateTrack('nope', track('nope', [clip('n1', 0)]));
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
      expect(engine.getState().tracksVersion).toBe(before);
      expect(engine.canUndo).toBe(false);
      expect(summaries()).toEqual([A, B]);
    });

    it('reorderTrack: no adapter call, one emission', () => {
      const { adapter, engine, states, summaries } = setup({ incremental });
      engine.reorderTrack('A', 1);
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(1);
      expect(summaries()).toEqual([B, A]);
    });
  });

  describe('clip operations', () => {
    it('moveClip: the clip’s track, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      expect(toSamples(engine.moveClip('a1', 1000 / SAMPLE_RATE), SAMPLE_RATE)).toBe(1000);
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(1);
    });

    it('moveClip with skipAdapter: no adapter call, one emission', () => {
      const { adapter, engine, states, startOf } = setup({ incremental });
      expect(toSamples(engine.moveClip('a1', 1000 / SAMPLE_RATE, true), SAMPLE_RATE)).toBe(1000);
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(1);
      expect(startOf('A', 'a1')).toBe(1000);
    });

    it('trimClip on the left edge: the clip’s track, one emission', () => {
      const { adapter, engine, states, startOf } = setup({ incremental });
      engine.trimClip('a2', 'left', 1000 / SAMPLE_RATE);
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(1);
      expect(startOf('A', 'a2')).toBe(97000);
    });

    it('trimClip on the right edge: the clip’s track, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.trimClip('a1', 'right', -1000 / SAMPLE_RATE);
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(1);
      expect(toSamples(states[0].tracks[0].clips[0].duration, SAMPLE_RATE)).toBe(47000);
    });

    it('trimClip with skipAdapter: no adapter call, one emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.trimClip('a1', 'right', -1000 / SAMPLE_RATE, true);
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(1);
      expect(toSamples(states[0].tracks[0].clips[0].duration, SAMPLE_RATE)).toBe(47000);
    });

    it('splitClip: the clip’s track with both halves, one emission', () => {
      const { adapter, engine, states, summaries } = setup({ incremental });
      engine.splitClip('a1', 24000 / SAMPLE_RATE);
      const after = summaries();
      expect(after[0].clips).toHaveLength(3);
      expect(after[0].clips[2]).toBe('a2');
      expect(adapter.calls).toEqual(oneTrack(after[0], after));
      expect(states).toHaveLength(1);
    });
  });

  describe('undo and redo', () => {
    // Rule (#812, immutability): a snapshot is a reference, so a track an undo
    // did not touch is the same object before and after and is NOT sent. Only
    // the tracks that differ are.
    it.each([
      ['a move', (engine: EditorEngine) => void engine.moveClip('a1', 1000 / SAMPLE_RATE)],
      ['a trim', (engine: EditorEngine) => engine.trimClip('a1', 'right', -1000 / SAMPLE_RATE)],
      ['a split', (engine: EditorEngine) => engine.splitClip('a1', 24000 / SAMPLE_RATE)],
      [
        'an updateTrack',
        (engine: EditorEngine) => engine.updateTrack('A', track('A', [clip('a3', 0)])),
      ],
    ])('of %s: only the track that differs is sent, one emission each way', (_, edit) => {
      const { adapter, engine, states, summaries } = setup({ incremental });
      edit(engine);
      const edited = summaries();
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(summaries()).toEqual([A, B]);
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(1);

      adapter.reset();
      states.length = 0;
      engine.redo();
      expect(summaries()).toEqual(edited);
      expect(adapter.calls).toEqual(oneTrack(edited[0], edited));
      expect(states).toHaveLength(1);
    });

    // Rule (#812, immutability): the order of tracks is not audible and no
    // track object differs, so nothing is sent.
    it('of a reorderTrack: no adapter call, one emission each way', () => {
      const { adapter, engine, states, summaries } = setup({ incremental });
      engine.reorderTrack('A', 1);
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(summaries()).toEqual([A, B]);
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(1);

      engine.redo();
      expect(summaries()).toEqual([B, A]);
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(2);
    });

    it('of edits on two tracks in one transaction: both tracks are sent, in track order', () => {
      const { adapter, engine } = setup({ incremental });
      engine.beginTransaction();
      engine.moveClip('b1', 1000 / SAMPLE_RATE);
      engine.moveClip('a1', 1000 / SAMPLE_RATE);
      engine.commitTransaction();
      adapter.reset();
      engine.undo();
      expect(adapter.calls).toEqual(everyTrack([A, B]));
    });

    // Rule (#1436): a track that plays the same gets no call, so the one that
    // came and the one that went are sent alone. An adapter
    // that cannot do that gets every track, in one `setTracks`.
    it('of a transaction that removed one track and added another: those two (same count, other tracks)', () => {
      const { adapter, engine } = setup({ incremental });
      engine.beginTransaction();
      engine.removeTrack('A');
      engine.addTrack(track('D', [clip('d1', 0)]), { undoable: true });
      engine.commitTransaction();
      adapter.reset();
      engine.undo();
      expect(adapter.calls).toEqual(
        incremental ? [addTrackCall(A), removeTrackCall('D')] : [setTracksCall([A, B])]
      );
    });

    it('of an addTrack: that track alone each way', () => {
      const { adapter, engine, states } = setup({ incremental });
      const C = { id: 'C', clips: ['c1'] };
      engine.addTrack(track('C', [clip('c1', 0)]), { undoable: true });
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(adapter.calls).toEqual(incremental ? [removeTrackCall('C')] : [setTracksCall([A, B])]);
      expect(states).toHaveLength(1);

      adapter.reset();
      states.length = 0;
      engine.redo();
      expect(adapter.calls).toEqual(incremental ? [addTrackCall(C)] : [setTracksCall([A, B, C])]);
      expect(states).toHaveLength(1);
    });

    it('of a removeTrack: that track alone each way', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.removeTrack('A');
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(adapter.calls).toEqual(incremental ? [addTrackCall(A)] : [setTracksCall([A, B])]);
      expect(states).toHaveLength(1);

      adapter.reset();
      states.length = 0;
      engine.redo();
      expect(adapter.calls).toEqual(incremental ? [removeTrackCall('A')] : [setTracksCall([B])]);
      expect(states).toHaveLength(1);
    });

    // Rule (#812): the selected track id names a track, so it is cleared when
    // a restore takes that track away. (Before: it stayed.)
    it('undo of an addTrack clears the selected track id when it was that track', () => {
      const { engine } = setup({ incremental });
      engine.addTrack(track('C', [clip('c1', 0)]), { undoable: true });
      engine.selectTrack('C');
      engine.undo();
      expect(engine.getState().tracks.map((t) => t.id)).toEqual(['A', 'B']);
      expect(engine.getState().selectedTrackId).toBeNull();
    });

    it('undo with nothing to undo: no call, no emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.undo();
      engine.redo();
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
    });
  });

  describe('transactions', () => {
    it('a move drag (begin, three moves with skipAdapter, updateTrack(id), commit): one adapter call, on drop', () => {
      const { adapter, engine, states, startOf } = setup({ incremental });
      engine.beginTransaction();
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      expect(adapter.calls).toEqual([]);
      expect(engine.canUndo).toBe(false);

      engine.updateTrack('A');
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));

      engine.commitTransaction();
      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      // Rule (#812): the commit is a history change and is announced, so
      // canUndo is never stale. (Before: three emissions, none for the commit.)
      expect(states).toHaveLength(4);
      expect(states[3].canUndo).toBe(true);
      expect(startOf('A', 'a1')).toBe(300);
      expect(engine.canUndo).toBe(true);

      // One step for the whole drag.
      engine.undo();
      expect(startOf('A', 'a1')).toBe(0);
      expect(engine.canUndo).toBe(false);
    });

    // Rule (#812, immutability): only the dragged clip's track is sent back.
    it('the same drag aborted: the dragged track is sent back, one more emission, no undo step', () => {
      const { adapter, engine, states, startOf } = setup({ incremental });
      engine.beginTransaction();
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      engine.abortTransaction();

      expect(adapter.calls).toEqual(oneTrack(A, [A, B]));
      expect(states).toHaveLength(4);
      expect(startOf('A', 'a1')).toBe(0);
      expect(engine.canUndo).toBe(false);
      expect(engine.canRedo).toBe(false);
    });

    it('a transaction with no change, committed: no call, no emission, no undo step', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.beginTransaction();
      engine.commitTransaction();
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
      expect(engine.canUndo).toBe(false);
    });

    it('a transaction with no change, aborted: no call, no emission', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.beginTransaction();
      engine.abortTransaction();
      expect(adapter.calls).toEqual([]);
      expect(states).toHaveLength(0);
    });

    // Rule (#812): every history change is announced. (Before: no emission.)
    it('commitTransaction with a change emits one statechange and calls no adapter', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.beginTransaction();
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      states.length = 0;
      engine.commitTransaction();
      expect(states).toHaveLength(1);
      expect(states[0].canUndo).toBe(true);
      expect(adapter.calls).toEqual([]);
    });

    // Rule (#812): undo and redo with a transaction open abort it first, then
    // act. (Before: the undo acted and the transaction stayed open.)
    it('undo while a transaction is open: the transaction is aborted, then the undo acts', () => {
      const { adapter, engine, states, startOf } = setup({ incremental });
      engine.moveClip('a1', 1000 / SAMPLE_RATE);
      engine.beginTransaction();
      engine.moveClip('a1', 100 / SAMPLE_RATE, true);
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(startOf('A', 'a1')).toBe(0);
      // Two restores (the abort, then the undo), each sending the track that differs.
      expect(adapter.calls).toEqual([...oneTrack(A, [A, B]), ...oneTrack(A, [A, B])]);
      expect(states).toHaveLength(2);
      expect(engine.canRedo).toBe(true);

      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      engine.commitTransaction();
      expect(warn).toHaveBeenCalledTimes(1); // no transaction is open any more
    });
  });

  describe('mixer setters', () => {
    const setters = [
      ['setTrackVolume', (engine: EditorEngine, id: string) => engine.setTrackVolume(id, 0.5), 0.5],
      ['setTrackMute', (engine: EditorEngine, id: string) => engine.setTrackMute(id, true), true],
      ['setTrackSolo', (engine: EditorEngine, id: string) => engine.setTrackSolo(id, true), true],
      ['setTrackPan', (engine: EditorEngine, id: string) => engine.setTrackPan(id, -0.5), -0.5],
    ] as const;

    it.each(setters)(
      '%s for a known track: the adapter call, one emission, mixerVersion only',
      (method, call, value) => {
        const { adapter, engine, states } = setup({ incremental });
        const before = engine.getState();
        call(engine, 'A');
        expect(adapter.calls).toEqual([{ method, args: ['A', value] }]);
        expect(states).toHaveLength(1);
        expect(states[0].mixerVersion).toBe(before.mixerVersion + 1);
        expect(states[0].tracksVersion).toBe(before.tracksVersion);
        // Rule (#843): a setter call is an undo step, announced by its one
        // emission; before, it was no step (`canUndo` false).
        expect(engine.canUndo).toBe(true);
      }
    );

    // Rule (#812, the mixer part): a setter for a track the arrangement does
    // not hold changes no state, so nothing is emitted and mixerVersion
    // stays. The adapter is still called (dawcore sets values for a track
    // that is still loading). Before: one emission and a version bump.
    it.each(setters)(
      '%s for an unknown track: the adapter is still called, no emission',
      (method, call, value) => {
        const { adapter, engine, states, summaries } = setup({ incremental });
        const before = engine.getState();
        call(engine, 'still-loading');
        expect(adapter.calls).toEqual([{ method, args: ['still-loading', value] }]);
        expect(states).toHaveLength(0);
        expect(engine.getState().mixerVersion).toBe(before.mixerVersion);
        expect(summaries()).toEqual([A, B]);
      }
    );

    // Rule (#843): a saved state holds the mix. An undo that changes only the
    // mix reaches the adapter through the mixer setters, never a track call
    // (a setTracks interrupts playback; Tone's updateTrack carries no mix).
    it('an undo of the mix calls the mixer setters only', () => {
      const { adapter, engine, states } = setup({ incremental });
      engine.setTrackVolume('A', 0.5);
      const before = engine.getState();
      adapter.reset();
      states.length = 0;

      engine.undo();
      expect(adapter.calls).toEqual([{ method: 'setTrackVolume', args: ['A', 1] }]);
      expect(states).toHaveLength(1);
      expect(states[0].tracksVersion).toBe(before.tracksVersion);
      expect(states[0].mixerVersion).toBe(before.mixerVersion + 1);
      expect(engine.getState().tracks[0].volume).toBe(1);

      adapter.reset();
      engine.redo();
      expect(adapter.calls).toEqual([{ method: 'setTrackVolume', args: ['A', 0.5] }]);
    });

    it('an undo of a move and a mix change together: the track call, then the setter', () => {
      const { adapter, engine } = setup({ incremental });
      engine.beginTransaction();
      engine.moveClip('a1', 1000 / SAMPLE_RATE);
      engine.setTrackMute('B', true);
      engine.commitTransaction();
      adapter.reset();

      engine.undo();
      expect(adapter.calls).toEqual([
        ...oneTrack(A, [A, B]),
        { method: 'setTrackMute', args: ['B', false] },
      ]);
    });

    it('a mixer value set on a track reaches the adapter with the track afterwards', () => {
      const { adapter, engine } = setup({ incremental });
      engine.setTrackVolume('A', 0.25);
      adapter.reset();
      engine.updateTrack('A');
      const sent = incremental
        ? (adapter.rawCalls[0].args[1] as ClipTrack)
        : (adapter.rawCalls[0].args[0] as ClipTrack[])[0];
      expect(sent.volume).toBe(0.25);
    });
  });

  describe('setTempo', () => {
    it('tells the tempos, then every track one by one, one emission', () => {
      const { adapter, engine, states } = setup({ incremental, timed: true });
      const before = engine.getState().tracksVersion;
      engine.setTempo(60);
      const tempos = [{ beat: 0, bpm: 60, interpolation: 'step' }];
      expect(adapter.calls).toEqual([
        { method: 'setMusicalTime', args: [{ tempos, meters: [] }] },
        ...everyTrack([A, B]),
      ]);
      expect(states).toHaveLength(1);
      expect(states[0].bpm).toBe(60);
      expect(states[0].tracksVersion).toBe(before + 1);
      // a2 was at 2 s = 4 beats at 120 bpm; at 60 bpm that is 4 s.
      expect(toSamples(states[0].tracks[0].clips[1].start, SAMPLE_RATE)).toBe(192000);
    });
  });
});

describe('what the adapter is handed, and when', () => {
  /** The track of an `updateTrack` call, as the object that was passed. */
  const sentTrack = (call: AdapterCall): ClipTrack => call.args[1] as ClipTrack;

  it('a move sends the track with the clip already moved', () => {
    const { adapter, engine } = setup();
    engine.moveClip('a1', 1000 / SAMPLE_RATE);
    expect(toSamples(sentTrack(adapter.rawCalls[0]).clips[0].start, SAMPLE_RATE)).toBe(1000);
  });

  // Rule (#812, immutability): nothing is written into a track after it was
  // sent, so "the stored object" is shown by identity with getState().tracks.
  // (Before: by a later in-place mixer write landing on the sent object.)
  // Rule (review of #930, view fields): the adapter is given the stored track
  // without core's TRACK_VIEW_FIELDS, a copy of the track object that shares
  // its clips. So "the stored object" is shown by its clips array, the same
  // object, and by the copy equalling the stored track without those fields.
  // (Before: the adapter was given the stored track object itself.)
  it('an undo sends the restored track, and it is the stored object', () => {
    const { adapter, engine } = setup();
    engine.moveClip('a1', 1000 / SAMPLE_RATE);
    adapter.reset();
    engine.undo();
    const sent = sentTrack(adapter.rawCalls[0]);
    expect(toSamples(sent.clips[0].start, SAMPLE_RATE)).toBe(0);
    expect(sent.clips).toBe(engine.getState().tracks[0].clips);
    expect(sent).toEqual(withoutViewFields(engine.getState().tracks[0]));
  });

  it('a mixer write leaves the object the adapter was sent as it was; the next state has a new one', () => {
    const { adapter, engine } = setup();
    engine.updateTrack('A');
    const sent = sentTrack(adapter.rawCalls[0]);
    engine.setTrackVolume('A', 0.3);
    expect(sent.volume).toBe(1);
    expect(engine.getState().tracks[0].volume).toBe(0.3);
  });

  // Rule (review of #930, view fields): the adapter is given the stored track
  // without core's TRACK_VIEW_FIELDS, a copy of the track object that shares
  // its clips. So "the stored object" is shown by its clips array, the same
  // object, and by the copy equalling the stored track without those fields.
  // (Before: the adapter was given the stored track object itself.)
  it('addTrack and updateTrack(id, track) send a track whose clips have beats, and it is the stored object', () => {
    const { adapter, engine } = setup();
    engine.addTrack(track('C', [clip('c1', 48000)]));
    engine.updateTrack('A', track('A', [clip('a3', 48000)]));
    const added = adapter.rawCalls[0].args[0] as ClipTrack;
    const updated = sentTrack(adapter.rawCalls[1]);
    expect(added.clips[0].startBeat).toBe(2);
    expect(updated.clips[0].startBeat).toBe(2);
    expect(added.clips).toBe(engine.getState().tracks[2].clips);
    expect(added).toEqual(withoutViewFields(engine.getState().tracks[2]));
    expect(updated.clips).toBe(engine.getState().tracks[0].clips);
    expect(updated).toEqual(withoutViewFields(engine.getState().tracks[0]));
  });

  // Rule (review of #930, view fields): the adapter is given the stored track
  // without core's TRACK_VIEW_FIELDS, a copy of the track object that shares
  // its clips. So "the stored object" is shown by its clips array, the same
  // object, and by the copy equalling the stored track without those fields.
  // (Before: the adapter was given the stored track object itself.)
  it('setTracks sends the stored tracks', () => {
    const { adapter, engine } = setup({ incremental: false });
    engine.setTracks(fixture());
    const sent = adapter.rawCalls[0].args[0] as ClipTrack[];
    const stored = engine.getState().tracks;
    expect(sent.map((t) => t.clips)).toEqual(stored.map((t) => t.clips));
    sent.forEach((t, i) => expect(t.clips).toBe(stored[i].clips));
    expect(sent).toEqual(stored.map(withoutViewFields));
  });

  it.each([
    ['moveClip', (engine: EditorEngine) => void engine.moveClip('a1', 1000 / SAMPLE_RATE)],
    ['trimClip', (engine: EditorEngine) => engine.trimClip('a1', 'right', -1000 / SAMPLE_RATE)],
    ['splitClip', (engine: EditorEngine) => engine.splitClip('a1', 24000 / SAMPLE_RATE)],
    ['addTrack', (engine: EditorEngine) => engine.addTrack(track('C', []))],
    ['removeTrack', (engine: EditorEngine) => engine.removeTrack('A')],
    ['updateTrack', (engine: EditorEngine) => engine.updateTrack('A', track('A', []))],
    ['setTracks', (engine: EditorEngine) => engine.setTracks(fixture())],
    ['setTrackVolume', (engine: EditorEngine) => engine.setTrackVolume('A', 0.5)],
    ['undo', (engine: EditorEngine) => engine.undo()],
  ])('%s: the adapter is called before statechange is emitted', (_, run) => {
    const { adapter, engine } = setup();
    engine.moveClip('a2', 1000 / SAMPLE_RATE); // something for the undo case to undo
    adapter.reset();
    const callsAtEmission: number[] = [];
    engine.on('statechange', () => callsAtEmission.push(adapter.calls.length));
    run(engine);
    expect(adapter.calls.length).toBeGreaterThan(0);
    expect(callsAtEmission).toEqual([adapter.calls.length]);
  });
});

describe('a statechange listener that calls back into the engine', () => {
  it('gets both emissions in order, each with its own tracksVersion, and no third call', () => {
    const { engine, summaries } = setup();
    const start = engine.getState().tracksVersion;
    const seen: number[] = [];
    let reentered = false;
    engine.on('statechange', (state) => {
      seen.push(state.tracksVersion);
      if (!reentered) {
        reentered = true;
        engine.reorderTrack('A', 1);
      }
    });

    engine.moveClip('a1', 1000 / SAMPLE_RATE);

    expect(seen).toEqual([start + 1, start + 2]);
    expect(summaries()).toEqual([B, A]);
  });

  // Rule (#812, ordered delivery): a change made from inside a listener is
  // delivered after the one being handled has reached every listener.
  // (Before: nested, so a later listener was told about the second change first.)
  it('a later listener is told about both changes in the order they were made', () => {
    const { engine } = setup();
    const start = engine.getState().tracksVersion;
    let reentered = false;
    engine.on('statechange', () => {
      if (!reentered) {
        reentered = true;
        engine.reorderTrack('A', 1);
      }
    });
    const later: number[] = [];
    engine.on('statechange', (state) => later.push(state.tracksVersion));

    engine.moveClip('a1', 1000 / SAMPLE_RATE);

    expect(later).toEqual([start + 1, start + 2]);
  });
});
