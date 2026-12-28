// `moveAnnotationEdge`, what the boundary keys ([, ], {, }) do in both editors.
// The expected results in the fixture were recorded from the React editor's
// keys (#867) (180 cases: three lists, the first three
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
import { moveAnnotationEdge, type AnnotationEdgeMove } from '../annotations/edgeMove';
import { createAnnotationStore } from '../annotations/store';
import { beatOfUnits } from '../beatTime';
import { tempoOf } from '../tempoMap';
import { CLIP_TIME_LIMIT_SECONDS, CLIP_TIME_LIMIT_UNITS, clipTimeSeconds } from '../clipTime';
import type { AnnotationData } from '../types';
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

type Limits = Partial<AnnotationEdgeMove>;
const moveEdge =
  (edge: 'start' | 'end') =>
  (list: readonly AnnotationData[], i: number, by: number, limits: Limits) => {
    const move = { id: list[i].id, edge, by, linkEndpoints: false, tempo: null, ...limits };
    return moveAnnotationEdge(list, move) as readonly AnnotationData[];
  };
const moveAnnotationStart = moveEdge('start');
const moveAnnotationEnd = moveEdge('end');

interface Case {
  name: string;
  i: number;
  edge: 'start' | 'end';
  d: number;
  link: boolean;
  got: Array<[number, number]>;
}

describe('moveAnnotationEdge', () => {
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

describe('moveAnnotationEdge in a beat-based list (#1099)', () => {
  /** 2 beats per second. */
  const tempo = tempoOf({ tempos: [{ beat: 0, bpm: 120 }] });
  const B = (id: string, startBeat: number, endBeat: number, at = tempo) => ({
    ...A(id, at.beatToSeconds(startBeat), at.beatToSeconds(endBeat)),
    startBeat,
    endBeat,
  });
  const beats = (list: readonly AnnotationData[] | null) =>
    list?.map((a) => [a.startBeat, a.endBeat]);

  it('moves the edge by the time, on the beat grid, and gives it the seconds of its beat', () => {
    const next = moveAnnotationEnd([B('a', 0, 2)], 0, 0.125, { tempo });
    expect(next).toEqual([B('a', 0, 2.25)]);
    expect(beats(moveAnnotationStart(next, 0, 0.25, { tempo }))).toEqual([[0.5, 2.25]]);
    const [off] = moveAnnotationEnd([B('a', 0, 2)], 0, 1 / 7, { tempo });
    expect(off.endBeat).toBe(beatOfUnits(Math.round((2 + 2 / 7) * 322_560)));
  });

  it('goes through no neighbour, no minimum length and no move of 0 s', () => {
    const list = [B('a', 0, 1), B('b', 1, 1 + 1 / 32)];
    expect(moveAnnotationEnd(list, 0, 0.01, { tempo })).toBe(list);
    expect(moveAnnotationStart(list, 1, 0.01, { tempo })).toBe(list);
    expect(moveAnnotationStart(list, 0, -0.01, { tempo })).toBe(list);
    expect(moveAnnotationEnd(list, 0, 0, { tempo })).toBe(list);
  });

  it('carries a linked neighbour on the same beat', () => {
    const list = [B('a', 0, 1), B('b', 1, 2)];
    const next = moveAnnotationEnd(list, 0, 0.125, { tempo, linkEndpoints: true });
    expect(next).toEqual([B('a', 0, 1.25), B('b', 1.25, 2)]);
  });

  it('counts the time at the tempo of the edge', () => {
    const slower = tempoOf({
      tempos: [
        { beat: 0, bpm: 120 },
        { beat: 2, bpm: 60 },
      ],
    });
    const list = [B('a', 1, 3, slower)];
    expect(beats(moveAnnotationStart(list, 0, 0.125, { tempo: slower }))).toEqual([[1.25, 3]]);
    expect(beats(moveAnnotationEnd(list, 0, 0.125, { tempo: slower }))).toEqual([[1, 3.125]]);
  });

  it('is a 128th note long at least, and has no last beat but the limit of seconds', () => {
    const list = [B('a', 0, 1)];
    expect(beats(moveAnnotationStart(list, 0, 5, { tempo }))).toEqual([[1 - 1 / 32, 1]]);
    // More beats than an annotation's seconds may be.
    const fast = tempoOf({ tempos: [{ beat: 0, bpm: 240 }] });
    const long = [B('a', 0, 2 ** 23, fast)];
    expect(beats(moveAnnotationEnd(long, 0, 1, { tempo: fast }))).toEqual([[0, 2 ** 23 + 4]]);
  });

  it('stops at the last unit at or before the duration it is given', () => {
    const list = [B('a', 0, 1)];
    // Beat 2 and a tenth of a unit.
    const duration = 1 + 0.05 / 322_560;
    expect(beats(moveAnnotationEnd(list, 0, 10, { tempo, duration }))).toEqual([[0, 2]]);
  });

  it('links edges on one unit of the grid: a beat the app gave need not be on it', () => {
    const next = (startBeat: number) =>
      beats(
        moveAnnotationEnd([B('a', 0, 1), B('b', startBeat, 2)], 0, -0.125, {
          tempo,
          linkEndpoints: true,
        })
      );
    expect(next(1 + 0.4 / 322_560)).toEqual([
      [0, 0.75],
      [0.75, 2],
    ]);
    const apart = 1 + 1 / 322_560;
    expect(next(apart)).toEqual([
      [0, 0.75],
      [apart, 2],
    ]);
  });

  it('stops at the last unit of the grid within `duration`', () => {
    const at = (duration: number) =>
      moveAnnotationEnd([B('a', 0, 1)], 0, 5, { tempo, duration })[0].endBeat;
    expect(at(1.75)).toBe(3.5);
    expect(at(11 / 7)).toBe(beatOfUnits(Math.floor((22 / 7) * 322_560)));
  });

  it('is null without a tempo: nothing says how many beats the time is', () => {
    const list = [B('a', 0, 1)];
    expect(moveAnnotationEnd(list, 0, 0.01, { tempo: null })).toBeNull();
  });

  it('a list in seconds needs no tempo and does not use one', () => {
    const list = [A('a', 0, 1)];
    const next = moveAnnotationEnd(list, 0, 0.001, { tempo });
    expect(next).toEqual([A('a', 0, 1.001)]);
  });

  it('an id that is not in the list changes nothing', () => {
    const list = [A('a', 0, 1)];
    const move = { id: 'z', edge: 'end', by: 1, linkEndpoints: false, tempo: null } as const;
    expect(moveAnnotationEdge(list, move)).toBe(list);
  });
});
