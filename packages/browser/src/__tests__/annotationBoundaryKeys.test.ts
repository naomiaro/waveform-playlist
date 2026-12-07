// The boundary keys ([, ], {, }) as pure functions (#867). The expected
// results in the fixture were recorded from `useAnnotationKeyboardControls`
// as it was on `dev` before the move (180 cases: three lists, the first three
// annotations, both edges, five deltas, linked and not), so the functions are
// checked to give the same numbers, not reasoned to.
//
// Since #748 the keys follow core's `updateAnnotationBoundaries`, the rules of
// an edge drag. 15 linked cases changed then, one number each: in 14 the
// moved edge (the old keys pushed it over a neighbour, past its minimum
// duration or past a separated neighbour, and the two overlapped; they now
// stop there, as a drag does), in 1 the carried edge by rounding (the old
// keys moved it by the step, 0.09999999999999998, and now it is set, 0.1).
// 24 unlinked cases changed too, two numbers each: the old keys pushed the
// neighbour's edge (9 times past its other edge, 3 times onto it); a
// neighbour is now a hard stop, and the edge stops at it.
import { describe, it, expect } from 'vitest';
import {
  CLIP_TIME_LIMIT_SECONDS,
  CLIP_TIME_LIMIT_UNITS,
  clipTimeSeconds,
  createAnnotationStore,
  type AnnotationData,
} from '@waveform-playlist/core';
import { moveAnnotationEnd, moveAnnotationStart } from '../utils/annotationBoundaryKeys';
import baseline from './fixtures/annotationBoundaryKeys.baseline.json';

const A = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const FIXTURES: Record<string, AnnotationData[]> = {
  linked: [A('a', 0, 1), A('b', 1, 2), A('c', 2, 3), A('d', 3, 4)],
  gaps: [A('a', 0, 1), A('b', 1.5, 2), A('c', 2.02, 3)],
  tight: [A('a', 0, 0.15), A('b', 0.15, 0.3), A('c', 9.9, 10)],
};

interface Case {
  name: string;
  i: number;
  edge: 'start' | 'end';
  d: number;
  link: boolean;
  got: Array<[number, number]>;
}

describe('moveAnnotationStart / moveAnnotationEnd', () => {
  it.each(baseline as Case[])(
    '$name #$i $edge by $d (linked: $link) gives the recorded result',
    ({ name, i, edge, d, link, got }) => {
      const list = FIXTURES[name];
      const result =
        edge === 'start'
          ? moveAnnotationStart(list, i, d, { linkEndpoints: link })
          : moveAnnotationEnd(list, i, d, { linkEndpoints: link, duration: 10 });
      expect(result.map((a) => [a.start, a.end])).toEqual(got);
    }
  );

  it('never leaves two annotations overlapping or one inverted (#748)', () => {
    for (const { name, i, edge, d, link } of baseline as Case[]) {
      const list = FIXTURES[name];
      const result =
        edge === 'start'
          ? moveAnnotationStart(list, i, d, { linkEndpoints: link })
          : moveAnnotationEnd(list, i, d, { linkEndpoints: link, duration: 10 });
      result.forEach((a, k) => {
        expect(a.end).toBeGreaterThanOrEqual(a.start);
        if (k > 0) expect(a.start).toBeGreaterThanOrEqual(result[k - 1].end);
      });
    }
  });

  it('without linked endpoints, a neighbour is a hard stop (#748)', () => {
    const list = FIXTURES.linked; // all touching
    expect(moveAnnotationEnd(list, 0, 0.6, { linkEndpoints: false, duration: 10 })).toBe(list);
    expect(moveAnnotationStart(list, 1, -0.01, { linkEndpoints: false })).toBe(list);
    const gaps = FIXTURES.gaps; // a 0–1, b 1.5–2
    expect(moveAnnotationEnd(gaps, 0, 5, { linkEndpoints: false, duration: 10 })[0].end).toBe(1.5);
  });

  it('with linked endpoints, an edge stops at a separated neighbour, as a drag does (#748)', () => {
    const list = FIXTURES.gaps; // a 0–1, b 1.5–2: not touching
    expect(moveAnnotationEnd(list, 0, 0.6, { linkEndpoints: true, duration: 10 })[0].end).toBe(1.5);
    expect(moveAnnotationStart(list, 1, -5, { linkEndpoints: true })[1].start).toBe(1);
  });

  it("with linked endpoints, a touching edge stops at the neighbour's minimum duration (#748)", () => {
    const list = FIXTURES.linked;
    const [a, b] = moveAnnotationEnd(list, 0, 5, { linkEndpoints: true, duration: 10 });
    expect(a.end).toBeCloseTo(1.9);
    expect(b).toMatchObject({ start: a.end, end: 2 });
  });

  it('keeps every field other than start and end', () => {
    const list = [{ ...A('a', 0, 1), language: 'en' }, A('b', 1, 2)];
    const [a] = moveAnnotationEnd(list, 0, 0.01, { linkEndpoints: true, duration: 10 });
    expect(a).toMatchObject({ id: 'a', lines: ['a'], language: 'en' });
  });

  it('returns the list itself when nothing moves (a key at a clamp)', () => {
    const list = [A('a', 0, 1), A('b', 1, 2)];
    expect(moveAnnotationStart(list, 0, -0.01, { linkEndpoints: false })).toBe(list);
    expect(moveAnnotationEnd(list, 1, 0.01, { linkEndpoints: false, duration: 2 })).toBe(list);
  });

  it('does not change its input', () => {
    const list = Object.freeze([Object.freeze(A('a', 0, 1)), Object.freeze(A('b', 1, 2))]);
    expect(() => moveAnnotationStart(list, 1, 0.01, { linkEndpoints: true })).not.toThrow();
    expect(list[1].start).toBe(1);
  });
});

describe('the end key on a timeline with no end (#1141)', () => {
  it('stops an end at the last time below the clip-time limit, which the store takes', () => {
    const LATEST = clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1);
    const list: AnnotationData[] = [
      {
        id: 'a',
        start: CLIP_TIME_LIMIT_SECONDS - 10,
        end: CLIP_TIME_LIMIT_SECONDS - 0.05,
        lines: [],
      },
    ];
    // <KeyboardShortcuts> passes duration: Infinity (the timeline has no end).
    const [a] = moveAnnotationEnd(list, 0, 0.1, { linkEndpoints: false, duration: Infinity });
    expect(a.end).toBe(LATEST);
    expect(createAnnotationStore([a]).getAnnotations()[0].end).toBe(LATEST);
  });
});
