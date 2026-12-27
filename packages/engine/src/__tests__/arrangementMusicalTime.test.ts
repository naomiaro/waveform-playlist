// `arrangement.musicalTime`: the one owner of the tempos and time signatures,
// before, during and between engines. The runs on the real transport are in
// `@dawcore/transport`'s musical-time-owner.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '../index';
import { mapAdapter, throwsAt } from './helpers/mapAdapter';
import { musicalTimePpqn } from '../arrangement/attach';

const step = (tick: number, bpm: number) => ({ tick, bpm, interpolation: 'step' as const });
const THREE_FOUR = { tick: 0, numerator: 3, denominator: 4 };
const TIME: MusicalTime = { tempos: [step(0, 120), step(1920, 60)], meters: [THREE_FOUR] };

const clipAt = (start: number) =>
  createClipFromSeconds({ start, duration: 0.5, sourceDuration: 10 });
const tracks = (...starts: number[]) => [createTrack({ name: 't', clips: starts.map(clipAt) })];
const startsOf = (arrangement: Arrangement) =>
  arrangement.getTracks().flatMap((track) => track.clips.map((clip) => clip.start));

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  warn.mockRestore();
});

describe('arrangement.musicalTime without an engine', () => {
  it('is two empty lists until something is set, and the same object until it changes', () => {
    const arrangement = createArrangement();
    const before = arrangement.musicalTime;
    expect(before).toEqual({ tempos: [], meters: [] });
    expect(arrangement.musicalTime).toBe(before);
    arrangement.setMusicalTime(TIME);
    expect(arrangement.musicalTime).toEqual(TIME);
    expect(arrangement.musicalTime).toBe(arrangement.musicalTime);
    expect(Object.isFrozen(arrangement.musicalTime.tempos[0])).toBe(true);
  });

  it('can be given when the arrangement is made; null is not given', () => {
    expect(createArrangement({ musicalTime: TIME }).musicalTime).toEqual(TIME);
    expect(createArrangement({ musicalTime: null as never }).musicalTime.tempos).toEqual([]);
  });

  it('announces a change, and not one that plays the same', () => {
    const arrangement = createArrangement();
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ tempos: [step(0, 120)], meters: [] });
    expect(told).not.toHaveBeenCalled();
    arrangement.setMusicalTime(TIME);
    arrangement.setMusicalTime(TIME);
    expect(told.mock.calls.map(([change]) => change.type)).toEqual(['recompute']);
    expect(arrangement.canUndo).toBe(false);
  });

  it('refuses what cannot be played, and keeps what it had', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const bad: Array<[unknown, ErrorConstructor, string]> = [
      [undefined, TypeError, 'tempos must be a list'],
      [{ tempos: [] }, TypeError, 'meters must be a list'],
      [{ tempos: [null], meters: [] }, TypeError, 'tempos must be a list'],
      [{ tempos: [step(1, 120)], meters: [] }, RangeError, 'tick 0'],
      [{ tempos: [step(0, 0)], meters: [] }, RangeError, 'bpm'],
      [{ tempos: [step(0, 90), step(0, 80)], meters: [] }, RangeError, 'after'],
      [{ tempos: [], meters: [{ ...THREE_FOUR, tick: 960 }] }, RangeError, 'tick 0'],
      [{ tempos: [], meters: [{ ...THREE_FOUR, denominator: 5 }] }, RangeError, 'entry 0'],
      [{ tempos: [], meters: [THREE_FOUR, THREE_FOUR] }, RangeError, 'entry 1'],
    ];
    for (const [time, type, message] of bad) {
      const set = () => arrangement.setMusicalTime(time as MusicalTime);
      expect(set, message).toThrow(type);
      expect(set).toThrow(message);
    }
    expect(arrangement.musicalTime).toEqual(TIME);
  });

  it('checks the bar lines once an engine has said what a tick is', () => {
    const offBar = { tempos: [], meters: [THREE_FOUR, { ...THREE_FOUR, tick: 100 }] };
    const arrangement = createArrangement();
    new EditorEngine({ arrangement, adapter: mapAdapter() }).dispose();
    expect(() => arrangement.setMusicalTime(offBar)).toThrow('bar line');

    const early = createArrangement({ musicalTime: offBar });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement: early, adapter });
    expect(adapter.time.meters).toEqual([]);
    expect(warn.mock.calls.flat().join(' ')).toContain('bar line');
  });
});

