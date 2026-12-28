// MIDI clips in an arrangement: they follow the tempo in all their times, are
// edited on ticks, and are where they were after any engine and any undo.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CLIP_TIME_LIMIT_SECONDS,
  clipEndUnits,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
  secondsAtTick,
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
const ticks = (arrangement: Arrangement) =>
  clipsOf(arrangement).map((c) => [c.startTick, c.durationTicks, c.offsetTicks]);
const seconds = (arrangement: Arrangement) =>
  clipsOf(arrangement).map((c) => [c.start, c.duration, c.offset]);

function setup(clips: readonly NewMidiClip[], ppqn = 960) {
  const arrangement = createArrangement({ tracks: [track(clips)] });
  return { arrangement, engine: new EditorEngine({ arrangement, ppqn }) };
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
  it('stretches a MIDI clip with its window, and keeps its ticks', () => {
    const { arrangement, engine } = setup([clip('a', { start: 1, duration: 1, offset: 0.5 })]);
    const [before] = clipsOf(arrangement);
    const inTicks = ticks(arrangement);
    engine.setTempo(60);
    expect(seconds(arrangement)).toEqual([[2, 2, 1]]);
    expect(ticks(arrangement)).toEqual(inTicks);
    engine.setTempo(120);
    expect(clipsOf(arrangement)[0]).toEqual(before);
  });

  it('gives a new object to a clip whose own times stay: its notes may be elsewhere', () => {
    const { arrangement } = setup([clip('a', { startTick: 0, durationTicks: 960 })]);
    const [before] = clipsOf(arrangement);
    setTempos(arrangement, [
      { tick: 0, bpm: 120 },
      { tick: 1920, bpm: 60 },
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

  it('without an engine moves the MIDI clips and not the audio', () => {
    const audio = createClipFromSeconds({ start: 4, duration: 1, sourceDuration: 1 });
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 1, duration: 2 })])],
    });
    arrangement.addTrack({ ...createTrack({ name: 'A', clips: [audio] }), id: 'A' });
    const version = arrangement.tracksVersion;
    arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 60 }], meters: [] });
    expect(seconds(arrangement)).toEqual([[2, 4, 0]]);
    expect(arrangement.getTracks()[1].clips[0].start).toBe(4);
    expect(arrangement.tracksVersion).toBe(version + 1);
  });

  it('that would put a clip past the limit is refused, also for its end alone', () => {
    const { arrangement, engine } = setup([clip('a', { startTick: 0, durationTicks: 960 * 1e6 })]);
    const held = arrangement.getTracks();
    expect(() => engine.setTempo(10)).toThrow(/clip "a"/);
    expect(arrangement.getTracks()).toBe(held);
  });
});

