import { describe, expect, it } from 'vitest';
import { BEAT_UNITS_PER_QUARTER } from '@waveform-playlist/core';
import { segmentPixel } from './helpers/segment-pixel';
import { segmentsBetween, TempoSteps } from '../workers/tempoSteps';

const RATE = 48000;
/** The units of a step, close by. */
const STEP = BEAT_UNITS_PER_QUARTER / 12;
type Change = [units: number, unitsPerSecond: number];
/** Seconds at a unit, for tempos from the units they start at. */
const mapOf = (changes: Change[]) => (units: number) =>
  changes.reduce((seconds, [from, speed], i) => {
    const to = Math.min(units, changes[i + 1]?.[0] ?? Infinity);
    return to > from ? seconds + (to - from) / speed : seconds;
  }, 0);
/** 120 bpm, in units a second. */
const SPEED = 2 * BEAT_UNITS_PER_QUARTER;

/** Steps over a tempo that can be changed behind them, and how often they asked for it. */
function steps(changes: Change[]) {
  const tempo = { secondsAt: mapOf(changes), calls: 0, tempos: {} };
  const made = new TempoSteps((units) => {
    tempo.calls++;
    return tempo.secondsAt(units);
  });
  const refresh = (unitsPerPixel = STEP / 80) =>
    made.refresh({ tempos: tempo.tempos, unitsPerPixel });
  refresh();
  return { made, tempo, refresh };
}

