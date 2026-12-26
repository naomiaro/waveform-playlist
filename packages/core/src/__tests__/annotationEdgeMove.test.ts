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
import type { AnnotationTempo } from '../annotations/edgeTypes';
import { createAnnotationStore } from '../annotations/store';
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

describe('moveAnnotationEdge in a tick-based list (#1099)', () => {
  const tempoOf = (ppqn: number, bpm: number): AnnotationTempo => ({
    ppqn,
    ticksToSeconds: (ticks) => (ticks * 60) / (bpm * ppqn),
    secondsToTicks: (seconds) => (seconds * bpm * ppqn) / 60,
  });
  const T = (id: string, startTick: number, endTick: number, tempo: AnnotationTempo) => ({
    ...A(id, tempo.ticksToSeconds(startTick), tempo.ticksToSeconds(endTick)),
    startTick,
    endTick,
  });
  const ticks = (list: readonly AnnotationData[] | null) =>
    list?.map((a) => [a.startTick, a.endTick]);

  it('moves the edge by the time, to a whole tick, and gives it the seconds of that tick', () => {
    const tempo = tempoOf(192, 120);
    const list = [T('a', 0, 384, tempo)];
    const next = moveAnnotationEnd(list, 0, 0.01, { tempo }); // 3.84 ticks
    expect(next).toEqual([T('a', 0, 388, tempo)]);
    expect(ticks(moveAnnotationStart(next, 0, 0.1, { tempo }))).toEqual([[38, 388]]);
  });

  it.each([
    [24, 120, 'half a tick or less: 0.48'],
    [192, 15, 'half a tick or less: 0.48'],
    [24, 130, 'more than half a tick: 0.52'],
    [24, 1, 'next to nothing: 0.004'],
  ])('moves by one tick at the least, at %s ticks per beat and %s bpm (%s)', (ppqn, bpm) => {
    const tempo = tempoOf(ppqn, bpm);
    const list = [T('a', 40, 400, tempo)];
    expect(ticks(moveAnnotationEnd(list, 0, 0.01, { tempo }))).toEqual([[40, 401]]);
    expect(ticks(moveAnnotationEnd(list, 0, -0.01, { tempo }))).toEqual([[40, 399]]);
    expect(ticks(moveAnnotationStart(list, 0, 0.01, { tempo }))).toEqual([[41, 400]]);
    expect(ticks(moveAnnotationStart(list, 0, -0.01, { tempo }))).toEqual([[39, 400]]);
  });

  it('the one tick goes through no neighbour, no minimum length and no move of 0 s', () => {
    const tempo = tempoOf(24, 120);
    const list = [T('a', 0, 24, tempo), T('b', 24, 25, tempo)];
    expect(moveAnnotationEnd(list, 0, 0.01, { tempo })).toBe(list);
    expect(moveAnnotationStart(list, 1, 0.01, { tempo })).toBe(list);
    expect(moveAnnotationStart(list, 0, -0.01, { tempo })).toBe(list);
    expect(moveAnnotationEnd(list, 0, 0, { tempo })).toBe(list);
  });

  it('carries a linked neighbour on the same tick', () => {
    const tempo = tempoOf(24, 120);
    const list = [T('a', 0, 24, tempo), T('b', 24, 48, tempo)];
    const next = moveAnnotationEnd(list, 0, 0.01, { tempo, linkEndpoints: true });
    expect(next).toEqual([T('a', 0, 25, tempo), T('b', 25, 48, tempo)]);
  });

  it('counts the time at the tempo of the edge', () => {
    // 120 bpm to tick 960 (1 s), then 60 bpm.
    const tempo: AnnotationTempo = {
      ppqn: 480,
      ticksToSeconds: (t) => Math.min(t, 960) / 960 + Math.max(0, t - 960) / 480,
      secondsToTicks: (s) => (s <= 1 ? s * 960 : 960 + (s - 1) * 480),
    };
    const list = [T('a', 480, 1440, tempo)];
    expect(ticks(moveAnnotationStart(list, 0, 0.1, { tempo }))).toEqual([[576, 1440]]);
    expect(ticks(moveAnnotationEnd(list, 0, 0.1, { tempo }))).toEqual([[480, 1488]]);
  });

  it('counts the limits in ticks: a 128th note at least, a gap of one tick is no link, no last tick', () => {
    const tempo = tempoOf(960, 120); // 1920 ticks per second
    const list = [T('a', 0, 960, tempo), T('b', 961, 1920, tempo)];
    expect(ticks(moveAnnotationStart(list, 0, 5, { tempo }))?.[0]).toEqual([930, 960]);
    const pulled = moveAnnotationEnd(list, 0, -0.1, { tempo, linkEndpoints: true });
    expect(ticks(pulled)).toEqual([
      [0, 768],
      [961, 1920],
    ]);
    const slow = { ...tempo, ppqn: 2 ** 20, ticksToSeconds: (t: number) => t / 2 ** 21 };
    const far = { ...slow, secondsToTicks: (s: number) => s * 2 ** 21 };
    const long = [T('a', 0, 2 ** 22, far)]; // more ticks than the seconds limit
    expect(ticks(moveAnnotationEnd(long, 0, 1, { tempo: far }))).toEqual([[0, 3 * 2 ** 21]]);
  });

  it('links edges less than half a tick apart: a tick the app gave need not be whole', () => {
    const tempo = tempoOf(24, 120);
    const next = (startTick: number) =>
      ticks(
        moveAnnotationEnd([T('a', 0, 24, tempo), T('b', startTick, 48, tempo)], 0, -0.1, {
          tempo,
          linkEndpoints: true,
        })
      );
    expect(next(24.4)).toEqual([
      [0, 19],
      [19, 48],
    ]);
    expect(next(24.6)).toEqual([
      [0, 19],
      [24.6, 48],
    ]);
  });

  it('stops at the last whole tick within `duration`', () => {
    const tempo = tempoOf(24, 120); // 48 ticks per second
    const list = [T('a', 0, 24, tempo)];
    expect(ticks(moveAnnotationEnd(list, 0, 5, { tempo, duration: 1.99 }))).toEqual([[0, 95]]);
  });

  it('is null without a tempo: nothing says how many ticks the time is', () => {
    const list = [T('a', 0, 24, tempoOf(24, 120))];
    expect(moveAnnotationEnd(list, 0, 0.01, { tempo: null })).toBeNull();
  });

  it('a list in seconds needs no tempo and does not use one', () => {
    const list = [A('a', 0, 1)];
    const next = moveAnnotationEnd(list, 0, 0.001, { tempo: tempoOf(1, 1) });
    expect(next).toEqual([A('a', 0, 1.001)]);
  });

  it('an id that is not in the list changes nothing', () => {
    const list = [A('a', 0, 1)];
    const move = { id: 'z', edge: 'end', by: 1, linkEndpoints: false, tempo: null } as const;
    expect(moveAnnotationEdge(list, move)).toBe(list);
  });
});
