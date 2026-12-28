import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMidiClip, type MidiClip, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

/** Tempos that are an undo step, or a part of one: those of a MIDI file that is loaded. */
const time = (bpm: number, more: Partial<MusicalTime> = {}): MusicalTime => ({
  ppqn: 960,
  tempos: [{ tick: 0, bpm }],
  meters: [],
  ...more,
});
const track = (id: string, startTick = 1920) => ({
  id,
  name: id,
  kind: 'midi' as const,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [
    {
      ...createMidiClip({
        startTick,
        midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1 }],
      }),
      id: `${id}1`,
    },
  ],
});

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  expect(warn).not.toHaveBeenCalled();
  vi.restoreAllMocks();
});
const takeWarning = (): string => {
  expect(warn).toHaveBeenCalledTimes(1);
  const [text] = warn.mock.lastCall!;
  warn.mockClear();
  return String(text);
};

function setup() {
  const arrangement = createArrangement({ musicalTime: time(120) });
  const adapter = mapAdapter();
  const engine = new EditorEngine({ arrangement, adapter });
  arrangement.addTrack(track('A'));
  arrangement.clearHistory();
  const bpm = () => arrangement.musicalTime.tempos[0]?.bpm;
  const now = () => ({
    bpm: bpm(),
    tracks: arrangement.getTracks().map(({ id, clips }) => [id, (clips[0] as MidiClip).start]),
  });
  const load = (to = 60) => {
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(to), { undoable: true });
    arrangement.addTrack(track('B', 0), { undoable: true });
    arrangement.commitTransaction();
  };
  return { arrangement, engine, adapter, bpm, now, load };
}

const BEFORE = { bpm: 120, tracks: [['A', 1]] };
const LOADED = {
  bpm: 60,
  tracks: [
    ['A', 2],
    ['B', 0],
  ],
};