describe('the first engine', () => {
  it('plays what the arrangement was given', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    expect(adapter.time).toEqual(TIME);
    expect(engine.getState().bpm).toBe(120);
  });

  it('that fails to start leaves what was asked for to the next one', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const broken = mapAdapter();
    broken.setTracks = () => {
      throw new Error('no');
    };
    expect(() => new EditorEngine({ arrangement, adapter: broken })).toThrow('no');
    expect(arrangement.musicalTime).toEqual(TIME);
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    expect(adapter.time).toEqual(TIME);
  });
});

describe('setMusicalTime while an engine plays the arrangement', () => {
  it('moves the clips and the loop with their beats, once', () => {
    const arrangement = createArrangement({ tracks: tracks(2) }); // beat 4
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    engine.setLoopRegion(1, 2);
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime(TIME); // beats 0-2 at 120, then 60
    expect(startsOf(arrangement)).toEqual([3]);
    expect(engine.getState()).toMatchObject({ bpm: 120, loopStart: 1, loopEnd: 3 });
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('a change of the meters alone sends no track to the adapter', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    adapter.log.length = 0;
    const told = vi.fn();
    arrangement.subscribe(told);
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters: [THREE_FOUR] });
    expect(adapter.log).toEqual(['time']);
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('refuses a tempo that puts a clip past the limit, and changes nothing', () => {
    const arrangement = createArrangement({ tracks: tracks(4_000_000) });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    const before = arrangement.musicalTime;
    expect(() => arrangement.setMusicalTime(TIME)).toThrow(RangeError);
    expect(arrangement.musicalTime).toBe(before);
    expect(startsOf(arrangement)).toEqual([4_000_000]);
  });

  it('an empty list is 120 bpm and 4/4 again', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const engine = new EditorEngine({ arrangement, adapter: mapAdapter() });
    arrangement.setMusicalTime(TIME);
    arrangement.setMusicalTime({ tempos: [], meters: [] });
    expect(startsOf(arrangement)).toEqual([2]);
    expect(engine.getState().bpm).toBe(120);
  });
});

describe('between engines', () => {
  it('has what the last one played, and the next one plays what is set then', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const first = new EditorEngine({ arrangement, adapter: mapAdapter() });
    first.setTempo(60, 1920);
    const played = arrangement.musicalTime;
    first.dispose();
    expect(arrangement.musicalTime).toBe(played);
    expect(startsOf(arrangement)).toEqual([3]);

    arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [] });
    // Its clips are on their beats again when something plays them.
    expect(startsOf(arrangement)).toEqual([3]);
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(startsOf(arrangement)).toEqual([4]);
  });

  it('counts in the ticks of the engine that plays, and loses nothing on the way back', () => {
    const arrangement = createArrangement({
      musicalTime: { tempos: [step(0, 120), step(1921, 60)], meters: [] },
    });
    new EditorEngine({ arrangement, adapter: mapAdapter() }).dispose();
    const changes: string[] = [];
    arrangement.subscribe(({ type }) => changes.push(type));
    new EditorEngine({ arrangement, adapter: mapAdapter(192) }).dispose();
    expect(arrangement.musicalTime.tempos[1].tick).toBe(384);
    expect(changes).toEqual(['recompute']);
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(arrangement.musicalTime.tempos[1].tick).toBe(1921);
  });
});

