import { describe, it, expect } from 'vitest';
import { fadeCurvePaths } from '../fadeCurvePaths';
import { fadeGainAt } from '../fades';
import { DEFAULT_FADE_TYPE } from '../fadeTypes';

/** The `x,y` points of a path, in order. */
function points(path: string): [number, number][] {
  return [...path.matchAll(/(-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
}

describe('fadeCurvePaths', () => {
  it("draws a fade-in rising from silence at the left edge to the clip's gain at the right", () => {
    const { curve } = fadeCurvePaths({ width: 50, height: 100, side: 'fadeIn', type: 'linear' });
    const pts = points(curve);
    expect(pts[0]).toEqual([0, 100]);
    expect(pts[pts.length - 1]).toEqual([50, 0]);
    expect(curve.startsWith('M 0,100 L ')).toBe(true);
  });

  it('draws a fade-out left to right, no mirror: full gain at the left, silence at the right edge', () => {
    const { curve } = fadeCurvePaths({ width: 50, height: 100, side: 'fadeOut', type: 'linear' });
    const pts = points(curve);
    expect(pts[0]).toEqual([0, 0]);
    expect(pts[pts.length - 1]).toEqual([50, 100]);
  });

  it('puts each point at the gain the players schedule (fadeGainAt), for every side and type', () => {
    for (const type of ['linear', 'exponential', 'logarithmic', 'sCurve'] as const) {
      for (const side of ['fadeIn', 'fadeOut'] as const) {
        const pts = points(fadeCurvePaths({ width: 40, height: 100, side, type, gain: 0.5 }).curve);
        pts.forEach(([x, y]) => {
          const expected = (1 - fadeGainAt(type, x / 40, side === 'fadeIn', 0.5)) * 100;
          expect(Math.abs(y - expected)).toBeLessThanOrEqual(0.6);
        });
      }
    }
  });

  it("draws an exponential fade at the clip's gain", () => {
    const atOne = fadeCurvePaths({ width: 40, height: 100, side: 'fadeIn', type: 'exponential' });
    const quiet = fadeCurvePaths({
      width: 40,
      height: 100,
      side: 'fadeIn',
      type: 'exponential',
      gain: 0.0001,
    });
    expect(quiet.curve).not.toBe(atOne.curve);
  });

  it('draws an untyped fade as DEFAULT_FADE_TYPE', () => {
    const untyped = fadeCurvePaths({ width: 40, height: 100, side: 'fadeOut' });
    const typed = fadeCurvePaths({
      width: 40,
      height: 100,
      side: 'fadeOut',
      type: DEFAULT_FADE_TYPE,
    });
    expect(untyped).toEqual(typed);
  });

  it('closes the area above the curve, up to the top corners', () => {
    const { area, curve } = fadeCurvePaths({ width: 30, height: 80, side: 'fadeIn' });
    expect(area).toBe(`${curve} L 30,0 L 0,0 Z`);
  });

  it('draws 20 segments for a narrow fade, one per unit up to 100, and 100 for a wide one', () => {
    const count = (width: number) =>
      points(fadeCurvePaths({ width, height: 10, side: 'fadeIn' }).curve).length - 1;
    expect(count(5)).toBe(20);
    expect(count(60)).toBe(60);
    expect(count(500)).toBe(100);
  });

  it('ends at the right edge for a width that is not whole', () => {
    const pts = points(fadeCurvePaths({ width: 37.5, height: 10, side: 'fadeIn' }).curve);
    expect(pts[pts.length - 1][0]).toBe(37.5);
  });

  it('places each point with xAt when given', () => {
    const xAt = (fraction: number) => fraction * fraction * 40;
    const pts = points(fadeCurvePaths({ width: 40, height: 100, side: 'fadeIn', xAt }).curve);
    expect(pts).toHaveLength(41);
    expect(pts[20][0]).toBe(10);
    expect(pts[40][0]).toBe(40);
  });

  it('refuses a width or height that is not a finite number above 0', () => {
    for (const [width, height] of [
      [0, 10],
      [NaN, 10],
      [10, -1],
      [Infinity, 10],
    ]) {
      expect(() => fadeCurvePaths({ width, height, side: 'fadeIn' })).toThrow(RangeError);
    }
  });
});
