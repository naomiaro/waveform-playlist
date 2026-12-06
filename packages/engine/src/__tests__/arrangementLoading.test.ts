/**
 * Loading clips in the arrangement (#812, part 4): a clip whose audio is not
 * loaded yet is held by the arrangement, kept through every operation and
 * every undo step, and left out of what an engine plays and reports.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTrack, isLoadingClip } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { EditorEngine, createArrangement } from '../index';
import type { Arrangement } from '../index';
import { recordingAdapter } from './helpers/recordingAdapter';
import { sampleClip, toSamples } from './helpers/samples';

const SAMPLE_RATE = 48000;
const SECOND = SAMPLE_RATE;

function clip(id: string, startSample: number): AudioClip {
  return {
    ...sampleClip({
      startSample,
      durationSamples: SECOND,
      offsetSamples: 0,
      sampleRate: SAMPLE_RATE,
      sourceDurationSamples: 4 * SECOND,
    }),
    id,
  };
}

/** A clip still loading. `start` is in seconds: 1 would be on top of a loaded clip at one second. */
function loading(id: string, start = 1): LoadingClip {
  return { id, src: `/media/${id}.opus`, start, duration: 1 };
}

function track(id: string, clips: ArrangementTrack['clips']): ArrangementTrack {
  return { ...createTrack({ name: id, clips: [] }), id, clips };
}

/** Track A: a loaded clip at 0 s, a loading clip at 1 s, a loaded clip at 3 s. Track B: one loaded clip. */
function fixture(): ArrangementTrack[] {
  return [
    track('A', [clip('a1', 0), loading('L'), clip('a2', 3 * SECOND)]),
    track('B', [clip('b1', 0)]),
  ];
}

const clipsOf = (arrangement: Arrangement, trackId: string) =>
  arrangement.getTracks().find((t) => t.id === trackId)!.clips;
const clipIds = (arrangement: Arrangement, trackId: string) =>
  clipsOf(arrangement, trackId).map((c) => c.id);
const heldLoading = (arrangement: Arrangement) =>
  clipsOf(arrangement, 'A').find((c) => c.id === 'L') as LoadingClip;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe('a loading clip enters the arrangement', () => {
  it('is held as a copy, with its fields, and is given no tick', () => {
    const mine = loading('L');
    const arrangement = createArrangement();
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    arrangement.setTracks([track('A', [clip('a1', 0), mine])]);

    const held = heldLoading(arrangement);
    expect(held).not.toBe(mine);
    expect(held).toEqual(mine);
    expect('startTick' in held).toBe(false);
    expect(isLoadingClip(held)).toBe(true);
    // The loaded clip beside it did get its tick.
    expect((clipsOf(arrangement, 'A')[0] as AudioClip).startTick).toBe(0);
    engine.dispose();
  });

  it('is the same object after an engine attaches', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const before = heldLoading(arrangement);
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    // The attach gave the loaded clips their ticks ...
    expect((clipsOf(arrangement, 'A')[2] as AudioClip).startTick).toBeGreaterThan(0);
    // ... and left the loading clip alone.
    expect(heldLoading(arrangement)).toBe(before);
    expect('startTick' in heldLoading(arrangement)).toBe(false);
    engine.dispose();
  });

  it('a tempo change leaves it as it is, also one that came with a tick from plain JavaScript', () => {
    // LoadingClip has no startTick; an untyped caller can still pass one.
    const withTick = { ...loading('L', 3), startTick: 960 } as LoadingClip;
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', SECOND), withTick])] });
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    const before = heldLoading(arrangement);

    engine.setTempo(60);
    // The loaded clip was moved by the recompute ...
    expect(toSamples((clipsOf(arrangement, 'A')[0] as AudioClip).start, SAMPLE_RATE)).toBe(
      2 * SECOND
    );
    // ... the loading clip was not given a sample position.
    expect(heldLoading(arrangement)).toBe(before);
    expect(isLoadingClip(heldLoading(arrangement))).toBe(true);
    engine.dispose();
  });

  it('is frozen with its track outside production builds', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    expect(Object.isFrozen(heldLoading(arrangement))).toBe(true);
  });

  it('through addTrack and through both forms of updateTrack', () => {
    const arrangement = createArrangement();
    arrangement.addTrack(track('A', [loading('L')]));
    expect(clipIds(arrangement, 'A')).toEqual(['L']);

    arrangement.updateTrack('A', track('A', [loading('L'), loading('M', 2)]));
    expect(clipIds(arrangement, 'A')).toEqual(['L', 'M']);

    const held = heldLoading(arrangement);
    arrangement.updateTrack('A', (current) => ({
      ...current,
      clips: [...current.clips, loading('N', 4)],
    }));
    expect(clipIds(arrangement, 'A')).toEqual(['L', 'M', 'N']);
    // The function form keeps the clip objects the arrangement already held.
    expect(heldLoading(arrangement)).toBe(held);
  });

  it('two clips of one id on a track are refused, also when one of them is loading', () => {
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([track('A', [clip('x', 0), loading('x')])])).toThrow(
      /duplicate clip id "x"/
    );
    expect(arrangement.getTracks()).toEqual([]);
  });
});

