import { describe, expect, it } from 'vitest';
import {
  addSampleLineToPath,
  generatedPeaksScale,
  sampleLinePeaks,
  sampleLineZoom,
  type SampleLine,
} from '../sampleLine';
import { mixPeaksToMono } from '../monoMix';
import { generatePeaks } from '../utils/peaksGenerator';

type Point = [x: number, y: number];

/** The points of the path, one array per moveTo. */
function pathOf(line: SampleLine, from: number, to: number): Point[][] {
  const parts: Point[][] = [];
  const ctx = {
    moveTo: (x: number, y: number) => parts.push([[x, y]]),
    lineTo: (x: number, y: number) => parts[parts.length - 1].push([x, y]),
  } as unknown as CanvasRenderingContext2D;
  addSampleLineToPath(ctx, line, from, to);
  return parts;
}

/** 16-bit pairs of one sample each, from levels in [-1, 1]. */
function pairs(...levels: number[]): Int16Array {
  return new Int16Array(levels.flatMap((l) => [l * 32768, l * 32768]));
}

const line = (data: Int16Array, more: Partial<SampleLine> = {}): SampleLine => ({
  data,
  bits: 16,
  x: 0,
  samplesPerPixel: 1,
  halfHeight: 40,
  ...more,
});

describe('sampleLineZoom', () => {
  it('is the zoom at 2 samples per pixel and closer, a fraction and below 1 included', () => {
    for (const zoom of [2, 1.5, 1, 0.25]) expect(sampleLineZoom(1, zoom)).toBe(zoom);
  });

  it('is undefined farther out, for coarser peaks, and for a zoom that is no number', () => {
    expect(sampleLineZoom(1, 2.01)).toBeUndefined();
    expect(sampleLineZoom(2, 2)).toBeUndefined();
    expect(sampleLineZoom(2, 1)).toBeUndefined();
    for (const bad of [0, -1, NaN, Infinity]) expect(sampleLineZoom(1, bad)).toBeUndefined();
  });

  it("counts the peaks' own samples at another rate", () => {
    expect(sampleLineZoom(1, 2, 48000, 44100)).toBeCloseTo(1.8375, 10);
    expect(sampleLineZoom(1, 1, 48000, 96000)).toBe(2);
    expect(sampleLineZoom(1, 2, 48000, 96000)).toBeUndefined();
    expect(sampleLineZoom(1, 2, 48000, 48000)).toBe(2);
  });
});

describe('generatedPeaksScale', () => {
  it('is one sample per peak where the line is drawn, and the zoom elsewhere', () => {
    expect(generatedPeaksScale(2, 48000, 48000)).toBe(1);
    expect(generatedPeaksScale(1.5, 48000, 48000)).toBe(1);
    expect(generatedPeaksScale(0.5, 48000, 48000)).toBe(1);
    expect(generatedPeaksScale(3, 48000, 48000)).toBe(3);
    expect(generatedPeaksScale(1024, 48000, 44100)).toBe(940);
    expect(generatedPeaksScale(2, 48000, 96000)).toBe(4);
  });
});

describe('sampleLinePeaks', () => {
  const peaks = { length: 5, bits: 16 as const, data: [pairs(0, 0, 0, 0, 0)] };

  it('has the width in pixels as its length, and the zoom', () => {
    const drawn = sampleLinePeaks(peaks, 2);
    expect(drawn).toEqual({ ...peaks, length: 3, lineSamplesPerPixel: 2 });
    expect(drawn.data).toBe(peaks.data);
  });

  it('is no wider than the box, and ends where the samples do', () => {
    expect(sampleLinePeaks(peaks, 1, { width: 4 }).length).toBe(4);
    expect(sampleLinePeaks(peaks, 1, { width: 100 }).length).toBe(5);
  });

  it('is not wider for a sample beyond those the clip plays', () => {
    expect(sampleLinePeaks(peaks, 2, { played: 4 }).length).toBe(2);
    expect(sampleLinePeaks(peaks, 2, { played: 9 }).length).toBe(3);
  });
});

