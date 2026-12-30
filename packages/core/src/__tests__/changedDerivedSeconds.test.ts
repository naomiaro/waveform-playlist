import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '../types';
import { changedDerivedSeconds } from '../annotations/listRules';

const sec = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const beat = (id: string, start: number, end: number): AnnotationData => ({
  ...sec(id, start, end),
  startBeat: start,
  endBeat: end,
});

describe('changedDerivedSeconds (#1099)', () => {
  const list = [beat('a', 0, 1), beat('b', 2, 3)];

  it.each([
    ['start', { start: 0.5 }],
    ['end', { end: 1.5 }],
  ])('the id of the beat-based annotation whose %s changed alone', (_, change) => {
    expect(changedDerivedSeconds(list, [list[0], { ...list[1], ...change }])).toBe('b');
  });

  it.each([
    ['its start beat', { startBeat: 0.5 }],
    ['its end beat', { endBeat: 0.5 }],
    ['a beat and its seconds', { endBeat: 0.5, end: 0.5 }],
    ['its start beat and its seconds', { startBeat: 0.5, start: 0.5 }],
    ['its text', { lines: ['x'] }],
    ['its beats to none', { startBeat: undefined, endBeat: undefined, end: 2 }],
  ])('null when %s changed', (_, change) => {
    expect(changedDerivedSeconds(list, [{ ...list[0], ...change }, list[1]])).toBeNull();
  });

  it('null for seconds-based changes, one that becomes beat-based, additions and removals', () => {
    expect(changedDerivedSeconds([sec('a', 0, 1)], [sec('a', 0, 2)])).toBeNull();
    expect(changedDerivedSeconds([sec('a', 0, 1)], [beat('a', 0, 2)])).toBeNull();
    expect(changedDerivedSeconds(list, [list[0]])).toBeNull();
    expect(changedDerivedSeconds(list, [...list, beat('c', 4, 5)])).toBeNull();
    expect(changedDerivedSeconds(list, list)).toBeNull();
  });
});
