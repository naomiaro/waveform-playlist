import { describe, it, expect } from 'vitest';
import {
  computeTimeTicks,
  formatRulerTime,
  timeRulerSteps,
  type RulerStep,
  type TimeTick,
  type TimeTickParams,
} from '../utils/timeRuler';
import { estimateLabelWidth } from '../utils/rulerLabels';

/** The smallest pixels-per-second of each row of the table, and two below the last row. */
const ROW_THRESHOLDS = [
  6_400_000,
  2_800_000,
  640_000,
  280_000,
  56_000,
  32_000,
  7_600,
  5_600,
  2_800,
  720,
  560,
  240,
  64,
  56,
  24,
  4.8,
  2.4,
  1.6,
  32 / 30,
  28 / 30,
  22 / 60,
  24 / 300,
  24 / 600,
  24 / 900,
  32 / 1800,
  24 / 1800,
  24 / 3600,
  24 / 21600,
  24 / 86400 / 3,
  24 / 86400 / 1000,
];

const RATE = 48000;

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

function seconds(step: RulerStep): number {
  return step.num / step.den;
}

/** Deterministic pseudo-random numbers in [0, 1) (mulberry32). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function labelled(ticks: TimeTick[]): TimeTick[] {
  return ticks.filter((tick) => tick.label !== undefined);
}

/** Every drawn label ends before the next drawn label starts. */
function expectNoCollisions(ticks: TimeTick[], charWidth = 7): void {
  const drawn = labelled(ticks);
  for (let i = 1; i < drawn.length; i++) {
    const left = drawn[i - 1];
    const gap = drawn[i].pixel - left.pixel;
    if (gap < estimateLabelWidth(left.label!, charWidth)) {
      throw new Error(
        `'${left.label}' at ${left.pixel} collides with '${drawn[i].label}' at ${drawn[i].pixel}`
      );
    }
  }
}

function timed<T>(run: () => T): { result: T; ms: number } {
  const started = performance.now();
  const result = run();
  return { result, ms: performance.now() - started };
}

describe('formatRulerTime', () => {
  it('prints minutes and seconds below an hour, with the fraction after them', () => {
    expect(formatRulerTime(0, 0)).toBe('0:00');
    expect(formatRulerTime(2.5, 1)).toBe('0:02.5');
    expect(formatRulerTime(75.5, 1)).toBe('1:15.5');
    expect(formatRulerTime(150, 0)).toBe('2:30');
  });

  it('prints hours from one hour, and keeps counting them past a day', () => {
    expect(formatRulerTime(3725.5, 1)).toBe('1:02:05.5');
    expect(formatRulerTime(604800, 0)).toBe('168:00:00');
  });

  it('rounds to the digits before choosing the format', () => {
    expect(formatRulerTime(0.0025, 4)).toBe('0:00.0025');
    expect(formatRulerTime(3599.96, 1)).toBe('1:00:00.0');
  });

  it('prints huge hours as an integer, never in exponent notation', () => {
    const text = formatRulerTime(1e300, 0);
    expect(text).toMatch(/^\d+:\d\d:\d\d$/);
    expect(text).not.toContain('e');
  });

  it('is empty for seconds that are not a finite number of 0 or more', () => {
    expect(formatRulerTime(Infinity, 0)).toBe('');
    expect(formatRulerTime(-Infinity, 0)).toBe('');
    expect(formatRulerTime(NaN, 0)).toBe('');
    expect(formatRulerTime(-2.5, 1)).toBe('');
    expect(formatRulerTime(-0.001, 0)).toBe('');
  });

  it('is empty for digits that are not a whole number from 0 to 20', () => {
    expect(formatRulerTime(1.5, 0.5)).toBe('');
    expect(formatRulerTime(0, 400)).toBe('');
    expect(formatRulerTime(0, 21)).toBe('');
    expect(formatRulerTime(0, -1)).toBe('');
    expect(formatRulerTime(0, NaN)).toBe('');
    expect(formatRulerTime(0, Infinity)).toBe('');
  });

  it('formats the edges of its domain', () => {
    expect(formatRulerTime(0, 0)).toBe('0:00');
    expect(formatRulerTime(-0, 0)).toBe('0:00');
    expect(formatRulerTime(0, 20)).toBe(`0:00.${'0'.repeat(20)}`);
  });
});

