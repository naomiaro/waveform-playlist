import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '../types';
import { changedDerivedSeconds } from '../annotations/listRules';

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

describe('changedDerivedSeconds (#1099)', () => {
  const list = [tick('a', 0, 1), tick('b', 2, 3)];

  it.each([
    ['start', { start: 0.5 }],
    ['end', { end: 1.5 }],
  ])('the id of the tick-based annotation whose %s changed alone', (_, change) => {
    expect(changedDerivedSeconds(list, [list[0], { ...list[1], ...change }])).toBe('b');
  });

  it.each([
    ['its start tick', { startTick: 480 }],
    ['its end tick', { endTick: 480 }],
    ['a tick and its seconds', { endTick: 480, end: 0.5 }],
    ['its start tick and its seconds', { startTick: 480, start: 0.5 }],
    ['its text', { lines: ['x'] }],
    ['its ticks to none', { startTick: undefined, endTick: undefined, end: 2 }],
  ])('null when %s changed', (_, change) => {
    expect(changedDerivedSeconds(list, [{ ...list[0], ...change }, list[1]])).toBeNull();
  });

  it('null for seconds-based changes, one that becomes tick-based, additions and removals', () => {
    expect(changedDerivedSeconds([sec('a', 0, 1)], [sec('a', 0, 2)])).toBeNull();
    expect(changedDerivedSeconds([sec('a', 0, 1)], [tick('a', 0, 2)])).toBeNull();
    expect(changedDerivedSeconds(list, [list[0]])).toBeNull();
    expect(changedDerivedSeconds(list, [...list, tick('c', 4, 5)])).toBeNull();
    expect(changedDerivedSeconds(list, list)).toBeNull();
  });
});
