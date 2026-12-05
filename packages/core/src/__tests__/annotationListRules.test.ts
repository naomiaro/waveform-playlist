/**
 * The rules a list of annotations follows (#960): one kind, no annotation
 * that ends before it starts, no overlap; and the store keeps its list in
 * time order.
 */
import { describe, it, expect, vi } from 'vitest';
import { createAnnotationStore, updateAnnotationsIfValid } from '../annotations/store';
import { updateAnnotationBoundaries } from '../annotations/boundaries';
import {
  annotationEntryProblem,
  annotationListProblem,
  compareAnnotationOrder,
  annotationProblemMessage,
  isTickBasedAnnotation,
} from '../annotations/listRules';
import type { AnnotationData } from '../types';

const sec = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const tick = (id: string, startTick: number, endTick: number, start = 0, end = 0) => ({
  ...sec(id, start, end),
  startTick,
  endTick,
});
const ids = (list: readonly AnnotationData[]) => list.map((a) => a.id);
const PREFIX = '[waveform-playlist] Invalid annotations: ';

describe('the store refuses a list that breaks a rule (#960)', () => {
  it('an annotation that ends before it starts; equal is allowed', () => {
    expect(() => createAnnotationStore([sec('a', 3, 2)])).toThrow(
      new TypeError(PREFIX + 'annotation "a" ends before it starts (3–2).')
    );
    expect(createAnnotationStore([sec('a', 3, 3)]).getAnnotations()).toHaveLength(1);
  });

  it('two that overlap; touching is allowed', () => {
    expect(() => createAnnotationStore([sec('a', 0, 2), sec('b', 1, 3)])).toThrow(
      new TypeError(
        PREFIX +
          'annotations "a" (0–2) and "b" (1–3) overlap; annotations may touch but not overlap.'
      )
    );
    expect(createAnnotationStore([sec('a', 0, 1), sec('b', 1, 2)]).getAnnotations()).toHaveLength(
      2
    );
  });

  it('touching is judged on the clip-time grid: an end computed in decimal seconds touches', () => {
    const end = 0.1 + 0.2; // 0.30000000000000004
    expect(() => createAnnotationStore([sec('a', 0, end), sec('b', 0.3, 1)])).not.toThrow();
  });

  it('an annotation of zero length inside another overlaps it; one at its edge does not', () => {
    expect(() => createAnnotationStore([sec('a', 0, 2), sec('z', 1, 1)])).toThrow(/overlap/);
    expect(() => createAnnotationStore([sec('a', 0, 2), sec('z', 2, 2)])).not.toThrow();
    expect(() => createAnnotationStore([sec('z', 0, 0), sec('a', 0, 2)])).not.toThrow();
  });

  it('a long annotation over two later ones is found, not only neighbours', () => {
    // In start order: a 0–10, z 0–0 (zero length at a's start), b 3–4.
    expect(() => createAnnotationStore([sec('a', 0, 10), sec('z', 0, 0), sec('b', 3, 4)])).toThrow(
      /annotations "a" \(0–10\) and "b" \(3–4\) overlap/
    );
  });

  it('a list that mixes tick-based and seconds-based annotations', () => {
    expect(() => createAnnotationStore([tick('a', 0, 960), sec('b', 5, 6)])).toThrow(
      new TypeError(
        PREFIX +
          'annotation "b" is seconds-based and "a" is tick-based; the annotations of a list are ' +
          'all tick-based (startTick and endTick) or all seconds-based.'
      )
    );
    // One tick alone is seconds-based.
    const half = { ...sec('h', 2, 3), startTick: 480 };
    expect(() => createAnnotationStore([sec('a', 0, 1), half])).not.toThrow();
    expect(() => createAnnotationStore([tick('a', 0, 960), half])).toThrow(/mixes|seconds-based/);
  });

  it('a tick that is given and is not a number', () => {
    expect(() => createAnnotationStore([tick('a', NaN, 960)])).toThrow(
      new TypeError(PREFIX + 'annotation "a" has a startTick or endTick that is not a number.')
    );
    const half = { ...sec('h', 2, 3), endTick: Infinity };
    expect(() => createAnnotationStore([half])).toThrow(/not a number/);
    expect(() =>
      createAnnotationStore([{ ...sec('n', 0, 1), startTick: undefined, endTick: undefined }])
    ).not.toThrow();
  });

  it('set, update and what beforeChange returns are refused the same way, and nothing changes', () => {
    const store = createAnnotationStore([sec('a', 0, 1)]);
    const before = store.getAnnotations();
    const listener = vi.fn();
    store.subscribe(listener);
    expect(() => store.set([sec('a', 0, 1), sec('b', 0.5, 2)])).toThrow(/overlap/);
    expect(() => store.update((c) => [...c, sec('b', 3, 2)])).toThrow(/ends before/);
    expect(store.getAnnotations()).toBe(before);
    expect(listener).not.toHaveBeenCalled();

    const adjusting = createAnnotationStore([sec('a', 0, 1)], {
      beforeChange: (next) => [...next, sec('x', 0.5, 0.7)],
    });
    expect(() => adjusting.set([sec('a', 0, 1)].map((a) => ({ ...a })))).toThrow(/overlap/);
  });
});

