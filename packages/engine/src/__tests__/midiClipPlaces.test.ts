// MIDI clips in an arrangement: they follow the tempo in all their times, are
// edited on the beat grid, and are where they were after any engine and any undo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  BEAT_LIMIT,
  CLIP_TIME_LIMIT_SECONDS,
  clipEndUnits,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
  secondsAtBeat,
  beatUnits,
  beatOfUnits,
  BEAT_UNITS_PER_QUARTER,
  tempoOf,
} from '@waveform-playlist/core';
import type { MidiClip, MusicalTime, NewMidiClip, NewTrack } from '@waveform-playlist/core';
import { EditorEngine } from '../EditorEngine';
import { createArrangement, songTempoOf } from '../arrangement';
import { canSplitAt } from '../operations';
import { createClipEditing } from '../arrangement/clipEditing';
import type { ClipEdit } from '../arrangement/clipEditing';
import type { Arrangement } from '../arrangement';

const NOTES = [
  { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 },
  { midi: 64, name: 'E4', startBeat: 3, durationBeats: 1, velocity: 1 },
];
const clip = (id: string, times: Partial<NewMidiClip> = {}): NewMidiClip => ({
  id,
  midiNotes: NOTES,
  ...times,
});
const track = (clips: readonly NewMidiClip[], id = 'M'): NewTrack => ({
  ...createTrack({ name: id, kind: 'midi' }),
  id,
  clips,
});
const clipsOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips as MidiClip[];
const beats = (arrangement: Arrangement) =>
  clipsOf(arrangement).map((c) => [c.startBeat, c.durationBeats, c.offsetBeats]);
const units = (beat: number | undefined) => beatUnits(beat!);
const seconds = (arrangement: Arrangement) =>
  clipsOf(arrangement).map((c) => [c.start, c.duration, c.offset]);

function setup(clips: readonly NewMidiClip[]) {
  const arrangement = createArrangement({ tracks: [track(clips)] });
  return { arrangement, engine: new EditorEngine({ arrangement }) };
}

const setTempos = (arrangement: Arrangement, tempos: MusicalTime['tempos']) =>
  arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos });

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  warn.mockRestore();
});

describe('a tempo change', () => {
  it('stretches a MIDI clip with its window, and keeps its beats', () => {
    const { arrangement, engine } = setup([clip('a', { start: 1, duration: 1, offset: 0.5 })]);
    const [before] = clipsOf(arrangement);
    const inBeats = beats(arrangement);
    engine.setTempo(60);
    expect(seconds(arrangement)).toEqual([[2, 2, 1]]);
    expect(beats(arrangement)).toEqual(inBeats);
    engine.setTempo(120);
    expect(clipsOf(arrangement)[0]).toEqual(before);
  });

  it('gives a new object to a clip whose own times stay: its notes may be elsewhere', () => {
    const { arrangement } = setup([clip('a', { startBeat: 0, durationBeats: 1 })]);
    const [before] = clipsOf(arrangement);
    setTempos(arrangement, [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ]);
    expect(clipsOf(arrangement)[0]).not.toBe(before);
    expect(clipsOf(arrangement)[0]).toMatchObject({ duration: 0.5, sourceDuration: 3 });
  });

  it('reaches the undo steps', () => {
    const { arrangement, engine } = setup([clip('a', { start: 1, duration: 2 })]);
    arrangement.moveClip('a', 1);
    engine.setTempo(60);
    arrangement.undo();
    expect(seconds(arrangement)).toEqual([[2, 4, 0]]);
  });

  it('moves the MIDI clips and not the audio, with no engine too', () => {
    const audio = createClipFromSeconds({ start: 4, duration: 1, sourceDuration: 1 });
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 1, duration: 2 })])],
    });
    arrangement.addTrack({ ...createTrack({ name: 'A', clips: [audio] }), id: 'A' });
    const version = arrangement.tracksVersion;
    arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
    expect(seconds(arrangement)).toEqual([[2, 4, 0]]);
    expect(arrangement.getTracks()[1].clips[0].start).toBe(4);
    expect(arrangement.tracksVersion).toBe(version + 1);
  });

  it('that would put a clip past the limit is refused, also for its end alone', () => {
    const { arrangement, engine } = setup([clip('a', { startBeat: 0, durationBeats: 1e6 })]);
    const held = arrangement.getTracks();
    expect(() => engine.setTempo(10)).toThrow(/clip "a"/);
    expect(arrangement.getTracks()).toBe(held);
  });
});

