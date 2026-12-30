// The rule of an annotation edge drag, which both editors follow (#1099). The
// editors' own tests run it through a pointer; here is what each part gives.
import { describe, expect, it, vi } from 'vitest';
import {
  annotationsBeforeEdgeDrag,
  annotationsDuringEdgeDrag,
  moveAnnotationEdgeDrag,
  renamedAnnotationEdgeDrag,
  startAnnotationEdgeDrag,
  storedAnnotationEdgeDrag,
  type AnnotationEdgeDrag,
  type AnnotationEdgeDragMove,
} from '../annotations/edgeDrag';
import { tempoOf } from '../tempoMap';
import type { AnnotationData } from '../types';

type List = readonly AnnotationData[];
const A = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
/** 48 steps to a beat: 96 per second. */
const STEP = 1 / 48;
const TEMPO = tempoOf({ tempos: [{ beat: 0, bpm: 120 }] });
/** In beats, from numbers of steps. */
const B = (id: string, from: number, to: number): AnnotationData => ({
  ...A(id, from / 96, to / 96),
  startBeat: from * STEP,
  endBeat: to * STEP,
});
const LIST = [A('a', 0, 1), A('b', 1, 2), A('c', 3, 4)];
const times = (list: List | null | undefined) => list?.map((a) => [a.start, a.end]);
const steps = (list: List | null | undefined) =>
  list?.map((a) => [a.startBeat! / STEP, a.endBeat! / STEP]);
const put = (list: List, id: string, fields: Partial<AnnotationData>): List =>
  list.map((a) => (a.id === id ? { ...a, ...fields } : a));

const begin = (list: List, id = 'a', edge: 'start' | 'end' = 'end') =>
  startAnnotationEdgeDrag(list, id, edge) as AnnotationEdgeDrag;
const move = (
  drag: AnnotationEdgeDrag,
  held: List,
  seconds: number,
  rest: Partial<AnnotationEdgeDragMove> = {}
) =>
  moveAnnotationEdgeDrag(drag, held, {
    by: { seconds },
    tempo: null,
    linkEndpoints: true,
    ...rest,
  });

/** Moves and stores each list, as a host without a preview does. */
function stored(drag: AnnotationEdgeDrag, held: List, ...seconds: number[]) {
  return seconds.reduce(
    (at, by) => {
      const moved = move(at.drag, at.held, by);
      if (!moved) throw new Error('the drag is over');
      return { held: moved.list, drag: storedAnnotationEdgeDrag(moved.drag, moved.list) };
    },
    { drag, held }
  );
}

describe('a drag in seconds', () => {
  it('counts from the press, so moves do not add up', () => {
    const at = stored(begin(LIST), LIST, 0.25, 0.5);
    expect(times(at.held)).toEqual([
      [0, 1.5],
      [1.5, 2],
      [3, 4],
    ]);
  });

  it('shown but not stored, it gives the same list', () => {
    const first = move(begin(LIST), LIST, 0.25);
    const second = move(first!.drag, LIST, 0.5);
    expect(second!.list).toEqual(stored(begin(LIST), LIST, 0.25, 0.5).held);
    expect(annotationsDuringEdgeDrag(second!.drag, LIST)).toEqual(second!.list);
  });

  it('a separated neighbour stops the edge, then goes along with link endpoints', () => {
    const drag = begin(LIST, 'b');
    expect(times(stored(drag, LIST, 1.3).held)?.slice(1)).toEqual([
      [1, 3],
      [3, 4],
    ]);
    expect(times(stored(drag, LIST, 1.3, 1.5).held)?.slice(1)).toEqual([
      [1, 3.5],
      [3.5, 4],
    ]);
    const unlinked = move(move(drag, LIST, 1.3)!.drag, LIST, 1.5, { linkEndpoints: false });
    expect(times(unlinked?.list)?.slice(1)).toEqual([
      [1, 3],
      [3, 4],
    ]);
  });

  it('a pointer back at its press puts everything back, and the drag goes on', () => {
    const at = stored(begin(LIST), LIST, 0.5, 0);
    expect(at.held).toEqual(LIST);
    expect(times(stored(at.drag, at.held, 0.25).held)?.[1]).toEqual([1.25, 2]);
  });

  it('a pointer at its press moves an edge that is off the grid nowhere', () => {
    const moved = move(begin(LIST), LIST, 0, { snap: { seconds: () => 5 } });
    expect(moved?.list).toBe(LIST);
    expect(moved?.drag.touched.size).toBe(0);
  });

  it('snaps the edge, and stops an end at `duration`', () => {
    const snap = { seconds: (at: number) => Math.round(at) + 0.5 };
    expect(times(move(begin(LIST), LIST, 0.2, { snap })?.list)?.[0]).toEqual([0, 1.5]);
    const end = move(begin(LIST, 'c'), LIST, 3, { duration: 5 });
    expect(times(end?.list)?.[2]).toEqual([3, 5]);
  });

  it('a cancel gives the list before the drag, and the list itself when nothing moved', () => {
    const at = stored(begin(LIST), LIST, 0.5);
    expect(annotationsBeforeEdgeDrag(at.drag, at.held)).toEqual(LIST);
    expect(annotationsBeforeEdgeDrag(begin(LIST), LIST)).toBe(LIST);
  });

  it('a move that changes nothing more forgets no earlier one: a cancel takes both edges back', () => {
    const at = stored(begin(LIST), LIST, 0.5, 0.5);
    expect(times(annotationsBeforeEdgeDrag(at.drag, at.held))).toEqual(times(LIST));
  });

  it('there is no drag of an annotation that is not there', () => {
    expect(startAnnotationEdgeDrag(LIST, 'z', 'end')).toBeNull();
  });
});