describe('timeRulerSteps', () => {
  it('picks the row of the zoom', () => {
    expect(timeRulerSteps(48000 / 1024)).toEqual({
      major: { num: 30, den: 1 },
      minor: { num: 5, den: 1 },
      minorMinor: { num: 1, den: 1 },
      digits: 0,
    });
    expect(timeRulerSteps(48000 / 256)?.minorMinor).toEqual({ num: 1, den: 2 });
    expect(timeRulerSteps(48000 / 2048)?.minorMinor).toEqual({ num: 5, den: 1 });
  });

  it('stores reduced fractions, with major and minor whole multiples of minorMinor', () => {
    for (const threshold of ROW_THRESHOLDS) {
      const steps = timeRulerSteps(threshold)!;
      for (const step of [steps.major, steps.minor, steps.minorMinor]) {
        expect(Number.isInteger(step.num) && step.num > 0).toBe(true);
        expect(Number.isInteger(step.den) && step.den > 0).toBe(true);
        expect(gcd(step.num, step.den)).toBe(1);
      }
      const mm = steps.minorMinor;
      for (const step of [steps.major, steps.minor]) {
        expect((step.num * mm.den) % (step.den * mm.num)).toBe(0);
      }
    }
  });

  it('keeps every minorMinor gap at 22 px or more at its row threshold, 24 px on a day row', () => {
    for (const threshold of ROW_THRESHOLDS) {
      const steps = timeRulerSteps(threshold)!;
      const isDayRow = threshold < 24 / 21600;
      const minGap = isDayRow ? 24 : 22;
      expect(seconds(steps.minorMinor) * threshold).toBeGreaterThanOrEqual(minGap - 1e-9);
    }
  });

  it('is null unless pixels per second is a finite number above 0', () => {
    expect(timeRulerSteps(0)).toBeNull();
    expect(timeRulerSteps(-1)).toBeNull();
    expect(timeRulerSteps(NaN)).toBeNull();
    expect(timeRulerSteps(Infinity)).toBeNull();
  });

  it('doubles a whole number of days below the last row', () => {
    const day = 86400;
    expect(timeRulerSteps(24 / day / 3)).toEqual({
      major: { num: 16 * day, den: 1 },
      minor: { num: 8 * day, den: 1 },
      minorMinor: { num: 4 * day, den: 1 },
      digits: 0,
    });
  });

  it('is null when the days would not be a finite number of seconds', () => {
    expect(timeRulerSteps(1e-320)).toBeNull();
    // f = 2^1015: below 2^1023, but 4f days of seconds is above the largest double.
    expect(timeRulerSteps(1e-309)).toBeNull();
    expect(timeRulerSteps(25 / 86400 / 2 ** 1000)?.minorMinor).toEqual({
      num: 2 ** 1000 * 86400,
      den: 1,
    });
  });
});

