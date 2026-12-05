import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { replaceById, sortByStart } from '../annotations/track-patch';

const a = (id: string, start: number, end: number, extra: Partial<AnnotationData> = {}) =>
  ({ id, start, end, lines: [id], ...extra }) as AnnotationData;

// Seconds in the opposite order to the ticks: a cache from another tempo.
const late = a('late', 1, 2, { startTick: 960, endTick: 1920 });
const early = a('early', 5, 6, { startTick: 0, endTick: 960 });

describe('track-patch ordering (#960)', () => {
  it('sortByStart orders a tick list by its start ticks, a seconds list by its starts, stably', () => {
    expect(sortByStart([late, early]).map((x) => x.id)).toEqual(['early', 'late']);
    const list = [a('b', 2, 3), a('a', 0, 1), a('c', 2, 2)];
    expect(sortByStart(list).map((x) => x.id)).toEqual(['a', 'b', 'c']);
  });

  it('replaceById puts the list back in time order by ticks after the change', () => {
    const next = replaceById([early, late], 'late', (x) => ({ ...x, start: 7, end: 8 }));
    expect(next.map((x) => x.id)).toEqual(['early', 'late']);
    const moved = replaceById([early, late], 'early', (x) => ({
      ...x,
      startTick: 1920,
      endTick: 2880,
    }));
    expect(moved.map((x) => x.id)).toEqual(['late', 'early']);
  });
});
