import { describe, it, expect } from 'vitest';
import { updateAnnotationBoundaries } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import { mergeBoundaryEdges, edgeChangedIds, tickSpaceData } from '../annotations/boundary-merge';
import type { EdgeConverters } from '../annotations/boundary-merge';

/** Real tempo converters at a constant tempo: ticks ↔ seconds. */
function converters(ppqn: number, bpm: number): EdgeConverters {
  return {
    ticksToSeconds: (t) => (t / ppqn) * (60 / bpm),
    secondsToTicks: (s) => (s / (60 / bpm)) * ppqn,
  };
}

const a = (id: string, start: number, end: number, extra: Partial<AnnotationData> = {}) =>
  ({ id, start, end, lines: [id], ...extra }) as AnnotationData;

const base = {
  draggedId: 'A',
  draggedEdge: 'end' as const,
  convert: converters(960, 120),
  maxSeconds: Infinity,
};

describe('edgeChangedIds', () => {
  it('lists the ids whose start or end the results changed, not other fields', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10), a('C', 10, 15)];
    const results = [a('A', 0, 6), a('B', 6, 10), { ...a('C', 10, 15), lines: ['changed'] }];
    expect(edgeChangedIds(snapshot, results)).toEqual(['A', 'B']);
  });
});

describe('tickSpaceData', () => {
  const convert = converters(24, 60);

  it('a tick-based annotation puts its ticks in start/end', () => {
    const data = a('A', 1, 2, { startTick: 24, endTick: 48 });
    expect(tickSpaceData(data, convert)).toEqual({ ...data, start: 24, end: 48 });
  });

  it('a seconds-based annotation converts its seconds', () => {
    expect(tickSpaceData(a('A', 1, 2.5), convert)).toEqual({
      ...a('A', 1, 2.5),
      start: 24,
      end: 60,
    });
  });

  it('a lone tick is not tick-based', () => {
    const data = a('A', 1, 2, { startTick: 5 });
    expect(tickSpaceData(data, convert)).toEqual({ ...data, start: 24, end: 48 });
  });
});

describe('mergeBoundaryEdges', () => {
  it('a move back to the start writes the snapshot edges back', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    // Move 1 moved the shared edge to 6; move 2 computes the snapshot again.
    const current = [a('A', 0, 6), a('B', 6, 10)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      results: snapshot,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged.map((x) => [x.start, x.end])).toEqual([
      [0, 5],
      [5, 10],
    ]);
  });

  it('keeps a page write to another field and another annotation', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10), a('C', 10, 15)];
    const results = [a('A', 0, 6), a('B', 6, 10), a('C', 10, 15)];
    const pageC = a('C', 11, 15);
    const current = [{ ...a('A', 0, 5), lines: ['page text'] }, a('B', 5, 10), pageC];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    expect(merged[0]).toEqual({ ...a('A', 0, 6), lines: ['page text'] });
    expect(merged[1]).toEqual(a('B', 6, 10));
    expect(merged[2]).toBe(pageC);
    expect(current[0].end).toBe(5);
  });

  it('tick-based annotation gets rounded ticks and derived seconds', () => {
    const convert = converters(24, 60);
    const current = [a('A', 1, 2, { startTick: 24, endTick: 48 }), a('B', 2, 3)];
    const snapshot = current.map((x) => tickSpaceData(x, convert));
    const results = [
      { ...snapshot[0], end: 50.4 },
      { ...snapshot[1], start: 50.4 },
    ];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current,
      snapshot,
      results,
      touched: new Set(['A']),
      unit: 'ticks',
    });
    expect(merged[0]).toEqual(a('A', 1, 50 / 24, { startTick: 24, endTick: 50 }));
    // A seconds-based annotation gets seconds and gains no ticks.
    expect(merged[1]).toEqual(a('B', 50.4 / 24, 3));
  });

  it('seconds drag with a linked tick-based neighbour writes its ticks and the edges meet exactly', () => {
    // ppqn 24 at 60 bpm: one tick is 1/24 s, so half a tick is 20.8 ms.
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const results = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 1.03,
      isDraggingStart: false,
      annotations: snapshot,
      duration: Infinity,
      linkEndpoints: true,
    });
    expect(results[1].start).toBe(1.03);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: snapshot,
      snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    // 1.03 s is 24.72 ticks: the neighbour starts at tick 25.
    expect(merged[1]).toEqual(a('B', 25 / 24, 2, { startTick: 25, endTick: 48 }));
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('a start drag meets the end of a tick-based neighbour before it', () => {
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1, { startTick: 0, endTick: 24 }), a('B', 1, 2)];
    const results = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 0.97,
      isDraggingStart: true,
      annotations: snapshot,
      duration: Infinity,
      linkEndpoints: true,
    });
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'B',
      draggedEdge: 'start',
      current: snapshot,
      snapshot,
      results,
      touched: new Set(['B']),
      unit: 'seconds',
    });
    // 0.97 s is 23.28 ticks: the neighbour ends at tick 23.
    expect(merged[0]).toEqual(a('A', 0, 23 / 24, { startTick: 0, endTick: 23 }));
    expect(merged[1].start).toBe(merged[0].end);
  });

  it('the timeline clamp comes after the meet', () => {
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const results = [a('A', 0, 1.03), a('B', 1.03, 2, { startTick: 24, endTick: 48 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      maxSeconds: 1.035,
      current: snapshot,
      snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    expect(merged[1].startTick).toBe(25);
    expect(merged[0].end).toBe(1.035);
  });

  it('a move back to the start puts a tick-based neighbour back to its snapshot', () => {
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const current = [a('A', 0, 25 / 24), a('B', 25 / 24, 2, { startTick: 25, endTick: 48 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current,
      snapshot,
      results: snapshot,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged).toEqual(snapshot);
  });

  it('an edge the result left where it was keeps the snapshot tick after a tempo change', () => {
    // The snapshot was taken at 60 bpm (tick 24 = 1 s); the tempo is now 120.
    const convert = converters(24, 120);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const current = [a('A', 0, 1.04), a('B', 1.04, 2, { startTick: 50, endTick: 48 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current,
      snapshot,
      results: snapshot,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged[1]).toEqual(snapshot[1]);
  });

  it('skips an id the current list no longer holds', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    const results = [a('A', 0, 6), a('B', 6, 10)];
    const current = [a('A', 0, 5)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      results,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged).toEqual([a('A', 0, 6)]);
  });

  it('returns current when nothing differs', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    const results = [a('A', 0, 6), a('B', 6, 10)];
    const current = [a('A', 0, 6), a('B', 6, 10)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      results,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged).toBe(current);
  });
});
