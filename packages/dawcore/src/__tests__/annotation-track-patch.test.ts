import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { replaceById } from '../annotations/track-patch';

const a = (id: string, start: number, end: number) =>
  ({ id, start, end, lines: [id] }) as AnnotationData;

describe('replaceById', () => {
  it('replaces in place and leaves the order to the store', () => {
    const list = [a('x', 0, 1), a('y', 2, 3)];
    const next = replaceById(list, 'x', (v) => ({ ...v, start: 5, end: 6 }));
    expect(next.map((v) => [v.id, v.start])).toEqual([
      ['x', 5],
      ['y', 2],
    ]);
  });

  it('returns the same list when the id is missing or nothing changed', () => {
    const list = [a('x', 0, 1)];
    expect(replaceById(list, 'nope', (v) => ({ ...v, start: 9 }))).toBe(list);
    expect(replaceById(list, 'x', (v) => v)).toBe(list);
  });
});
