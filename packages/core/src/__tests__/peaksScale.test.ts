import { describe, it, expect } from 'vitest';
import { finestZoomOfPeaks, peaksScaleAtZoom } from '../peaksScale';

describe('peaksScaleAtZoom', () => {
  it('scales the zoom by the peaks rate over the view rate, to a whole number', () => {
    expect(peaksScaleAtZoom(480, 48000, 44100)).toBe(441);
    expect(peaksScaleAtZoom(1024, 48000, 44100)).toBe(941);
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