describe('tempos in the undo history', () => {
  it('without the option a tempo is no step', () => {
    const { arrangement } = setup();
    arrangement.setMusicalTime(time(60));
    expect(arrangement.canUndo).toBe(false);
  });

  it('with a track in one transaction: one step takes back both, and a redo sets both', () => {
    const { arrangement, load, now } = setup();
    load();
    expect(now()).toEqual(LOADED);
    for (let i = 0; i < 3; i++) {
      arrangement.undo();
      expect(now()).toEqual(BEFORE);
      expect([arrangement.canUndo, arrangement.canRedo]).toEqual([false, true]);
      arrangement.redo();
      expect(now()).toEqual(LOADED);
      expect([arrangement.canUndo, arrangement.canRedo]).toEqual([true, false]);
    }
  });

  it('on its own: a step that changes no track', () => {
    const { arrangement, bpm } = setup();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(90), { undoable: true });
    // A walk through the steps that drops the ones that change nothing leaves them.
    arrangement.setTrackVolume('A', 0.5, { undoable: false });
    const seen = [bpm()];
    for (const step of ['undo', 'undo', 'redo', 'redo', 'undo'] as const) {
      arrangement[step]();
      arrangement.setTrackVolume('A', seen.length / 10, { undoable: false });
      seen.push(bpm());
    }
    expect(seen).toEqual([90, 60, 120, 60, 90, 60]);
  });

  it('a step beside it that changes nothing goes, and the tempo stays in the one that is left', () => {
    const { arrangement, bpm } = setup();
    arrangement.setTrackVolume('A', 0.5);
    arrangement.setMusicalTime(time(60), { undoable: true });
    // The volume's step is nothing now; the tempo's is next to it.
    arrangement.setTrackVolume('A', 0.2, { undoable: false });
    arrangement.undo();
    expect([bpm(), arrangement.canUndo]).toEqual([120, false]);
    arrangement.redo();
    expect([bpm(), arrangement.canRedo]).toEqual([60, false]);
  });

  it('the same tempo again makes no step, and clears no redo', () => {
    const { arrangement, load } = setup();
    load();
    arrangement.undo();
    arrangement.setMusicalTime(time(120), { undoable: true });
    expect([arrangement.canUndo, arrangement.canRedo]).toEqual([false, true]);
  });

  it('an aborted transaction puts both back', () => {
    const { arrangement, now } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.addTrack(track('B', 0), { undoable: true });
    arrangement.setMusicalTime(time(90), { undoable: true });
    arrangement.abortTransaction();
    expect(now()).toEqual(BEFORE);
    expect([arrangement.canUndo, arrangement.inTransaction]).toEqual([false, false]);
  });

  it('a transaction that ends at the tempo it began at leaves no step', () => {
    const { arrangement } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(120), { undoable: true });
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(false);
  });

  it('a tempo set after the load is left by its undo and its redo', () => {
    const { arrangement, load, now } = setup();
    load();
    arrangement.setMusicalTime(time(240));
    arrangement.undo();
    expect(now()).toEqual({ bpm: 240, tracks: [['A', 0.5]] });
    arrangement.redo();
    expect(now().bpm).toBe(240);
  });

  it('one set in the transaction without the option is not taken back', () => {
    const { arrangement, bpm } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(90));
    arrangement.setMusicalTime(time(100), { undoable: true });
    arrangement.commitTransaction();
    arrangement.undo();
    expect(bpm()).toBe(90);
  });

  it('an abort leaves one that was set in it without the option', () => {
    const { arrangement, now } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(240));
    arrangement.abortTransaction();
    expect(now()).toEqual({ bpm: 240, tracks: [['A', 0.5]] });
  });

  it('a transaction whose tempo is gone at its end leaves no step that does nothing', () => {
    const { arrangement } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(240));
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(false);
  });

  it('a list that plays the same makes no step', () => {
    const { arrangement } = setup();
    const meters = [{ tick: 0, numerator: 4, denominator: 4 }];
    arrangement.setMusicalTime(time(120, { meters }), { undoable: true });
    expect(arrangement.canUndo).toBe(false);
  });

  it('time signatures too', () => {
    const { arrangement } = setup();
    const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
    arrangement.setMusicalTime(time(120, { meters }), { undoable: true });
    arrangement.undo();
    expect(arrangement.musicalTime.meters).toEqual([]);
    arrangement.redo();
    expect(arrangement.musicalTime.meters).toEqual(meters);
  });

  it('the engine and its adapter follow', () => {
    const { arrangement, adapter, load, engine } = setup();
    const told = vi.fn();
    adapter.setMusicalTime = told;
    engine.seek(1);
    load();
    expect(engine.getCurrentTime()).toBe(2);
    arrangement.undo();
    expect(engine.getCurrentTime()).toBe(1);
    expect(told.mock.lastCall![0].tempos[0].bpm).toBe(120);
  });

  describe('while something plays', () => {
    it('a step that would change the tempo stays, with a warning, both ways', () => {
      const { arrangement, load, now, engine } = setup();
      load();
      engine.play();
      arrangement.undo();
      expect(takeWarning()).toContain('undo: the tempo cannot be changed while the arrangement');
      expect(now()).toEqual(LOADED);
      expect([arrangement.canUndo, arrangement.canRedo]).toEqual([true, false]);
      engine.stop();
      arrangement.undo();
      engine.play();
      arrangement.redo();
      expect(takeWarning()).toContain('redo: the tempo cannot be changed');
      expect(now()).toEqual(BEFORE);
      engine.stop();
      arrangement.redo();
      expect(now()).toEqual(LOADED);
    });

    it('every other step is made', () => {
      const { arrangement, engine, now } = setup();
      const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
      arrangement.addTrack(track('B', 0), { undoable: true });
      arrangement.setMusicalTime(time(120, { meters }), { undoable: true });
      engine.play();
      arrangement.undo();
      expect(arrangement.musicalTime.meters).toEqual([]);
      arrangement.undo();
      expect(now()).toEqual(BEFORE);
    });

    it('an abort takes the tracks back and leaves the tempo, with a warning', () => {
      const { arrangement, engine, now } = setup();
      arrangement.beginTransaction();
      arrangement.setMusicalTime(time(60), { undoable: true });
      arrangement.addTrack(track('B', 0), { undoable: true });
      engine.play();
      arrangement.abortTransaction();
      expect(takeWarning()).toContain('abortTransaction: the tempo cannot be changed');
      expect(now()).toEqual({ bpm: 60, tracks: [['A', 2]] });
    });
  });

  it('an adapter that refuses the tempo leaves everything as it was', () => {
    const { arrangement, adapter, load, now } = setup();
    load();
    adapter.setMusicalTime = () => {
      throw new Error('no such tempo');
    };
    expect(() => arrangement.undo()).toThrow('no such tempo');
    expect(now()).toEqual(LOADED);
    expect([arrangement.canUndo, arrangement.canRedo]).toEqual([true, false]);
  });

  it('a step whose tracks its tempo would put past the limit of clip times stays, with a warning', () => {
    const { arrangement, load, bpm } = setup();
    arrangement.setMusicalTime(time(2 ** 10));
    load(2 ** 14);
    // 3 * 2^21 s at 1024 bpm; the undo would go back to that tempo.
    const beats = (3 * 2 ** 21 * 2 ** 10) / 60;
    const far = track('far', Math.round(beats) * 960);
    arrangement.addTrack(far, { undoable: false });
    arrangement.undo();
    expect(takeWarning()).toContain('undo: Track "far"');
    expect([bpm(), arrangement.canUndo]).toEqual([2 ** 14, true]);
  });

  it.each(['undo', 'abortTransaction'] as const)(
    '%s: a clip that goes with the tempo may be past the limit at the one before',
    (back) => {
      const { arrangement, now } = setup();
      arrangement.beginTransaction();
      arrangement.setMusicalTime(time(2 ** 14), { undoable: true });
      const beats = (3 * 2 ** 21 * 120) / 60; // 3 * 2^21 s at 120 bpm
      arrangement.addTrack(track('far', beats * 960), { undoable: true });
      if (back === 'undo') arrangement.commitTransaction();
      arrangement[back]();
      expect(now()).toEqual(BEFORE);
    }
  );

  it('given before any engine, it is counted by the first one from then on', () => {
    const arrangement = createArrangement();
    const list = (tick: number) => ({
      tempos: [
        { tick: 0, bpm: 120 },
        { tick, bpm: 60 },
      ],
      meters: [],
    });
    arrangement.setMusicalTime(list(192), { undoable: true });
    arrangement.setMusicalTime(list(384), { undoable: true });
    new EditorEngine({ arrangement, ppqn: 192 }).dispose();
    new EditorEngine({ arrangement, ppqn: 960 });
    const ticks = () => arrangement.musicalTime.tempos.map(({ tick }) => tick);
    expect(ticks()).toEqual([0, 1920]);
    arrangement.undo();
    expect(ticks()).toEqual([0, 960]);
    arrangement.undo();
    expect(ticks()).toEqual([]);
    arrangement.redo();
    arrangement.redo();
    expect(ticks()).toEqual([0, 1920]);
  });

  describe('the first engine counts the ticks of tempos given before it', () => {
    const list = {
      tempos: [
        { tick: 0, bpm: 120 },
        { tick: 192, bpm: 60 },
      ],
      meters: [],
    };
    const attach = (arrangement: ReturnType<typeof createArrangement>, ppqn: number) =>
      new EditorEngine({ arrangement, adapter: mapAdapter(ppqn) });
    const ticks = ({ musicalTime }: ReturnType<typeof createArrangement>) =>
      musicalTime.tempos.map(({ tick }) => tick);

    it('in an open transaction', () => {
      const arrangement = createArrangement();
      arrangement.setMusicalTime(list);
      arrangement.beginTransaction();
      arrangement.setMusicalTime({ tempos: [], meters: [] }, { undoable: true });
      attach(arrangement, 192).dispose();
      attach(arrangement, 960);
      arrangement.abortTransaction();
      expect(ticks(arrangement)).toEqual([0, 960]);
    });

    it('in the steps a gesture brings back', () => {
      const arrangement = createArrangement({ tracks: [track('A')] });
      arrangement.setMusicalTime(list, { undoable: true });
      arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
      attach(arrangement, 192).dispose();
      attach(arrangement, 960);
      arrangement.setTrackVolume('A', 1, { gesture: 'g' });
      arrangement.undo();
      expect(ticks(arrangement)).toEqual([]);
      arrangement.redo();
      expect(ticks(arrangement)).toEqual([0, 960]);
    });
  });
});