describe('the app changes the list during the drag', () => {
  const at = stored(begin(LIST), LIST, 0.5); // a 0-1.5, b 1.5-2

  // [the change, then the times once the drag's moves are gone]
  it.each<[string, (list: List) => List, number[][]]>([
    [
      'its dragged edge',
      (l) => put(l, 'a', { end: 0.8 }),
      [
        [0, 0.8],
        [1, 2],
        [3, 4],
      ],
    ],
    [
      'its dragged edge, where b was',
      (l) => put(l, 'a', { end: 1.2 }),
      [
        [0, 1.2],
        [1.5, 2],
        [3, 4],
      ],
    ],
    [
      'its other edge',
      (l) => put(l, 'a', { start: 0.2 }),
      [
        [0.2, 1],
        [1, 2],
        [3, 4],
      ],
    ],
    [
      'a lone beat of it',
      (l) => put(l, 'a', { startBeat: 0 }),
      [
        [0, 1],
        [1, 2],
        [3, 4],
      ],
    ],
    [
      'the list to beats',
      (l) => l.map((a) => B(a.id, a.start * 96, a.end * 96)),
      times(at.held.map((a) => B(a.id, a.start * 96, a.end * 96)))!,
    ],
  ])('%s: the drag is over; what the app wrote stays, and the moves go back', (_, change, left) => {
    const held = change(at.held);
    expect(annotationsDuringEdgeDrag(at.drag, held)).toBeNull();
    expect(move(at.drag, held, 0.6)).toBeNull();
    expect(times(annotationsBeforeEdgeDrag(at.drag, held))).toEqual(left);
  });

  it("the drag goes on, and an edge's old place is taken: all go back, for the store to refuse", () => {
    const drag = begin(LIST, 'a', 'end');
    const moved = move(drag, LIST, -0.4)!;
    const on = storedAnnotationEdgeDrag(moved.drag, moved.list);
    const held = [...moved.list, A('n', 0.7, 0.9)];
    expect(annotationsDuringEdgeDrag(on, held)).not.toBeNull();
    expect(annotationsBeforeEdgeDrag(on, held)[0].end).toBe(1);
    // Over: the app's list is not to be refused.
    const over = put(held, 'a', { start: 0.2 });
    expect(annotationsBeforeEdgeDrag(on, over)).toBe(over);
  });

  it('the list without it: the drag is over, and a cancel puts the neighbour back', () => {
    const held = at.held.filter((a) => a.id !== 'a');
    expect(annotationsDuringEdgeDrag(at.drag, held)).toBeNull();
    expect(move(at.drag, held, 0.6)).toBeNull();
    expect(annotationsBeforeEdgeDrag(at.drag, held)).toEqual([LIST[1], LIST[2]]);
    const moved = put(held, 'b', { start: 1.7 });
    expect(annotationsBeforeEdgeDrag(at.drag, moved)).toBe(moved);
  });

  it('also before the first move, and under a drag that is only shown', () => {
    const held = put(LIST, 'a', { end: 0.9 });
    expect(annotationsDuringEdgeDrag(begin(LIST), held)).toBeNull();
    const shown = move(begin(LIST), LIST, 0.5)!.drag;
    expect(annotationsDuringEdgeDrag(shown, held)).toBeNull();
  });

  it.each<[string, (list: List) => List]>([
    ['its text', (l) => put(l, 'a', { lines: ['new'] })],
    ['the same times again', (l) => put(l, 'a', { start: 0, end: 1.5 })],
    ['a linked neighbour', (l) => put(l, 'b', { start: 1.7, end: 2.2 })],
    ['another annotation', (l) => put(l, 'c', { start: 3.5, end: 9 })],
    ['a neighbour it removes', (l) => l.filter((a) => a.id !== 'b')],
    ['one it adds', (l) => [...l, A('d', 8, 9)]],
  ])('%s: the drag goes on, and a cancel keeps the change', (_, change) => {
    const held = change(at.held);
    expect(annotationsDuringEdgeDrag(at.drag, held)).toBe(held);
    const cancelled = annotationsBeforeEdgeDrag(at.drag, held);
    expect(cancelled.find((a) => a.id === 'a')).toMatchObject({ start: 0, end: 1 });
    expect(cancelled).toEqual(put(change(put(at.held, 'b', { start: 1 })), 'a', { end: 1 }));
  });

  it('one edge of a carried neighbour: the other stays with the drag', () => {
    const held = put(at.held, 'b', { end: 2.5 });
    expect(times(move(at.drag, held, 0.75)?.list)?.[1]).toEqual([1.75, 2.5]);
    expect(times(annotationsBeforeEdgeDrag(at.drag, held))?.[1]).toEqual([1, 2.5]);
  });

  it('a neighbour it moved is met where it is now, and a cancel puts it back there', () => {
    const held = put(at.held, 'b', { start: 1.6, end: 2.6 });
    const next = stored(at.drag, held, 0.8, 1);
    expect(times(next.held)?.slice(0, 2)).toEqual([
      [0, 2],
      [2, 2.6],
    ]);
    expect(times(annotationsBeforeEdgeDrag(next.drag, next.held))?.slice(0, 2)).toEqual([
      [0, 1],
      [1.6, 2.6],
    ]);
  });
});

