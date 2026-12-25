import { describe, expect, it, vi } from 'vitest';
import { createAnnotationSecondsSweep, createAnnotationStore } from '../index';
import type { AnnotationData, AnnotationStore, AnnotationStoreOptions } from '../index';

/** 960 ticks to the beat. */
const at = (bpm: number) => (ticks: number) => (ticks * 60) / (bpm * 960);

const inTicks = (id: string, startTick: number, endTick: number): AnnotationData => ({
  id,
  start: startTick / 1920,
  end: endTick / 1920,
  startTick,
  endTick,
  lines: [id],
});
const inSeconds = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});

/** A store followed as an editor does: a sweep after each change. At 120 bpm. */
function followed(list: AnnotationData[], options?: AnnotationStoreOptions) {
  const store = createAnnotationStore(list, options);
  const tempo = { now: at(120) as ((ticks: number) => number) | null };
  const warn = vi.fn();
  const update = vi.fn(store.update);
  const sweep = createAnnotationSecondsSweep({
    annotations: store.getAnnotations,
    update,
    tempo: () => tempo.now,
    warn,
  });
  store.subscribe(sweep);
  const told = vi.fn();
  store.subscribe(told);
  const set = (next: ((ticks: number) => number) | null) => {
    tempo.now = next;
    sweep();
  };
  return { store, sweep, set, tempo, warn, update, told };
}
const times = (store: Pick<AnnotationStore, 'getAnnotations'>) =>
  store.getAnnotations().map((a) => [a.start, a.end]);

