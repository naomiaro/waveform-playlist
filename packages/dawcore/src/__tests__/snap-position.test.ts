import { describe, it, expect } from 'vitest';
import {
  isSnapping,
  snapSecondsAt,
  snapTickAt,
  type SnapHost,
} from '../interactions/snap-position';

/** 48000 Hz, 960 PPQN at 120 bpm (1920 ticks a second), 4/4. */
function host(overrides: Partial<SnapHost> = {}): SnapHost {
  return {
    snapTo: 'off',
    scaleMode: 'temporal',
    effectiveSampleRate: 48000,
    samplesPerPixel: 1024,
    ticksPerPixel: 4,
    ppqn: 960,
    _meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
    _secondsToTicks: (seconds) => seconds * 1920,
    _ticksToSeconds: (ticks) => ticks / 1920,
    ...overrides,
  };
}

describe('isSnapping', () => {
  it('is false for off, null and an unknown value', () => {
    expect(isSnapping(host())).toBe(false);
    expect(isSnapping(host({ snapTo: null as never }))).toBe(false);
    expect(isSnapping(host({ snapTo: 'nope' as never }))).toBe(false);
    expect(isSnapping(host({ snapTo: 'beat' }))).toBe(true);
  });
});

describe('snapSecondsAt', () => {
  it('snaps seconds to a time unit in time mode', () => {
    expect(snapSecondsAt(host({ snapTo: 'centisecond' }), 1.234)).toBeCloseTo(1.23, 12);
  });

  it('snaps to beats in time mode through the tempo', () => {
    expect(snapSecondsAt(host({ snapTo: 'beat' }), 1.3)).toBe(1.5);
  });

  it('snaps a time unit in beats mode in seconds, not through ticks', () => {
    const rounding = host({
      scaleMode: 'beats',
      snapTo: 'millisecond',
      _secondsToTicks: (seconds) => Math.round(seconds * 1920),
    });
    // 1.2343 s: a round trip through whole ticks would land on 1.234375.
    expect(snapSecondsAt(rounding, 1.2343, 2369.856)).toBeCloseTo(1.234, 12);
  });

  it('snaps a musical value in beats mode from the tick given', () => {
    expect(snapSecondsAt(host({ scaleMode: 'beats', snapTo: 'beat' }), 1.3, 2496)).toBe(1.5);
  });

  it('smart follows the time ruler in time mode (1 s at 1024 samples per pixel)', () => {
    expect(snapSecondsAt(host({ snapTo: 'smart' }), 1.3)).toBe(1);
  });

  it('lands on the line under tempo callbacks that round to whole ticks (0.3 tick past a beat)', () => {
    const perSecond = (126 * 960) / 60;
    const rounding = {
      _secondsToTicks: (seconds: number) => Math.round(seconds * perSecond),
      _ticksToSeconds: (ticks: number) => ticks / perSecond,
    };
    const input = 7680.3 / perSecond;
    const line = 7680 / perSecond;
    expect(Object.is(snapSecondsAt(host({ snapTo: 'beat', ...rounding }), input), line)).toBe(true);
    expect(Object.is(snapSecondsAt(host({ snapTo: '1/16', ...rounding }), input), line)).toBe(true);
  });

  it('leaves the time exactly where there is no grid, under rounding tempo callbacks', () => {
    const perSecond = (126 * 960) / 60;
    const noGrid = host({
      snapTo: 'beat',
      _meterEntries: [{ tick: 0, numerator: 4, denominator: 0 }],
      _secondsToTicks: (seconds) => Math.round(seconds * perSecond),
      _ticksToSeconds: (ticks) => ticks / perSecond,
    });
    expect(Object.is(snapSecondsAt(noGrid, 0.12345), 0.12345)).toBe(true);
    expect(
      Object.is(snapSecondsAt({ ...noGrid, scaleMode: 'beats', snapTo: 'smart' }, 0.12345), 0.12345)
    ).toBe(true);
  });

  it('leaves the time for off and an unknown value', () => {
    expect(snapSecondsAt(host(), 1.234)).toBe(1.234);
    expect(snapSecondsAt(host({ snapTo: 'nope' as never }), 1.234)).toBe(1.234);
  });
});

describe('snapTickAt', () => {
  const tempo = {
    secondsToTicks: (seconds: number) => seconds * 1920,
    ticksToSeconds: (ticks: number) => ticks / 1920,
  };

  it('snaps a musical value in ticks', () => {
    expect(snapTickAt(host({ snapTo: 'beat' }), 1000, tempo)).toBe(960);
  });

  it('snaps a time unit through seconds and back to a tick', () => {
    // 2369.7 ticks is 1.23422 s; the nearest millisecond is 1.234 s, tick 2369.28.
    expect(snapTickAt(host({ snapTo: 'millisecond' }), 2369.7, tempo)).toBeCloseTo(2369.28, 9);
  });

  it('gives a whole tick under rounding tempo callbacks', () => {
    const rounding = {
      ...tempo,
      secondsToTicks: (seconds: number) => Math.round(seconds * 1920),
    };
    expect(snapTickAt(host({ snapTo: 'millisecond' }), 2369.7, rounding)).toBe(2369);
  });

  it('leaves the tick for an unknown value', () => {
    expect(snapTickAt(host({ snapTo: 'nope' as never }), 1000, tempo)).toBe(1000);
  });
});