it('the answer of a store rule to a move is no change by the app', () => {
  const moved = move(begin(LIST), LIST, 0.5)!;
  // The rule stops both edges at 1.4.
  const held = put(put(moved.list, 'a', { end: 1.4 }), 'b', { start: 1.4 });
  const drag = storedAnnotationEdgeDrag(moved.drag, held);
  expect(times(move(drag, held, 0.75)?.list)?.slice(0, 2)).toEqual([
    [0, 1.75],
    [1.75, 2],
  ]);
  expect(annotationsBeforeEdgeDrag(drag, held)).toEqual(LIST);
});

describe('annotations get new ids during the drag', () => {
  const ids = (list: List, renamed: Record<string, string>): List =>
    list.map((a) => ({ ...a, id: renamed[a.id] ?? a.id }));
  /** a's end is at 1.5 and b's start with it; then `renamed`, in the list and in the drag. */
  const after = (renamed: Record<string, string>) => {
    const at = stored(begin(LIST), LIST, 0.5);
    const map = new Map(Object.entries(renamed));
    return { drag: renamedAnnotationEdgeDrag(at.drag, map), held: ids(at.held, renamed) };
  };

  it.each<[string, Record<string, string>]>([
    ['a carried neighbour', { b: 'z' }],
    ['the dragged one', { a: 'z' }],
    ['one it has not moved', { c: 'z' }],
    ['two in one change', { b: 'y', c: 'z' }],
    ['a chain', { a: 'b', b: 'c', c: 'd' }],
    ['a swap with the dragged one', { a: 'b', b: 'a' }],
    ['a swap of two others', { b: 'c', c: 'b' }],
  ])('%s: the drag goes on, and a cancel puts every edge back', (_, renamed) => {
    const { drag, held } = after(renamed);
    const further = stored(drag, held, 0.75);
    expect(further.held).toEqual(ids([A('a', 0, 1.75), A('b', 1.75, 2), A('c', 3, 4)], renamed));
    expect(annotationsBeforeEdgeDrag(drag, held)).toEqual(ids(LIST, renamed));
    expect(annotationsBeforeEdgeDrag(further.drag, further.held)).toEqual(ids(LIST, renamed));
  });

  it('under a drag that is only shown, too', () => {
    const shown = move(begin(LIST), LIST, 0.5)!.drag;
    const drag = renamedAnnotationEdgeDrag(shown, new Map([['b', 'z']]));
    expect(times(annotationsDuringEdgeDrag(drag, ids(LIST, { b: 'z' })))).toEqual([
      [0, 1.5],
      [1.5, 2],
      [3, 4],
    ]);
  });

  it("an edge the app had moved before the rename stays the app's", () => {
    const at = stored(begin(LIST), LIST, 0.5);
    const held = ids(put(at.held, 'b', { start: 1.6 }), { b: 'z' });
    const drag = renamedAnnotationEdgeDrag(at.drag, new Map([['b', 'z']]));
    expect(times(annotationsBeforeEdgeDrag(drag, held))?.[1]).toEqual([1.6, 2]);
  });

  it('to the id of one that is gone and that the drag still holds: it is the renamed one now', () => {
    const at = stored(begin(LIST), LIST, 0.5);
    const held = ids(
      at.held.filter((a) => a.id !== 'c'),
      { b: 'c' }
    );
    const drag = renamedAnnotationEdgeDrag(at.drag, new Map([['b', 'c']]));
    expect(annotationsBeforeEdgeDrag(drag, held)).toEqual([LIST[0], { ...LIST[1], id: 'c' }]);
  });

  it('one the app adds under the old id is a new one: the drag does not move it', () => {
    const { drag, held } = after({ b: 'z' });
    const list = [...held, A('b', 5, 6)];
    expect(annotationsDuringEdgeDrag(drag, list)).toBe(list);
    expect(drag.touched.has('b') || drag.before.has('b')).toBe(false);
    const back = annotationsBeforeEdgeDrag(drag, put(list, 'b', { start: 1.5, end: 2 }));
    expect(back[3]).toEqual(A('b', 1.5, 2));
  });

  it('to the id of the dragged one, which is gone: the drag is over', () => {
    const at = stored(begin(LIST), LIST, 0.5);
    const held = ids(
      at.held.filter((a) => a.id !== 'a'),
      { b: 'a' }
    );
    const drag = renamedAnnotationEdgeDrag(at.drag, new Map([['b', 'a']]));
    expect(annotationsDuringEdgeDrag(drag, held)).toBeNull();
    expect(annotationsBeforeEdgeDrag(drag, held)).toBe(held);
  });

  it('none: the same drag', () => {
    const drag = begin(LIST);
    expect(renamedAnnotationEdgeDrag(drag, new Map())).toBe(drag);
  });
});