describe('another engine', () => {
  it('leaves the clip objects', () => {
    const { arrangement, engine } = setup([clip('a')]);
    const held = clipsOf(arrangement)[0];
    engine.dispose();
    new EditorEngine({ arrangement });
    expect(clipsOf(arrangement)[0]).toBe(held);
  });

  it('changes nothing in clips that were given in beats, in seconds or in both', () => {
    const arrangement = createArrangement({
      tracks: [
        track([
          clip('a', { startBeat: 2, duration: 1, offset: 0.25 }),
          clip('b', { start: 3, durationBeats: 1 }),
        ]),
      ],
    });
    const held = arrangement.getTracks();
    expect(beats(arrangement)).toEqual([
      [2, 2, 0.5],
      [6, 1, 0],
    ]);
    new EditorEngine({ arrangement });
    expect(arrangement.getTracks()).toBe(held);
  });

  it('plays what was edited before it', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startBeat: 2, durationBeats: 2 })])],
    });
    arrangement.trimClip('a', 'left', 0.25);
    setTempos(arrangement, [{ beat: 0, bpm: 100 }]);
    new EditorEngine({ arrangement });
    expect(beats(arrangement)).toEqual([[2.5, 1.5, 0.5]]);
  });
});

describe('without an engine', () => {
  it('clips that touch in seconds go on touching over tempo changes', () => {
    for (let i = 0; i < 200; i++) {
      const arrangement = createArrangement({
        tracks: [track([clip('a', { start: 0.1 + i / 7, duration: 1 + i / 13 })])],
      });
      setTempos(arrangement, [{ beat: 0, bpm: 61 + i / 3 }]);
      const [first] = clipsOf(arrangement);
      const second = clip('b', { start: first.start + first.duration, duration: 1 });
      arrangement.updateTrack('M', (held) => ({ ...held, clips: [...held.clips, second] }));
      setTempos(arrangement, [{ beat: 0, bpm: 171 - i / 3 }]);
      const [a, b] = clipsOf(arrangement);
      expect(clipEndUnits(a)).toBe(clipTimeUnits(b.start));
    }
  });

  it('a gap between clips stays a gap', () => {
    const arrangement = createArrangement({
      tracks: [
        track([clip('a', { start: 0, duration: 1 }), clip('b', { start: 1.5, duration: 1 })]),
      ],
    });
    setTempos(arrangement, [{ beat: 0, bpm: 60 }]);
    expect(seconds(arrangement)).toEqual([
      [0, 2, 0],
      [3, 2, 0],
    ]);
  });

  it('an object from before two tempo changes is where that clip is, at the next engine too', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 2, duration: 1 })])],
    });
    const [old] = arrangement.getTracks();
    setTempos(arrangement, [{ beat: 0, bpm: 90 }]);
    setTempos(arrangement, [{ beat: 0, bpm: 60 }]);
    arrangement.updateTrack('M', { ...old, name: 'renamed' });
    expect(seconds(arrangement)).toEqual([[4, 2, 0]]);
    new EditorEngine({ arrangement });
    expect(seconds(arrangement)).toEqual([[4, 2, 0]]);
  });

  it('a clip without a length ends at its last note, or a quarter on', () => {
    const midiNotes = [{ midi: 60, name: 'C4', startBeat: 7, durationBeats: 0.75, velocity: 1 }];
    const arrangement = createArrangement({
      tracks: [
        track([
          clip('a', { startBeat: 0.5, midiNotes }),
          clip('b', { startBeat: 20, offsetBeats: 9.25, midiNotes }),
        ]),
      ],
    });
    setTempos(arrangement, [{ beat: 0, bpm: 100 }]);
    expect(beats(arrangement)).toEqual([
      [0.5, 7.75, 0],
      [20, 1, 9.25],
    ]);
  });

  it('other notes leave a clip the length it has', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 0 }), clip('b', { start: 2, duration: 1 })])],
    });
    const [a, b] = clipsOf(arrangement);
    const longer = [...NOTES, { ...NOTES[0], startBeat: 7 }];
    arrangement.updateTrack('M', track([{ ...a, midiNotes: longer }, b]));
    expect(seconds(arrangement)[0]).toEqual([0, 2, 0]);
    setTempos(arrangement, [{ beat: 0, bpm: 60 }]);
    expect(seconds(arrangement)).toEqual([
      [0, 4, 0],
      [4, 2, 0],
    ]);
  });

  it('a step of a list that plays as none does stays in a transaction, for its tracks', () => {
    const arrangement = createArrangement();
    arrangement.beginTransaction();
    const tempos = [{ beat: 0, bpm: 120 }];
    arrangement.setMusicalTime({ tempos, meters: [] }, { undoable: true });
    arrangement.addTrack(track([clip('a', { start: 0 })]), { undoable: true });
    arrangement.commitTransaction();
    new EditorEngine({ arrangement });
    arrangement.undo();
    expect([arrangement.getTracks(), arrangement.musicalTime.tempos]).toEqual([[], []]);
  });
});