describe('addSampleLineToPath', () => {
  it('goes from sample to sample, each at its time, and holds the last to the end', () => {
    expect(pathOf(line(pairs(0, 0.5, -0.5)), 0, 3)).toEqual([
      [
        [0, 40],
        [1, 20],
        [2, 60],
        [3, 60],
      ],
    ]);
  });

  it('has two points in a pixel at 2 samples per pixel, and one every 4 pixels at a quarter', () => {
    const xs = (samplesPerPixel: number) =>
      pathOf(line(pairs(0, 0, 0), { samplesPerPixel }), 0, 100)[0].map(([x]) => x);
    expect(xs(2)).toEqual([0, 0.5, 1, 1.5]);
    expect(xs(0.25)).toEqual([0, 4, 8, 12]);
  });

  it('is flat and in the middle in silence', () => {
    const [points] = pathOf(line(new Int16Array(200)), 0, 100);
    expect(new Set(points.map(([, y]) => y))).toEqual(new Set([40]));
  });

  it('stays wholly inside the height at full scale and under a gain', () => {
    const loud = pathOf(line(new Int16Array([32767, 32767, -32768, -32768])), 0, 2)[0];
    expect(loud.map(([, y]) => y)).toEqual([1, 79, 79]);
    const boosted = pathOf(line(pairs(0.25, -0.75), { gain: 2 }), 0, 2)[0];
    expect(boosted.map(([, y]) => y)).toEqual([20, 79, 79]);
  });

  it('reads 8-bit pairs', () => {
    const data = new Int8Array([64, 64, -64, -64]);
    expect(pathOf({ ...line(pairs(0)), data, bits: 8 }, 0, 2)[0].map(([, y]) => y)).toEqual([
      20, 60, 60,
    ]);
  });

  it('gives two canvases the same line across their edge, and no more than they need', () => {
    const levels = Array.from({ length: 4000 }, (_, i) => Math.sin(i / 7) * 0.9);
    for (const samplesPerPixel of [0.3, 1, 1.8375, 2]) {
      const whole = pathOf(line(pairs(...levels), { samplesPerPixel }), -Infinity, Infinity)[0];
      const parts = [
        pathOf(line(pairs(...levels), { samplesPerPixel }), 0, 1000)[0],
        pathOf(line(pairs(...levels), { samplesPerPixel, x: -1000 }), 0, 1000)[0].map(
          ([x, y]): Point => [x + 1000, y]
        ),
      ];
      for (const part of parts) {
        const at = whole.findIndex(([x]) => Math.abs(x - part[0][0]) < 1e-6);
        part.forEach(([x, y], i) => {
          expect(x).toBeCloseTo(whole[at + i][0], 6);
          expect(y).toBe(whole[at + i][1]);
        });
        expect(part.length).toBeLessThan(1000 * samplesPerPixel + 12);
      }
      // Both reach past the edge by more than the line is wide.
      if (whole[whole.length - 1][0] > 1010) {
        expect(parts[0][parts[0].length - 1][0]).toBeGreaterThan(1002);
        expect(parts[1][0][0]).toBeLessThan(998);
      }
    }
  });

  it('draws a range of the samples, on to the one that follows it', () => {
    const data = pairs(0, 0.25, 0.5, 0.75);
    expect(pathOf(line(data, { x: 10, start: 1, end: 3 }), 0, 100)).toEqual([
      [
        [10, 30],
        [11, 20],
        [12, 10],
      ],
    ]);
  });

  it('adds nothing without samples, without a zoom, or outside the line', () => {
    expect(pathOf(line(new Int16Array(0)), 0, 10)).toEqual([]);
    expect(pathOf(line(pairs(0, 0), { samplesPerPixel: 0 }), 0, 10)).toEqual([]);
    expect(pathOf(line(pairs(0, 0), { x: 500 }), 0, 10)).toEqual([]);
    expect(pathOf(line(pairs(0, 0)), 500, 510)).toEqual([]);
  });
});

describe('peaks of one sample each made while recording', () => {
  it('hold the sample as min and max, so that their mono mix is the mix of the samples', () => {
    const left = generatePeaks(new Float32Array([0.5, -0.5]), 1);
    const right = generatePeaks(new Float32Array([-0.5, -0.5]), 1);
    expect([...left]).toEqual([16384, 16384, -16384, -16384]);
    expect([...mixPeaksToMono([left, right], 16)]).toEqual([0, 0, -16384, -16384]);
  });

  it('are bars from the centre line at 2 samples each, as before', () => {
    expect([...generatePeaks(new Float32Array([0.5, 0.25]), 2)]).toEqual([0, 16384]);
  });
});