describe('another engine', () => {
  it('counts in its own ticks, and the first one finds its ticks again', () => {
    const { arrangement, engine } = setup([
      clip('a', { startTick: 1003, durationTicks: 777, offsetTicks: 501 }),
      clip('b', { startTick: 1780, durationTicks: 961 }),
    ]);
    const first = ticks(arrangement);
    engine.dispose();
    const coarse = new EditorEngine({ arrangement, ppqn: 192 });
    expect(ticks(arrangement)).toEqual([
      [201, 155, 101],
      [356, 192, 0],
    ]);
    coarse.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)).toEqual(first);
  });

  it('with the same ppqn leaves the clip objects', () => {
    const { arrangement, engine } = setup([clip('a')]);
    const held = clipsOf(arrangement)[0];
    engine.dispose();
    new EditorEngine({ arrangement });
    expect(clipsOf(arrangement)[0]).toBe(held);
  });

  it('keeps what an edit at the coarse one did not touch', () => {
    const { arrangement, engine } = setup([
      clip('a', { startTick: 1003, durationTicks: 777, offsetTicks: 501 }),
    ]);
    engine.dispose();
    const coarse = new EditorEngine({ arrangement, ppqn: 192 });
    arrangement.trimClip('a', 'right', 0.5);
    coarse.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    // The start and the notes are where they were; the end is on a tick of 192.
    expect(ticks(arrangement)).toEqual([[1003, (356 + 192) * 5 - 1003, 501]]);
  });

  it.each([
    ['a clip put against another', { startTick: 0, durationTicks: 1003 }, 1920, -5],
    ['a start trimmed back to the first note', { startTick: 0, durationTicks: 480 }, 1003, -5],
  ])('after a coarse one never has a clip whose notes begin after it: %s', (_, first, at, by) => {
    // Tick 1003 of 960 is 200.6 of 192: shown as 201, which is 1005.
    const { arrangement, engine } = setup([clip('a', first), clip('b', { startTick: at })]);
    if (at === 1003) arrangement.trimClip('b', 'left', 0.2);
    engine.dispose();
    const coarse = new EditorEngine({ arrangement, ppqn: 192 });
    if (at === 1003) arrangement.trimClip('b', 'left', by);
    else arrangement.moveClip('b', by);
    coarse.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)[1].slice(0, 3)).toEqual([1003, expect.any(Number), 0]);
  });

  it('keeps the end of a clip that was split at the coarse one', () => {
    const { arrangement, engine } = setup([clip('a', { startTick: 0, durationTicks: 2003 })]);
    engine.dispose();
    const coarse = new EditorEngine({ arrangement, ppqn: 192 });
    arrangement.splitClip('a', 0.5);
    coarse.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)).toEqual([
      [0, 960, 0],
      [960, 1043, 960],
    ]);
  });

  it.each([192, 960])(
    'a start in ticks and a length in seconds, before a first engine at %i',
    (ppqn) => {
      const arrangement = createArrangement({
        tracks: [track([clip('a', { startTick: 1920, duration: 1, offset: 0.25 })])],
      });
      setTempos(arrangement, [{ tick: 0, bpm: 100 }]);
      new EditorEngine({ arrangement, ppqn });
      // A second at 120 bpm is two beats.
      expect(ticks(arrangement)).toEqual([[1920, 2 * ppqn, ppqn / 2]]);
    }
  );

  it('a left trim before a first engine cuts what it says', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 1920, durationTicks: 1920 })])],
    });
    // Two beats at an assumed 960, of which half a one is cut.
    arrangement.trimClip('a', 'left', 0.25);
    setTempos(arrangement, [{ tick: 0, bpm: 100 }]);
    new EditorEngine({ arrangement, ppqn: 480 });
    expect(ticks(arrangement)).toEqual([[2160, 1680, 240]]);
  });

  it('another ppqn at the same tempo moves the clips given in ticks, before any engine', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 7680, durationTicks: 960 })])],
    });
    const told = vi.fn();
    arrangement.subscribe(({ type }) => told(type));
    expect(seconds(arrangement)).toEqual([[4, 0.5, 0]]);
    arrangement.setMusicalTime({ ppqn: 480, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    expect(seconds(arrangement)).toEqual([[8, 1, 0]]);
    expect(told.mock.calls).toEqual([['recompute']]);
    arrangement.updateTrack('M', (held) => ({ ...held, clips: held.clips.map((c) => ({ ...c })) }));
    expect(seconds(arrangement)).toEqual([[8, 1, 0]]);
    arrangement.moveClip('a', 0.25);
    expect(seconds(arrangement)).toEqual([[8.25, 1, 0]]);
  });

  it('clips that touch in seconds go on touching over tempo changes, before any engine', () => {
    for (let i = 0; i < 200; i++) {
      const arrangement = createArrangement({
        tracks: [track([clip('a', { start: 0.1 + i / 7, duration: 1 + i / 13 })])],
      });
      setTempos(arrangement, [{ tick: 0, bpm: 61 + i / 3 }]);
      const [first] = clipsOf(arrangement);
      const second = clip('b', { start: first.start + first.duration, duration: 1 });
      arrangement.updateTrack('M', (held) => ({ ...held, clips: [...held.clips, second] }));
      setTempos(arrangement, [{ tick: 0, bpm: 171 - i / 3 }]);
      const [a, b] = clipsOf(arrangement);
      expect(clipEndUnits(a)).toBe(clipTimeUnits(b.start));
    }
  });

  it('clips a gap apart are not joined before any engine, and a ppqn can put none past the limit', () => {
    const arrangement = createArrangement({
      tracks: [
        track([clip('a', { start: 0, duration: 1 }), clip('b', { start: 1.5, duration: 1 })]),
      ],
    });
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    expect(seconds(arrangement)).toEqual([
      [0, 2, 0],
      [3, 2, 0],
    ]);
    const far = clip('far', { startTick: 2 ** 21 * 1920, durationTicks: 960 });
    const other = createArrangement({ tracks: [track([far])] });
    const at = (ppqn: number) => ({ ppqn, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    expect(() => other.setMusicalTime(at(240))).toThrow(RangeError);
    expect(seconds(other)[0][0]).toBe(2 ** 21);
  });

  it('an object from before the first engine, given back after a tempo change, is where that clip is', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 2, duration: 1 })])],
    });
    const [old] = arrangement.getTracks();
    new EditorEngine({ arrangement, ppqn: 960 });
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    const now = ticks(arrangement);
    arrangement.updateTrack('M', { ...old, name: 'renamed' });
    expect(ticks(arrangement)).toEqual(now);
  });

  it('an object from before two tempo changes, the first before any engine, is where that clip is', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 2, duration: 1 })])],
    });
    const [old] = arrangement.getTracks();
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(seconds(arrangement)).toEqual([[4, 2, 0]]);
    arrangement.updateTrack('M', { ...old, name: 'renamed' });
    expect(seconds(arrangement)).toEqual([[4, 2, 0]]);
  });

  it.each([
    [{ startTick: 0, durationTicks: 1920 }, { start: 1, duration: 1 }, 100, undefined, 192, 1.2],
    [{ startTick: 4800, durationTicks: 960 }, { start: 2, duration: 0.5 }, 60, 480, 480, 1],
    [{ startTick: 4800, durationTicks: 960 }, { start: 2, duration: 0.5 }, 60, 480, 3840, 1],
  ])(
    'a clip in ticks and one in seconds that touch by chance keep their lengths: %o, %o',
    (inTicks, inSeconds, bpm, given, ppqn, length) => {
      const arrangement = createArrangement({ tracks: [track([clip('a', inTicks)])] });
      arrangement.updateTrack('M', (held) => ({
        ...held,
        clips: [...held.clips, clip('b', inSeconds)],
      }));
      arrangement.setMusicalTime({ ppqn: given, tempos: [{ tick: 0, bpm }], meters: [] });
      new EditorEngine({ arrangement, ppqn });
      const b = clipsOf(arrangement).find(({ id }) => id === 'b')!;
      expect(b.duration).toBeCloseTo(length, 9);
      expect(clipsOf(arrangement).every(({ duration }) => duration > 0)).toBe(true);
    }
  );

  it('a clip without a length ends at its last note, or a quarter on, also at a ppqn said later', () => {
    const midiNotes = [{ midi: 60, name: 'C4', startBeat: 7, durationBeats: 0.75, velocity: 1 }];
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 472, offsetTicks: 892, midiNotes })])],
    });
    setTempos(arrangement, [{ tick: 0, bpm: 100 }]);
    new EditorEngine({ arrangement, ppqn: 96 });
    // Its notes end 7.75 beats after a place 892 ticks (9.3 beats) before it.
    expect(ticks(arrangement)).toEqual([[472, 96, 892]]);
  });

  it('another ppqn alone is an undo step when it moves clips, before any engine', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 7680, durationTicks: 960 })])],
    });
    const time = (ppqn: number) => ({ ppqn, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    arrangement.setMusicalTime(time(960));
    arrangement.setMusicalTime(time(480), { undoable: true });
    expect(seconds(arrangement)).toEqual([[8, 1, 0]]);
    expect(arrangement.canUndo).toBe(true);
    arrangement.undo();
    expect(seconds(arrangement)).toEqual([[4, 0.5, 0]]);
  });

  it('another ppqn that moves nothing is no undo step, and is announced as none', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 1, duration: 1 })])],
    });
    const time = (ppqn: number) => ({ ppqn, tempos: [{ tick: 0, bpm: 120 }], meters: [] });
    arrangement.setMusicalTime(time(960));
    const edits: unknown[] = [];
    arrangement.subscribe(({ edit }) => edits.push(edit));
    arrangement.setMusicalTime(time(480), { undoable: true });
    expect(arrangement.canUndo).toBe(false);
    expect(edits.filter(Boolean)).toEqual([]);
  });

  it('other notes leave a clip the length it has, before any engine', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { start: 0 }), clip('b', { start: 2, duration: 1 })])],
    });
    const [a, b] = clipsOf(arrangement);
    const longer = [...NOTES, { ...NOTES[0], startBeat: 7 }];
    arrangement.updateTrack('M', track([{ ...a, midiNotes: longer }, b]));
    expect(seconds(arrangement)[0]).toEqual([0, 2, 0]);
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    expect(seconds(arrangement)).toEqual([
      [0, 4, 0],
      [4, 2, 0],
    ]);
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)).toEqual([
      [0, 3840, 0],
      [3840, 1920, 0],
    ]);
  });

  it('other notes leave a clip the length it has, also at the first engine', () => {
    const arrangement = createArrangement({ tracks: [track([clip('a', { start: 0 })])] });
    const longer = [...NOTES, { ...NOTES[0], startBeat: 7 }];
    arrangement.updateTrack('M', track([{ ...clipsOf(arrangement)[0], midiNotes: longer }]));
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(seconds(arrangement)).toEqual([[0, 2, 0]]);
  });

  it('a clip that a finer ppqn put at the start shares the edge it is seen to have', () => {
    const arrangement = createArrangement({
      musicalTime: { ppqn: 480, tempos: [], meters: [] },
      tracks: [track([clip('a', { startTick: 960, durationTicks: 960 })])],
    });
    arrangement.moveClip('a', -0.9);
    arrangement.setMusicalTime({ ppqn: 960, tempos: [], meters: [] });
    new EditorEngine({ arrangement, ppqn: 960 });
    const [a] = clipsOf(arrangement);
    const end = a.startTick! + a.durationTicks!;
    arrangement.updateTrack('M', track([a, clip('b', { startTick: end, durationTicks: 960 })]));
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    expect(ticks(arrangement).map(([start]) => start)).toEqual([0, end]);
  });

  it('a step of a list that plays as none does stays at the first engine, for its tracks', () => {
    const arrangement = createArrangement();
    arrangement.beginTransaction();
    const tempos = [{ tick: 0, bpm: 120 }];
    arrangement.setMusicalTime({ tempos, meters: [] }, { undoable: true });
    arrangement.addTrack(track([clip('a', { start: 0 })]), { undoable: true });
    arrangement.commitTransaction();
    new EditorEngine({ arrangement, ppqn: 960 });
    arrangement.undo();
    expect([arrangement.getTracks(), arrangement.musicalTime.tempos]).toEqual([[], []]);
  });

  it('an object from before a tempo change, given back before any engine, stays at the first one', () => {
    const arrangement = createArrangement({ tracks: [track([clip('a', { start: 2 })])] });
    const [old] = arrangement.getTracks();
    setTempos(arrangement, [{ tick: 0, bpm: 60 }]);
    arrangement.updateTrack('M', old);
    expect(seconds(arrangement)[0][0]).toBe(4);
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(seconds(arrangement)[0][0]).toBe(4);
  });

  it.each([
    ['moved', (a: Arrangement) => a.moveClip('a', -0.9)],
    ['trimmed', (a: Arrangement) => a.trimClip('a', 'left', 0.8)],
    ['split', (a: Arrangement) => a.splitClip('a', 1.8)],
  ])('a finer ppqn leaves a clip that was %s in the song, with a length', (_name, edit) => {
    const arrangement = createArrangement({
      musicalTime: { ppqn: 480, tempos: [], meters: [] },
      tracks: [track([clip('a', { startTick: 960, durationTicks: 960 })])],
    });
    edit(arrangement);
    const isInSong = () =>
      seconds(arrangement).every(([start, duration, offset]) =>
        [start >= 0, duration > 0, offset >= 0].every(Boolean)
      );
    arrangement.setMusicalTime({ ppqn: 960, tempos: [], meters: [] });
    expect(isInSong()).toBe(true);
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(isInSong()).toBe(true);
    expect(ticks(arrangement).every(([start]) => (start ?? -1) >= 0)).toBe(true);
  });

  it('a step of another ppqn is made in a transaction too, and goes with the first engine', () => {
    const arrangement = createArrangement({ tracks: [track([clip('a', { startTick: 7680 })])] });
    const from = () => seconds(arrangement)[0][0];
    arrangement.beginTransaction();
    arrangement.setMusicalTime({ ppqn: 480, tempos: [], meters: [] }, { undoable: true });
    arrangement.commitTransaction();
    expect([from(), arrangement.canUndo]).toEqual([8, true]);
    arrangement.undo();
    expect([from(), arrangement.canRedo]).toEqual([4, true]);
    arrangement.redo();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect([from(), arrangement.canUndo, arrangement.canRedo]).toEqual([4, false, false]);
  });

  it('keeps a place between two ticks also for a copy that says it in seconds', () => {
    const { arrangement, engine } = setup([
      clip('a', { startTick: 1003, durationTicks: 777, offsetTicks: 501 }),
    ]);
    const first = ticks(arrangement);
    engine.dispose();
    const coarse = new EditorEngine({ arrangement, ppqn: 192 });
    const inSeconds = { startTick: undefined, durationTicks: undefined, offsetTicks: undefined };
    arrangement.updateTrack('M', (held) => ({
      ...held,
      clips: held.clips.map((c) => ({ ...c, ...inSeconds, name: 'renamed' }) as NewMidiClip),
    }));
    coarse.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)).toEqual(first);
  });

  it('a clip object from before the first one is counted when it is handed in', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 384, durationTicks: 192 })])],
    });
    const before = arrangement.getTracks();
    const engine = new EditorEngine({ arrangement, ppqn: 192 });
    arrangement.setTracks(before);
    expect(ticks(arrangement)).toEqual([[384, 192, 0]]);
    engine.dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(ticks(arrangement)).toEqual([[1920, 960, 0]]);
  });

  it('ticks are counted in the ppqn the tempos name while there is none', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 384 })])],
      musicalTime: { ppqn: 192, tempos: [{ tick: 0, bpm: 120 }], meters: [] },
    });
    expect(clipsOf(arrangement)[0].start).toBe(1);
  });

  it('the first one gives a clip the ticks it was given', () => {
    const arrangement = createArrangement({
      tracks: [track([clip('a', { startTick: 384, durationTicks: 192 })])],
    });
    new EditorEngine({ arrangement, ppqn: 192 });
    expect(ticks(arrangement)).toEqual([[384, 192, 0]]);
    expect(seconds(arrangement)).toEqual([[1, 0.5, 0]]);
  });
});