describe('a tick-based list is judged on its ticks (#960)', () => {
  it('ticks that do not overlap are taken whatever their seconds hold', () => {
    // The seconds are a stale cache: both 0–0, or overlapping.
    expect(() => createAnnotationStore([tick('a', 0, 960), tick('b', 960, 1920)])).not.toThrow();
    expect(() =>
      createAnnotationStore([tick('a', 0, 960, 0, 5), tick('b', 960, 1920, 3, 8)])
    ).not.toThrow();
  });

  it('ticks that overlap or end before they start are refused, whatever the seconds hold', () => {
    expect(() =>
      createAnnotationStore([tick('a', 0, 961, 0, 1), tick('b', 960, 1920, 1, 2)])
    ).toThrow(/annotations "a" \(ticks 0–961\) and "b" \(ticks 960–1920\) overlap/);
    expect(() => createAnnotationStore([tick('a', 960, 480, 0, 1)])).toThrow(
      /annotation "a" ends before it starts \(ticks 960–480\)/
    );
  });

  it('is ordered by start tick', () => {
    const store = createAnnotationStore([tick('b', 960, 1920, 0, 0), tick('a', 0, 960, 9, 9)]);
    expect(ids(store.getAnnotations())).toEqual(['a', 'b']);
  });
});

describe('the store keeps its list in time order (#960)', () => {
  it('sorts the initial list, set and update by start, then by end, stably', () => {
    const store = createAnnotationStore([sec('c', 4, 5), sec('a', 0, 1), sec('z', 0, 0)]);
    // a and z start together: z, of no length, comes first.
    expect(ids(store.getAnnotations())).toEqual(['z', 'a', 'c']);
    store.set([sec('q', 9, 9), sec('p', 2, 3)]);
    expect(ids(store.getAnnotations())).toEqual(['p', 'q']);
    store.update((c) => [...c, sec('o', 0, 1)]);
    expect(ids(store.getAnnotations())).toEqual(['o', 'p', 'q']);
  });

  it('equal in start and end, annotations keep the order they were given in', () => {
    const store = createAnnotationStore([sec('b', 1, 1), sec('a', 1, 1)]);
    expect(ids(store.getAnnotations())).toEqual(['b', 'a']);
    const ticks = createAnnotationStore([tick('y', 960, 1920, 9, 9), tick('x', 960, 960, 9, 9)]);
    expect(ids(ticks.getAnnotations())).toEqual(['x', 'y']);
  });

  it('a zero-length annotation at the start of another does not stand in for its neighbours', () => {
    // Given in the order where the boundary math, which takes neighbours by
    // place, would see z as the neighbour of b's end.
    const store = createAnnotationStore([sec('b', 2, 4), sec('z', 2, 2), sec('n', 6, 7)]);
    const drag = (id: string, isDraggingStart: boolean, newTime: number) =>
      store.update((c) =>
        updateAnnotationBoundaries({
          annotationIndex: c.findIndex((a) => a.id === id),
          newTime,
          isDraggingStart,
          annotations: c,
          duration: 100,
          linkEndpoints: false,
        })
      );
    drag('b', false, 5);
    expect(store.getAnnotations().map((a) => [a.id, a.start, a.end])).toEqual([
      ['z', 2, 2],
      ['b', 2, 5],
      ['n', 6, 7],
    ]);
    drag('z', true, 1);
    expect(store.getAnnotations().map((a) => [a.id, a.start, a.end])[0]).toEqual(['z', 1, 2]);
  });

  it('keeps the array it was given when it is already in order', () => {
    const list = [sec('a', 0, 1), sec('b', 1, 2)];
    const store = createAnnotationStore();
    store.set(list);
    expect(store.getAnnotations()).toBe(list);
  });

  it('beforeChange gets the proposed list in time order, and its result is put in order', () => {
    const seen: string[][] = [];
    const store = createAnnotationStore([], {
      beforeChange: (next) => {
        seen.push(ids(next));
        return [...next].reverse();
      },
    });
    store.set([sec('b', 2, 3), sec('a', 0, 1)]);
    expect(seen).toEqual([['a', 'b']]);
    expect(ids(store.getAnnotations())).toEqual(['a', 'b']);
  });

  it('a rename keeps the place', () => {
    const store = createAnnotationStore([sec('a', 0, 1), sec('b', 1, 2)]);
    store.rename('a', 'z');
    expect(ids(store.getAnnotations())).toEqual(['z', 'b']);
  });
});

