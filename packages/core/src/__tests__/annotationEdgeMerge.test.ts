import { describe, it, expect } from 'vitest';
import { mergeBoundaryEdges, unitSpaceData } from '../annotations/edgeMerge';
import { tempoOf } from '../tempoMap';
import type { AnnotationData } from '../types';

/** A beat is a second. */
const TEMPO = tempoOf({ tempos: [{ beat: 0, bpm: 60 }] });
const BEAT = 322_560;

const a = (id: string, start: number, end: number, extra: Partial<AnnotationData> = {}) =>
  ({ id, start, end, lines: [id], ...extra }) as AnnotationData;

/** An annotation in beats, with the seconds of them. */
const inBeats = (id: string, startBeat: number, endBeat: number) =>
  a(id, startBeat, endBeat, { startBeat, endBeat });

const base = {
  draggedId: 'A',
  draggedEdge: 'end' as const,
};

/** The merge args of a run in beats over `origin`, with `results` in units of the beat grid. */
function beatsRunArgs(origin: AnnotationData[]) {
  return { ...base, tempo: TEMPO, current: origin, base: origin.map(unitSpaceData), origin };
}

describe('unitSpaceData', () => {
  it('puts the units of the beats in start and end', () => {
    const data = a('A', 1, 2, { startBeat: 0.5, endBeat: 1 });
    expect(unitSpaceData(data)).toEqual({ ...data, start: BEAT / 2, end: BEAT });
  });
});

describe('mergeBoundaryEdges', () => {
  it('keeps a page write to another field and another annotation', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10), a('C', 10, 15)];
    const results = [a('A', 0, 6), a('B', 6, 10), a('C', 10, 15)];
    const pageC = a('C', 11, 15);
    const current = [{ ...a('A', 0, 5), lines: ['page text'] }, a('B', 5, 10), pageC];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      base: snapshot,
      origin: snapshot,
      results,
      tempo: null,
    });
    expect(merged[0]).toEqual({ ...a('A', 0, 6), lines: ['page text'] });
    expect(merged[1]).toEqual(a('B', 6, 10));
    expect(merged[2]).toBe(pageC);
    expect(current[0].end).toBe(5);
  });

  it('a carried edge in a run in beats: both get one place on the grid and its seconds', () => {
    const args = beatsRunArgs([inBeats('A', 1, 2), inBeats('B', 2, 3)]);
    const results = [
      { ...args.base[0], end: 2.25 * BEAT + 0.4 },
      { ...args.base[1], start: 2.25 * BEAT + 0.4 },
    ];
    const merged = mergeBoundaryEdges({ ...args, results });
    expect(merged).toEqual([inBeats('A', 1, 2.25), inBeats('B', 2.25, 3)]);
  });

  it('a start drag carries the end of the neighbour before it', () => {
    const args = beatsRunArgs([inBeats('A', 0, 1), inBeats('B', 1, 2)]);
    const results = [
      { ...args.base[0], end: 0.75 * BEAT },
      { ...args.base[1], start: 0.75 * BEAT },
    ];
    const merged = mergeBoundaryEdges({ ...args, draggedId: 'B', draggedEdge: 'start', results });
    expect(merged).toEqual([inBeats('A', 0, 0.75), inBeats('B', 0.75, 2)]);
  });

  it('an end has no limit but its neighbour: the timeline has no end (#851)', () => {
    const args = beatsRunArgs([inBeats('A', 0, 1)]);
    const results = [{ ...args.base[0], end: 9000 * BEAT }];
    expect(mergeBoundaryEdges({ ...args, results })).toEqual([inBeats('A', 0, 9000)]);
  });

  it.each([
    ['at its own start', 1],
    ['before it', 0.5],
    ['at the end of the neighbour it carries', 3],
  ])('an end %s does not fit: the pair stays', (_, end) => {
    const args = beatsRunArgs([inBeats('A', 1, 2), inBeats('B', 2, 3)]);
    const results = [
      { ...args.base[0], end: end * BEAT },
      { ...args.base[1], start: end * BEAT },
    ];
    expect(mergeBoundaryEdges({ ...args, results })).toBe(args.current);
  });

  it('an edge back at its beat at the gesture start gets its beat and seconds then', () => {
    // B's start was no whole unit, with seconds of another tempo, at the start.
    const stale = { ...inBeats('B', 1, 2), start: 1.0004, startBeat: 1 + 1e-7 };
    const origin = [inBeats('A', 0, 1), stale];
    const args = { ...beatsRunArgs([inBeats('A', 0, 1.25), inBeats('B', 1.25, 2)]), origin };
    const at = (beat: number) =>
      mergeBoundaryEdges({
        ...args,
        results: [
          { ...args.base[0], end: beat * BEAT },
          { ...args.base[1], start: beat * BEAT },
        ],
      });
    expect(at(1)).toEqual(origin);
    // At a beat it did not have then, the seconds of the tempo.
    expect(at(0.5)[1]).toMatchObject({ startBeat: 0.5, start: 0.5 });
  });

  it('skips an id the current list no longer holds', () => {
    const snapshot = [a('A', 0, 5), a('B', 5, 10)];
    const results = [a('A', 0, 6), a('B', 6, 10)];
    const current = [a('A', 0, 5)];
    const merged = mergeBoundaryEdges({
      ...base,
      current,
      base: snapshot,
      origin: snapshot,
      results,
      tempo: null,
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
      base: snapshot,
      origin: snapshot,
      results,
      tempo: null,
    });
    expect(merged).toBe(current);
  });
});
