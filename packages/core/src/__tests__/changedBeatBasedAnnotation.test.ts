import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '../types';
import { changedBeatBasedAnnotation } from '../annotations/listRules';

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

describe('changedBeatBasedAnnotation (#960)', () => {
  it('null for seconds-based changes, text changes, additions and removals', () => {
    const list = [beat('a', 0, 1), beat('b', 2, 3)];
    expect(changedBeatBasedAnnotation([sec('a', 0, 1)], [sec('a', 0, 2)])).toBeNull();
    expect(changedBeatBasedAnnotation(list, [{ ...list[0], lines: ['x'] }, list[1]])).toBeNull();
    expect(changedBeatBasedAnnotation(list, [list[0]])).toBeNull();
    expect(changedBeatBasedAnnotation(list, [...list, beat('c', 4, 5)])).toBeNull();
    expect(changedBeatBasedAnnotation(list, list)).toBeNull();
  });

  it('the id when a beat-based annotation changes its seconds or only its beats', () => {
    expect(changedBeatBasedAnnotation([beat('a', 0, 1)], [{ ...beat('a', 0, 1), end: 2 }])).toBe(
      'a'
    );
    expect(
      changedBeatBasedAnnotation([beat('a', 0, 1)], [{ ...beat('a', 0, 1), endBeat: 0.5 }])
    ).toBe('a');
  });

  it('the id when an annotation becomes beat-based, or stops being beat-based', () => {
    expect(changedBeatBasedAnnotation([sec('a', 0, 1)], [beat('a', 0, 1)])).toBe('a');
    expect(changedBeatBasedAnnotation([beat('a', 0, 1)], [sec('a', 0, 1)])).toBe('a');
  });
});
