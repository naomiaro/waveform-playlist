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

/** A tick-based annotation whose seconds are its ticks' at `convert`. */
const tk = (id: string, startTick: number, endTick: number, convert: EdgeConverters) =>
  a(id, convert.ticksToSeconds(startTick), convert.ticksToSeconds(endTick), {
    startTick,
    endTick,
  });

/** The merge args of a ticks run over `origin` (a tick list), with `results` in ticks. */
function ticksRunArgs(origin: AnnotationData[], convert: EdgeConverters) {
  const snapshot = origin.map((x) => tickSpaceData(x));
  return { ...base, convert, current: origin, snapshot, origin, unit: 'ticks' as const };
}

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
  it('a tick-based annotation puts its ticks in start/end', () => {
    const data = a('A', 1, 2, { startTick: 24, endTick: 48 });
    expect(tickSpaceData(data)).toEqual({ ...data, start: 24, end: 48 });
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

  it('a carried edge in a ticks run: both get one rounded tick and its seconds', () => {
    const convert = converters(24, 60);
    const origin = [tk('A', 24, 48, convert), tk('B', 48, 72, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 50.4 },
      { ...args.snapshot[1], start: 50.4 },
    ];
    const merged = mergeBoundaryEdges({ ...args, results, touched: new Set(['A']) });
    expect(merged[0]).toEqual(tk('A', 24, 50, convert));
    expect(merged[1]).toEqual(tk('B', 50, 72, convert));
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('a ticks-run end stopped at a neighbour it did not carry rounds toward its own annotation', () => {
    // B starts at tick 48.72, 2.03 s (not linked: 0.72 tick apart).
    const convert = converters(24, 60);
    const origin = [tk('A', 24, 48, convert), tk('B', 48.72, 72, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [{ ...args.snapshot[0], end: args.snapshot[1].start }, args.snapshot[1]];
    const merged = mergeBoundaryEdges({ ...args, results, touched: new Set(['A']) });
    // Math.round would give tick 49 (2.0417 s), past B's start.
    expect(merged[0].endTick).toBe(48);
    expect(merged[0].end).toBeLessThanOrEqual(merged[1].start);
  });

  it('a ticks-run start stopped at a neighbour it did not carry rounds toward its own annotation', () => {
    // A ends at tick 23.28, 0.97 s (not linked: 0.72 tick apart).
    const convert = converters(24, 60);
    const origin = [tk('A', 0, 23.28, convert), tk('B', 24, 48, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [args.snapshot[0], { ...args.snapshot[1], start: args.snapshot[0].end }];
    const merged = mergeBoundaryEdges({
      ...args,
      draggedId: 'B',
      draggedEdge: 'start',
      results,
      touched: new Set(['B']),
    });
    // Math.round would give tick 23 (0.958 s), before A's end.
    expect(merged[1].startTick).toBe(24);
    expect(merged[1].start).toBeGreaterThanOrEqual(merged[0].end);
  });

  it('a start drag meets the end of the neighbour before it on one whole tick', () => {
    const convert = converters(24, 60);
    const origin = [tk('A', 0, 24, convert), tk('B', 24, 48, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 23.28 },
      { ...args.snapshot[1], start: 23.28 },
    ];
    const merged = mergeBoundaryEdges({
      ...args,
      draggedId: 'B',
      draggedEdge: 'start',
      results,
      touched: new Set(['B']),
    });
    expect(merged[0]).toEqual(tk('A', 0, 23, convert));
    expect(merged[1].start).toBe(merged[0].end);
  });

  it('the timeline clamp takes back only what the rounding added, and the edges still meet', () => {
    const convert = converters(24, 60);
    const origin = [tk('A', 0, 24, convert), tk('B', 24, 48, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 24.72 },
      { ...args.snapshot[1], start: 24.72 },
    ];
    const merged = mergeBoundaryEdges({
      ...args,
      maxSeconds: 1.035,
      results,
      touched: new Set(['A']),
    });
    // The core gives 1.03 s; tick 25 (1.0417 s) is past 1.035, tick 24 (1 s) is not.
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

  it('an annotation past the timeline end meeting its neighbour is not pulled back', () => {
    const convert = converters(24, 60);
    const origin = [tk('A', 288, 312, convert), tk('B', 312, 336, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 312.72 },
      { ...args.snapshot[1], start: 312.72 },
    ];
    const merged = mergeBoundaryEdges({
      ...args,
      maxSeconds: 10,
      results,
      touched: new Set(['A']),
    });
    expect(merged[0].end).toBeGreaterThan(10);
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('the rounded meet never leaves the dragged annotation at zero length', () => {
    // ppqn 24 at 10 bpm: one tick is 0.25 s. The core stops A's end at its minimum, tick 4.48.
    const convert = converters(24, 10);
    const origin = [tk('A', 4, 5, convert), tk('B', 5, 12, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 4.48 },
      { ...args.snapshot[1], start: 4.48 },
    ];
    const merged = mergeBoundaryEdges({ ...args, results, touched: new Set(['A']) });
    // Tick 4 is A's start; tick 5 is not.
    expect(merged[1].startTick).toBe(5);
    expect(merged[0].end).toBe(merged[1].start);
    expect(merged[0].end).toBeGreaterThan(merged[0].start);
  });

  it('the rounded meet never leaves the dragged annotation at zero length, start drag', () => {
    // The core stops B's start at its minimum, tick 4.52; tick 5 is B's end.
    const convert = converters(24, 10);
    const origin = [tk('A', 0, 4, convert), tk('B', 4, 5, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 4.52 },
      { ...args.snapshot[1], start: 4.52 },
    ];
    const merged = mergeBoundaryEdges({
      ...args,
      draggedId: 'B',
      draggedEdge: 'start',
      results,
      touched: new Set(['B']),
    });
    expect(merged[0].endTick).toBe(4);
    expect(merged[1].start).toBe(merged[0].end);
    expect(merged[1].start).toBeLessThan(merged[1].end);
  });

  it('a dragged edge left where it was keeps its drag-start seconds in a ticks run', () => {
    // The store's seconds were derived at 60 bpm (tick 24 = 1 s); the tempo is now 120.
    const convert = converters(24, 120);
    const origin = [a('A', 1, 2, { startTick: 24, endTick: 48 })];
    const snapshot = origin.map((x) => tickSpaceData(x));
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

  it('the rounded meet never leaves a carried neighbour at zero length', () => {
    // B is ticks 4-5; the core stops its start at its minimum, tick 4.6 (Math.round: 5, B's end).
    const convert = converters(24, 10);
    const origin = [tk('A', 0, 4, convert), tk('B', 4, 5, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 4.6 },
      { ...args.snapshot[1], start: 4.6 },
    ];
    const merged = mergeBoundaryEdges({ ...args, results, touched: new Set(['A']) });
    expect(merged[1].startTick).toBe(4);
    expect(merged[1].start).toBeLessThan(merged[1].end);
    expect(merged[0].end).toBe(merged[1].start);
  });

  it('a tick that would leave the dragged annotation at zero length goes to the no-fit case: the current pair stays', () => {
    // ppqn 24 at 10 bpm, timeline end 26.5 s. E is ticks 187-212 (46.75-53 s); an
    // earlier move left the pair at tick 200. The core gives E's end 187.4 ticks
    // (46.85 s, its minimum): tick 187 is E's start, tick 188 (47 s) past 46.85.
    const convert = converters(24, 10);
    const origin = [tk('E', 187, 212, convert), tk('F', 212, 284, convert)];
    const current = [tk('E', 187, 200, convert), tk('F', 200, 284, convert)];
    const args = ticksRunArgs(origin, convert);
    const results = [
      { ...args.snapshot[0], end: 187.4 },
      { ...args.snapshot[1], start: 187.4 },
    ];
    const merged = mergeBoundaryEdges({
      ...args,
      draggedId: 'E',
      maxSeconds: 26.5,
      current,
      results,
      touched: new Set(['E', 'F']),
    });
    expect(merged).toBe(current);
  });

  it('a dragged annotation the page made tick-based mid-drag, alone on its track, with no tick that fits, stays', () => {
    // A seconds run (A 1-1.25 s); the page made A ticks 4-5 (1-1.25 s at ppqn 24
    // and 10 bpm). With the timeline end at 1 s the core gives A's end its
    // minimum, 1.1 s (4.4 ticks): tick 4 is A's start, tick 5 is past 1.1.
    const convert = converters(24, 10);
    const snapshot = [a('A', 1, 1.25)];
    const current = [a('A', 1, 1.25, { startTick: 4, endTick: 5 })];
    const results = secondsRun(snapshot, 0, 1.12, 'end', 1);
    expect(results[0].end).toBeCloseTo(1.1);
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

  it('a dragged annotation the page made seconds-based mid-drag, alone on its track, with no tick that fits, keeps the core result', () => {
    // A ticks run (A ticks 4-5, 1-1.25 s); the page removed A's ticks. The core
    // gives A's end 4.4 ticks (1.1 s, its minimum), the timeline ends at 1 s.
    const convert = converters(24, 10);
    const origin = [tk('A', 4, 5, convert)];
    const current = [a('A', 1, 1.25)];
    const args = ticksRunArgs(origin, convert);
    const results = [{ ...args.snapshot[0], end: 4.4 }];
    const merged = mergeBoundaryEdges({
      ...args,
      maxSeconds: 1,
      current,
      results,
      touched: new Set(['A']),
    });
    expect(merged[0]).toEqual(a('A', 1, convert.ticksToSeconds(4.4)));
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

  it('a move back to the start puts the neighbour back to its snapshot', () => {
    const convert = converters(24, 60);
    const origin = [tk('A', 0, 24, convert), tk('B', 24, 48, convert)];
    const current = [tk('A', 0, 25, convert), tk('B', 25, 48, convert)];
    const args = ticksRunArgs(origin, convert);
    const merged = mergeBoundaryEdges({
      ...args,
      current,
      results: args.snapshot,
      touched: new Set(['A', 'B']),
    });
    expect(merged).toEqual(origin);
  });

  it('an edge the result left where it was keeps the snapshot tick after a tempo change', () => {
    // The store's seconds were derived at 60 bpm (tick 24 = 1 s); the tempo is now 120.
    const origin = [tk('A', 0, 24, converters(24, 60)), tk('B', 24, 48, converters(24, 60))];
    const current = [
      a('A', 0, 1.04, { startTick: 0, endTick: 25 }),
      a('B', 1.04, 2, { startTick: 25, endTick: 48 }),
    ];
    const args = ticksRunArgs(origin, converters(24, 120));
    const merged = mergeBoundaryEdges({
      ...args,
      current,
      results: args.snapshot,
      touched: new Set(['A', 'B']),
    });
    expect(merged).toEqual(origin);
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
