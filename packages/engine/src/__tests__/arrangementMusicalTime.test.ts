// `arrangement.musicalTime`: the one owner of the tempos and time signatures,
// before, during and between engines. The runs on the real transport are in
// `@dawcore/transport`'s musical-time-owner.test.ts.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../index';
import { BeatsEngine as EditorEngine } from './helpers/beatsEngine';
import { mapAdapter, throwsAt } from './helpers/mapAdapter';

const step = (beat: number, bpm: number) => ({ beat, bpm, interpolation: 'step' as const });
const THREE_FOUR = { beat: 0, numerator: 3, denominator: 4 };
const TIME: MusicalTime = { tempos: [step(0, 120), step(2, 60)], meters: [THREE_FOUR] };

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

  it('keeps the object of a list that a change leaves as it is', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const { tempos, meters } = arrangement.musicalTime;
    arrangement.setMusicalTime({ tempos: [step(0, 120), step(2, 60)], meters: [] });
    expect(arrangement.musicalTime.tempos).toBe(tempos);
    expect(arrangement.musicalTime.meters).toEqual([]);
    arrangement.setMusicalTime({ tempos: [step(0, 90)], meters: [THREE_FOUR] });
    const now = arrangement.musicalTime;
    expect(now.tempos).toEqual([step(0, 90)]);
    expect(now.meters).toEqual(meters);
    arrangement.setMusicalTime({ tempos: [], meters: [{ ...THREE_FOUR }] });
    expect(arrangement.musicalTime.meters).toBe(now.meters);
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
      [{ tempos: [step(1 / 960, 120)], meters: [] }, RangeError, 'beat 0'],
      [{ tempos: [step(0, 0)], meters: [] }, RangeError, 'bpm'],
      [{ tempos: [step(0, 90), step(0, 80)], meters: [] }, RangeError, 'after'],
      [{ tempos: [], meters: [{ ...THREE_FOUR, beat: 1 }] }, RangeError, 'beat 0'],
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

  it('refuses a time signature that is not on a bar line', () => {
    const offBar = { tempos: [], meters: [THREE_FOUR, { ...THREE_FOUR, beat: 0.1 }] };
    expect(() => createArrangement({ musicalTime: offBar })).toThrow('bar line');
  });

  it('puts what it is given on the beat grid', () => {
    const third = 7 / 3 + 1e-9;
    const arrangement = createArrangement({
      musicalTime: { tempos: [step(0, 120), step(third, 60)], meters: [] },
    });
    expect(arrangement.musicalTime.tempos[1].beat).toBe(7 / 3);
  });
});

describe('the first engine', () => {
  it('plays what the arrangement was given', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const adapter = mapAdapter();
    const engine = new EditorEngine({ arrangement, adapter });
    expect(adapter.time).toEqual({ ...TIME });
    expect(engine.getState().bpm).toBe(120);
  });

  it('that fails to start leaves what was asked for to the next one', () => {
    const arrangement = createArrangement({ tracks: tracks(1), musicalTime: TIME });
    const broken = mapAdapter();
    broken.setTracks = () => {
      throw new Error('no');
    };
    expect(() => new EditorEngine({ arrangement, adapter: broken })).toThrow('no');
    expect(arrangement.musicalTime).toEqual({ ...TIME });
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter });
    expect(adapter.time).toEqual({ ...TIME });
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
    first.setTempo(60, 2);
    const played = arrangement.musicalTime;
    first.dispose();
    expect(arrangement.musicalTime).toBe(played);
    expect(startsOf(arrangement)).toEqual([3]);

    arrangement.setMusicalTime({ tempos: [step(0, 60)], meters: [] });
    // Its audio goes by the engine that left: on their beats at once.
    expect(startsOf(arrangement)).toEqual([4]);
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(startsOf(arrangement)).toEqual([4]);
  });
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
    engine.setLoopRegion(40_000, 40_002);
    expect(() => engine.setTempo(1)).toThrow(RangeError);
    expect(() => engine.setTempo(1)).toThrow('setTempo(1): the loop');
    expect(() => arrangement.setMusicalTime({ tempos: [step(0, 1)], meters: [] })).toThrow(
      'setMusicalTime: the loop'
    );
    expect(engine.getState()).toMatchObject({
      bpm: 120,
      loopStart: 40_000,
      loopEnd: 40_002,
    });
    expect(adapter.time.tempos).toEqual([]);
  });

  it('a loop that is past the limit already stops no tempo', () => {
    const engine = new EditorEngine({ adapter: mapAdapter() });
    engine.setLoopRegion(0, 2 ** 22);
    engine.setTempo(60);
    expect(engine.getState()).toMatchObject({ bpm: 60, loopEnd: 2 ** 23 });
  });

  it('has a beat no list can hold: a RangeError', () => {
    const linear = { beat: 1e308, bpm: 60, interpolation: 'linear' as const };
    const arrangement = createArrangement();
    expect(() =>
      arrangement.setMusicalTime({ tempos: [step(0, 120), linear], meters: [] })
    ).toThrow(RangeError);
    expect(arrangement.musicalTime.tempos).toEqual([]);
  });
});

describe('a bpm given to an engine', () => {
  it('that fails leaves the lists as they were given', () => {
    const tempos = [step(0, 120)];
    const meters = [THREE_FOUR, { beat: 3, numerator: 5, denominator: 4 }];
    const arrangement = createArrangement({ musicalTime: { tempos, meters } });
    expect(
      () => new EditorEngine({ arrangement, adapter: throwsAt(70, mapAdapter()), bpm: 70 })
    ).toThrow('no tempo');
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(arrangement.musicalTime.meters).toEqual(meters);
  });

  it('is not warned about when the first of several tempos is that bpm', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 120 }).dispose();
    expect(warn).not.toHaveBeenCalled();
    new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 90 });
    expect(warn.mock.calls.flat().join(' ')).toContain('bpm 90 is not set');
    expect(arrangement.musicalTime).toEqual({ ...TIME });
  });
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