describe('a loading clip survives every operation on its track', () => {
  it('as the same object, in its place, through clip edits, a reorder and a mixer change', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const held = heldLoading(arrangement);

    expect(toSamples(arrangement.moveClip('A', 'a2', SECOND / SAMPLE_RATE), SAMPLE_RATE)).toBe(
      SECOND
    );
    arrangement.trimClip('A', 'a2', 'right', -SECOND / 2 / SAMPLE_RATE);
    arrangement.reorderTrack('A', 1);
    arrangement.setTrackVolume('A', 0.5);
    expect(heldLoading(arrangement)).toBe(held);
    expect(clipIds(arrangement, 'A')).toEqual(['a1', 'L', 'a2']);

    arrangement.splitClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
    expect(heldLoading(arrangement)).toBe(held);
    const ids = clipIds(arrangement, 'A');
    // The two halves stand where a1 stood; the loading clip is still after them.
    expect(ids).toHaveLength(4);
    expect(ids[2]).toBe('L');
    expect(ids[3]).toBe('a2');
  });

  it('and is in the undo steps: undo and redo bring back states that hold it', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const held = heldLoading(arrangement);

    arrangement.updateTrack('A', (current) => ({
      ...current,
      clips: current.clips.filter((c) => c.id !== 'L'),
    }));
    expect(clipIds(arrangement, 'A')).toEqual(['a1', 'a2']);

    arrangement.undo();
    expect(clipIds(arrangement, 'A')).toEqual(['a1', 'L', 'a2']);
    expect(heldLoading(arrangement)).toBe(held);

    arrangement.redo();
    expect(clipIds(arrangement, 'A')).toEqual(['a1', 'a2']);
  });
});