describe('an edit', () => {
  /** 120 bpm to beat 4, then 60. */
  function twoTempos(clips: readonly NewMidiClip[]) {
    const made = setup(clips);
    setTempos(made.arrangement, [
      { tick: 0, bpm: 120 },
      { tick: 3840, bpm: 60 },
    ]);
    return made;
  }

  it('a move into another tempo keeps the beats and not the seconds', () => {
    const { arrangement } = twoTempos([clip('a', { startTick: 0, durationTicks: 1920 })]);
    expect(arrangement.moveClip('a', 2)).toBe(2);
    expect(ticks(arrangement)).toEqual([[3840, 1920, 0]]);
    expect(seconds(arrangement)).toEqual([[2, 2, 0]]);
  });

  it('a move stops where the clip meets the next one, at the length it has there', () => {
    const { arrangement } = twoTempos([
      clip('a', { startTick: 0, durationTicks: 1920 }),
      clip('b', { startTick: 7680, durationTicks: 960 }),
    ]);
    // b starts at 6 s; a is 2 s long there.
    expect(arrangement.moveClip('a', 100)).toBe(4);
    expect(ticks(arrangement)[0]).toEqual([5760, 1920, 0]);
  });

  it('a move and a right trim stop below the limit of clip times', () => {
    const { arrangement } = setup([clip('a', { startTick: 0, durationTicks: 960 })]);
    const end = () => clipEndUnits(clipsOf(arrangement)[0]);
    arrangement.moveClip('a', 2 * CLIP_TIME_LIMIT_SECONDS);
    const moved = end();
    expect(moved).toBeLessThan(clipTimeUnits(CLIP_TIME_LIMIT_SECONDS));
    expect(moved).toBeGreaterThan(clipTimeUnits(CLIP_TIME_LIMIT_SECONDS - 0.001));
    arrangement.moveClip('a', -10);
    arrangement.trimClip('a', 'right', 2 * CLIP_TIME_LIMIT_SECONDS);
    expect(end()).toBe(moved);
  });

  it('a split at an edge leaves no half, whatever the least length is', () => {
    const { arrangement } = setup([clip('a', { startTick: 960, durationTicks: 960 })]);
    const [held] = clipsOf(arrangement);
    const at = (seconds: number) => canSplitAt(held, seconds, 0, songTempoOf(arrangement));
    expect([0.5, 0.75, 1].map(at)).toEqual([false, true, false]);
  });

  it('lands on ticks, and one that reaches none is no undo step', () => {
    const { arrangement } = setup([clip('a', { startTick: 960, durationTicks: 960 })]);
    expect(arrangement.moveClip('a', 0.0001)).toBe(0);
    arrangement.trimClip('a', 'right', 0.0001);
    expect(arrangement.canUndo).toBe(false);
    arrangement.moveClip('a', 0.0004);
    expect(ticks(arrangement)).toEqual([[961, 960, 0]]);
  });

  it('a right trim goes past the last note; a left trim stops where the notes begin', () => {
    const { arrangement } = setup([
      clip('a', { startTick: 1920, durationTicks: 960, offsetTicks: 480 }),
    ]);
    arrangement.trimClip('a', 'right', 10);
    expect(ticks(arrangement)).toEqual([[1920, 960 + 19200, 480]]);
    arrangement.trimClip('a', 'left', -10);
    expect(ticks(arrangement)).toEqual([[1440, 960 + 19200 + 480, 0]]);
  });

  it('a trim leaves at least a tenth of a second', () => {
    const { arrangement } = setup([clip('a', { startTick: 0, durationTicks: 1920 })]);
    arrangement.trimClip('a', 'right', -10);
    expect(ticks(arrangement)).toEqual([[0, 192, 0]]);
  });

  it('a trim to the shortest length is not shorter where that is between two ticks', () => {
    const { arrangement, engine } = setup([clip('a', { startTick: 0, durationTicks: 1920 })]);
    engine.setTempo(97);
    // A tenth of a second is 155.2 ticks.
    arrangement.trimClip('a', 'right', -10);
    expect(ticks(arrangement)).toEqual([[0, 156, 0]]);
    arrangement.trimClip('a', 'right', 1);
    arrangement.trimClip('a', 'left', 10);
    const [{ durationTicks }] = clipsOf(arrangement);
    expect(durationTicks).toBe(156);
  });

  it('a split leaves a tenth of a second on both sides', () => {
    const { arrangement } = setup([clip('a', { startTick: 0, durationTicks: 1920 })]);
    for (const at of [0.09, 0.91]) arrangement.splitClip('a', at);
    expect(clipsOf(arrangement)).toHaveLength(1);
    arrangement.splitClip('a', 0.1);
    expect(clipsOf(arrangement)).toHaveLength(2);
  });

  it('a split gives halves that touch and whose notes begin on one tick, at every ppqn', () => {
    const { arrangement, engine } = setup([
      clip('a', { startTick: 1003, durationTicks: 3001, offsetTicks: 7 }),
    ]);
    arrangement.splitClip('a', 1.23456);
    engine.dispose();
    for (const ppqn of [960, 192, 480, 24, 960]) {
      const next = new EditorEngine({ arrangement, ppqn });
      const [left, right] = clipsOf(arrangement);
      expect(left.startTick! + left.durationTicks!).toBe(right.startTick);
      expect(left.startTick! - left.offsetTicks!).toBe(right.startTick! - right.offsetTicks!);
      expect(clipEndUnits(left)).toBe(clipTimeUnits(right.start));
      next.dispose();
    }
    expect(ticks(arrangement)[0].slice(0, 1)).toEqual([1003]);
    const [left, right] = clipsOf(arrangement);
    expect(left.durationTicks! + right.durationTicks!).toBe(3001);
  });

  it.each([
    ['clipMove', (a: Arrangement) => void a.moveClip('a', 2)],
    ['clipTrim', (a: Arrangement) => a.trimClip('a', 'left', 0.25)],
    ['clipTrim', (a: Arrangement) => a.trimClip('a', 'right', 2)],
    ['clipSplit', (a: Arrangement) => a.splitClip('a', 0.5)],
  ] as Array<[string, (a: Arrangement) => void]>)(
    'is told as a %s, also where the tempo differs and after another one is set',
    (kind, edit) => {
      const { arrangement } = twoTempos([clip('a', { startTick: 0, durationTicks: 1920 })]);
      const told: unknown[] = [];
      arrangement.subscribe((change) => change.edit && told.push(change.edit.kind));
      edit(arrangement);
      setTempos(arrangement, [
        { tick: 0, bpm: 97 },
        { tick: 1920, bpm: 140 },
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
      clip('a', { startTick: 480, durationTicks: 480, offsetTicks: 480 }),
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
      const { arrangement } = twoTempos([clip('a', { startTick: 1000, durationTicks: 1921 })]);
      const { editing, shown } = keys(arrangement, 0.0833);
      const key = { key: 'ArrowRight', code: 'ArrowRight' };
      for (let i = 0; i < 9; i++) editing.keyDown({ ...key, repeat: i > 0 }, 'a', action);
      editing.keyUp(key);
      const { start, duration, offset } = shown[shown.length - 1];
      expect(duration).not.toBe(
        clipsOf(setup([clip('a', { durationTicks: 1921 })]).arrangement)[0].duration
      );
      expect(clipsOf(arrangement)[0]).toMatchObject({ start, duration, offset });
    }
  );

  it('a key step of less than half a tick goes one tick', () => {
    const { arrangement } = setup([clip('a', { startTick: 960, durationTicks: 960 })]);
    const { editing } = keys(arrangement, 0.00001);
    editing.step('a', 'moveLater');
    editing.step('a', 'moveLater');
    editing.step('a', 'moveEarlier');
    expect(ticks(arrangement)).toEqual([[961, 960, 0]]);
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
    [{ startTick: 1.5 }, /startTick must be a whole number/],
    [{ durationTicks: 0 }, /durationTicks must be a whole number/],
    [{ offsetTicks: -1 }, /offsetTicks must be a whole number/],
    [{ start: -1 }, /start must be/],
    [{ duration: 0 }, /duration must be/],
    [{ startTick: 1e13 }, /must be less than/],
  ])('with a time that is none is refused and changes nothing: %o', (times, message) => {
    const { arrangement } = setup([clip('a')]);
    const held = arrangement.getTracks();
    expect(() => arrangement.addTrack(track([clip('b', times)], 'N'))).toThrow(message);
    expect(arrangement.getTracks()).toBe(held);
  });

  it('a change of one field in ticks counts, one in seconds beside them warns once', () => {
    const { arrangement } = setup([clip('a', { startTick: 960, durationTicks: 960 })]);
    const change = (times: Partial<NewMidiClip>) =>
      arrangement.updateTrack('M', (t) => ({
        ...t,
        clips: t.clips.map((c) => ({ ...c, ...times }) as MidiClip),
      }));
    change({ durationTicks: 1920 });
    expect(seconds(arrangement)).toEqual([[0.5, 1, 0]]);
    expect(warn).not.toHaveBeenCalled();
    change({ duration: 3 });
    change({ duration: 4 });
    expect(seconds(arrangement)).toEqual([[0.5, 1, 0]]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toContain('durationTicks 1920 is its length');
    change({ duration: 3, durationTicks: undefined });
    expect(seconds(arrangement)).toEqual([[0.5, 3, 0]]);
  });

  it('a copy with an id of its own and another start warns too', () => {
    const { arrangement } = setup([clip('a', { startTick: 960, durationTicks: 960 })]);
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

  it('keep every clip on its ticks, in order and where an undo left it', () => {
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
            { tick: 0, bpm: tempoBefore },
            { tick: current.getState().ppqn * 3, bpm: pick([75, 120, 133.7]) },
          ]);
        }
        if (op === 'engine') {
          current.dispose();
          current = new EditorEngine({ arrangement, ppqn: pick([192, 480, 960, 1920]) });
        }
        const where = `seed ${seed}, step ${step}: ${steps.join(' ')}`;
        const { ppqn } = current.getState();
        const tempo = tempoOf(arrangement.musicalTime, ppqn);
        const at = (tick: number) => clipTimeUnits(secondsAtTick(tempo, tick));
        const sorted = [...clipsOf(arrangement)].sort((a, b) => a.start - b.start);
        sorted.forEach((c, i) => {
          const [start, length, offset] = [c.startTick!, c.durationTicks!, c.offsetTicks!];
          expect([start, length, offset].every(Number.isInteger), where).toBe(true);
          expect(start >= 0 && length > 0 && offset >= 0, where).toBe(true);
          expect(clipTimeUnits(c.start), where).toBe(at(start));
          expect(clipEndUnits(c), where).toBe(at(start + length));
          expect(clipTimeUnits(c.offset), where).toBe(at(start) - at(start - offset));
          if (i > 0) {
            const before = sorted[i - 1];
            expect(before.startTick! + before.durationTicks! <= start, where).toBe(true);
          }
        });
      }
    }
  });
});