it('a carried neighbour the app removes: the drag goes on without it, and nothing brings it back', () => {
  const at = stored(begin(LIST), LIST, 0.5);
  const held = at.held.filter((a) => a.id !== 'b');
  expect(annotationsDuringEdgeDrag(at.drag, held)).toBe(held);
  expect(annotationsBeforeEdgeDrag(at.drag, held)).toEqual([LIST[0], LIST[2]]);
  const further = stored(at.drag, held, 1.9); // past where b was
  expect(further.held).toEqual([A('a', 0, 2.9), LIST[2]]);
  expect(annotationsBeforeEdgeDrag(further.drag, further.held)).toEqual([LIST[0], LIST[2]]);
});

describe('a drag in beats', () => {
  const list = [B('a', 0, 96), B('b', 96, 192), B('c', 288, 384)];
  const inBeats = { tempo: TEMPO };

  it('moves the edge, a carried neighbour with it, their seconds from the tempo', () => {
    const moved = move(begin(list), list, 0.25, inBeats);
    expect(moved?.list).toEqual([B('a', 0, 120), B('b', 120, 192), B('c', 288, 384)]);
  });

  it('lands on the beat grid', () => {
    const [a, b] = move(begin(list), list, 1 / 7, inBeats)!.list;
    expect(a.endBeat! * 322_560).toBe(Math.round((2 + 2 / 7) * 322_560));
    expect([b.startBeat, b.start]).toEqual([a.endBeat, a.end]);
  });

  it('where the tempo varies, the pointer counts in seconds and the edge lands on their beat', () => {
    // 96 steps in the first second, 192 in every second after it.
    const varying = tempoOf({
      tempos: [
        { beat: 0, bpm: 120 },
        { beat: 2, bpm: 240 },
      ],
    });
    const at = (id: string, from: number, to: number) => ({
      ...B(id, from, to),
      start: varying.beatToSeconds(from * STEP),
      end: varying.beatToSeconds(to * STEP),
    });
    const held = [at('a', 0, 96), at('b', 96, 288), at('c', 480, 576)];
    const drag = begin(held);
    const on = move(drag, held, 0.25, { tempo: varying })!;
    expect(on.list).toEqual([at('a', 0, 144), at('b', 144, 288), at('c', 480, 576)]);
    const back = move(on.drag, held, -0.25, { tempo: varying })!;
    expect(back.list).toEqual([at('a', 0, 72), at('b', 72, 288), at('c', 480, 576)]);
  });

  it('goes by the beats of the pointer where they are given', () => {
    const moved = move(begin(list), list, 5, { ...inBeats, by: { seconds: 5, beats: 10 * STEP } });
    expect(moved?.list[0]).toMatchObject({ startBeat: 0, endBeat: 106 / 48 });
  });

  it('snaps the beat', () => {
    const moved = move(begin(list), list, 0.3, { ...inBeats, snap: { beat: () => 132 * STEP } });
    expect(steps(moved?.list)?.[0]).toEqual([0, 132]);
  });

  it('snaps by the seconds, through the tempo, where no beat is given', () => {
    // 1.3 s is step 124.8; the line at 1.25 s is step 120.
    const seconds = vi.fn(() => 1.25);
    const moved = move(begin(list), list, 0.3, { ...inBeats, snap: { seconds } });
    expect(seconds).toHaveBeenCalledWith(1.3);
    expect(moved?.list[0]).toMatchObject({ endBeat: 120 * STEP, end: 1.25 });
    const both = move(begin(list), list, 0.3, {
      ...inBeats,
      snap: { seconds, beat: () => 132 * STEP },
    });
    expect(steps(both?.list)?.[0]).toEqual([0, 132]);
  });

  it('snaps the beat a pointer in beats is at', () => {
    const beat = vi.fn(() => 132 * STEP);
    const by = { seconds: 5, beats: 0.5 };
    const moved = move(begin(list), list, 5, { ...inBeats, by, snap: { seconds: () => 9, beat } });
    expect(beat).toHaveBeenCalledWith(2.5);
    expect(moved?.list[0].endBeat).toBe(132 * STEP);
  });

  it('snaps by the seconds a pointer in beats is at', () => {
    const seconds = vi.fn((at: number) => at);
    move(begin(list), list, 5, { ...inBeats, by: { seconds: 5, beats: 0.5 }, snap: { seconds } });
    expect(seconds).toHaveBeenCalledWith(1.25);
  });

  it('is null without a tempo', () => {
    expect(move(begin(list), list, 0.25)).toBeNull();
  });

  it('goes back to the seconds of the press, not through the tempo', () => {
    const stale = put(list, 'b', { start: 1.0004 });
    const moved = move(begin(stale), stale, 0.25, inBeats)!;
    const drag = storedAnnotationEdgeDrag(moved.drag, moved.list);
    expect(annotationsBeforeEdgeDrag(drag, moved.list)).toEqual(stale);
    expect(move(drag, moved.list, 1e-7, inBeats)?.list).toEqual(stale);
  });

  it('other seconds for the same beats are the tempo, not the app: the drag goes on', () => {
    const held = put(list, 'a', { start: 0, end: 7 });
    expect(annotationsDuringEdgeDrag(begin(list), held)).toBe(held);
  });

  it('puts no seconds back on an edge whose beat is back already: they are the tempo now', () => {
    const there = move(begin(list), list, 0.25, inBeats)!;
    const back = move(storedAnnotationEdgeDrag(there.drag, there.list), there.list, 0, inBeats)!;
    const drag = storedAnnotationEdgeDrag(back.drag, back.list);
    // The tempo doubled: the sweep wrote other seconds for the same beats.
    const slower = back.list.map((a) => ({ ...a, start: a.start * 2, end: a.end * 2 }));
    expect(annotationsBeforeEdgeDrag(drag, slower)).toBe(slower);
    expect(annotationsDuringEdgeDrag(drag, slower)).toBe(slower);
  });

  it.each<[string, (l: List) => List]>([
    ['a beat', (l) => put(l, 'a', { endBeat: 90 * STEP })],
    ['the list to seconds', () => LIST],
  ])('%s of the dragged annotation changed by the app ends it', (_, change) => {
    expect(annotationsDuringEdgeDrag(begin(list), change(list))).toBeNull();
  });
});