describe('a loading clip cannot be edited', () => {
  it('moveClip, trimClip and splitClip warn and change nothing', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const tracks = arrangement.getTracks();
    const version = arrangement.tracksVersion;

    expect(toSamples(arrangement.moveClip('A', 'L', SECOND / SAMPLE_RATE), SAMPLE_RATE)).toBe(0);
    arrangement.trimClip('A', 'L', 'right', -1000 / SAMPLE_RATE);
    arrangement.splitClip('A', 'L', (SECOND + 1000) / SAMPLE_RATE);

    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.tracksVersion).toBe(version);
    expect(arrangement.canUndo).toBe(false);
    const messages = warn.mock.calls.map((call: unknown[]) => String(call[0]));
    expect(messages).toHaveLength(3);
    expect(messages[0]).toMatch(/moveClip: clip "L" in track "A" is still loading/);
    expect(messages[1]).toMatch(/trimClip: clip "L" in track "A" is still loading/);
    expect(messages[2]).toMatch(/splitClip: clip "L" in track "A" is still loading/);
  });

  it('getClipBounds is null and constrainTrimDelta is 0, as for a clip that is not there', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    expect(arrangement.getClipBounds('A', 'L')).toBeNull();
    expect(
      toSamples(arrangement.constrainTrimDelta('A', 'L', 'right', -1000 / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(0);
    // The control: a loaded clip on the same track has both.
    expect(arrangement.getClipBounds('A', 'a2')).toEqual({
      offset: 0,
      duration: 1,
      start: 3,
      sourceDuration: 4,
    });
    expect(
      toSamples(
        arrangement.constrainTrimDelta('A', 'a2', 'right', -1000 / SAMPLE_RATE),
        SAMPLE_RATE
      )
    ).toBe(-1000);
  });

  it('through the engine too', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    const events = vi.fn();
    engine.on('statechange', events);

    expect(toSamples(engine.moveClip('A', 'L', SECOND / SAMPLE_RATE), SAMPLE_RATE)).toBe(0);
    engine.trimClip('A', 'L', 'right', -1000 / SAMPLE_RATE);
    engine.splitClip('A', 'L', (SECOND + 1000) / SAMPLE_RATE);
    expect(engine.getClipBounds('A', 'L')).toBeNull();
    expect(
      toSamples(engine.constrainTrimDelta('A', 'L', 'right', -1000 / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(0);
    expect(events).not.toHaveBeenCalled();
    engine.dispose();
  });
});

describe('a loading clip of known length is a neighbour (#859)', () => {
  // Rule (#859): until #859 a1 (0 to 1 s) moved and grew through the loading
  // clip at 1 s, which counted for nothing until its audio arrived; dropped
  // or released before then, the two overlapped once it did.
  it('a move stops at a loading clip', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    expect(toSamples(arrangement.moveClip('A', 'a1', SECOND / SAMPLE_RATE), SAMPLE_RATE)).toBe(0);
    // a2 (3 s) moves left as far as the loading clip's end, 2 s.
    expect(
      toSamples(arrangement.moveClip('A', 'a2', (-5 * SECOND) / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(-SECOND);
  });

  it('a trim stops at a loading clip', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    expect(
      toSamples(
        arrangement.constrainTrimDelta('A', 'a1', 'right', SECOND / SAMPLE_RATE),
        SAMPLE_RATE
      )
    ).toBe(0);
    expect(
      toSamples(
        arrangement.constrainTrimDelta('A', 'a2', 'left', (-5 * SECOND) / SAMPLE_RATE),
        SAMPLE_RATE
      )
    ).toBe(0);
    // a2's source starts at its offset 0: give it room to the left first.
    arrangement.trimClip('A', 'a2', 'left', SECOND / 2 / SAMPLE_RATE);
    expect(
      toSamples(
        arrangement.constrainTrimDelta('A', 'a2', 'left', (-5 * SECOND) / SAMPLE_RATE),
        SAMPLE_RATE
      )
    ).toBe(-SECOND / 2);
  });

  it('a clip of unknown length holds its start: a move stops there', () => {
    const unknown: LoadingClip = { id: 'U', src: '/media/U.opus', start: 2 };
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0), unknown])] });
    expect(
      toSamples(arrangement.moveClip('A', 'a1', (5 * SECOND) / SAMPLE_RATE), SAMPLE_RATE)
    ).toBe(SECOND);
    expect(
      toSamples(
        arrangement.constrainTrimDelta('A', 'a1', 'right', (5 * SECOND) / SAMPLE_RATE),
        SAMPLE_RATE
      )
    ).toBe(0);
  });
});

describe('a loading clip and the kind of its track', () => {
  const midiClip = (id: string): AudioClip => ({
    ...clip(id, 0),
    midiNotes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }],
  });
  const midiTrack = (id: string, clips: ArrangementTrack['clips']): ArrangementTrack => ({
    ...track(id, clips),
    kind: 'midi',
  });

  // A loading clip becomes an audio clip and nothing else, so on a MIDI track
  // it is the same mistake as a loaded audio clip there (#756).
  it('a loading clip on a MIDI track is refused by every way in, and nothing changes', () => {
    const mixed = (id = 'M') => ({ ...midiTrack(id, [midiClip('m1'), loading('L')]) });
    const refusal = /Track "M" is an? midi track but its clip "L" is an audio clip/;
    expect(() => createArrangement({ tracks: [mixed()] })).toThrow(refusal);

    const arrangement = createArrangement({ tracks: [midiTrack('M', [midiClip('m1')])] });
    const tracks = arrangement.getTracks();
    const told = vi.fn();
    arrangement.subscribe(told);

    expect(() => arrangement.setTracks([mixed()])).toThrow(refusal);
    expect(() => arrangement.addTrack({ ...mixed(), id: 'M2', name: 'M' })).toThrow(refusal);
    expect(() => arrangement.updateTrack('M', mixed())).toThrow(refusal);
    expect(() =>
      arrangement.updateTrack('M', (current) => ({
        ...current,
        clips: [...current.clips, loading('L')],
      }))
    ).toThrow(refusal);

    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.canUndo).toBe(false);
    expect(told).not.toHaveBeenCalled();
    expect(arrangement.sources.getSnapshot().sources.size).toBe(0);
  });

  it('a clip that names a src and carries midiNotes is a MIDI clip, not a loading clip: without times it is refused', () => {
    const odd = { ...loading('L'), midiNotes: [] } as unknown as LoadingClip;
    expect(isLoadingClip(odd)).toBe(false);
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([midiTrack('M', [midiClip('m1'), odd])])).toThrow(
      /Track "M", clip "L": offset must be a finite number >= 0, got undefined/
    );
    // On an audio track it is refused for its kind.
    expect(() => arrangement.setTracks([track('A', [odd])])).toThrow(
      /Track "A" is an? audio track but its clip "L" is a midi clip/
    );
  });

  it('a track that is given the kind midi while it holds a loading clip is refused', () => {
    const arrangement = createArrangement({ tracks: [track('A', [loading('L')])] });
    expect(() =>
      arrangement.updateTrack('A', (current) => ({ ...current, kind: 'midi' as const }))
    ).toThrow(/is an? midi track but its clip "L" is an audio clip/);
    expect(arrangement.getTracks()[0].kind).toBe('audio');
  });

  it('a MIDI clip beside a loading clip on an audio track is refused', () => {
    const arrangement = createArrangement();
    expect(() => arrangement.setTracks([track('A', [loading('L'), midiClip('m1')])])).toThrow(
      /is an audio track but its clip "m1" is a midi clip/
    );
  });
});

