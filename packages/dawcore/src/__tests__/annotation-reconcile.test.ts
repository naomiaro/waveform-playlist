import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { reconcile } from '../annotations/reconcile';
import type { Carried, ChildView, ReconcileInput } from '../annotations/reconcile';

interface Node {
  name: string;
}

function node(name: string): Node {
  return { name };
}

function ann(id: string, start: number, end: number, text = id): AnnotationData {
  return { id, start, end, lines: [text] };
}

function child(
  element: Node,
  requestedId: string,
  // Zero length: defaults never overlap one another, or an annotation from 0 (#960).
  declared: AnnotationData = ann(requestedId, 0, 0),
  mayBeParsing = false
): ChildView<Node> {
  return { element, requestedId, declared, mayBeParsing };
}

function input(partial: Partial<ReconcileInput<Node>>): ReconcileInput<Node> {
  return {
    current: [],
    links: new Map(),
    children: [],
    carried: new Map(),
    detached: new Set(),
    mode: 'read',
    ...partial,
  };
}

const ids = (list: readonly AnnotationData[]) => list.map((a) => a.id);

describe('reconcile', () => {
  it('enters children from their declarations in start order', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const result = reconcile(
      input({
        children: [
          child(n1, 'a', ann('a', 5, 6)),
          child(n2, 'b', ann('b', 1, 2)),
          child(n3, 'c', ann('c', 3, 4)),
        ],
      })
    );
    expect(ids(result.next)).toEqual(['b', 'c', 'a']);
    expect(result.next[0]).toEqual(ann('b', 1, 2));
    expect([...result.links]).toEqual([
      [n1, 'a'],
      [n2, 'b'],
      [n3, 'c'],
    ]);
    expect(result.waiting).toEqual([]);
    expect(result.refused).toEqual([]);
    expect(result.removed.size).toBe(0);
  });

  it('node reuse with index keys: a,b,c minus a ends as b,c with no refusal', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const a = ann('a', 0, 1, 'A');
    const b = ann('b', 2, 3, 'B');
    const c = ann('c', 4, 5, 'C');
    const result = reconcile(
      input({
        current: [a, b, c],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
          [n3, 'c'],
        ]),
        children: [child(n1, 'b'), child(n2, 'c')],
        mode: 'judge',
      })
    );
    expect(ids(result.next)).toEqual(['b', 'c']);
    expect(result.next[0]).toEqual({ ...a, id: 'b' });
    expect(result.next[1]).toEqual({ ...b, id: 'c' });
    expect(result.refusedRekeys).toEqual([]);
    expect(result.refused).toEqual([]);
    // c's old annotation left with N3, but the final list still holds c (N2's):
    // holders keep c, so it is not in `removed`.
    expect(result.removed.size).toBe(0);
    expect([...result.renamed]).toEqual([
      ['a', 'b'],
      ['b', 'c'],
    ]);
    expect([...result.links]).toEqual([
      [n1, 'b'],
      [n2, 'c'],
    ]);
  });

  it('removed lists an id that left and that no annotation holds after the flush', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const result = reconcile(
      input({
        current: [ann('a', 0, 1), ann('b', 2, 3)],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n2, 'b')],
      })
    );
    expect(ids(result.next)).toEqual(['b']);
    expect([...result.removed]).toEqual(['a']);
    expect([...result.links]).toEqual([[n2, 'b']]);
  });

  it('a rename cycle a→b, b→a is valid', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const a = ann('a', 0, 1, 'A');
    const b = ann('b', 2, 3, 'B');
    const result = reconcile(
      input({
        current: [a, b],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n1, 'b'), child(n2, 'a')],
        mode: 'judge',
      })
    );
    expect(result.next).toEqual([
      { ...a, id: 'b' },
      { ...b, id: 'a' },
    ]);
    expect(result.refusedRekeys).toEqual([]);
    expect([...result.renamed]).toEqual([
      ['a', 'b'],
      ['b', 'a'],
    ]);
    expect(result.removed.size).toBe(0);
    expect(result.links.get(n1)).toBe('b');
    expect(result.links.get(n2)).toBe('a');
  });

  it('two re-keys to one id: first in DOM order wins, the other is refused and stays linked', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const a = ann('a', 0, 1);
    const b = ann('b', 2, 3);
    const result = reconcile(
      input({
        current: [a, b],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        // DOM order N2, N1: N2 (b) is first although a comes first in the list.
        children: [child(n2, 'x'), child(n1, 'x')],
      })
    );
    expect(ids(result.next)).toEqual(['a', 'x']);
    expect(result.next[1]).toEqual({ ...b, id: 'x' });
    expect(result.refusedRekeys).toEqual([{ element: n1, wanted: 'x', heldBy: n2 }]);
    expect(result.links.get(n1)).toBe('a');
    expect(result.links.get(n2)).toBe('x');
    expect([...result.renamed]).toEqual([['b', 'x']]);

    // The same with DOM order N1, N2: now N1 (a) takes x.
    const swapped = reconcile(
      input({
        current: [a, b],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n1, 'x'), child(n2, 'x')],
      })
    );
    expect(ids(swapped.next)).toEqual(['x', 'b']);
    expect(swapped.refusedRekeys).toEqual([{ element: n2, wanted: 'x', heldBy: n1 }]);
  });

  it('a refused re-key can refuse another (until stable)', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const result = reconcile(
      input({
        current: [ann('a', 0, 1), ann('b', 2, 3), ann('c', 4, 5)],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
          [n3, 'c'],
        ]),
        // N3 asks for b, which is free only while N2's re-key to x stands.
        children: [child(n1, 'x'), child(n2, 'x'), child(n3, 'b')],
        mode: 'judge',
      })
    );
    expect(ids(result.next)).toEqual(['x', 'b', 'c']);
    expect(result.refusedRekeys).toEqual([
      { element: n2, wanted: 'x', heldBy: n1 },
      { element: n3, wanted: 'b', heldBy: n2 },
    ]);
    expect([...result.renamed]).toEqual([['a', 'x']]);

    // N3 comes first in the list: one pass accepts its re-key to b before N2's
    // refusal keeps b, and would list b twice. Only repeating until stable refuses it.
    const reordered = reconcile(
      input({
        current: [ann('c', 0, 1), ann('a', 2, 3), ann('b', 4, 5)],
        links: new Map([
          [n3, 'c'],
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n1, 'x'), child(n2, 'x'), child(n3, 'b')],
        mode: 'judge',
      })
    );
    expect(ids(reordered.next)).toEqual(['c', 'x', 'b']);
    expect(reordered.refusedRekeys).toEqual([
      { element: n2, wanted: 'x', heldBy: n1 },
      { element: n3, wanted: 'b', heldBy: n2 },
    ]);
  });

  it('a re-key to the id of an annotation no link names is not applied and not refused', () => {
    // b's element moved out and the move waits: b is kept, and N1's re-key waits.
    const n1 = node('N1');
    const current = [ann('a', 0, 1), ann('b', 2, 3)];
    for (const mode of ['read', 'judge'] as const) {
      const result = reconcile(
        input({ current, links: new Map([[n1, 'a']]), children: [child(n1, 'b')], mode })
      );
      expect(result.next).toBe(current);
      expect(result.refusedRekeys).toEqual([]);
      expect(result.renamed.size).toBe(0);
      expect(result.links.get(n1)).toBe('a');
    }
  });

  it('a link whose id is not in current is ignored: the element enters', () => {
    const n1 = node('N1');
    const result = reconcile(
      input({
        current: [],
        links: new Map([[n1, 'gone']]),
        children: [child(n1, 'a', ann('a', 0, 1))],
      })
    );
    expect(ids(result.next)).toEqual(['a']);
    expect([...result.links]).toEqual([[n1, 'a']]);
    expect(result.removed.size).toBe(0);
  });

  it('an entry takes its id from requestedId, the other fields from its declaration', () => {
    const n1 = node('N1');
    const result = reconcile(input({ children: [child(n1, 'a', ann('other', 3, 4, 'text'))] }));
    expect(result.next).toEqual([{ ...ann('other', 3, 4, 'text'), id: 'a' }]);
    expect(result.links.get(n1)).toBe('a');
  });

  it('replace-then-remove in one flush enters the new element', () => {
    const [oldX, newX] = [node('oldX'), node('newX')];
    const result = reconcile(
      input({
        current: [ann('x', 0, 1, 'old')],
        links: new Map([[oldX, 'x']]),
        children: [child(newX, 'x', ann('x', 2, 3, 'new'))],
        mode: 'judge',
      })
    );
    expect(result.next).toEqual([ann('x', 2, 3, 'new')]);
    expect([...result.links]).toEqual([[newX, 'x']]);
    expect(result.refused).toEqual([]);
    expect(result.waiting).toEqual([]);
    // x left with oldX and was taken again: holders keep it, so it is not removed.
    expect(result.removed.size).toBe(0);
  });

  it('read mode leaves a held-id entry waiting; judge mode refuses it naming the holder', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const base = {
      current: [ann('a', 0, 1)],
      links: new Map([[n1, 'a']]),
      // N2 and N3 both ask for a free id b: N2 enters, N3 is held by N2.
      children: [child(n1, 'a'), child(n2, 'a'), child(n3, 'b'), child(node('N4'), 'b')],
    };
    const n4 = base.children[3].element;

    const read = reconcile(input({ ...base, mode: 'read' }));
    expect(read.waiting).toEqual([n2, n4]);
    expect(read.refused).toEqual([]);
    // b (0–0) starts with a (0–1) and has no length, so it comes first.
    expect(ids(read.next)).toEqual(['b', 'a']);
    expect(read.links.has(n2)).toBe(false);

    const judge = reconcile(input({ ...base, mode: 'judge' }));
    expect(judge.waiting).toEqual([]);
    expect(judge.refused).toEqual([
      { element: n2, id: 'a', reason: { heldBy: n1 } },
      { element: n4, id: 'b', reason: { heldBy: n3 } },
    ]);
    expect(ids(judge.next)).toEqual(['b', 'a']);
  });

  it('a detached element does not enter when its id is free', () => {
    const n1 = node('N1');
    const current: AnnotationData[] = [];
    const result = reconcile(
      input({ current, children: [child(n1, 'a')], detached: new Set([n1]), mode: 'judge' })
    );
    expect(result.next).toBe(current);
    expect(result.links.size).toBe(0);
    expect(result.waiting).toEqual([]);
    expect(result.refused).toEqual([]);
  });

  it('a carried element enters with its carried values and selection flag', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const moved = ann('m', 3, 4, 'moved');
    const stashed = ann('s', 1, 2, 'stashed');
    const carried = new Map<Node, Carried>([
      [n1, { data: moved, wasSelected: true }],
      [n2, { data: stashed, wasSelected: false }],
    ]);
    const result = reconcile(
      input({
        // N1's declaration asks for another id: it enters under the carried id.
        children: [child(n1, 'other', ann('other', 9, 10)), child(n2, 's')],
        carried,
      })
    );
    expect(result.next).toEqual([stashed, moved]);
    expect(result.links.get(n1)).toBe('m');
    expect(result.links.get(n2)).toBe('s');
    expect(result.selectedCarriedIds).toEqual(['m']);
  });

  it('a child that may be parsing waits', () => {
    const n1 = node('N1');
    const current: AnnotationData[] = [];
    for (const mode of ['read', 'judge'] as const) {
      const result = reconcile(
        input({ current, children: [child(n1, 'a', ann('a', 0, 1), true)], mode })
      );
      expect(result.waiting).toEqual([n1]);
      expect(result.refused).toEqual([]);
      expect(result.next).toBe(current);
    }
  });

  it('returns current when nothing changed', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const current = [ann('a', 0, 1), ann('b', 2, 3)];
    const result = reconcile(
      input({
        current,
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n2, 'b'), child(n1, 'a')],
        mode: 'judge',
      })
    );
    expect(result.next).toBe(current);
    expect(result.renamed.size).toBe(0);
    expect(result.removed.size).toBe(0);
    expect([...result.links]).toEqual([
      [n1, 'a'],
      [n2, 'b'],
    ]);
  });

  it('keeps the objects of annotations that did not change', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const a = ann('a', 0, 1);
    const b = ann('b', 2, 3);
    const result = reconcile(
      input({
        current: [a, b],
        links: new Map([
          [n1, 'a'],
          [n2, 'b'],
        ]),
        children: [child(n1, 'a'), child(n2, 'b'), child(n3, 'c', ann('c', 1, 2))],
      })
    );
    expect(ids(result.next)).toEqual(['a', 'c', 'b']);
    expect(result.next[0]).toBe(a);
    expect(result.next[2]).toBe(b);
  });

  it('sorts by start stably: equal starts keep list order, then entries in DOM order', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const result = reconcile(
      input({
        // All three start at 1 and have no length, so none overlaps (#960).
        current: [ann('a', 1, 1)],
        links: new Map([[n1, 'a']]),
        children: [child(n3, 'c', ann('c', 1, 1)), child(n1, 'a'), child(n2, 'b', ann('b', 1, 1))],
      })
    );
    expect(ids(result.next)).toEqual(['a', 'c', 'b']);
  });

  it('a tick list is ordered by its start ticks, whatever its seconds hold (#960)', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    // Seconds in the opposite order to the ticks: a cache from another tempo.
    const late = { ...ann('late', 1, 2), startTick: 960, endTick: 1920 };
    const early = { ...ann('early', 5, 6), startTick: 0, endTick: 960 };
    const result = reconcile(
      input({
        current: [late],
        links: new Map([[n1, 'late']]),
        children: [child(n1, 'late'), child(n2, 'early', early)],
      })
    );
    expect(ids(result.next)).toEqual(['early', 'late']);
  });

  it('of annotations that start together, one of no length comes before one with a length (#960)', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const result = reconcile(
      input({
        current: [ann('b', 2, 4)],
        links: new Map([[n1, 'b']]),
        children: [child(n1, 'b'), child(n2, 'z', ann('z', 2, 2))],
      })
    );
    expect(ids(result.next)).toEqual(['z', 'b']);
  });

  it('an entry that breaks a rule of the list waits in read mode and is refused in judge mode (#960)', () => {
    const [n1, n2, n3, n4] = [node('N1'), node('N2'), node('N3'), node('N4')];
    const tick = (id: string, startTick: number, endTick: number) => ({
      ...ann(id, 0, 0),
      startTick,
      endTick,
    });
    const base = {
      current: [ann('a', 0, 2)],
      links: new Map([[n1, 'a']]),
      children: [
        child(n1, 'a'),
        child(n2, 'over', ann('over', 1, 3)),
        child(n3, 'back', ann('back', 5, 4)),
        child(n4, 'ticks', tick('ticks', 0, 960)),
      ],
    };
    const read = reconcile(input({ ...base, mode: 'read' }));
    expect(read.waiting).toEqual([n2, n3, n4]);
    expect(read.next).toBe(base.current);

    const judge = reconcile(input({ ...base, mode: 'judge' }));
    expect(
      judge.refused.map((r) => [r.id, 'problem' in r.reason && r.reason.problem.rule])
    ).toEqual([
      ['over', 'overlap'],
      ['back', 'endsBeforeStart'],
      ['ticks', 'mixed'],
    ]);
    expect(judge.next).toBe(base.current);
  });

  it('entries are judged in DOM order against what entered before them (#960)', () => {
    const [n1, n2, n3] = [node('N1'), node('N2'), node('N3')];
    const result = reconcile(
      input({
        mode: 'judge',
        children: [
          child(n1, 'b', ann('b', 2, 4)),
          child(n2, 'a', ann('a', 0, 2)),
          child(n3, 'c', ann('c', 3, 5)),
        ],
      })
    );
    // b entered first; a touches it; c overlaps b.
    expect(ids(result.next)).toEqual(['a', 'b']);
    expect(result.refused).toMatchObject([
      { element: n3, id: 'c', reason: { problem: { rule: 'overlap', other: { id: 'b' } } } },
    ]);
  });

  it('a carried annotation that breaks a rule is refused like a declared one (#960)', () => {
    const [n1, n2] = [node('N1'), node('N2')];
    const result = reconcile(
      input({
        mode: 'judge',
        current: [ann('a', 0, 2)],
        links: new Map([[n1, 'a']]),
        children: [child(n1, 'a'), child(n2, 'm')],
        carried: new Map([[n2, { data: ann('m', 1, 2), wasSelected: false }]]),
      })
    );
    expect(result.refused).toMatchObject([{ element: n2, id: 'm' }]);
    expect(ids(result.next)).toEqual(['a']);
  });

  it('an annotation no link names keeps its id; an entry asking for it waits in both modes', () => {
    // A move out of this track that waits for the other track's decision.
    const n1 = node('N1');
    const current = [ann('a', 0, 1)];
    for (const mode of ['read', 'judge'] as const) {
      const result = reconcile(input({ current, children: [child(n1, 'a')], mode }));
      expect(result.next).toBe(current);
      expect(result.waiting).toEqual([n1]);
      expect(result.refused).toEqual([]);
    }
  });
});