it('a change leaves the playhead at what is still heard when the adapter goes back into its loop', () => {
  const context = { sampleRate: 48000, currentTime: 100 };
  let position = 0;
  const adapter = Object.assign(mapAdapter(), {
    audioContext: context as unknown as AudioContext,
    lookAhead: 0.1,
    getCurrentTime: () => position,
    isPlaying: () => true,
  });
  const arrangement = createArrangement();
  const engine = new EditorEngine({ adapter, arrangement });
  engine.setLoopRegion(2, 4);
  engine.setLoopEnabled(true);
  engine.play(2);
  position = 3.5;
  context.currentTime += 1.5;
  expect(engine.getAudibleTime()).toBeCloseTo(3.4, 9);
  // The loop is 1.5 s to 3 s now, and the adapter goes on inside it.
  adapter.setMusicalTime = () => {
    position = 2;
  };
  arrangement.setMusicalTime({ tempos: [step(0, 160)], meters: [] });
  expect(engine.getAudibleTime()).toBeCloseTo(3.4, 9);
  context.currentTime += 0.2;
  position = 2.2;
  expect(engine.getAudibleTime()).toBeCloseTo(2.1, 9);
});

describe('a change that cannot be made', () => {
  it('from inside the adapter being told is refused, at a change and at a build', () => {
    const arrangement = createArrangement({ tracks: tracks(2) });
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    const { setMusicalTime } = adapter;
    const caught: unknown[] = [];
    adapter.setMusicalTime = (time) => {
      try {
        if (time) arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [] });
      } catch (error) {
        caught.push(error);
      }
      setMusicalTime(time);
    };
    arrangement.setMusicalTime({ tempos: [step(0, 100)], meters: [] });
    expect(String(caught)).toContain('setMusicalTime: the adapter is being told');
    expect(engine.getState().bpm).toBe(100);
    expect(adapter.time.tempos[0].bpm).toBe(100);
    expect(startsOf(arrangement)[0]).toBeCloseTo(2.4, 9);
    engine.dispose({ keepAdapter: true });
    new EditorEngine({ arrangement, adapter });
    expect(caught).toHaveLength(2);
    adapter.setMusicalTime = setMusicalTime;
    arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [] }); // possible again
    expect(startsOf(arrangement)).toEqual([4]);
  });

  it('puts the loop at the limit of clip times: nothing changes', () => {
    const arrangement = createArrangement();
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    engine.setLoopRegion(2, 4);
    for (const bpm of [1e-5, 1e-300]) {
      expect(() => engine.setTempo(bpm)).toThrow(RangeError);
      expect(() => engine.setTempo(bpm)).toThrow(`setTempo(${bpm}): the loop`);
    }
    expect(() => arrangement.setMusicalTime({ tempos: [step(0, 1e-5)], meters: [] })).toThrow(
      'setMusicalTime: the loop'
    );
    expect(engine.getState()).toMatchObject({ bpm: 120, loopStart: 2, loopEnd: 4 });
    expect(adapter.time.tempos).toEqual([]);
  });

  it('a loop that is past the limit already stops no tempo', () => {
    const engine = new EditorEngine({ adapter: mapAdapter() });
    engine.setLoopRegion(0, 2 ** 22);
    engine.setTempo(60);
    expect(engine.getState()).toMatchObject({ bpm: 60, loopEnd: 2 ** 23 });
  });

  it('has a tick no list can count: a RangeError', () => {
    const linear = { tick: 1e308, bpm: 60, interpolation: 'linear' as const };
    const arrangement = createArrangement();
    expect(() =>
      arrangement.setMusicalTime({ tempos: [step(0, 120), linear], meters: [] })
    ).toThrow(RangeError);
    expect(arrangement.musicalTime.tempos).toEqual([]);
  });
});

describe('time signatures the ppqn of an engine leaves out', () => {
  const FINE = { tick: 0, numerator: 5, denominator: 32 };
  function leftOut() {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: [FINE] } });
    const engine = new EditorEngine({ arrangement, adapter: mapAdapter(100) });
    expect(arrangement.musicalTime.meters).toEqual([]);
    return { arrangement, engine };
  }
  const nextAt960 = (arrangement: Arrangement) => {
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    return arrangement.musicalTime.meters;
  };

  it('are back at the next engine when only the tempo changed', () => {
    const { arrangement, engine } = leftOut();
    engine.setTempo(90);
    arrangement.setMusicalTime({ ...arrangement.musicalTime, tempos: [step(0, 80)] });
    engine.dispose();
    expect(nextAt960(arrangement)).toEqual([FINE]);
  });

  it('are gone when the app asked for none', () => {
    const { arrangement, engine } = leftOut();
    arrangement.setMusicalTime({ tempos: [], meters: [] });
    engine.dispose();
    expect(nextAt960(arrangement)).toEqual([]);
  });
});

