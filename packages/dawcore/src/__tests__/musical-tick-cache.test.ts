import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('@waveform-playlist/core', async () => {
  const actual = await vi.importActual('@waveform-playlist/core');
  return {
    ...actual,
    computeMusicalTicks: vi.fn((params) => ({
      ticks: [],
      pixelsPerQuarterNote: 960 / params.ticksPerPixel,
    })),
  };
});

import { getCachedMusicalTicks, clearMusicalTickCache } from '../utils/musical-tick-cache';
import { computeMusicalTicks } from '@waveform-playlist/core';

describe('getCachedMusicalTicks', () => {
  beforeEach(() => {
    clearMusicalTickCache();
    vi.mocked(computeMusicalTicks).mockClear();
  });

  const params = {
    meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
    ticksPerPixel: 4,
    startPixel: 0,
    endPixel: 1000,
    ppqn: 960,
  };

  it('calls computeMusicalTicks on first call', () => {
    getCachedMusicalTicks(params);
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
  });

  it('returns cached result on same params', () => {
    const a = getCachedMusicalTicks(params);
    const b = getCachedMusicalTicks(params);
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
    expect(a).toBe(b);
  });

  it('recomputes on changed ticksPerPixel', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, ticksPerPixel: 8 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on changed startPixel', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, startPixel: 500 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on changed endPixel', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, endPixel: 2000 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on changed meterEntries numerator', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, meterEntries: [{ tick: 0, numerator: 3, denominator: 4 }] });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on changed meterEntries denominator', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, meterEntries: [{ tick: 0, numerator: 4, denominator: 8 }] });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on changed ppqn', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, ppqn: 480 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('treats undefined ppqn the same as 960', () => {
    const withExplicit = { ...params, ppqn: 960 };
    const withUndefined = {
      meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
      ticksPerPixel: 4,
      startPixel: 0,
      endPixel: 1000,
    };
    getCachedMusicalTicks(withExplicit);
    getCachedMusicalTicks(withUndefined);
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
  });

  it('recomputes after a call with startPixel 0 when the next starts at 5000', () => {
    getCachedMusicalTicks(params);
    getCachedMusicalTicks({ ...params, startPixel: 5000, endPixel: 6000 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on a changed labelCharWidth', () => {
    getCachedMusicalTicks({ ...params, labelCharWidth: 7 });
    getCachedMusicalTicks({ ...params, labelCharWidth: 7 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
    getCachedMusicalTicks({ ...params, labelCharWidth: 14 });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('recomputes on a different pixelOf, and not on the same one', () => {
    const roundTo = (tick: number) => Math.round(tick / 4);
    const floorTo = (tick: number) => Math.floor(tick / 4);
    getCachedMusicalTicks({ ...params, pixelOf: roundTo });
    getCachedMusicalTicks({ ...params, pixelOf: roundTo });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
    getCachedMusicalTicks({ ...params, pixelOf: floorTo });
    expect(computeMusicalTicks).toHaveBeenCalledTimes(2);
  });

  it('does not mutate the input meterEntries array', () => {
    const entries = [{ tick: 0, numerator: 4, denominator: 4 }];
    getCachedMusicalTicks({ ...params, meterEntries: entries });
    expect(entries).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
  });
});

describe('<daw-ruler> and <daw-grid> share one cache entry', () => {
  beforeEach(() => {
    clearMusicalTickCache();
    vi.mocked(computeMusicalTicks).mockClear();
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('computes the ticks once for a ruler and a grid at the same range and zoom', async () => {
    await import('../elements/daw-ruler');
    await import('../elements/daw-grid');
    const shared = {
      ticksPerPixel: 24,
      meterEntries: [{ tick: 0, numerator: 3, denominator: 4 }],
      ppqn: 960,
      visibleStart: 1000,
      visibleEnd: 2500,
    };
    const ruler = Object.assign(document.createElement('daw-ruler'), shared, {
      scaleMode: 'beats' as const,
      totalWidth: 5000,
    });
    const grid = Object.assign(document.createElement('daw-grid'), shared, {
      meterEntries: [{ tick: 0, numerator: 3, denominator: 4 }],
      scaleMode: 'beats' as const,
      length: 5000,
    });
    document.body.append(ruler, grid);
    await ruler.updateComplete;
    await grid.updateComplete;
    expect(computeMusicalTicks).toHaveBeenCalledTimes(1);
    expect(vi.mocked(computeMusicalTicks).mock.calls[0][0]).toMatchObject({
      startPixel: 1000,
      endPixel: 3000,
    });
  });
});
