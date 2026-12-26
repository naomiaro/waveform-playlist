import { describe, it, expect } from 'vitest';
import {
  finestZoomOfPeaks,
  fitPeaksToWidth,
  fitTakePeaks,
  peaksReachZoom,
  peaksScaleAtZoom,
  peaksToDraw,
  wantsGeneratedPeaks,
} from '../peaksScale';
import { appendPeaks } from '../utils/peaksGenerator';

describe('peaksScaleAtZoom', () => {
  it('cuts at the nearest finer whole scale when the rates differ (#1279)', () => {
    expect(peaksScaleAtZoom(480, 48000, 44100)).toBe(441);
    expect(peaksScaleAtZoom(140, 48000, 44100)).toBe(128);
    expect(peaksScaleAtZoom(1024, 48000, 44100)).toBe(940);
    expect(peaksScaleAtZoom(1024, 48000, 96000)).toBe(2048);
  });

  it('is at least 1', () => {
    expect(peaksScaleAtZoom(1, 96000, 8000)).toBe(1);
  });

  it('is the zoom at equal rates, or when a rate is not a positive number', () => {
    expect(peaksScaleAtZoom(1000.5, 48000, 48000)).toBe(1000.5);
    for (const bad of [0, -1, NaN, Infinity, undefined as unknown as number]) {
      expect(peaksScaleAtZoom(1024, bad, 44100)).toBe(1024);
      expect(peaksScaleAtZoom(1024, 48000, bad)).toBe(1024);
    }
  });
});

describe('peaksReachZoom (#1262)', () => {
  it('at equal rates: their own scale and every coarser zoom', () => {
    const peaks = { scale: 256, sample_rate: 48000 };
    expect([255, 256, 257, 1024].map((zoom) => peaksReachZoom(peaks, zoom, 48000))).toEqual([
      false,
      true,
      true,
      true,
    ]);
  });

  it('at another rate: from the zoom that needs no finer scale than theirs', () => {
    for (const [rate, viewRate] of [
      [44100, 48000],
      [48000, 44100],
    ]) {
      const peaks = { scale: 256, sample_rate: rate };
      const finest = finestZoomOfPeaks(256, viewRate, rate);
      expect(peaksReachZoom(peaks, finest, viewRate)).toBe(true);
      expect(peaksReachZoom(peaks, finest - 1, viewRate)).toBe(false);
    }
  });
});

describe('wantsGeneratedPeaks and peaksToDraw (#1262)', () => {
  const at = (samplesPerPixel: number, regeneratePeaks?: boolean) => ({
    samplesPerPixel,
    viewRate: 48000,
    regeneratePeaks,
  });
  const same = { scale: 256, sample_rate: 48000 };
  const other = { scale: 256, sample_rate: 44100 }; // reaches 279
  const generated = { scale: 128, sample_rate: 48000 };

  it('without given peaks the generated ones are wanted, and drawn once there', () => {
    expect(wantsGeneratedPeaks(undefined, at(1024))).toBe(true);
    expect(peaksToDraw(undefined, undefined, at(1024))).toBeUndefined();
    expect(peaksToDraw(undefined, generated, at(1024))).toBe(generated);
  });

  it.each([
    ["at the view's rate", same, 256],
    ['at another rate', other, 279],
  ])('off, given ones %s are the only ones, at every zoom', (_, given, finest) => {
    for (const regenerate of [undefined, false]) {
      for (const zoom of [1024, finest, finest - 1, 1]) {
        const drawn = zoom >= finest ? given : undefined;
        expect(wantsGeneratedPeaks(given, at(zoom, regenerate))).toBe(false);
        expect(peaksToDraw(given, undefined, at(zoom, regenerate))).toBe(drawn);
        expect(peaksToDraw(given, generated, at(zoom, regenerate))).toBe(drawn);
      }
    }
  });

  it("on, given ones at the view's rate stay where they reach; the others serve finer zooms", () => {
    expect(wantsGeneratedPeaks(same, at(256, true))).toBe(false);
    expect(peaksToDraw(same, generated, at(256, true))).toBe(same);
    expect(wantsGeneratedPeaks(same, at(255, true))).toBe(true);
    expect(peaksToDraw(same, undefined, at(255, true))).toBeUndefined();
    expect(peaksToDraw(same, generated, at(255, true))).toBe(generated);
  });

  it('on, given ones at another rate give way at every zoom once the others are there', () => {
    for (const zoom of [1024, 279, 278]) {
      expect(wantsGeneratedPeaks(other, at(zoom, true))).toBe(true);
      expect(peaksToDraw(other, undefined, at(zoom, true))).toBe(zoom < 279 ? undefined : other);
      expect(peaksToDraw(other, generated, at(zoom, true))).toBe(generated);
    }
  });

  it('on, generated ones are drawn at any zoom: they are cut with their audio', () => {
    const coarse = { scale: 512, sample_rate: 48000 };
    expect(peaksToDraw(other, coarse, at(300, true))).toBe(coarse);
    expect(peaksToDraw(other, coarse, at(200, true))).toBe(coarse);
  });
});