describe('what an engine plays and reports leaves loading clips out', () => {
  const trackArgs = (calls: { method: string; args: unknown[] }[]): ClipTrack[] =>
    calls.flatMap((call) => {
      if (call.method === 'setTracks') return call.args[0] as ClipTrack[];
      if (call.method === 'addTrack') return [call.args[0] as ClipTrack];
      if (call.method === 'updateTrack') return [call.args[1] as ClipTrack];
      return [];
    });

  it('the adapter never receives one, whatever path a track takes to it', () => {
    for (const incremental of [true, false]) {
      const adapter = recordingAdapter({ incremental });
      const arrangement = createArrangement({ tracks: fixture() });
      const engine = new EditorEngine({ adapter, arrangement, sampleRate: SAMPLE_RATE });

      arrangement.addTrack(track('C', [loading('L2'), clip('c1', 0)]));
      arrangement.updateTrack('B', track('B', [clip('b1', 0), loading('L3', 2)]));
      arrangement.moveClip('A', 'a2', SECOND / SAMPLE_RATE);
      arrangement.reorderTrack('C', 0);
      arrangement.removeTrack('B');
      arrangement.undo();
      arrangement.redo();
      arrangement.beginTransaction();
      arrangement.splitClip('A', 'a1', SECOND / 2 / SAMPLE_RATE);
      arrangement.abortTransaction();
      engine.setTempo(90);
      engine.updateTrack('A');
      arrangement.setTracks(fixture());

      const sent = trackArgs(adapter.rawCalls);
      // Every kind of call was made (with incremental: false they are all setTracks).
      const methods = new Set(adapter.rawCalls.map((call) => call.method));
      expect(methods.has('setTracks')).toBe(true);
      if (incremental) {
        expect(methods.has('addTrack')).toBe(true);
        expect(methods.has('updateTrack')).toBe(true);
      }
      expect(sent.length).toBeGreaterThan(8);
      const loadingSent = sent.flatMap((t) => t.clips).filter((c) => isLoadingClip(c));
      expect(loadingSent).toEqual([]);
      // What it was sent for A is A's loaded clips, in order.
      const lastA = [...sent].reverse().find((t) => t.id === 'A')!;
      expect(lastA.clips.map((c) => c.id)).toEqual(['a1', 'a2']);
      engine.dispose();
    }
  });

  it('getState().tracks has the loaded clips only; the arrangement has all of them', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });

    const state = engine.getState();
    expect(state.tracks.map((t) => t.clips.map((c) => c.id))).toEqual([['a1', 'a2'], ['b1']]);
    expect(clipIds(arrangement, 'A')).toEqual(['a1', 'L', 'a2']);
    // The loaded clip objects are the arrangement's own.
    expect(state.tracks[0].clips[1]).toBe(clipsOf(arrangement, 'A')[2]);
    // A track without a loading clip is the arrangement's own object, as before.
    expect(state.tracks[1]).toBe(arrangement.getTracks()[1]);
    engine.dispose();
  });

  it('the track without its loading clips is the same object until that track changes', () => {
    const arrangement = createArrangement({ tracks: fixture() });
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });

    const first = engine.getState().tracks[0];
    arrangement.moveClip('B', 'b1', SECOND / SAMPLE_RATE);
    expect(engine.getState().tracks[0]).toBe(first);
    arrangement.moveClip('A', 'a2', SECOND / SAMPLE_RATE);
    expect(engine.getState().tracks[0]).not.toBe(first);
    engine.dispose();
  });

  it('a track that holds only loading clips is played as an empty track', () => {
    const adapter = recordingAdapter();
    const arrangement = createArrangement();
    const engine = new EditorEngine({ adapter, arrangement, sampleRate: SAMPLE_RATE });
    arrangement.addTrack(track('A', [loading('L')]));

    expect(adapter.calls).toEqual([{ method: 'addTrack', args: [{ id: 'A', clips: [] }] }]);
    expect(engine.getState().tracks.map((t) => t.clips)).toEqual([[]]);
    engine.dispose();
  });

  it('the duration is that of the loaded clips', () => {
    // The loading clip says 10 to 11 s; the loaded clips end at 4 s.
    const arrangement = createArrangement({
      tracks: [track('A', [clip('a1', 0), loading('L', 10), clip('a2', 3 * SECOND)])],
    });
    const engine = new EditorEngine({ arrangement, sampleRate: SAMPLE_RATE });
    expect(engine.getState().duration).toBe(4);

    arrangement.setTracks([track('A', [loading('L', 10)])]);
    expect(engine.getState().duration).toBe(0);
    engine.dispose();
  });
});

