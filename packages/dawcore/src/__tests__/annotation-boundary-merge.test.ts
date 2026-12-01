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

/** A seconds-unit run: the snapshot is the store list at drag start. */
function secondsRun(
  snapshot: AnnotationData[],
  index: number,
  newTime: number,
  edge: 'start' | 'end',
  duration = Infinity
): AnnotationData[] {
  return updateAnnotationBoundaries({
    annotationIndex: index,
    newTime,
    isDraggingStart: edge === 'start',
    annotations: snapshot,
    duration,
    linkEndpoints: true,
  });
}

describe('mergeBoundaryEdges', () => {
  it('a move back to the start writes the snapshot edges back', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    // Move 1 moved the shared edge to 6; move 2 computes the snapshot again.
    const current = [a('A', 0, 6), a('B', 6, 10)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      origin: snapshot,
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
      origin: snapshot,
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
    const origin = [a('A', 1, 2, { startTick: 24, endTick: 48 }), a('B', 2, 3)];
    const snapshot = origin.map((x) => tickSpaceData(x, convert));
    const results = [
      { ...snapshot[0], end: 50.4 },
      { ...snapshot[1], start: 50.4 },
    ];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: origin,
      snapshot,
      origin,
      results,
      touched: new Set(['A']),
      unit: 'ticks',
    });
    expect(merged[0]).toEqual(a('A', 1, 50 / 24, { startTick: 24, endTick: 50 }));
    // The linked seconds-based neighbour gets the same whole tick's seconds
    // and gains no ticks.
    expect(merged[1]).toEqual(a('B', 50 / 24, 3));
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('an unmoved edge in a ticks run is written back from origin, not round-tripped', () => {
    // 0.1 s is 2.4 ticks at ppqn 24 and 60 bpm; the round trip need not give 0.1 back.
    const convert = converters(24, 60);
    const origin = [a('A', 0.1, 1.7), a('B', 2, 3, { startTick: 48, endTick: 72 })];
    const snapshot = origin.map((x) => tickSpaceData(x, convert));
    const current = [a('A', 0.2, 1.7), a('B', 2, 3, { startTick: 48, endTick: 72 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'B',
      draggedEdge: 'start',
      current,
      snapshot,
      origin,
      results: snapshot,
      touched: new Set(['A', 'B']),
      unit: 'ticks',
    });
    expect(merged).toEqual(origin);
  });

  it('a ticks-run end stopped at a neighbour it did not carry rounds toward its own annotation', () => {
    // B starts at 2.03 s = 48.72 ticks (not linked: 0.72 tick apart).
    const convert = converters(24, 60);
    const origin = [a('A', 1, 2, { startTick: 24, endTick: 48 }), a('B', 2.03, 3)];
    const snapshot = origin.map((x) => tickSpaceData(x, convert));
    const results = [{ ...snapshot[0], end: snapshot[1].start }, snapshot[1]];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: origin,
      snapshot,
      origin,
      results,
      touched: new Set(['A']),
      unit: 'ticks',
    });
    // Math.round would give tick 49 (2.0417 s), past B's start.
    expect(merged[0].endTick).toBe(48);
    expect(merged[0].end).toBeLessThanOrEqual(merged[1].start);
  });

  it('a ticks-run start stopped at a neighbour it did not carry rounds toward its own annotation', () => {
    // A ends at 0.97 s = 23.28 ticks (not linked: 0.72 tick apart).
    const convert = converters(24, 60);
    const origin = [a('A', 0, 0.97), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const snapshot = origin.map((x) => tickSpaceData(x, convert));
    const results = [snapshot[0], { ...snapshot[1], start: snapshot[0].end }];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'B',
      draggedEdge: 'start',
      current: origin,
      snapshot,
      origin,
      results,
      touched: new Set(['B']),
      unit: 'ticks',
    });
    // Math.round would give tick 23 (0.958 s), before A's end.
    expect(merged[1].startTick).toBe(24);
    expect(merged[1].start).toBeGreaterThanOrEqual(merged[0].end);
  });

  it('seconds drag with a linked tick-based neighbour writes its ticks and the edges meet exactly', () => {
    // ppqn 24 at 60 bpm: one tick is 1/24 s, so half a tick is 20.8 ms.
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const results = secondsRun(snapshot, 0, 1.03, 'end');
    expect(results[1].start).toBe(1.03);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: snapshot,
      snapshot,
      origin: snapshot,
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
    const results = secondsRun(snapshot, 1, 0.97, 'start');
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'B',
      draggedEdge: 'start',
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['B']),
      unit: 'seconds',
    });
    // 0.97 s is 23.28 ticks: the neighbour ends at tick 23.
    expect(merged[0]).toEqual(a('A', 0, 23 / 24, { startTick: 0, endTick: 23 }));
    expect(merged[1].start).toBe(merged[0].end);
  });

  it('the timeline clamp takes back only what the rounding added, and the edges still meet', () => {
    const convert = converters(24, 60);
    const snapshot = [a('A', 0, 1), a('B', 1, 2, { startTick: 24, endTick: 48 })];
    const results = [a('A', 0, 1.03), a('B', 1.03, 2, { startTick: 24, endTick: 48 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      maxSeconds: 1.035,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    // Tick 25 (1.0417 s) is past 1.035; tick 24 (1 s) is not.
    expect(merged[1].startTick).toBe(24);
    expect(merged[0].end).toBe(1);
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('an annotation past the timeline end keeps the core result, end drag and start drag', () => {
    const snapshot = [a('A', 12, 13)];
    const endResults = secondsRun(snapshot, 0, 12.5, 'end', 10);
    expect(endResults[0].end).toBeCloseTo(12.1);
    const args = {
      ...base,
      current: snapshot,
      snapshot,
      origin: snapshot,
      touched: new Set(['A']),
      unit: 'seconds' as const,
      maxSeconds: 10,
    };
    expect(mergeBoundaryEdges({ ...args, results: endResults })[0]).toEqual(endResults[0]);
    const startResults = secondsRun(snapshot, 0, 12.5, 'start', 10);
    expect(startResults[0].start).toBe(12.5);
    const merged = mergeBoundaryEdges({ ...args, draggedEdge: 'start', results: startResults });
    expect(merged[0]).toEqual(a('A', 12.5, 13));
  });

  it('an annotation past the timeline end meeting a tick-based neighbour is not pulled back', () => {
    const convert = converters(24, 60);
    const snapshot = [a('A', 12, 13), a('B', 13, 14, { startTick: 312, endTick: 336 })];
    const results = secondsRun(snapshot, 0, 13.03, 'end', 10);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      maxSeconds: 10,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    expect(merged[0].end).toBeGreaterThan(10);
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('the rounded meet never inverts the dragged annotation', () => {
    // ppqn 24 at 10 bpm: one tick is 0.25 s, more than the 0.1 s minimum.
    const convert = converters(24, 10);
    const snapshot = [a('A', 1.02, 1.25), a('B', 1.25, 3, { startTick: 5, endTick: 12 })];
    const results = secondsRun(snapshot, 0, 1, 'end');
    // The core stops at A's minimum: 1.12 s, which is 4.48 ticks.
    expect(results[0].end).toBeCloseTo(1.12);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    // Tick 4 (1 s) would end A before its start; tick 5 does not.
    expect(merged[1].startTick).toBe(5);
    expect(merged[0].end).toBe(merged[1].start);
    expect(merged[0].end).toBeGreaterThanOrEqual(merged[0].start);
  });

  it('the rounded meet never inverts the dragged annotation, start drag', () => {
    // ppqn 24 at 10 bpm: one tick is 0.25 s.
    const convert = converters(24, 10);
    const snapshot = [a('A', 0, 1, { startTick: 0, endTick: 4 }), a('B', 1, 1.23)];
    const results = secondsRun(snapshot, 1, 2, 'start');
    // The core stops at B's minimum: 1.13 s, which is 4.52 ticks.
    expect(results[1].start).toBeCloseTo(1.13);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'B',
      draggedEdge: 'start',
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['B']),
      unit: 'seconds',
    });
    // Tick 5 (1.25 s) would start B after its end; tick 4 does not.
    expect(merged[0].endTick).toBe(4);
    expect(merged[1].start).toBe(merged[0].end);
    expect(merged[1].start).toBeLessThanOrEqual(merged[1].end);
  });

  it('a dragged edge left where it was keeps its drag-start seconds in a ticks run', () => {
    // The store's seconds were derived at 60 bpm (tick 24 = 1 s); the tempo is now 120.
    const convert = converters(24, 120);
    const origin = [a('A', 1, 2, { startTick: 24, endTick: 48 })];
    const snapshot = origin.map((x) => tickSpaceData(x, convert));
    const current = [a('A', 1, 2, { startTick: 26, endTick: 48 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedEdge: 'start',
      current,
      snapshot,
      origin,
      results: snapshot,
      touched: new Set(['A']),
      unit: 'ticks',
    });
    expect(merged).toEqual(origin);
  });

  it('the rounded meet never leaves a carried tick-based neighbour at zero length', () => {
    // ppqn 24 at 10 bpm: one tick is 0.25 s; B is ticks 4-5 (1-1.25 s).
    const convert = converters(24, 10);
    const snapshot = [a('A', 0, 1), a('B', 1, 1.25, { startTick: 4, endTick: 5 })];
    const results = secondsRun(snapshot, 0, 2, 'end');
    // The core stops at B's minimum: 1.15 s, which is 4.6 ticks (Math.round: 5, B's end).
    expect(results[1].start).toBeCloseTo(1.15);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    expect(merged[1].startTick).toBe(4);
    expect(merged[1].start).toBeLessThan(merged[1].end);
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('with no whole tick in range the dragged end keeps the core result and the neighbour its tick', () => {
    // ppqn 24 at 10 bpm, timeline end at 58.6 s: the core gives C 73.809-73.909,
    // and no tick (0.25 s) lies between C's start and 73.909.
    const convert = converters(24, 10);
    const snapshot = [
      a('C', 73.80913766622544, 76),
      a('D', 76, 80.5, { startTick: 304, endTick: 322 }),
    ];
    const results = secondsRun(snapshot, 0, 70, 'end', 58.6);
    expect(results[0].end).toBeCloseTo(73.909);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'C',
      maxSeconds: 58.6,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['C']),
      unit: 'seconds',
    });
    expect(merged[0].end).toBe(results[0].end);
    expect(merged[1].startTick).toBe(296);
    expect(merged[1].start).toBe(convert.ticksToSeconds(296));
    expect(merged[0].end).toBeLessThanOrEqual(merged[1].start);
  });

  it('a tick that would leave the dragged annotation at zero length goes to the no-fit case', () => {
    // E is 46.75-53 s; the core clamps its end to 46.85 (timeline end 26.5): the
    // only tick in range, 187 (46.75 s), is E's own start.
    const convert = converters(24, 10);
    const snapshot = [a('E', 46.75, 53), a('F', 53, 71, { startTick: 212, endTick: 284 })];
    const results = secondsRun(snapshot, 0, 20, 'end', 26.5);
    expect(results[0].end).toBeCloseTo(46.85);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'E',
      maxSeconds: 26.5,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['E']),
      unit: 'seconds',
    });
    expect(merged[0].end).toBe(results[0].end);
    expect(merged[0].end).toBeGreaterThan(merged[0].start);
    expect(merged[1]).toEqual(a('F', 47, 71, { startTick: 188, endTick: 284 }));
  });

  it('in the no-fit case the neighbour tick is never one ulp on the dragged side', () => {
    // Hand-built results (narrower than the core's minimum): at ppqn 24 and
    // 10 bpm, 1.7500000000000002 s converts to exactly tick 7, whose seconds
    // are 1.75, one ulp before it.
    const convert = converters(24, 10);
    const edge = 1.7500000000000002;
    expect(Math.ceil(convert.secondsToTicks(edge))).toBe(7);
    const snapshot = [a('C', 1.75, 2), a('D', 2, 3, { startTick: 8, endTick: 12 })];
    const results = [a('C', 1.75, edge), a('D', edge, 3, { startTick: 8, endTick: 12 })];
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      draggedId: 'C',
      maxSeconds: 1,
      current: snapshot,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['C']),
      unit: 'seconds',
    });
    expect(merged[0].end).toBe(edge);
    expect(merged[1].startTick).toBe(8);
    expect(merged[0].end).toBeLessThanOrEqual(merged[1].start);
  });

  it('a tick-based dragged edge with no tick that fits keeps the current pair', () => {
    // A seconds run whose dragged annotation the page made tick-based mid-drag
    // (ticks 4-5, 1-1.25 s at ppqn 24 and 10 bpm). With the timeline end at
    // 1 s the core gives A's end and B's start A's minimum, 1.1 s (4.4 ticks);
    // the bounds are [1, 1.1]: tick 4 is A's start (zero length), tick 5 is past 1.1.
    const convert = converters(24, 10);
    const snapshot = [a('A', 1, 1.25), a('B', 1.25, 2, { startTick: 5, endTick: 8 })];
    const current = [
      a('A', 1, 1.25, { startTick: 4, endTick: 5 }),
      a('B', 1.25, 2, { startTick: 5, endTick: 8 }),
    ];
    const results = secondsRun(snapshot, 0, 1.12, 'end', 1);
    expect(results[0].end).toBeCloseTo(1.1);
    expect(results[1].start).toBe(results[0].end);
    const merged = mergeBoundaryEdges({
      ...base,
      convert,
      maxSeconds: 1,
      current,
      snapshot,
      origin: snapshot,
      results,
      touched: new Set(['A']),
      unit: 'seconds',
    });
    expect(merged).toBe(current);
  });

  it('the dragged annotation is written even when the caller left it out of touched', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    const current = [a('A', 0, 6), a('B', 5, 10)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      snapshot,
      origin: snapshot,
      results: snapshot,
      touched: new Set(),
      unit: 'seconds',
    });
    expect(merged[0]).toEqual(a('A', 0, 5));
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
      origin: snapshot,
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
      origin: snapshot,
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
      origin: snapshot,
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
      origin: snapshot,
      results,
      touched: new Set(['A', 'B']),
      unit: 'seconds',
    });
    expect(merged).toBe(current);
  });
});