describe('fitPeaksToWidth of peaks that end before the clip does (#1262)', () => {
  const peaks = (length: number) => ({
    length,
    bits: 16 as const,
    data: [Int16Array.from({ length: length * 2 }, (_, i) => (i % 2 ? i : -i))],
  });

  it('fills only their own part, each bin at its place', () => {
    const fitted = fitPeaksToWidth(peaks(4), 6, 8);
    expect(fitted.length).toBe(3);
    // Pixels 0 to 2 cover bins 0-1, 1-2 and 2-3.
    expect([...fitted.data[0]]).toEqual([-2, 3, -4, 5, -6, 7]);
  });

  it('counts a part of a bin, and a last pixel that is partly covered', () => {
    expect(fitPeaksToWidth(peaks(46), 94, 93.8).length).toBe(47);
  });

  it('returns them as they are when the whole clip already fits the width', () => {
    const short = peaks(4);
    expect(fitPeaksToWidth(short, 8, 8)).toBe(short);
  });

  it('ignores a full length that is not a number above 0', () => {
    for (const fullLength of [0, -1, NaN, undefined]) {
      expect(fitPeaksToWidth(peaks(4), 6, fullLength)).toEqual(fitPeaksToWidth(peaks(4), 6));
    }
  });

  it('leaves out what the cut was rounded up by, so that no sound is drawn early', () => {
    // The clip is 4.2 of the 5 bins: the last starts at pixel 9.5 of 10, not at 8.
    const last = {
      length: 5,
      bits: 16 as const,
      data: [Int16Array.from([0, 0, 0, 0, 0, 0, 0, 0, 0, 9])],
    };
    const loud = [...fitPeaksToWidth(last, 10, 4.2).data[0]].findIndex((v) => v === 9);
    expect((loud - 1) / 2).toBe(9);
    expect(fitPeaksToWidth(peaks(4), 3, 3)).toEqual({
      ...peaks(3),
      data: [peaks(4).data[0].slice(0, 6)],
    });
  });
});

describe('fitPeaksToWidth (#1279)', () => {
  it('keeps the extremes of every bin a pixel covers, in each channel', () => {
    const left = new Int16Array([-400, 100, -200, 800, -900, 300]);
    const right = new Int16Array([-40, 10, -80, 20, -30, 90]);
    const fitted = fitPeaksToWidth({ data: [left, right], length: 3, bits: 16 }, 2);
    expect(fitted).toEqual({
      length: 2,
      bits: 16,
      data: [new Int16Array([-400, 800, -900, 800]), new Int16Array([-80, 20, -80, 90])],
    });
  });

  it('stretches an 8-bit channel without reading past its end', () => {
    const data = [new Int8Array([-100, 20, -10, 90])];
    const fitted = fitPeaksToWidth({ data, length: 2, bits: 8 }, 3);
    expect(fitted).toEqual({
      length: 3,
      bits: 8,
      data: [new Int8Array([-100, 20, -100, 90, -10, 90])],
    });
  });

  it('reuses peaks that fit and leaves an empty slice empty', () => {
    const peaks = { data: [new Int16Array([-1, 2])], length: 1, bits: 16 as const };
    const empty = { data: [new Int16Array(0)], length: 0, bits: 16 as const };
    expect(fitPeaksToWidth(peaks, 1)).toBe(peaks);
    expect(fitPeaksToWidth(empty, 42)).toBe(empty);
    expect(fitPeaksToWidth(peaks, 0)).toEqual(empty);
    for (const width of [-1, 1.5, NaN, Infinity]) {
      expect(fitPeaksToWidth(peaks, width)).toBe(peaks);
    }
  });
});