describe('a change to loading clips only is not sent to the adapter', () => {
  // The adapter plays loaded clips: a track whose loaded clips and own fields
  // are what it already has would be rebuilt for nothing.
  const setup = (incremental: boolean) => {
    const adapter = recordingAdapter({ incremental });
    const arrangement = createArrangement({ tracks: fixture() });
    const engine = new EditorEngine({ adapter, arrangement, sampleRate: SAMPLE_RATE });
    const events = vi.fn();
    engine.on('statechange', events);
    adapter.reset();
    return { adapter, arrangement, engine, events };
  };
  const addLoading = (arrangement: Arrangement, id: string) =>
    arrangement.updateTrack('A', (current) => ({
      ...current,
      clips: [...current.clips, loading(id, 5)],
    }));
  const dropLoading = (arrangement: Arrangement, id: string) =>
    arrangement.updateTrack('A', (current) => ({
      ...current,
      clips: current.clips.filter((c) => c.id !== id),
    }));

  for (const incremental of [true, false]) {
    const kind = incremental ? 'an incremental adapter' : 'an adapter with setTracks only';

    it(`${kind}: adding, replacing and removing a loading clip make no adapter call`, () => {
      const { adapter, arrangement, engine, events } = setup(incremental);

      addLoading(arrangement, 'N');
      arrangement.updateTrack('A', (current) => ({
        ...current,
        clips: current.clips.map((c) => (c.id === 'N' ? loading('N', 7) : c)),
      }));
      dropLoading(arrangement, 'L');

      expect(adapter.calls).toEqual([]);
      // The change itself happened and was announced, each time.
      expect(clipIds(arrangement, 'A')).toEqual(['a1', 'a2', 'N']);
      expect(events).toHaveBeenCalledTimes(3);
      expect(arrangement.canUndo).toBe(true);
      engine.dispose();
    });

    it(`${kind}: undo and redo of such a change make no adapter call`, () => {
      const { adapter, arrangement, engine, events } = setup(incremental);
      addLoading(arrangement, 'N');
      arrangement.undo();
      arrangement.redo();
      expect(adapter.calls).toEqual([]);
      expect(events).toHaveBeenCalledTimes(3);
      engine.dispose();
    });
  }

  it("a track OBJECT built from the arrangement's own track is recognised too", () => {
    const { adapter, arrangement, engine, events } = setup(true);
    const current = arrangement.getTracks()[0];
    const given = { ...current, clips: [...current.clips, loading('N', 5)] };
    arrangement.updateTrack('A', given);

    expect(adapter.calls).toEqual([]);
    expect(events).toHaveBeenCalledTimes(1);
    const stored = arrangement.getTracks()[0];
    expect(stored.clips.map((c) => c.id)).toEqual(['a1', 'L', 'a2', 'N']);
    // The clips the arrangement already held are kept as they are ...
    expect(stored.clips[0]).toBe(current.clips[0]);
    expect(stored.clips[1]).toBe(current.clips[1]);
    expect(stored.clips[2]).toBe(current.clips[2]);
    // ... while the track, its clips array and the new clip are copies.
    expect(stored).not.toBe(given);
    expect(stored.clips).not.toBe(given.clips);
    expect(stored.clips[3]).not.toBe(given.clips[3]);
    // And an undo step shares the kept clips with the current state.
    arrangement.undo();
    expect(arrangement.getTracks()[0].clips[0]).toBe(current.clips[0]);
    engine.dispose();
  });

  it('a track object with clip objects of its own is copied and sent, as before', () => {
    const { adapter, arrangement, engine } = setup(true);
    const mine = clip('a1', 0);
    arrangement.updateTrack('A', track('A', [mine, loading('L'), clip('a2', 3 * SECOND)]));

    expect(arrangement.getTracks()[0].clips[0]).not.toBe(mine);
    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['A', { id: 'A', clips: ['a1', 'a2'] }] },
    ]);
    engine.dispose();
  });

  it('a clip object another track held (now only in the undo history) is copied when it is put on this one', () => {
    const { arrangement, engine } = setup(true);
    const ofB = arrangement.getTracks()[1].clips[0] as AudioClip;
    // A clip id is on one track only (#1034): the clip leaves B first.
    arrangement.updateTrack('B', (t) => ({ ...t, clips: t.clips.filter((c) => c !== ofB) }));
    const a = arrangement.getTracks()[0];
    arrangement.updateTrack('A', {
      ...a,
      clips: [{ ...ofB, id: 'x', start: ofB.start + 2 }, ofB],
    });
    const stored = arrangement.getTracks()[0].clips;
    expect(stored[1]).toEqual(ofB);
    expect(stored[1]).not.toBe(ofB);
    engine.dispose();
  });

  it('a change that also touches a loaded clip, or a field of the track, is sent', () => {
    const { adapter, arrangement, engine } = setup(true);

    arrangement.updateTrack('A', (current) => ({
      ...current,
      clips: [...current.clips.filter((c) => c.id !== 'a2'), loading('N', 5)],
    }));
    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['A', { id: 'A', clips: ['a1'] }] },
    ]);

    // Rule (review of #930, view fields): a rename alone is not sent, the name
    // being one of core's TRACK_VIEW_FIELDS; a field the adapter plays is.
    // (Before: the rename was sent.)
    adapter.reset();
    arrangement.updateTrack('A', (current) => ({ ...current, name: 'renamed' }));
    expect(adapter.calls).toEqual([]);
    arrangement.updateTrack('A', (current) => ({ ...current, volume: 0.5 }));
    expect(adapter.calls.map((call) => call.method)).toEqual(['updateTrack']);

    // The order of the loaded clips is theirs too.
    // A loaded clip more, after the ones the adapter has.
    adapter.reset();
    arrangement.updateTrack('B', (current) => ({
      ...current,
      clips: [...current.clips, clip('b0', 5 * SECOND)],
    }));
    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['B', { id: 'B', clips: ['b1', 'b0'] }] },
    ]);
    adapter.reset();
    arrangement.updateTrack('B', (current) => ({
      ...current,
      clips: [...current.clips].reverse(),
    }));
    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['B', { id: 'B', clips: ['b0', 'b1'] }] },
    ]);
    engine.dispose();
  });

  it('the next change to a loaded clip sends the track as it is then', () => {
    const { adapter, arrangement, engine } = setup(true);
    addLoading(arrangement, 'N');
    arrangement.moveClip('A', 'a2', SECOND / SAMPLE_RATE);

    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['A', { id: 'A', clips: ['a1', 'a2'] }] },
    ]);
    const sent = adapter.rawCalls[0].args[1] as ClipTrack;
    expect(toSamples(sent.clips[1].start, SAMPLE_RATE)).toBe(4 * SECOND);
    engine.dispose();
  });

  it('an undo that restores a loaded clip on one track sends that track only', () => {
    const { adapter, arrangement, engine } = setup(true);
    arrangement.beginTransaction();
    addLoading(arrangement, 'N');
    arrangement.moveClip('B', 'b1', SECOND / SAMPLE_RATE);
    arrangement.commitTransaction();
    adapter.reset();

    arrangement.undo();
    expect(adapter.calls).toEqual([
      { method: 'updateTrack', args: ['B', { id: 'B', clips: ['b1'] }] },
    ]);
    engine.dispose();
  });

  it('a track sent again with updateTrack(id) is always sent', () => {
    const { adapter, arrangement, engine } = setup(true);
    addLoading(arrangement, 'N');
    engine.updateTrack('A');
    expect(adapter.calls.map((call) => call.method)).toEqual(['updateTrack']);
    engine.dispose();
  });
});
