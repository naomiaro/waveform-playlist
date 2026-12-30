import { describe, expect, it } from 'vitest';
import { sameSegments, segmentPixel, segmentPosition, type ClipSegment } from '../clipSegments';

/** Two seconds: the first over 100 pixels, the second over 50. */
const SEGMENTS: readonly ClipSegment[] = [
  { start: 0, end: 1, pixelStart: 0, pixelEnd: 100 },
  { start: 1, end: 2, pixelStart: 100, pixelEnd: 150 },
];

describe('segmentPixel', () => {
  it('gives the pixel of a position, at the zoom of its stretch', () => {
    const pixelAt = segmentPixel(SEGMENTS);
    expect([0, 0.25, 1, 1.5, 2].map(pixelAt)).toEqual([0, 25, 100, 125, 150]);
  });

  it('holds a position outside the segments at the nearest end', () => {
    const later = SEGMENTS.map((s) => ({ ...s, pixelStart: s.pixelStart + 7 }));
    const pixelAt = segmentPixel(later);
    expect(pixelAt(-3)).toBe(7);
    expect(pixelAt(5)).toBe(150);
  });

  it('gives 0 for an empty list', () => {
    expect(segmentPixel([])(1.5)).toBe(0);
  });

  it('steps over a stretch of no length, at its start before and its end after', () => {
    const gap = { start: 1, end: 1, pixelStart: 100, pixelEnd: 120 };
    const between = segmentPixel([
      SEGMENTS[0],
      gap,
      { start: 1, end: 2, pixelStart: 120, pixelEnd: 170 },
    ]);
    expect([0.5, 1, 1.5].map(between)).toEqual([50, 120, 145]);
    expect([0, 1, 2].map(segmentPixel([gap]))).toEqual([100, 120, 120]);
  });

  it('gives the same for positions in any order', () => {
    const many = Array.from({ length: 200 }, (_, i) => ({
      start: i,
      end: i + 1,
      pixelStart: i * i,
      pixelEnd: (i + 1) ** 2,
    }));
    const positions = Array.from({ length: 400 }, (_, i) => ((i * 97) % 400) / 2 + 0.25);
    const pixelAt = segmentPixel(many);
    for (const position of positions) {
      const i = Math.floor(position);
      expect(pixelAt(position)).toBeCloseTo(i * i + (position - i) * (2 * i + 1), 9);
    }
  });
});

describe('segmentPosition', () => {
  it('gives the position of a pixel, in the unit of the segments', () => {
    const positionAt = segmentPosition(SEGMENTS);
    expect([0, 25, 100, 125, 150].map(positionAt)).toEqual([0, 0.25, 1, 1.5, 2]);
  });

  it('holds a pixel outside the segments at the nearest end', () => {
    const positionAt = segmentPosition(SEGMENTS.slice(1));
    expect(positionAt(3)).toBe(1);
    expect(positionAt(151)).toBe(2);
  });

  it('gives 0 for an empty list, and steps over a stretch of no pixels', () => {
    expect(segmentPosition([])(12)).toBe(0);
    const none = { start: 1, end: 1.5, pixelStart: 100, pixelEnd: 100 };
    const after = { start: 1.5, end: 2, pixelStart: 100, pixelEnd: 150 };
    const positionAt = segmentPosition([SEGMENTS[0], none, after]);
    expect([50, 100, 125].map(positionAt)).toEqual([0.5, 1.5, 1.75]);
    expect([99, 100].map(segmentPosition([none]))).toEqual([1, 1.5]);
  });
});

describe('sameSegments', () => {
  const list = [
    { start: 0, end: 48000, pixelStart: 0, pixelEnd: 100 },
    { start: 48000, end: 96000, pixelStart: 100, pixelEnd: 150 },
  ];
  const moved = (change: Partial<(typeof list)[0]>) => [list[0], { ...list[1], ...change }];

  it('takes a rounding of the positions and the pixels for the same', () => {
    expect(sameSegments(list, moved({ end: 96000 + 1e-5, pixelEnd: 150 + 1e-9 }))).toBe(true);
    expect(sameSegments(undefined, undefined)).toBe(true);
  });

  it.each([{ start: 48000.01 }, { end: 96000.01 }, { pixelStart: 100.001 }, { pixelEnd: 150.001 }])(
    'tells %o apart',
    (change) => expect(sameSegments(list, moved(change))).toBe(false)
  );

  it('tells lists of another length, and none, apart', () => {
    expect(sameSegments(list, list.slice(0, 1))).toBe(false);
    expect(sameSegments(list, undefined)).toBe(false);
  });
});