describe('updateAnnotationsIfValid refuses an edit that breaks a rule, without throwing (#960)', () => {
  it('returns the rule broken and changes nothing; a valid edit is applied and returns null', () => {
    const store = createAnnotationStore([sec('a', 0, 1), sec('b', 2, 3)]);
    const before = store.getAnnotations();
    const listener = vi.fn();
    store.subscribe(listener);
    // Out of order as returned: the overlap is found after ordering.
    const problem = updateAnnotationsIfValid(store, () => [sec('b', 0.5, 3), sec('a', 0, 1)]);
    expect(problem).toMatchObject({ rule: 'overlap', other: { id: 'a' }, annotation: { id: 'b' } });
    expect(store.getAnnotations()).toBe(before);
    expect(listener).not.toHaveBeenCalled();
    expect(updateAnnotationsIfValid(store, (c) => [c[0], sec('b', 1, 3)])).toBeNull();
    expect(store.getAnnotations().map((a) => [a.start, a.end])).toEqual([
      [0, 1],
      [1, 3],
    ]);
  });

  it('the same array is no change; a list of the wrong shape still throws', () => {
    const store = createAnnotationStore([sec('a', 0, 1)]);
    const listener = vi.fn();
    store.subscribe(listener);
    expect(updateAnnotationsIfValid(store, (c) => c)).toBeNull();
    expect(listener).not.toHaveBeenCalled();
    expect(() => updateAnnotationsIfValid(store, () => [sec('a', NaN, 1)])).toThrow(TypeError);
  });

  it('checks the shape before the rules: a duplicate that also overlaps throws, naming the id', () => {
    const store = createAnnotationStore([sec('a', 0, 1)]);
    expect(() => updateAnnotationsIfValid(store, (c) => [...c, sec('a', 0, 1)])).toThrow(
      /two annotations have the id "a"/
    );
    expect(() =>
      updateAnnotationsIfValid(store, () => null as unknown as AnnotationData[])
    ).toThrow(/expected an array/);
  });

  it("judges the list for an app's own store that does not check it", () => {
    let list: readonly AnnotationData[] = [sec('a', 0, 1)];
    const own = {
      update: (fn: (c: readonly AnnotationData[]) => readonly AnnotationData[]) => {
        list = fn(list);
      },
    };
    expect(updateAnnotationsIfValid(own, (c) => [...c, sec('b', 2, 1)])?.rule).toBe(
      'endsBeforeStart'
    );
    expect(list).toEqual([sec('a', 0, 1)]);
  });
});