describe('createAnnotationSecondsSweep', () => {
  it('derives the seconds from the ticks again at another tempo, in one change', () => {
    const { store, set, told } = followed([inTicks('a', 3840, 4800), inTicks('b', 4800, 5760)]);
    set(at(60));
    expect(times(store)).toEqual([
      [4, 5],
      [5, 6],
    ]);
    expect(store.getAnnotations()[0]).toMatchObject({ startTick: 3840, endTick: 4800 });
    expect(told).toHaveBeenCalledTimes(1);
    set(at(120));
    expect(times(store)).toEqual([
      [2, 2.5],
      [2.5, 3],
    ]);
  });

  it('writes nothing when nothing differs, and keeps the objects of what stays', () => {
    const { store, set, sweep, update } = followed([inTicks('a', 0, 0), inTicks('b', 960, 1920)]);
    sweep();
    expect(update).not.toHaveBeenCalled();
    const [a] = store.getAnnotations();
    set(at(60));
    expect(store.getAnnotations()[0]).toBe(a);
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('leaves a seconds-based list alone, one with a single tick included', () => {
    const { set, update, warn } = followed([
      inSeconds('a', 1, 2),
      { ...inSeconds('b', 3, 4), startTick: 5760 },
    ]);
    set(at(60));
    expect(update).not.toHaveBeenCalled();
    expect(warn).not.toHaveBeenCalled();
  });

  it('waits while there is no tempo', () => {
    const { store, set } = followed([inTicks('a', 3840, 4800)]);
    set(null);
    store.set([{ ...inTicks('a', 3840, 4800), start: 0, end: 0 }]);
    expect(times(store)).toEqual([[0, 0]]);
    set(at(60));
    expect(times(store)).toEqual([[4, 5]]);
  });

  it('corrects seconds and follows ticks the app sets', () => {
    const { store } = followed([]);
    store.set([{ ...inTicks('a', 3840, 4800), start: 7, end: 9 }]);
    expect(times(store)).toEqual([[2, 2.5]]);
    store.update((list) => list.map((a) => ({ ...a, endTick: 5760 })));
    expect(times(store)).toEqual([[2, 3]]);
  });

  it.each([
    ['NaN', NaN],
    ['-1', -1],
    [String(2 ** 22), 2 ** 22],
  ])('leaves out an annotation that would be at %s, and warns once', (shown, value) => {
    const { store, set, sweep, warn } = followed([
      inTicks('a', 960, 1920),
      inTicks('b', 1920, 2880),
      inTicks('c', 4800, 5760),
    ]);
    const odd = (ticks: number) => (ticks === 2880 || ticks === 4800 ? value : ticks / 960);
    set(odd);
    sweep();
    expect(times(store)).toEqual([
      [1, 2],
      [1, 1.5],
      [2.5, 3],
    ]);
    expect(warn.mock.calls).toEqual([
      [`annotation "b": tick-to-seconds gave ${shown} — seconds left as they are`],
      [`annotation "c": tick-to-seconds gave ${shown} — seconds left as they are`],
    ]);
  });

  it('a rule of the app that rounds is asked once in each sweep: no loop', () => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const { store, set, update, told, warn } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next) => next.map((a) => ({ ...a, start: round(a.start), end: round(a.end) })),
    });
    set(at(140));
    expect(times(store)).toEqual([[1.7, 2.1]]);
    expect(update).toHaveBeenCalledTimes(1);
    expect(told).toHaveBeenCalledTimes(1);
    // A change of the app is one more question. The same seconds again: nobody is told.
    store.update((list) => list.map((a) => ({ ...a, lines: ['other'] })));
    expect(store.getAnnotations()[0].lines).toEqual(['other']);
    expect(update).toHaveBeenCalledTimes(2);
    expect(told).toHaveBeenCalledTimes(2);
    set(at(100));
    expect(times(store)).toEqual([[2.4, 3]]);
    expect(warn).not.toHaveBeenCalled();
  });

  describe.each([
    ['returns the old list', (current: readonly AnnotationData[]) => current],
    [
      'returns the old annotation in a new list',
      (current: readonly AnnotationData[]) => [...current],
    ],
  ])('a lock that %s', (_, refuse) => {
    function locked() {
      const lock = { isOn: true };
      const mounted = followed([inTicks('a', 3840, 4800), inTicks('b', 4800, 5760)], {
        beforeChange: (next, current) => (lock.isOn ? refuse(current) : next),
      });
      mounted.set(at(60));
      expect(times(mounted.store)[0]).toEqual([2, 2.5]);
      return { ...mounted, lock };
    }

    it('holds nothing back once it is off: at a tempo it refused before', () => {
      const { store, set, lock } = locked();
      set(at(120));
      lock.isOn = false;
      set(at(60));
      expect(times(store)).toEqual([
        [4, 5],
        [5, 6],
      ]);
    });

    it('nor at the same tempo, when another annotation is edited', () => {
      const { store, lock } = locked();
      lock.isOn = false;
      store.update((list) => list.map((a) => (a.id === 'b' ? { ...a, lines: ['edited'] } : a)));
      expect(times(store)).toEqual([
        [4, 5],
        [5, 6],
      ]);
    });
  });

  type Edit = (list: readonly AnnotationData[]) => readonly AnnotationData[];
  it.each<[string, Edit]>([
    ['changes a text', ([a, b]) => [a, { ...b, lines: ['edited'] }]],
    ['adds a field', ([a, b]) => [a, { ...b, lang: 'en' }]],
    ['adds an annotation', (list) => [...list, inTicks('c', 5760, 6720)]],
    ['removes one', ([a]) => [a]],
  ])('a lock lifted while it writes, by a subscriber that %s, is asked again', (_, edit) => {
    let isLocked = true;
    const { store, set, told } = followed([inTicks('a', 3840, 4800), inTicks('b', 4800, 5760)], {
      beforeChange: (next, current) => (isLocked ? [current[0], next[1]] : next),
    });
    told.mockImplementationOnce(() => {
      isLocked = false;
      store.update(edit);
    });
    set(at(60));
    expect(times(store)[0]).toEqual([4, 5]);
  });

  it('also by a subscriber that is told before the sweep', () => {
    let isLocked = true;
    const store = createAnnotationStore([inTicks('a', 3840, 4800), inTicks('b', 4800, 5760)], {
      beforeChange: (next, current) => (isLocked ? [current[0], next[1]] : next),
    });
    store.subscribe(() => {
      if (!isLocked) return;
      isLocked = false;
      store.update((list) => list.map((a) => (a.id === 'b' ? { ...a, lines: ['edited'] } : a)));
    });
    const sweep = createAnnotationSecondsSweep({
      annotations: store.getAnnotations,
      update: store.update,
      tempo: () => at(60),
      warn: vi.fn(),
    });
    store.subscribe(sweep);
    sweep();
    expect(times(store)[0]).toEqual([4, 5]);
  });

  it('wrong seconds a subscriber writes while it writes are corrected', () => {
    const { store, set, told } = followed([inTicks('a', 3840, 4800)]);
    told.mockImplementationOnce(() => store.update((list) => list.map((a) => ({ ...a, end: 9 }))));
    set(at(60));
    expect(times(store)).toEqual([[4, 5]]);
  });

  it('a rule that moves a tick on every call ends, with one warning', () => {
    const { store, set, update, warn } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next) => next.map((a) => ({ ...a, endTick: a.endTick! + 1 })),
    });
    set(at(60));
    expect(update).toHaveBeenCalledTimes(10);
    set(at(100));
    expect(update).toHaveBeenCalledTimes(20);
    expect(store.getAnnotations()[0].startTick).toBe(3840);
    expect(warn.mock.calls).toEqual([
      [
        'annotation seconds written 10 times in a row, each followed by another change of the annotations or the tempo — left as they are',
      ],
    ]);
  });

  it('a tempo set by a rule that refuses the write is followed', () => {
    let isFirst = true;
    const mounted = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next, current) => {
        if (!isFirst) return next;
        isFirst = false;
        mounted.set(at(60));
        return current;
      },
    });
    mounted.set(at(100));
    expect(times(mounted.store)).toEqual([[4, 5]]);
    expect(mounted.update).toHaveBeenCalledTimes(2);
  });

  it('a rule that refuses and sets a tempo every time ends too', () => {
    let bpm = 60;
    const mounted = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (_next, current) => {
        mounted.set(at(++bpm));
        return current;
      },
    });
    mounted.set(at(60));
    expect(mounted.update).toHaveBeenCalledTimes(10);
    expect(mounted.warn).toHaveBeenCalledTimes(1);
    expect(times(mounted.store)).toEqual([[2, 2.5]]);
  });

  it('a rule that changes its mind on every call is asked once in each sweep', () => {
    let calls = 0;
    const { store, set } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next, current) => (++calls % 2 === 1 ? [...current] : next),
    });
    set(at(60));
    expect([calls, times(store)]).toEqual([1, [[2, 2.5]]]);
    set(at(60));
    expect([calls, times(store)]).toEqual([2, [[4, 5]]]);
  });

  it('a rule of the app that refuses is asked again at the next change', () => {
    let isLocked = true;
    const { store, set, sweep, update } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next, current) => (isLocked ? current : next),
    });
    set(at(60));
    expect(times(store)).toEqual([[2, 2.5]]);
    expect(update).toHaveBeenCalledTimes(1);
    isLocked = false;
    sweep();
    expect(times(store)).toEqual([[4, 5]]);
  });

  it('a change made while it writes gets its seconds too', () => {
    const { store, set, told } = followed([inTicks('a', 3840, 4800)]);
    told.mockImplementationOnce(() =>
      store.update((list) => list.map((a) => ({ ...a, startTick: 960, endTick: 1920 })))
    );
    set(at(60));
    expect(times(store)).toEqual([[1, 2]]);
  });

  it('an owner that lets a waiting change in first: the seconds are those of the new ticks', () => {
    const store = createAnnotationStore([inTicks('a', 3840, 4800)]);
    const seen: number[][][] = [];
    store.subscribe(() => seen.push(times(store)));
    let waiting = [inTicks('a', 960, 1920)];
    createAnnotationSecondsSweep({
      annotations: store.getAnnotations,
      update: (fn) => {
        if (waiting.length > 0) store.set(waiting);
        waiting = [];
        store.update(fn);
      },
      tempo: () => at(60),
      warn: vi.fn(),
    })();
    expect(seen).toEqual([[[0.5, 1]], [[1, 2]]]);
  });

  it('two sweeps of one store at two tempos end', () => {
    const { store, sweep } = followed([inTicks('a', 3840, 4800)]);
    const other = createAnnotationSecondsSweep({
      annotations: store.getAnnotations,
      update: store.update,
      tempo: () => at(60),
      warn: vi.fn(),
    });
    store.subscribe(other);
    other();
    sweep();
    expect([
      [2, 2.5],
      [4, 5],
    ]).toContainEqual(times(store)[0]);
  });

  describe.each([
    ['no rule', undefined],
    [
      'a rule that rounds',
      (next: readonly AnnotationData[]) =>
        next.map((a) => ({
          ...a,
          start: Math.round(a.start * 10) / 10,
          end: Math.round(a.end * 10) / 10,
        })),
    ],
    [
      'a lock of the first one',
      (next: readonly AnnotationData[], current: readonly AnnotationData[]) => [
        current[0],
        ...next.slice(1),
      ],
    ],
  ])('several sweeps of one store, under %s', (_, beforeChange) => {
    function shared(bpms: number[]) {
      const store = createAnnotationStore([inTicks('a', 3840, 4800), inTicks('b', 4800, 5760)], {
        beforeChange,
      });
      const warn = vi.fn();
      const sweeps = bpms.map((bpm) =>
        createAnnotationSecondsSweep({
          annotations: store.getAnnotations,
          update: store.update,
          tempo: () => at(bpm),
          warn,
        })
      );
      sweeps.forEach((sweep) => store.subscribe(sweep));
      sweeps.forEach((sweep) => sweep());
      const told = vi.fn();
      store.subscribe(told);
      return { store, told, warn };
    }
    const edit = (store: AnnotationStore) =>
      store.update((list) => list.map((a) => (a.id === 'b' ? { ...a, lines: ['edited'] } : a)));

    it.each([
      [2, [60, 100]],
      [3, [60, 100, 140]],
      [5, [60, 80, 100, 140, 70]],
    ])('%i at different tempos write once each after an edit', (count, bpms) => {
      const { store, told, warn } = shared(bpms);
      edit(store);
      expect(told.mock.calls.length).toBeLessThanOrEqual(1 + count);
      expect(store.getAnnotations()[1].lines).toEqual(['edited']);
      expect(warn).not.toHaveBeenCalled();
      // The seconds are those of the sweep that was asked last.
      const seconds = at(bpms[count - 1])(4800);
      expect(Math.abs(store.getAnnotations()[1].start - seconds)).toBeLessThan(0.06);
    });

    it.each([2, 3, 5])('%i at one tempo write no more than that', (count) => {
      const { store, told, warn } = shared(Array.from({ length: count }, () => 70));
      edit(store);
      expect(told).toHaveBeenCalledTimes(1);
      expect(warn).not.toHaveBeenCalled();
    });
  });

  it("another store's sweep, asked while this one writes, does its work", () => {
    const { set, told } = followed([inTicks('a', 3840, 4800)]);
    const other = followed([inTicks('b', 3840, 4800)]);
    told.mockImplementationOnce(() => other.set(at(60)));
    set(at(100));
    expect(times(other.store)).toEqual([[4, 5]]);
  });

  describe('two stores that hold one array', () => {
    /** `b` takes the array of `a` at each change of it, before or after the sweep of `a`. */
    function mirrored(isFirst: boolean) {
      const b = followed([inTicks('a', 3840, 4800)]);
      const store = createAnnotationStore([inTicks('a', 3840, 4800)]);
      const tempo = { now: at(120) };
      const mirror = () => b.store.set(store.getAnnotations());
      if (isFirst) store.subscribe(mirror);
      const sweep = createAnnotationSecondsSweep({
        annotations: store.getAnnotations,
        update: store.update,
        tempo: () => tempo.now,
        warn: b.warn,
      });
      store.subscribe(sweep);
      if (!isFirst) store.subscribe(mirror);
      return { a: { store, sweep, tempo }, b };
    }

    it.each([true, false])('each has the seconds of its own tempo (mirror first: %s)', (first) => {
      const { a, b } = mirrored(first);
      b.set(at(60));
      a.tempo.now = at(100);
      a.sweep();
      expect(times(a.store)).toEqual([[2.4, 3]]);
      expect(times(b.store)).toEqual([[4, 5]]);
      a.store.update((list) => list.map((x) => ({ ...x, lines: ['edited'] })));
      expect(times(b.store)).toEqual([[4, 5]]);
      expect(b.store.getAnnotations()[0].lines).toEqual(['edited']);
      expect(b.warn).not.toHaveBeenCalled();
    });
  });

  describe('a sweep of another store inside the write of this one', () => {
    /** Two sweeps of one store at 60 and 100 bpm, and a store of its own between them. */
    function nested(inTheWriteOfOther: boolean) {
      const { store, set, told } = followed([inTicks('a', 3840, 4800)]);
      const tempo = vi.fn(() => at(100));
      const second = createAnnotationSecondsSweep({
        annotations: store.getAnnotations,
        update: store.update,
        tempo,
        warn: vi.fn(),
      });
      const other = followed([inTicks('b', 3840, 4800)]);
      if (inTheWriteOfOther) other.told.mockImplementationOnce(second);
      told.mockImplementationOnce(() => {
        other.set(at(60));
        if (!inTheWriteOfOther) second();
      });
      set(at(60));
      expect(times(other.store)).toEqual([[4, 5]]);
      return { store, tempo };
    }

    it.each([
      ['while it writes', true],
      ['after it wrote', false],
    ])('leaves this list to its writer: asked %s', (_, inTheWriteOfOther) => {
      const { store, tempo } = nested(inTheWriteOfOther);
      expect(tempo).not.toHaveBeenCalled();
      expect(times(store)).toEqual([[4, 5]]);
    });
  });

  it('works again after a sweep whose write threw', () => {
    let isBroken = true;
    const { store, set } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next) => {
        if (isBroken) throw new Error('rule');
        return next;
      },
    });
    expect(() => set(at(60))).toThrow('rule');
    isBroken = false;
    createAnnotationSecondsSweep({
      annotations: store.getAnnotations,
      update: store.update,
      tempo: () => at(60),
      warn: vi.fn(),
    })();
    expect(times(store)).toEqual([[4, 5]]);
  });

  it('one that was right and that the rule moves along is not asked for in the same sweep', () => {
    const { store, set, update } = followed([inTicks('zero', 0, 0), inTicks('a', 3840, 4800)], {
      beforeChange: (next) => next.map((a) => ({ ...a, end: a.end + 0.01 })),
    });
    set(at(60));
    expect(update).toHaveBeenCalledTimes(1);
    expect(times(store)).toEqual([
      [0, 0.01],
      [4, 5.01],
    ]);
  });

  it('can be asked again after an owner that threw', () => {
    let isBroken = true;
    const { store, set, sweep } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next) => {
        if (isBroken) throw new Error('rule');
        return next;
      },
    });
    expect(() => set(at(60))).toThrow('rule');
    isBroken = false;
    sweep();
    expect(times(store)).toEqual([[4, 5]]);
  });
});