describe('computeTimeTicks', () => {
  it('draws the last seconds of a 28 h file at 600 samples per pixel', () => {
    const ticks = computeTimeTicks({
      samplesPerPixel: 600,
      sampleRate: RATE,
      width: 8_064_000,
      startPixel: 8_063_000,
      endPixel: 8_064_000,
    });
    expect(ticks).toContainEqual(
      expect.objectContaining({ pixel: 8_063_600, type: 'major', label: '27:59:55' })
    );
    for (const tick of ticks) {
      expect(tick.pixel).toBeGreaterThanOrEqual(8_063_000);
      expect(tick.pixel).toBeLessThan(8_064_000);
    }
    expect(ticks.length).toBeGreaterThanOrEqual(24);
    expect(ticks.length).toBeLessThanOrEqual(26);
  });

  it('draws the start of a 1e300 s timeline quickly', () => {
    const { result, ms } = timed(() =>
      computeTimeTicks({
        samplesPerPixel: 1024,
        sampleRate: RATE,
        width: Math.ceil((1e300 * RATE) / 1024),
        startPixel: 0,
        endPixel: 1000,
      })
    );
    expect(ms).toBeLessThan(50);
    expect(result[0]).toMatchObject({ pixel: 0, type: 'major', label: '0:00' });
  });

  it('draws a 1e300 s timeline one pixel wide quickly', () => {
    const samplesPerPixel = 1e305;
    const { result, ms } = timed(() =>
      computeTimeTicks({
        samplesPerPixel,
        sampleRate: RATE,
        width: Math.ceil((1e300 * RATE) / samplesPerPixel),
        startPixel: 0,
        endPixel: 1000,
      })
    );
    expect(ms).toBeLessThan(50);
    expect(result).toEqual([{ pixel: 0, seconds: 0, type: 'major', label: '0:00' }]);
  });

  it('labels a tick with its own time, also when the minor step has a fraction', () => {
    const params = { sampleRate: RATE, width: 100_000, startPixel: 0, endPixel: 2000 };
    const fraction = computeTimeTicks({ ...params, samplesPerPixel: 48000 / 60 });
    expect(fraction).toContainEqual(expect.objectContaining({ type: 'minor', label: '0:02.5' }));
    const halfMinute = computeTimeTicks({ ...params, samplesPerPixel: 48000 });
    expect(halfMinute).toContainEqual(expect.objectContaining({ type: 'minor', label: '2:30' }));
  });

  it('puts every tick on the exact floor of its integer division', () => {
    const next = random(1132);
    const rates = [8000, 22050, 44100, 48000, 96000];
    for (let n = 0; n < 2000; n++) {
      const sampleRate = rates[Math.floor(next() * rates.length)];
      const samplesPerPixel = Math.floor(2 ** (next() * 20));
      const { minorMinor: mm } = timeRulerSteps(sampleRate / samplesPerPixel)!;
      const kMax = Math.floor(Number.MAX_SAFE_INTEGER / (mm.num * sampleRate));
      const k = Math.floor(next() * Math.min(kMax, 1e12));
      const expected = Number(
        (BigInt(k) * BigInt(mm.num) * BigInt(sampleRate)) /
          (BigInt(mm.den) * BigInt(samplesPerPixel))
      );
      const ticks = computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: expected + 1,
        startPixel: expected,
        endPixel: expected + 1,
      });
      expect(ticks).toHaveLength(1);
      expect(ticks[0].pixel).toBe(expected);
      expect(ticks[0].seconds).toBe((k * mm.num) / mm.den);
    }
  });

  it('gives the same ticks in 1000 px chunks as in one call', () => {
    for (const samplesPerPixel of [1024, 600, 128]) {
      const base = { samplesPerPixel, sampleRate: RATE, width: 20_000 };
      const whole = computeTimeTicks({ ...base, startPixel: 0, endPixel: 20_000 });
      const chunks: TimeTick[] = [];
      for (let start = 0; start < 20_000; start += 1000) {
        chunks.push(...computeTimeTicks({ ...base, startPixel: start, endPixel: start + 1000 }));
      }
      expect(chunks).toEqual(whole);
    }
  });

  it('never lets a drawn label reach the next one, at any row or start time', () => {
    for (const pixelsPerSecond of ROW_THRESHOLDS) {
      const steps = timeRulerSteps(pixelsPerSecond)!;
      const majorGap = seconds(steps.major) * pixelsPerSecond;
      for (const start of [0, 3599, 359_999, 3.6e8]) {
        const startPixel = Math.floor(start * pixelsPerSecond);
        const endPixel = startPixel + Math.ceil(6 * majorGap);
        const ticks = computeTimeTicks({
          samplesPerPixel: RATE / pixelsPerSecond,
          sampleRate: RATE,
          width: endPixel + 1,
          startPixel,
          endPixel,
        });
        const majors = labelled(ticks).filter((tick) => tick.type === 'major');
        expect(majors.length).toBeGreaterThanOrEqual(2);
        expectNoCollisions(ticks);
      }
    }
  });

  it('spaces major labels out by powers of two of majors, counted from time 0', () => {
    // 1024 samples per pixel: majors every 30 s, 1406.25 px apart. At 300 px a
    // character '9:30' (1208 px) fits one gap and '10:00' (1508 px) needs two.
    const ticks = computeTimeTicks({
      samplesPerPixel: 1024,
      sampleRate: RATE,
      width: 100_000,
      startPixel: Math.floor((500 * RATE) / 1024),
      endPixel: Math.floor((700 * RATE) / 1024),
      labelCharWidth: 300,
    });
    const majors = ticks.filter((tick) => tick.type === 'major');
    expect(majors.map((tick) => tick.label)).toEqual([
      '8:30',
      '9:00',
      '9:30',
      '10:00',
      undefined,
      '11:00',
      undefined,
    ]);
    expectNoCollisions(ticks, 300);
  });

  it('returns each tick once past 2^53 ticks, where an index stops advancing by one', () => {
    const startPixel = Math.floor(2 ** 54 * (RATE / 1024));
    const ticks = computeTimeTicks({
      samplesPerPixel: 1024,
      sampleRate: RATE,
      width: 2 ** 80,
      startPixel,
      endPixel: startPixel + 5000,
    });
    expect(ticks.length).toBeGreaterThan(0);
    expect(new Set(ticks.map((tick) => tick.seconds)).size).toBe(ticks.length);
  });

  it('draws fewer labels for enlarged text, each still fitting', () => {
    let total7 = 0;
    let total14 = 0;
    for (const start of [0, 3599, 359_999, 3.6e8, 3.6e13]) {
      const startPixel = Math.floor((start * RATE) / 1024);
      const params: TimeTickParams = {
        samplesPerPixel: 1024,
        sampleRate: RATE,
        width: startPixel + 20_001,
        startPixel,
        endPixel: startPixel + 20_000,
      };
      const at7 = labelled(computeTimeTicks({ ...params, labelCharWidth: 7 }));
      const at14 = computeTimeTicks({ ...params, labelCharWidth: 14 });
      expect(labelled(at14).length).toBeLessThanOrEqual(at7.length);
      const minorGap = (5 * RATE) / 1024;
      for (const tick of labelled(at14)) {
        if (tick.type === 'minor') {
          expect(estimateLabelWidth(tick.label!, 14)).toBeLessThanOrEqual(minorGap);
        }
      }
      expectNoCollisions(at14, 14);
      total7 += at7.length;
      total14 += labelled(at14).length;
    }
    expect(total14).toBeLessThan(total7);
  });

  it('treats a label character width that is not a finite number above 0 as 7', () => {
    // 24 px a second: minor labels 120 px apart. At 3.6e11 s they fit at 7 px a
    // character (15 characters, 113 px); at 3.6e13 s they do not (17, 127 px).
    const ticksFor = (labelCharWidth?: number) =>
      [3.6e11, 3.6e13].flatMap((start) =>
        computeTimeTicks({
          samplesPerPixel: 2000,
          sampleRate: RATE,
          width: 1e16,
          startPixel: start * 24,
          endPixel: start * 24 + 5000,
          labelCharWidth,
        })
      );
    const at7 = ticksFor(7);
    const minorLabels = labelled(at7).filter((tick) => tick.type === 'minor');
    expect(minorLabels.some((tick) => tick.seconds < 3.6e12)).toBe(true);
    expect(minorLabels.some((tick) => tick.seconds > 3.6e12)).toBe(false);
    expect(ticksFor()).toEqual(at7);
    for (const labelCharWidth of [0, -1, NaN, Infinity]) {
      expect(ticksFor(labelCharWidth)).toEqual(at7);
    }
  });

  it('draws the tick at 35,998 s of a 10 hour timeline at 128 samples per pixel', () => {
    const pixel = Math.floor((35998 * RATE) / 128);
    const ticks = computeTimeTicks({
      samplesPerPixel: 128,
      sampleRate: RATE,
      width: Math.ceil((36000 * RATE) / 128),
      startPixel: pixel - 500,
      endPixel: pixel + 500,
    });
    expect(ticks).toContainEqual(expect.objectContaining({ pixel, seconds: 35998 }));
  });

  it('is empty for a width, zoom or rate that is not a finite number above 0', () => {
    const base: TimeTickParams = {
      samplesPerPixel: 1024,
      sampleRate: RATE,
      width: 10_000,
      startPixel: 0,
      endPixel: 10_000,
    };
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(computeTimeTicks({ ...base, width: bad })).toEqual([]);
      expect(computeTimeTicks({ ...base, samplesPerPixel: bad })).toEqual([]);
      expect(computeTimeTicks({ ...base, sampleRate: bad })).toEqual([]);
    }
  });

  it('is empty for a visible bound that is not a finite number', () => {
    const base: TimeTickParams = {
      samplesPerPixel: 1024,
      sampleRate: RATE,
      width: 10_000,
      startPixel: 0,
      endPixel: 10_000,
    };
    for (const bad of [NaN, Infinity, -Infinity]) {
      expect(computeTimeTicks({ ...base, startPixel: bad })).toEqual([]);
      expect(computeTimeTicks({ ...base, endPixel: bad })).toEqual([]);
    }
  });

  it('clamps the range to the timeline', () => {
    const ticks = computeTimeTicks({
      samplesPerPixel: 1024,
      sampleRate: RATE,
      width: 500,
      startPixel: -300,
      endPixel: 800,
    });
    expect(ticks[0]).toMatchObject({ pixel: 0, seconds: 0 });
    expect(ticks.every((tick) => tick.pixel >= 0 && tick.pixel < 500)).toBe(true);
    expect(ticks.map((tick) => tick.pixel)).toEqual(
      [...ticks.map((tick) => tick.pixel)].sort((a, b) => a - b)
    );
  });
});
