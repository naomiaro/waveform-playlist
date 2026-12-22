import { describe, it, expect } from 'vitest';
import { finestZoomOfPeaks, fitPeaksToWidth, peaksScaleAtZoom } from '../peaksScale';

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
