import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMidiClip, type MidiClip, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { attachPlayback, playStateChanged } from '../arrangement/attach';
import { fakeTake } from './helpers/fakeTake';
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
/** After one undo of the load: its tracks are gone, its tempo is there. */
const TRACKS_UNDONE = { bpm: 60, tracks: [['A', 2]] };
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

  it('with a track in one transaction: the tempo is a step of its own, before the track', () => {
    const { arrangement, load, now } = setup();
    load();
    expect(now()).toEqual(LOADED);
    const can = () => [arrangement.canUndo, arrangement.canRedo];
    for (let i = 0; i < 3; i++) {
      arrangement.undo();
      expect([now(), can()]).toEqual([TRACKS_UNDONE, [true, true]]);
      arrangement.undo();
      expect([now(), can()]).toEqual([BEFORE, [false, true]]);
      arrangement.redo();
      expect([now(), can()]).toEqual([TRACKS_UNDONE, [true, true]]);
      arrangement.redo();
      expect([now(), can()]).toEqual([LOADED, [true, false]]);
    }
  });

  it('is told as an edit: tempoChange, when it is made, undone and redone', () => {
    const { arrangement, load } = setup();
    const edits: unknown[] = [];
    arrangement.subscribe(({ edit }) => edit && edits.push([edit.kind, edit.step, edit.count]));
    arrangement.setMusicalTime(time(90), { undoable: true });
    arrangement.undo();
    arrangement.redo();
    expect(edits.splice(0)).toEqual(
      ['made', 'undone', 'redone'].map((step) => ['tempoChange', step, 1])
    );
    // A load is told as the tracks it adds.
    load();
    arrangement.undo();
    arrangement.undo();
    expect(edits.splice(0)).toEqual([
      ['trackAdd', 'made', 1],
      ['trackAdd', 'undone', 1],
      ['tempoChange', 'undone', 1],
    ]);
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(30), { undoable: true });
    arrangement.commitTransaction();
    expect(edits).toEqual([['tempoChange', 'made', 1]]);
  });

  it('a list that plays as none does goes with the tracks, in one step', () => {
    const arrangement = createArrangement();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(120), { undoable: true });
    arrangement.addTrack(track('B', 0), { undoable: true });
    arrangement.commitTransaction();
    expect(arrangement.musicalTime.tempos).toHaveLength(1);
    arrangement.undo();
    expect([arrangement.musicalTime.tempos, arrangement.canUndo]).toEqual([[], false]);
    arrangement.redo();
    expect(arrangement.musicalTime.tempos).toHaveLength(1);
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

  it('a tempo set after the load, as no step, takes the steps of the tempo out', () => {
    const { arrangement, load, now } = setup();
    const heard: boolean[] = [];
    load();
    arrangement.subscribe(() => heard.push(arrangement.canUndo));
    arrangement.setMusicalTime(time(240));
    const only = { bpm: 240, tracks: [['A', 0.5]] };
    arrangement.undo();
    expect([now(), arrangement.canUndo]).toEqual([only, false]);
    expect(heard).toEqual([true, false]);
    arrangement.redo();
    expect([now().bpm, arrangement.canRedo]).toEqual([240, false]);
  });

  it('a tempo set between an undo and a redo, too', () => {
    const { arrangement, load, bpm } = setup();
    load();
    arrangement.undo();
    arrangement.undo();
    arrangement.setMusicalTime(time(240));
    arrangement.redo();
    expect([bpm(), arrangement.getTracks().length, arrangement.canRedo]).toEqual([240, 2, false]);
  });

  it('a gesture goes on in a new step after such a tempo', () => {
    const { arrangement } = setup();
    const volume = () => arrangement.getMixer().get('A' as never)!.volume;
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setTrackVolume('A', 0.5, { gesture: 'g' });
    arrangement.setMusicalTime(time(90));
    arrangement.setTrackVolume('A', 0.2, { gesture: 'g' });
    arrangement.undo();
    expect(volume()).toBe(0.5);
    arrangement.undo();
    expect([volume(), arrangement.canUndo]).toEqual([1, false]);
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
    arrangement.undo();
    expect(engine.getCurrentTime()).toBe(1);
    expect(told.mock.lastCall![0].tempos[0].bpm).toBe(120);
  });

  describe('while something plays', () => {
    it('the tracks of a load can be undone and redone', () => {
      const { arrangement, load, now, engine } = setup();
      load();
      engine.play();
      arrangement.undo();
      expect(now()).toEqual(TRACKS_UNDONE);
      arrangement.redo();
      expect(now()).toEqual(LOADED);
    });

    it('a step that would change the tempo is not there until it is over, both ways', () => {
      const { arrangement, now, engine } = setup();
      const at60 = { bpm: 60, tracks: [['A', 2]] };
      const can = () => [arrangement.canUndo, arrangement.canRedo];
      const told: unknown[] = [];
      arrangement.setMusicalTime(time(60), { undoable: true });
      arrangement.subscribe(({ type }) => told.push([type, ...can()]));
      const engineTold: boolean[] = [];
      engine.on('statechange', (state) => engineTold.push(state.canUndo));

      engine.play();
      expect(told.splice(0)).toEqual([['history', false, false]]);
      expect(engineTold[engineTold.length - 1]).toBe(false);
      arrangement.undo();
      expect(takeWarning()).toContain('undo: the tempo cannot be changed while the arrangement');
      expect(now()).toEqual(at60);
      engine.pause();
      expect(told.splice(0)).toEqual([['history', true, false]]);
      expect(engineTold[engineTold.length - 1]).toBe(true);
      // At rest already: nothing to tell.
      engine.stop();
      expect(told).toEqual([]);

      arrangement.undo();
      engine.play();
      expect(can()).toEqual([false, false]);
      arrangement.redo();
      expect(takeWarning()).toContain('redo: the tempo cannot be changed');
      expect(now()).toEqual(BEFORE);
      engine.stop();
      expect(can()).toEqual([false, true]);
      arrangement.redo();
      expect(now()).toEqual(at60);
    });

    it('nor during a take', () => {
      const { arrangement } = setup();
      arrangement.setMusicalTime(time(60), { undoable: true });
      const can: boolean[] = [];
      arrangement.subscribe(() => can.push(arrangement.canUndo));
      const end = arrangement.addTake(fakeTake('A'));
      expect(can[can.length - 1]).toBe(false);
      end();
      expect(can[can.length - 1]).toBe(true);
    });

    it('an editor that plays it says so itself, and is no longer asked once it has let go', () => {
      const { arrangement } = setup();
      arrangement.setMusicalTime(time(60), { undoable: true });
      let isPlaying = false;
      const detach = attachPlayback(arrangement, { isPlaying: () => isPlaying, position: () => 0 });
      const can: boolean[] = [];
      arrangement.subscribe(() => can.push(arrangement.canUndo));
      isPlaying = true;
      playStateChanged(arrangement);
      detach();
      expect(can).toEqual([false, true]);
    });

    it('a play says nothing to an arrangement without such a step', () => {
      const { arrangement, engine } = setup();
      const told = vi.fn();
      arrangement.setTrackVolume('A', 0.5);
      arrangement.subscribe(told);
      engine.play();
      engine.stop();
      expect(told).not.toHaveBeenCalled();
    });

    it('every other step is made', () => {
      const { arrangement, engine, now } = setup();
      const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
      arrangement.addTrack(track('B', 0), { undoable: true });
      arrangement.setMusicalTime(time(120, { meters }), { undoable: true });
      engine.play();
      expect(arrangement.canUndo).toBe(true);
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
    arrangement.undo();
    adapter.setMusicalTime = () => {
      throw new Error('no such tempo');
    };
    expect(() => arrangement.undo()).toThrow('no such tempo');
    expect(now()).toEqual(TRACKS_UNDONE);
    expect([arrangement.canUndo, arrangement.canRedo]).toEqual([true, true]);
  });

  it('a step whose tracks its tempo would put past the limit of clip times stays, with a warning', () => {
    const { arrangement, bpm } = setup();
    arrangement.setMusicalTime(time(2 ** 10));
    arrangement.setMusicalTime(time(2 ** 14), { undoable: true });
    // 3 * 2^21 s at 1024 bpm; the undo would go back to that tempo.
    const beats = (3 * 2 ** 21 * 2 ** 10) / 60;
    const far = track('far', Math.round(beats) * 960);
    arrangement.addTrack(far, { undoable: false });
    arrangement.undo();
    expect(takeWarning()).toContain('undo: Track "far"');
    expect([bpm(), arrangement.canUndo]).toEqual([2 ** 14, false]);
    arrangement.removeTrack('far', { undoable: false });
    expect(arrangement.canUndo).toBe(true);
  });

  it('an undo, a redo and an abort are told once, with everything in place', () => {
    const { arrangement, adapter, now, load } = setup();
    const told: unknown[] = [];
    arrangement.subscribe(({ type, edit, removedTrackIds }) => {
      const { canUndo, canRedo } = arrangement;
      told.push([type, edit?.kind, edit?.step, removedTrackIds, now(), canUndo, canRedo]);
    });
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.addTrack(track('B', 0), { undoable: true });
    told.length = 0;
    arrangement.abortTransaction();
    expect(told).toEqual([['recompute', undefined, undefined, ['B'], BEFORE, false, false]]);
    expect(adapter.log.slice(-2)).toEqual(['time', 'tracks 1']);

    load();
    arrangement.undo();
    told.length = 0;
    arrangement.undo();
    expect(told).toEqual([['recompute', 'tempoChange', 'undone', undefined, BEFORE, false, true]]);
    told.length = 0;
    arrangement.redo();
    expect(told).toEqual([
      ['recompute', 'tempoChange', 'redone', undefined, TRACKS_UNDONE, true, true],
    ]);
  });

  it('an abort of a transaction that set nothing but a tempo is told once', () => {
    const { arrangement, now } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    const told: string[] = [];
    arrangement.subscribe(({ type }) => told.push(type));
    arrangement.abortTransaction();
    expect([told, now()]).toEqual([['recompute'], BEFORE]);
  });

  it('an adapter that takes one track at a time has the tracks and the mix of an undo', () => {
    const arrangement = createArrangement({ musicalTime: time(120) });
    const held = new Set<string>();
    const volumes = new Map<string, number>();
    const adapter = {
      ...mapAdapter(),
      setTracks: (tracks: readonly { id: string; volume: number }[]) => {
        held.clear();
        for (const { id, volume } of tracks) {
          held.add(id);
          volumes.set(id, volume);
        }
      },
      addTrack: ({ id }: { id: string }) => void held.add(id),
      removeTrack: (id: string) => void held.delete(id),
      updateTrack: (id: string) => {
        if (!held.has(id)) throw new Error(`told of ${id}, which it does not have`);
      },
      setTrackVolume: (id: string, volume: number) => void volumes.set(id, volume),
    };
    new EditorEngine({ arrangement, adapter });
    arrangement.addTrack(track('A'));
    arrangement.addTrack(track('C', 0));
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.addTrack(track('B', 0), { undoable: true });
    arrangement.removeTrack('C');
    arrangement.setTrackVolume('A', 0.25);
    arrangement.abortTransaction();
    expect([...held].sort()).toEqual(['A', 'C']);
    expect(volumes.get('A')).toBe(1);

    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setTrackVolume('A', 0.25);
    arrangement.abortTransaction();
    expect(volumes.get('A')).toBe(1);
  });

  it('an edit made as the undo is told is not what the undo takes back', () => {
    const { arrangement, bpm } = setup();
    arrangement.setMusicalTime(time(60), { undoable: true });
    const stop = arrangement.subscribe(({ type }) => {
      if (type === 'recompute') arrangement.setTrackVolume('A', 0.5);
    });
    arrangement.undo();
    stop();
    expect([bpm(), arrangement.getMixer().get('A')?.volume]).toEqual([120, 0.5]);
    arrangement.undo();
    expect([bpm(), arrangement.getMixer().get('A')?.volume]).toEqual([120, 1]);
  });

  it.each(['undo', 'redo'] as const)(
    'an adapter that throws in an %s: the step is made',
    (call) => {
      const { arrangement, adapter, bpm } = setup();
      arrangement.setMusicalTime(time(60), { undoable: true });
      if (call === 'redo') arrangement.undo();
      const send = vi.spyOn(adapter, 'setTracks').mockImplementation(() => {
        throw new Error('adapter');
      });
      expect(() => arrangement[call]()).toThrow('adapter');
      send.mockRestore();
      const isUndone = call === 'undo';
      expect([bpm(), arrangement.canUndo, arrangement.canRedo]).toEqual([
        isUndone ? 120 : 60,
        !isUndone,
        isUndone,
      ]);
      arrangement[isUndone ? 'redo' : 'undo']();
      expect(bpm()).toBe(isUndone ? 60 : 120);
    }
  );

  it('an abort: a clip that goes with the tempo may be past the limit at the one before', () => {
    const { arrangement, now } = setup();
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(2 ** 14), { undoable: true });
    const beats = (3 * 2 ** 21 * 120) / 60; // 3 * 2^21 s at 120 bpm
    arrangement.addTrack(track('far', beats * 960), { undoable: true });
    arrangement.abortTransaction();
    expect(now()).toEqual(BEFORE);
  });

  it('set back as no step to those the last step replaced, only that step goes', () => {
    const { arrangement, bpm } = setup();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(90), { undoable: true });
    arrangement.setMusicalTime(time(60));
    expect([bpm(), arrangement.canUndo, arrangement.canRedo]).toEqual([60, true, false]);
    arrangement.undo();
    expect([bpm(), arrangement.canUndo]).toEqual([120, false]);
    arrangement.redo();
    expect([bpm(), arrangement.canRedo]).toEqual([60, false]);
    // Others: no step brings back a tempo.
    arrangement.setMusicalTime(time(75));
    expect([arrangement.canUndo, arrangement.canRedo]).toEqual([false, false]);
  });

  it('set back in a transaction to those it began at, the steps before it stay', () => {
    const { arrangement, bpm } = setup();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.setMusicalTime(time(90), { undoable: true });
    arrangement.beginTransaction();
    arrangement.setMusicalTime(time(75), { undoable: true });
    arrangement.setMusicalTime(time(90));
    arrangement.commitTransaction();
    const heard = [90, 60, 120].map((_, i) => {
      if (i > 0) arrangement.undo();
      return bpm();
    });
    expect([heard, arrangement.canUndo]).toEqual([[90, 60, 120], false]);
  });

  it('set as no step in a transaction, it leaves no step that does nothing', () => {
    const { arrangement } = setup();
    arrangement.setMusicalTime(time(60), { undoable: true });
    arrangement.beginTransaction();
    arrangement.setTrackVolume('A', 0.5);
    arrangement.setMusicalTime(time(120));
    arrangement.commitTransaction();
    expect(arrangement.canUndo).toBe(true);
    arrangement.undo();
    expect([arrangement.getMixer().get('A')?.volume, arrangement.canUndo]).toEqual([1, false]);
  });

  it.each([false, true])(
    'a step stays through an engine that shows both its tempos on one tick (made before any: %s)',
    (isEarly) => {
      const at = (tick: number) => ({
        ppqn: 960,
        tempos: [
          { tick: 0, bpm: 120 },
          { tick, bpm: 60 },
        ],
        meters: [],
      });
      const arrangement = createArrangement({ musicalTime: at(1003) });
      const tick = () => arrangement.musicalTime.tempos[1].tick;
      if (!isEarly) new EditorEngine({ arrangement, ppqn: 960 }).dispose();
      arrangement.setMusicalTime(at(1005), { undoable: true });
      new EditorEngine({ arrangement, ppqn: 192 }).dispose();
      new EditorEngine({ arrangement, ppqn: 960 });
      expect([tick(), arrangement.canUndo]).toEqual([1005, true]);
      arrangement.undo();
      expect(tick()).toBe(1003);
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

  it('tempos given back in another ppqn, beside new time signatures, keep the ticks they were given in', () => {
    const arrangement = createArrangement();
    const tempos = [
      { tick: 0, bpm: 120 },
      { tick: 1003, bpm: 60 },
    ];
    arrangement.setMusicalTime({ ppqn: 960, tempos, meters: [] });
    new EditorEngine({ arrangement, ppqn: 192 }).dispose();
    const shown = arrangement.musicalTime;
    expect(shown.tempos[1].tick).toBe(201);
    arrangement.setMusicalTime({
      ppqn: 960,
      tempos: shown.tempos.map((tempo) => ({ ...tempo, tick: tempo.tick * 5 })),
      meters: [{ tick: 0, numerator: 3, denominator: 4 }],
    });
    new EditorEngine({ arrangement, ppqn: 960 });
    expect(arrangement.musicalTime.tempos).toMatchObject(tempos);
    expect(arrangement.musicalTime.meters).toHaveLength(1);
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