describe('an edit', () => {
  /** 120 bpm to beat 4, then 60. */
  function twoTempos(clips: readonly NewMidiClip[]) {
    const made = setup(clips);
    setTempos(made.arrangement, [
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 60 },
    ]);
    return made;
  }

  it('a move into another tempo keeps the beats and not the seconds', () => {
    const { arrangement } = twoTempos([clip('a', { startBeat: 0, durationBeats: 2 })]);
    expect(arrangement.moveClip('a', 2)).toBe(2);
    expect(beats(arrangement)).toEqual([[4, 2, 0]]);
    expect(seconds(arrangement)).toEqual([[2, 2, 0]]);
  });

  it('a move stops where the clip meets the next one, at the length it has there', () => {
    const { arrangement } = twoTempos([
      clip('a', { startBeat: 0, durationBeats: 2 }),
      clip('b', { startBeat: 8, durationBeats: 1 }),
    ]);
    // b starts at 6 s; a is 2 s long there.
    expect(arrangement.moveClip('a', 100)).toBe(4);
    expect(beats(arrangement)[0]).toEqual([6, 2, 0]);
  });

  it('a move and a right trim stop below the limit of clip times', () => {
    const { arrangement } = setup([clip('a', { startBeat: 0, durationBeats: 1 })]);
    const end = () => clipEndUnits(clipsOf(arrangement)[0]);
    arrangement.moveClip('a', 2 * CLIP_TIME_LIMIT_SECONDS);
    const moved = end();
    expect(moved).toBeLessThan(clipTimeUnits(CLIP_TIME_LIMIT_SECONDS));
    expect(moved).toBeGreaterThan(clipTimeUnits(CLIP_TIME_LIMIT_SECONDS - 0.001));
    arrangement.moveClip('a', -10);
    arrangement.trimClip('a', 'right', 2 * CLIP_TIME_LIMIT_SECONDS);
    expect(end()).toBe(moved);
  });

  it('a move at the fastest tempo stops below the limit of clip times', () => {
    const { arrangement } = setup([clip('a', { startBeat: 0, durationBeats: 1 })]);
    setTempos(arrangement, [{ beat: 0, bpm: 1000 }]);
    arrangement.moveClip('a', CLIP_TIME_LIMIT_SECONDS);
    expect(clipEndUnits(clipsOf(arrangement)[0])).toBeLessThan(
      clipTimeUnits(CLIP_TIME_LIMIT_SECONDS)
    );
    expect(clipsOf(arrangement)[0].startBeat).toBeLessThan(BEAT_LIMIT);
    expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
  });

  it('a split at an edge leaves no half, whatever the least length is', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    const [held] = clipsOf(arrangement);
    const at = (seconds: number) => canSplitAt(held, seconds, 0, songTempoOf(arrangement));
    expect([0.5, 0.75, 1].map(at)).toEqual([false, true, false]);
  });

  it('lands on the beat grid, and one that reaches no unit is no undo step', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    expect(arrangement.moveClip('a', 1e-7)).toBe(0);
    arrangement.trimClip('a', 'right', 1e-7);
    expect(arrangement.canUndo).toBe(false);
    arrangement.moveClip('a', 2e-6);
    expect(beats(arrangement)).toEqual([[1 + beatOfUnits(1), 1, 0]]);
  });

  it('a right trim goes past the last note; a left trim stops where the notes begin', () => {
    const { arrangement } = setup([
      clip('a', { startBeat: 2, durationBeats: 1, offsetBeats: 0.5 }),
    ]);
    arrangement.trimClip('a', 'right', 10);
    expect(beats(arrangement)).toEqual([[2, 21, 0.5]]);
    arrangement.trimClip('a', 'left', -10);
    expect(beats(arrangement)).toEqual([[1.5, 21.5, 0]]);
  });

  it('a trim leaves at least a tenth of a second', () => {
    const { arrangement } = setup([clip('a', { startBeat: 0, durationBeats: 2 })]);
    arrangement.trimClip('a', 'right', -10);
    expect(beats(arrangement)).toEqual([[0, 0.2, 0]]);
  });

  it('a trim to the shortest length is not shorter where that is between two units', () => {
    const { arrangement, engine } = setup([clip('a', { startBeat: 0, durationBeats: 2 })]);
    engine.setTempo(97);
    // A tenth of a second is 52147.2 units of the beat grid.
    const least = beatOfUnits(52148);
    arrangement.trimClip('a', 'right', -10);
    expect(beats(arrangement)).toEqual([[0, least, 0]]);
    arrangement.trimClip('a', 'right', 1);
    arrangement.trimClip('a', 'left', 10);
    const [{ durationBeats }] = clipsOf(arrangement);
    expect(durationBeats).toBe(least);
  });

  it('a split leaves a tenth of a second on both sides', () => {
    const { arrangement } = setup([clip('a', { startBeat: 0, durationBeats: 2 })]);
    for (const at of [0.09, 0.91]) arrangement.splitClip('a', at);
    expect(clipsOf(arrangement)).toHaveLength(1);
    arrangement.splitClip('a', 0.1);
    expect(clipsOf(arrangement)).toHaveLength(2);
  });

  it('a split gives halves that touch and whose notes begin on one beat, at every tempo', () => {
    const { arrangement, engine } = setup([
      clip('a', { startBeat: 1003 / 960, durationBeats: 3001 / 960, offsetBeats: 7 / 960 }),
    ]);
    arrangement.splitClip('a', 1.23456);
    for (const bpm of [97.3, 61, 233.7, 120]) {
      engine.setTempo(bpm);
      const [left, right] = clipsOf(arrangement);
      expect(units(left.startBeat) + units(left.durationBeats)).toBe(units(right.startBeat));
      expect(units(left.startBeat) - units(left.offsetBeats)).toBe(
        units(right.startBeat) - units(right.offsetBeats)
      );
      expect(clipEndUnits(left)).toBe(clipTimeUnits(right.start));
    }
    expect(beats(arrangement)[0][0]).toBe(1003 / 960);
    const [left, right] = clipsOf(arrangement);
    expect(units(left.durationBeats) + units(right.durationBeats)).toBe(units(3001 / 960));
  });

  it.each([
    ['clipMove', (a: Arrangement) => void a.moveClip('a', 2)],
    ['clipTrim', (a: Arrangement) => a.trimClip('a', 'left', 0.25)],
    ['clipTrim', (a: Arrangement) => a.trimClip('a', 'right', 2)],
    ['clipSplit', (a: Arrangement) => a.splitClip('a', 0.5)],
  ] as Array<[string, (a: Arrangement) => void]>)(
    'is told as a %s, also where the tempo differs and after another one is set',
    (kind, edit) => {
      const { arrangement } = twoTempos([clip('a', { startBeat: 0, durationBeats: 2 })]);
      const told: unknown[] = [];
      arrangement.subscribe((change) => change.edit && told.push(change.edit.kind));
      edit(arrangement);
      setTempos(arrangement, [
        { beat: 0, bpm: 97 },
        { beat: 2, bpm: 140 },
      ]);
      arrangement.undo();
      arrangement.redo();
      expect(told).toEqual([kind, kind, kind]);
    }
  );

  it('is told as a move where its window has another offset in seconds, and as a trim before any engine', () => {
    const kinds = (arrangement: Arrangement) => {
      const told: unknown[] = [];
      arrangement.subscribe((change) => change.edit && told.push(change.edit.kind));
      return told;
    };
    const { arrangement } = twoTempos([
      clip('a', { startBeat: 0.5, durationBeats: 0.5, offsetBeats: 0.5 }),
    ]);
    const moved = kinds(arrangement);
    const offset = clipsOf(arrangement)[0].offset;
    arrangement.moveClip('a', 2);
    expect(clipsOf(arrangement)[0].offset).not.toBe(offset);
    expect(moved).toEqual(['clipMove']);

    const alone = createArrangement({ tracks: [track([clip('a', { start: 0, duration: 1 })])] });
    const trimmed = kinds(alone);
    alone.trimClip('a', 'right', -0.5);
    expect(trimmed).toEqual(['clipTrim']);
  });

  /** The edits of a host whose view has pixels of `pixel` seconds, each with the clip it left. */
  function keys(arrangement: Arrangement, pixel: number) {
    const shown: ClipEdit[] = [];
    const editing = createClipEditing({
      arrangement: () => arrangement,
      view: () => ({ pixel }),
      preview: (edit) => edit && shown.push(edit),
      commit: (_edit, run) => run(),
    });
    return { editing, shown };
  }

  it.each(['moveLater', 'trimEndLater'] as const)(
    'what a held key draws is what its release stores: %s',
    (action) => {
      const { arrangement } = twoTempos([
        clip('a', { startBeat: 1000 / 960, durationBeats: 1921 / 960 }),
      ]);
      const { editing, shown } = keys(arrangement, 0.0833);
      const key = { key: 'ArrowRight', code: 'ArrowRight' };
      for (let i = 0; i < 9; i++) editing.keyDown({ ...key, repeat: i > 0 }, 'a', action);
      editing.keyUp(key);
      const { start, duration, offset } = shown[shown.length - 1];
      expect(duration).not.toBe(
        clipsOf(setup([clip('a', { durationBeats: 1921 / 960 })]).arrangement)[0].duration
      );
      expect(clipsOf(arrangement)[0]).toMatchObject({ start, duration, offset });
    }
  );

  it('a key step of less than half a unit of the beat grid goes one unit', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    const { editing } = keys(arrangement, 1e-8);
    editing.step('a', 'moveLater');
    editing.step('a', 'moveLater');
    editing.step('a', 'moveEarlier');
    expect(beats(arrangement)).toEqual([[1 + beatOfUnits(1), 1, 0]]);
  });
});