describe('TempoSteps', () => {
  it('has the edges of its steps where the tempo is even', () => {
    const { made } = steps([[0, SPEED]]);
    const at = (from: number, to: number) =>
      made.edges(from * STEP, to * STEP).map(({ units }) => units / STEP);
    expect(at(0, 5)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(at(1.25, 2.125)).toEqual([1.25, 2, 2.125]);
  });

  it.each([
    [[STEP + 1, 2 * SPEED]],
    [
      [1.25 * STEP, 2 * SPEED],
      [1.75 * STEP, SPEED],
    ], // and back, around the middle of a step
    [
      [2351, 0.5 * SPEED],
      [78287, 0.5003 * SPEED],
      [134063, 2 * SPEED],
    ],
  ] as Change[][])('has an edge at every tempo change, from %o on', (...changes) => {
    const secondsAt = mapOf([[0, SPEED], ...changes]);
    const { made } = steps([[0, SPEED], ...changes]);
    const end = 5 * STEP;
    for (const start of [0, 1143]) {
      const edges = made.edges(start, end);
      expect(edges[0].units).toBe(start);
      expect(edges[edges.length - 1].units).toBe(end);
      for (let units = 1344; units <= end; units += 97) {
        const i = edges.findIndex((edge) => edge.units >= units);
        const [a, b] = [edges[i - 1], edges[i]];
        const seconds =
          a.seconds + ((units - a.units) / (b.units - a.units)) * (b.seconds - a.seconds);
        expect(Math.abs(seconds - secondsAt(units)) * RATE).toBeLessThan(0.01);
      }
    }
  });

  it('asks for a tempo that stays once, however many clips there are', () => {
    const { made, tempo, refresh } = steps([[0, SPEED]]);
    made.edges(0, 1000 * STEP);
    tempo.calls = 0;
    for (let clip = 0; clip < 6; clip++) made.edges(0, 1000 * STEP);
    expect(tempo.calls).toBe(12); // where each starts and ends
    tempo.calls = 0;
    const { stamp } = made;
    refresh();
    expect(tempo.calls).toBe(0);
    expect(made.stamp).toBe(stamp);
  });

  it('asks for fewer places where a pixel is longer than a step', () => {
    const { made, tempo, refresh } = steps([[0, SPEED]]);
    refresh(12.5 * STEP); // steps of 8
    tempo.calls = 0;
    expect(made.edges(0, 800 * STEP)).toHaveLength(101);
    expect(tempo.calls).toBeLessThan(210);
  });

  it('is cut again for another list of tempos, and not for the same one', () => {
    const { made, tempo, refresh } = steps([[0, SPEED]]);
    made.edges(0, 100 * STEP);
    const { stamp } = made;
    const after: Change[] = [
      [0, SPEED],
      [50.3 * STEP, 2 * SPEED],
    ];
    tempo.secondsAt = mapOf(after);
    tempo.tempos = {};
    refresh();
    expect(made.stamp).not.toBe(stamp);
    expect(made.edges(0, 100 * STEP)).toEqual(steps(after).made.edges(0, 100 * STEP));
  });

  it('has none past the end, where the tempo changes later in that step', () => {
    const { made } = steps([
      [0, SPEED],
      [6.375 * STEP, SPEED / 2],
    ]);
    const at = made.edges(5 * STEP, 6.3125 * STEP).map(({ units }) => units / STEP);
    expect(at).toEqual(expect.arrayContaining([5, 6, 6.3125]));
    expect(at).toEqual([...new Set(at)].sort((a, b) => a - b));
    expect(at[at.length - 1]).toBe(6.3125);
  });
});

describe('TempoSteps over a tempo that glides', () => {
  /** The units of a thousandth of a beat, near enough: the zooms are given in them. */
  const TICK = BEAT_UNITS_PER_QUARTER / 960;
  const END = 40000 * TICK;
  /** From 1000 ticks a second, twice as fast at the end. */
  const glide = (units: number) => 40 * Math.log(1 + units / END);
  function gliding(ticksPerPixel: number) {
    const { made, tempo, refresh } = steps([[0, SPEED]]);
    tempo.secondsAt = glide;
    tempo.tempos = {};
    refresh(ticksPerPixel * TICK);
    return {
      made,
      refresh: (ticks: number) => refresh(ticks * TICK),
      edges: () => made.edges(0, END),
    };
  }

  it.each([0.01, 1, 20, 1000])('at %d ticks a pixel is right to a part of a pixel', (zoom) => {
    const edges = gliding(zoom).edges();
    for (let i = 1; i < edges.length; i++) {
      const [a, b] = [edges[i - 1], edges[i]];
      const units = (a.units + b.units) / 2;
      const pixel = zoom * (glide(units + TICK / 2) - glide(units - TICK / 2));
      const off = Math.abs((a.seconds + b.seconds) / 2 - glide(units));
      expect(off).toBeLessThan(1.2 * Math.max(1e-4 * pixel, 2e-8));
    }
  });

  it('is cut less far out, and no finer than a sample needs close by', () => {
    const [far, near, closest, closer] = [1000, 1, 0.01, 0.001].map(
      (zoom) => gliding(zoom).edges().length
    );
    expect(far).toBeLessThan(near / 5);
    expect(near).toBeLessThan(closest);
    expect(closer).toBe(closest);
    expect(closest).toBeLessThan(30000); // of 40000 ticks
  });

  it('is cut again for a closer zoom, and not for one farther out', () => {
    const { made, refresh, edges } = gliding(20);
    edges();
    const { stamp } = made;
    refresh(79);
    expect(made.stamp).toBe(stamp);
    refresh(20);
    expect(made.stamp).toBe(stamp);
    refresh(1);
    expect(edges()).toEqual(gliding(1).edges());
  });
});

describe('segmentsBetween', () => {
  it('leaves out what is all before or after the audio', () => {
    const points = [-3, -1, 3, 7, 9].map((position) => ({ pixel: position + 3, position }));
    expect(segmentsBetween(points, 5)).toEqual([{ start: 0, end: 5, pixelStart: 3, pixelEnd: 8 }]);
  });

  it('starts and ends where the audio does', () => {
    const points = [
      { pixel: 0, position: -1 },
      { pixel: 2, position: 3 },
      { pixel: 6, position: 7 },
      { pixel: 10, position: 15 },
      { pixel: 11, position: 17 },
    ];
    expect(segmentsBetween(points, 9)).toEqual([
      { start: 0, end: 3, pixelStart: 0.5, pixelEnd: 2 },
      { start: 3, end: 7, pixelStart: 2, pixelEnd: 6 },
      { start: 7, end: 9, pixelStart: 6, pixelEnd: 7 },
    ]);
  });

  /** The points of stretches: how many steps of 0.1 long, at how many pixels a step. */
  const pointsOf = (...stretches: [steps: number, pixels: number][]) => {
    const points = [{ pixel: 0, position: 0 }];
    for (const [steps, pixels] of stretches) {
      for (let i = 0; i < steps; i++) {
        const last = points[points.length - 1];
        points.push({ pixel: last.pixel + pixels, position: last.position + 0.1 });
      }
    }
    return points;
  };

  it('is one stretch from one tempo change to the next, however many steps lie between', () => {
    const segments = segmentsBetween(pointsOf([500, 7.3], [1, 7.4], [500, 7.3]), 1000);
    expect(segments.map(({ pixelStart }) => Math.round(pixelStart * 10))).toEqual([
      0, 36500, 36574,
    ]);
    expect(segments[2].end).toBeCloseTo(100.1, 9);
    for (let i = 1; i < segments.length; i++) {
      expect(segments[i].start).toBe(segments[i - 1].end);
      expect(segments[i].pixelStart).toBe(segments[i - 1].pixelEnd);
    }
  });

  it.each([
    ['falls', 1e-6],
    ['rises', -1e-6],
  ])('moves no point by joining steps whose tempo %s a hair each', (_name, hair) => {
    // Each step is that many pixels longer than the one before: 1000 of them are not one line.
    const points = [{ pixel: 0, position: 0 }];
    for (let i = 1; i <= 1000; i++) {
      points.push({ pixel: points[i - 1].pixel + 1 + i * hair, position: i });
    }
    const segments = segmentsBetween(points, 1000);
    const pixelAt = segmentPixel(segments);
    for (const { pixel, position } of points) {
      expect(Math.abs(pixelAt(position) - pixel)).toBeLessThan(1.1e-5);
    }
    expect(segments.length).toBeLessThan(500);
  });

  it.each([
    ['pixels', { pixel: 1, position: 2 }],
    ['length', { pixel: 2, position: 1 }],
  ])('does not join over a step of no %s, also where the line would go on', (_name, after) => {
    const points = [
      { pixel: 0, position: 0 },
      { pixel: 1, position: 1 },
      after,
      { pixel: 3, position: 3 },
    ];
    expect(segmentsBetween(points, 3)).toEqual([
      { start: 0, end: 1, pixelStart: 0, pixelEnd: 1 },
      { start: after.position, end: 3, pixelStart: after.pixel, pixelEnd: 3 },
    ]);
  });
});