describe('fitTakePeaks', () => {
  const ZOOM = 1024;

  /** A take with a click at each second, its peaks as the messages arrive. */
  function draw(viewRate: number, peaksRate: number, seconds: number) {
    const scale = peaksScaleAtZoom(ZOOM, viewRate, peaksRate);
    const chunk = 800;
    let cut: Int8Array | Int16Array = new Int16Array(0);
    let samples = 0;
    while (samples < seconds * peaksRate) {
      const audio = Float32Array.from({ length: chunk }, (_, i) =>
        (samples + i) % peaksRate === 0 ? 0.9 : 0
      );
      cut = appendPeaks(cut, audio, scale, samples, 16);
      samples += chunk;
    }
    const [fitted] = fitTakePeaks([cut], {
      samples,
      bits: 16,
      samplesPerPixel: ZOOM,
      viewRate,
      peaksRate,
    });
    const loud = Array.from({ length: fitted.length / 2 }, (_, x) => x).filter(
      (x) => fitted[2 * x + 1] > 1000
    );
    return { fitted, loud, samples };
  }

  it.each([
    [44100, 48000],
    [48000, 44100],
    [48000, 96000],
    [48000, 48000],
  ])('at a view of %i Hz a take of %i Hz fills its own time', (viewRate, peaksRate) => {
    const { fitted, loud, samples } = draw(viewRate, peaksRate, 20.5);
    expect(fitted.length / 2).toBe(Math.ceil((samples * viewRate) / peaksRate / ZOOM));
    for (let second = 0; second <= 20; second++) {
      const pixel = Math.floor((second * viewRate) / ZOOM);
      expect(loud.some((x) => Math.abs(x - pixel) <= 1)).toBe(true);
    }
    for (const x of loud) {
      const second = Math.round((x * ZOOM) / viewRate);
      expect(Math.abs(x - (second * viewRate) / ZOOM)).toBeLessThan(2);
    }
  });

  it('leaves the peaks as they are at equal rates, or when a rate is not a positive number', () => {
    const peaks = [new Int16Array([-1, 2, -3, 4])];
    const take = { samples: 99999, bits: 16, samplesPerPixel: 1024, peaksRate: 48000 } as const;
    for (const viewRate of [48000, 0, NaN]) {
      expect(fitTakePeaks(peaks, { ...take, viewRate })[0]).toBe(peaks[0]);
    }
  });
});

describe('finestZoomOfPeaks', () => {
  it('is the peaks scale at equal rates, or when a rate is not a positive number', () => {
    expect(finestZoomOfPeaks(128, 48000, 48000)).toBe(128);
    for (const bad of [0, -1, NaN, Infinity, undefined as unknown as number]) {
      expect(finestZoomOfPeaks(128, bad, 44100)).toBe(128);
      expect(finestZoomOfPeaks(128, 48000, bad)).toBe(128);
    }
  });

  it('is the first zoom that needs no finer peaks than there are', () => {
    expect(finestZoomOfPeaks(128, 48000, 44100)).toBe(140);
    const rates = [8000, 22050, 44100, 48000, 88200, 96000, 192000];
    for (const view of rates) {
      for (const peaks of rates) {
        for (const scale of [1, 8, 128, 256, 1000]) {
          const zoom = finestZoomOfPeaks(scale, view, peaks);
          expect(peaksScaleAtZoom(zoom, view, peaks)).toBeGreaterThanOrEqual(scale);
          expect(((zoom - 1) * peaks) / view).toBeLessThan(scale);
        }
      }
    }
  });
});

describe('peaks of one sample each', () => {
  const samples = { scale: 1, sample_rate: 48000 };

  it('reach every zoom, below 1 sample per pixel too: nothing is finer', () => {
    expect(peaksReachZoom(samples, 0.5, 48000)).toBe(true);
    expect(peaksReachZoom({ ...samples, scale: 2 }, 1, 48000)).toBe(false);
    const view = { samplesPerPixel: 0.5, viewRate: 48000, regeneratePeaks: true };
    expect(wantsGeneratedPeaks(samples, view)).toBe(false);
    expect(peaksToDraw(samples, undefined, view)).toBe(samples);
  });
});