describe('a clip that comes in', () => {
  it('without times has them in getTracks()', () => {
    const { arrangement } = setup([clip('a')]);
    expect(clipsOf(arrangement)[0]).toMatchObject({ start: 0, duration: 2, sourceDuration: 2 });
    arrangement.addClip('M', clip('b', { start: 2 }));
    arrangement.addTrack(track([clip('c')], 'N'));
    arrangement.updateTrack('N', (t) => ({ ...t, clips: [...t.clips, clip('d', { start: 5 })] }));
    expect(arrangement.getTracks().map((t) => t.clips.map((c) => c.duration))).toEqual([
      [2, 2],
      [2, 2],
    ]);
  });

  it('over another is refused by the times it gets', () => {
    const { arrangement } = setup([clip('a')]);
    expect(() => arrangement.addClip('M', clip('b', { start: 1 }))).toThrow(/overlap/);
  });

  it.each([
    [{ startBeat: -1 }, /startBeat/],
    [{ durationBeats: 0 }, /durationBeats/],
    [{ offsetBeats: -1 }, /offsetBeats/],
    [{ start: -1 }, /start must be/],
    [{ duration: 0 }, /duration must be/],
    [{ startBeat: 1e13 }, /startBeat/],
  ])('with a time that is none is refused and changes nothing: %o', (times, message) => {
    const { arrangement } = setup([clip('a')]);
    const held = arrangement.getTracks();
    expect(() => arrangement.addTrack(track([clip('b', times)], 'N'))).toThrow(message);
    expect(arrangement.getTracks()).toBe(held);
  });

  it('a change of one field in beats counts, one in seconds beside them warns once', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    const change = (times: Partial<NewMidiClip>) =>
      arrangement.updateTrack('M', (t) => ({
        ...t,
        clips: t.clips.map((c) => ({ ...c, ...times }) as MidiClip),
      }));
    change({ durationBeats: 2 });
    expect(seconds(arrangement)).toEqual([[0.5, 1, 0]]);
    expect(warn).not.toHaveBeenCalled();
    change({ duration: 3 });
    change({ duration: 4 });
    expect(seconds(arrangement)).toEqual([[0.5, 1, 0]]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('durationBeats 2 is its length');
    change({ duration: 3, durationBeats: undefined });
    expect(seconds(arrangement)).toEqual([[0.5, 3, 0]]);
  });

  it('another start in beats beside the seconds it had does not warn', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    arrangement.updateTrack('M', (t) => ({
      ...t,
      clips: t.clips.map((c) => ({ ...c, startBeat: 4 }) as MidiClip),
    }));
    expect(seconds(arrangement)).toEqual([[2, 0.5, 0]]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('is one unit of the beat grid long at least', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, duration: 1e-7 })]);
    expect(units(clipsOf(arrangement)[0].durationBeats)).toBe(1);
  });

  it('a copy with an id of its own and another start warns too', () => {
    const { arrangement } = setup([clip('a', { startBeat: 1, durationBeats: 1 })]);
    arrangement.addTrack(track([{ ...clipsOf(arrangement)[0], id: 'copy', start: 5 }], 'N'));
    expect(arrangement.getTracks()[1].clips[0].start).toBe(0.5);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('a list with a note that is left out gives one list of notes each time', () => {
    const notes = [...NOTES, { ...NOTES[0], durationBeats: -1 }];
    const { arrangement } = setup([clip('a', { midiNotes: notes })]);
    const held = clipsOf(arrangement)[0].midiNotes;
    expect(held).toEqual(NOTES);
    arrangement.addTrack(track([clip('b', { midiNotes: notes })], 'N'));
    expect((arrangement.getTracks()[1].clips[0] as MidiClip).midiNotes).toBe(held);
  });

  it('an object from before a tempo change is on its beats, with no warning', () => {
    const { arrangement, engine } = setup([clip('a', { start: 2, duration: 1 })]);
    const before = arrangement.getTracks();
    engine.setTempo(60);
    arrangement.setTracks(before);
    expect(seconds(arrangement)).toEqual([[4, 2, 0]]);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('random edits, tempos and engines', { timeout: 60_000 }, () => {
  /** mulberry32 */
  const random = (seed: number) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  it('keep every clip on its beats, in order and where an undo left it', () => {
    for (let seed = 1; seed <= 150; seed++) {
      const next = random(seed);
      const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
      let id = 0;
      const { arrangement, engine } = setup([clip('c0', { start: next() })]);
      let current = engine;
      let tempoBefore = 120;
      const steps: string[] = [];
      for (let step = 0; step < 60; step++) {
        const clips = clipsOf(arrangement);
        const one = pick(clips);
        const op = pick([
          'move',
          'left',
          'right',
          'split',
          'add',
          'copy',
          'undo',
          'redo',
          'tempo',
          'engine',
        ]);
        steps.push(op);
        const by = (next() - 0.5) * 4;
        if (op === 'move') arrangement.moveClip(one.id, by);
        if (op === 'left' || op === 'right') arrangement.trimClip(one.id, op, by);
        if (op === 'split') arrangement.splitClip(one.id, one.start + next() * one.duration);
        if (op === 'add') {
          const end = Math.max(...clips.map((c) => c.start + c.duration));
          arrangement.addClip('M', clip(`n${++id}`, { start: end, duration: 0.5 + next() }));
        }
        if (op === 'copy') {
          arrangement.updateTrack('M', (t) => ({
            ...t,
            clips: t.clips.map((c) => ({ ...c, name: `${step}` }) as MidiClip),
          }));
        }
        if (op === 'undo') arrangement.undo();
        if (op === 'redo') arrangement.redo();
        if (op === 'tempo') {
          tempoBefore = pick([60, 97.3, 120, 180]);
          setTempos(arrangement, [
            { beat: 0, bpm: tempoBefore },
            { beat: 3, bpm: pick([75, 120, 133.7]) },
          ]);
        }
        if (op === 'engine') {
          current.dispose();
          current = new EditorEngine({ arrangement });
        }
        const where = `seed ${seed}, step ${step}: ${steps.join(' ')}`;
        const tempo = tempoOf(arrangement.musicalTime);
        const at = (place: number) =>
          clipTimeUnits(secondsAtBeat(tempo, place / BEAT_UNITS_PER_QUARTER));
        const sorted = [...clipsOf(arrangement)].sort((a, b) => a.start - b.start);
        sorted.forEach((c, i) => {
          const [start, length, offset] = [c.startBeat, c.durationBeats, c.offsetBeats].map(units);
          for (const beat of [c.startBeat, c.durationBeats, c.offsetBeats]) {
            expect(beatOfUnits(units(beat)), where).toBe(beat);
          }
          expect(start >= 0 && length > 0 && offset >= 0, where).toBe(true);
          expect(clipTimeUnits(c.start), where).toBe(at(start));
          expect(clipEndUnits(c), where).toBe(at(start + length));
          expect(clipTimeUnits(c.offset), where).toBe(at(start) - at(start - offset));
          if (i > 0) {
            const before = sorted[i - 1];
            expect(units(before.startBeat) + units(before.durationBeats) <= start, where).toBe(
              true
            );
          }
        });
      }
    }
  });
});