describe('the helpers', () => {
  it('isTickBasedAnnotation and compareAnnotationOrder', () => {
    expect(isTickBasedAnnotation(tick('a', 0, 1))).toBe(true);
    expect(isTickBasedAnnotation({ startTick: 0 })).toBe(false);
    expect(isTickBasedAnnotation({ startTick: 0, endTick: null as unknown as number })).toBe(false);
    // Ticks for a tick-based annotation, whatever its seconds hold.
    expect(
      compareAnnotationOrder(tick('a', 480, 960, 7, 8), tick('b', 960, 1440, 1, 2))
    ).toBeLessThan(0);
    expect(compareAnnotationOrder(sec('a', 7, 8), sec('b', 1, 2))).toBeGreaterThan(0);
    // Starts that touch on the clip-time grid are a tie, broken by the end.
    expect(compareAnnotationOrder(sec('z', 0.1 + 0.2, 0.1 + 0.2), sec('a', 0.3, 1))).toBeLessThan(
      0
    );
    expect(compareAnnotationOrder(sec('a', 1, 1), sec('b', 1, 1))).toBe(0);
  });

  it('a zero-length annotation that starts with another on the grid comes first, in decimal seconds too', () => {
    const z = sec('z', 0.1 + 0.2, 0.1 + 0.2);
    const store = createAnnotationStore([sec('a', 0.3, 1), z, sec('n', 2, 3)]);
    expect(ids(store.getAnnotations())).toEqual(['z', 'a', 'n']);
  });

  it('annotationEntryProblem: inverted, then the kind, then an overlap with any held one', () => {
    const held = [sec('a', 0, 10), sec('b', 20, 30)];
    expect(annotationEntryProblem(held, sec('x', 5, 4))?.rule).toBe('endsBeforeStart');
    expect(annotationEntryProblem(held, tick('x', 0, 1, 40, 41))).toMatchObject({
      rule: 'mixed',
      other: { id: 'a' },
    });
    expect(annotationEntryProblem(held, sec('x', 25, 26))).toMatchObject({
      rule: 'overlap',
      other: { id: 'b' },
    });
    expect(annotationEntryProblem(held, sec('x', 10, 20))).toBeNull();
    expect(annotationEntryProblem([], tick('x', 0, 1))).toBeNull();
  });

  it('the one-pass list check agrees with every pair, over random lists', () => {
    // A small seeded generator (mulberry32), so a failure names the same lists on every run.
    let seed = 960;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const pick = () => Math.floor(random() * 12) / 2; // halves, with ties and zero lengths
    for (let run = 0; run < 3000; run++) {
      const list = Array.from({ length: 1 + Math.floor(random() * 6) }, (_, i) => {
        const start = pick();
        return sec(`n${i}`, start, start + (random() < 0.3 ? 0 : pick()));
      }).sort((a, b) => a.start - b.start);
      let pairs = false;
      for (let i = 0; i < list.length; i++) {
        for (let j = i + 1; j < list.length; j++) {
          const [a, b] = [list[i], list[j]];
          if (a.start < b.end && b.start < a.end) pairs = true;
        }
      }
      const problem = annotationListProblem(list);
      expect(problem?.rule === 'overlap', JSON.stringify(list)).toBe(pairs);
    }
  });

  it('annotationProblemMessage names a tick list in ticks', () => {
    expect(annotationProblemMessage({ rule: 'endsBeforeStart', annotation: tick('a', 2, 1) })).toBe(
      'annotation "a" ends before it starts (ticks 2–1).'
    );
  });
});
