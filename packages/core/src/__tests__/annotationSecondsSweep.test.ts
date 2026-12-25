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

  it('a rule of the app that rounds is asked once for each tempo', () => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const { store, set, sweep, update } = followed([inTicks('a', 3840, 4800)], {
      beforeChange: (next) => next.map((a) => ({ ...a, start: round(a.start), end: round(a.end) })),
    });
    set(at(140));
    sweep();
    expect(times(store)).toEqual([[1.7, 2.1]]);
    expect(update).toHaveBeenCalledTimes(1);
    // Another change of the app does not ask again; a wrong time does.
    store.update((list) => list.map((a) => ({ ...a, lines: ['other'] })));
    expect(update).toHaveBeenCalledTimes(1);
    store.update((list) => list.map((a) => ({ ...a, end: 9 })));
    expect(times(store)).toEqual([[1.7, 2.1]]);
    set(at(100));
    expect(times(store)).toEqual([[2.4, 3]]);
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