describe('a bpm given to an engine', () => {
  it('that fails leaves the lists as they were given, for an engine at another ppqn', () => {
    const tempos = [step(0, 120)];
    const meters = [THREE_FOUR, { tick: 2880, numerator: 5, denominator: 4 }];
    const arrangement = createArrangement({ musicalTime: { tempos, meters } });
    expect(
      () => new EditorEngine({ arrangement, adapter: throwsAt(70, mapAdapter(480)), bpm: 70 })
    ).toThrow('no tempo');
    const second = [THREE_FOUR, { tick: 2880, numerator: 5, denominator: 4 }];
    new EditorEngine({ arrangement, adapter: mapAdapter(960) });
    expect(arrangement.musicalTime.meters).toEqual(second);
  });

  it('is not warned about when the first of several tempos is that bpm', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 120 }).dispose();
    expect(warn).not.toHaveBeenCalled();
    new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 90 });
    expect(warn.mock.calls.flat().join(' ')).toContain('bpm 90 is not set');
    expect(arrangement.musicalTime).toEqual(TIME);
  });
});

it('musicalTimePpqn: the ticks of the engine there is, or of the last one', () => {
  const arrangement = createArrangement();
  expect(musicalTimePpqn(arrangement)).toBeNull();
  const engine = new EditorEngine({ arrangement, ppqn: 480 });
  expect(musicalTimePpqn(arrangement)).toBe(480);
  engine.dispose();
  expect(musicalTimePpqn(arrangement)).toBe(480);
});

describe('two engines on one adapter', () => {
  const at = (bpm: number): MusicalTime => ({ tempos: [step(0, bpm)], meters: [] });
  function two() {
    const adapter = mapAdapter();
    const told = vi.spyOn(adapter, 'setMusicalTime');
    const [a, b] = [at(100), at(60)].map((musicalTime) => createArrangement({ musicalTime }));
    const first = new EditorEngine({ arrangement: a, adapter });
    const second = new EditorEngine({ arrangement: b, adapter });
    const lastTold = () => told.mock.lastCall![0]?.tempos[0].bpm ?? null;
    return { adapter, told, a, b, first, second, lastTold };
  }

  it('the adapter plays the last one that told it, then the other, then none', () => {
    const { a, first, second, lastTold } = two();
    a.setMusicalTime(at(90));
    first.dispose({ keepAdapter: true });
    expect(lastTold()).toBe(60);
    second.dispose({ keepAdapter: true });
    expect(lastTold()).toBeNull();
  });

  it('an engine that did not tell it last goes without a word, and is not asked again', () => {
    const { a, told, first, second, lastTold } = two();
    a.setMusicalTime(at(90));
    told.mockClear();
    second.dispose({ keepAdapter: true });
    expect(told).not.toHaveBeenCalled();
    first.dispose({ keepAdapter: true });
    expect(told).toHaveBeenCalledTimes(1);
    expect(lastTold()).toBeNull();
  });

  it('each told it in turn: both can be disposed', () => {
    const { a, b, first, second, lastTold } = two();
    a.setMusicalTime(at(90));
    b.setMusicalTime(at(61));
    first.dispose({ keepAdapter: true });
    expect(lastTold()).toBe(61);
    second.dispose({ keepAdapter: true });
    expect(lastTold()).toBeNull();
  });

  it('an adapter that throws on the tempos of the other does not fail the dispose', () => {
    const { told, second } = two();
    told.mockImplementation(() => {
      throw new Error('no tempo');
    });
    expect(() => second.dispose({ keepAdapter: true })).not.toThrow();
    expect(warn.mock.calls.flat().join(' ')).toContain('was not let go of');
  });
});
