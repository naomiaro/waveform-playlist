import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '../types';
import { changedTickBasedAnnotation } from '../annotations/listRules';

const sec = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const tick = (id: string, start: number, end: number): AnnotationData => ({
  ...sec(id, start, end),
  startTick: start * 960,
  endTick: end * 960,
});

describe('changedTickBasedAnnotation (#960)', () => {
  it('null for seconds-based changes, text changes, additions and removals', () => {
    const list = [tick('a', 0, 1), tick('b', 2, 3)];
    expect(changedTickBasedAnnotation([sec('a', 0, 1)], [sec('a', 0, 2)])).toBeNull();
    expect(changedTickBasedAnnotation(list, [{ ...list[0], lines: ['x'] }, list[1]])).toBeNull();
    expect(changedTickBasedAnnotation(list, [list[0]])).toBeNull();
    expect(changedTickBasedAnnotation(list, [...list, tick('c', 4, 5)])).toBeNull();
    expect(changedTickBasedAnnotation(list, list)).toBeNull();
  });

  it('the id when a tick-based annotation changes its seconds or only its ticks', () => {
    expect(changedTickBasedAnnotation([tick('a', 0, 1)], [{ ...tick('a', 0, 1), end: 2 }])).toBe(
      'a'
    );
    expect(
      changedTickBasedAnnotation([tick('a', 0, 1)], [{ ...tick('a', 0, 1), endTick: 480 }])
    ).toBe('a');
  });

  it('the id when an annotation becomes tick-based, or stops being tick-based', () => {
    expect(changedTickBasedAnnotation([sec('a', 0, 1)], [tick('a', 0, 1)])).toBe('a');
    expect(changedTickBasedAnnotation([tick('a', 0, 1)], [sec('a', 0, 1)])).toBe('a');
  });
});
