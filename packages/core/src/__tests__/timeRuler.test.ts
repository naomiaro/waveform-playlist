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
import { clipTimelineSamples } from '../clipTime';
import { snapSampleToStep } from '../utils/snap';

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

/** A rate at which every row's minorMinor is one sample or more (1/200000 s is one sample). */
const FINE_RATE = 200_000;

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

  it('prints the digits of the double itself where seconds × 10^digits passes the safe integers', () => {
    expect(formatRulerTime(1.5, 16)).toBe('0:01.5000000000000000');
    expect(formatRulerTime(10.5, 15)).toBe('0:10.500000000000000');
    expect(formatRulerTime(1e12 + 0.5, 4)).toBe('277777777:46:40.5000');
    // 0.1 is 0.1000000000000000055511151231257827… as a double.
    expect(formatRulerTime(0.1, 20)).toBe('0:00.10000000000000000555');
    // 2^53 + 2 seconds: whole seconds exact, as BigInt hours, minutes and seconds.
    expect(formatRulerTime(2 ** 53 + 2, 0)).toBe('2501999792983:36:34');
    // Rounded half up from the exact value: …0055511… at 18 digits ends in 6.
    expect(formatRulerTime(0.1, 18)).toBe('0:00.100000000000000006');
    expect(formatRulerTime(Number.MIN_VALUE, 20)).toBe('0:00.00000000000000000000');
  });

  it('prints the exact minutes and seconds of a huge time', () => {
    // 1e300 as a double is an integer; its hours, minutes and seconds are its own.
    const exact = BigInt(1e300);
    const expected = `${exact / 3600n}:${String((exact % 3600n) / 60n).padStart(2, '0')}:${String(exact % 60n).padStart(2, '0')}`;
    expect(formatRulerTime(1e300, 0)).toBe(expected);
    expect(formatRulerTime(1e300, 2)).toBe(`${expected}.00`);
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
    expect(timeRulerSteps(48000 / 1024, 48000)).toEqual({
      major: { num: 30, den: 1 },
      minor: { num: 5, den: 1 },
      minorMinor: { num: 1, den: 1 },
      digits: 0,
    });
    expect(timeRulerSteps(48000 / 256, 48000)?.minorMinor).toEqual({ num: 1, den: 2 });
    expect(timeRulerSteps(48000 / 2048, 48000)?.minorMinor).toEqual({ num: 5, den: 1 });
  });

  it('stores reduced fractions, with major and minor whole multiples of minorMinor', () => {
    for (const threshold of ROW_THRESHOLDS) {
      const steps = timeRulerSteps(threshold, FINE_RATE)!;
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
      const steps = timeRulerSteps(threshold, FINE_RATE)!;
      const isDayRow = threshold < 24 / 21600;
      const minGap = isDayRow ? 24 : 22;
      expect(seconds(steps.minorMinor) * threshold).toBeGreaterThanOrEqual(minGap - 1e-9);
    }
  });

  it('is null unless pixels per second and the rate are finite numbers above 0', () => {
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(timeRulerSteps(bad, RATE)).toBeNull();
      expect(timeRulerSteps(100, bad)).toBeNull();
    }
  });

  it('never gives a minorMinor step under one sample: zoomed in further, it keeps the finest that is', () => {
    // 1/100000 s is under a sample at 44.1, 48 and 96 kHz, 1/200000 s at 192 kHz.
    const cases: Array<[number, number, RulerStep]> = [
      [44100, 2_800_000, { num: 1, den: 20_000 }],
      [48000, 2_800_000, { num: 1, den: 20_000 }],
      [96000, 2_800_000, { num: 1, den: 20_000 }],
      [192000, 6_400_000, { num: 1, den: 100_000 }],
    ];
    for (const [sampleRate, switchAt, finest] of cases) {
      // Just below the switch the table's own row is that step; at and past it too.
      expect(timeRulerSteps(switchAt * 0.999, sampleRate)?.minorMinor).toEqual(finest);
      for (const pixelsPerSecond of [switchAt, switchAt * 4, 1e12]) {
        const steps = timeRulerSteps(pixelsPerSecond, sampleRate)!;
        expect(steps.minorMinor).toEqual(finest);
        expect((finest.num * sampleRate) / finest.den).toBeGreaterThanOrEqual(1);
      }
    }
  });

  it('takes a step of exactly one sample, and the next coarser row below one', () => {
    expect(timeRulerSteps(6_400_000, 200_000)?.minorMinor).toEqual({ num: 1, den: 200_000 });
    expect(timeRulerSteps(6_400_000, 199_999)?.minorMinor).toEqual({ num: 1, den: 100_000 });
    expect(timeRulerSteps(640_000, 20_000)?.minorMinor).toEqual({ num: 1, den: 20_000 });
    expect(timeRulerSteps(640_000, 19_999)?.minorMinor).toEqual({ num: 1, den: 10_000 });
  });

  it('doubles days until a step is one sample or more at a very low rate', () => {
    // At 1e-6 Hz a sample is 1e6 s: no row reaches it, and 16 days (1,382,400 s) is
    // the first power of two of days that does.
    const day = 86400;
    expect(timeRulerSteps(1, 1e-6)?.minorMinor).toEqual({ num: 16 * day, den: 1 });
    expect(timeRulerSteps(1, 1 / (16 * day))?.minorMinor).toEqual({ num: 16 * day, den: 1 });
  });

  it('doubles a whole number of days below the last row', () => {
    const day = 86400;
    expect(timeRulerSteps(24 / day / 3, RATE)).toEqual({
      major: { num: 16 * day, den: 1 },
      minor: { num: 8 * day, den: 1 },
      minorMinor: { num: 4 * day, den: 1 },
      digits: 0,
    });
  });

  it('is null when the days would not be a finite number of seconds', () => {
    expect(timeRulerSteps(1e-320, RATE)).toBeNull();
    // f = 2^1015: below 2^1023, but 4f days of seconds is above the largest double.
    expect(timeRulerSteps(1e-309, RATE)).toBeNull();
    expect(timeRulerSteps(25 / 86400 / 2 ** 1000, RATE)?.minorMinor).toEqual({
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

  it('draws the end of a 1e300 s timeline, past where the clip-time grid overflows', () => {
    // 1e300 s in 1e9 px: tick times near 1e300 s are far past the clip-time
    // range (their grid units would overflow to Infinity), and still drawn.
    const ticks = computeTimeTicks({
      samplesPerPixel: (1e300 * RATE) / 1e9,
      sampleRate: RATE,
      width: 1e9,
      startPixel: 1e9 - 5000,
      endPixel: 1e9,
    });
    expect(ticks.length).toBeGreaterThan(10);
    expect(ticks.every((tick) => tick.pixel >= 1e9 - 5000 && tick.pixel < 1e9)).toBe(true);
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

  it('puts every tick on the floor of its nearest sample over the zoom', () => {
    const next = random(1132);
    const rates = [8000, 22050, 44100, 48000, 96000];
    for (let n = 0; n < 2000; n++) {
      const sampleRate = rates[Math.floor(next() * rates.length)];
      const samplesPerPixel = Math.floor(2 ** (next() * 20));
      const { minorMinor: mm } = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)!;
      const kMax = Math.floor(Number.MAX_SAFE_INTEGER / (mm.num * sampleRate));
      const k = Math.floor(next() * Math.min(kMax, 1e12));
      // round(k * num * rate / den), ties up, then the floor over the zoom: in integers.
      const twice = 2n * BigInt(k) * BigInt(mm.num) * BigInt(sampleRate);
      const sample = (twice + BigInt(mm.den)) / (2n * BigInt(mm.den));
      const expected = Number(sample / BigInt(samplesPerPixel));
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

  it('draws each tick at the pixel of a clip starting at its time, and of a snap to it', () => {
    // 44100 Hz, 5 samples per pixel: the minorMinor step is 1/200 s, 220.5 samples.
    const sampleRate = 44100;
    const samplesPerPixel = 5;
    const { minorMinor: step } = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)!;
    expect(step).toEqual({ num: 1, den: 200 });
    const ticks = computeTimeTicks({
      samplesPerPixel,
      sampleRate,
      width: 50_000,
      startPixel: 0,
      endPixel: 50_000,
    });
    expect(ticks.length).toBeGreaterThanOrEqual(1000);
    for (const tick of ticks) {
      const clip = clipTimelineSamples({ start: tick.seconds, duration: 1 }, sampleRate);
      expect(tick.pixel).toBe(Math.floor(clip.startSample / samplesPerPixel));
      const snapped = snapSampleToStep(tick.seconds * sampleRate, step, sampleRate);
      expect(tick.pixel).toBe(Math.floor(snapped / samplesPerPixel));
    }
    // 0:00.045 is sample 1984.5, which rounds to 1985: pixel 397, where the
    // exact position (1984.5 / 5 = 396.9) gave 396.
    expect(ticks).toContainEqual(expect.objectContaining({ seconds: 9 / 200, pixel: 397 }));
  });

  it('matches the clip and the snap pixel at random rates, zooms and ranges', () => {
    const next = random(9);
    const rates = [8000, 22050, 44100, 48000, 88200, 96000, 192000];
    let checked = 0;
    for (let n = 0; n < 3000; n++) {
      const sampleRate = rates[Math.floor(next() * rates.length)];
      const samplesPerPixel = Math.floor(2 ** (next() * 12));
      const step = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)!.minorMinor;
      // Up to 2^21 s, inside the clip-time limit (2^22 s).
      const lastPixel = Math.floor((2 ** 21 * sampleRate) / samplesPerPixel);
      const startPixel = Math.floor(next() * lastPixel);
      const ticks = computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: lastPixel + 1000,
        startPixel,
        endPixel: startPixel + 1000,
      });
      for (const tick of ticks) {
        const clip = clipTimelineSamples({ start: tick.seconds, duration: 1 }, sampleRate);
        const snapped = snapSampleToStep(tick.seconds * sampleRate, step, sampleRate);
        if (
          tick.pixel !== Math.floor(clip.startSample / samplesPerPixel) ||
          tick.pixel !== Math.floor(snapped / samplesPerPixel)
        ) {
          throw new Error(
            `${tick.seconds} s at ${sampleRate} Hz, ${samplesPerPixel} spp: tick ${tick.pixel}, ` +
              `clip ${clip.startSample}, snap ${snapped}`
          );
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(30_000);
  });

  it('keeps the exact pixel at 48000 Hz from 1 sample per pixel, where every step is whole samples', () => {
    for (const samplesPerPixel of [1, 3, 7, 128, 441, 1000, 4096]) {
      const { num, den } = timeRulerSteps(RATE / samplesPerPixel, RATE)!.minorMinor;
      for (const startPixel of [0, 123_456, 98_765_432]) {
        const endPixel = startPixel + 3000;
        const ticks = computeTimeTicks({
          samplesPerPixel,
          sampleRate: RATE,
          width: endPixel,
          startPixel,
          endPixel,
        });
        const old: number[] = [];
        const tickPx = (num * RATE) / (den * samplesPerPixel);
        for (let k = Math.floor(startPixel / tickPx) - 1; k <= endPixel / tickPx + 1; k++) {
          const pixel = Math.floor((k * num * RATE) / (den * samplesPerPixel));
          if (k >= 0 && startPixel <= pixel && pixel < endPixel) old.push(pixel);
        }
        expect(ticks.map((tick) => tick.pixel)).toEqual(old);
      }
    }
  });

  it('draws distinct, labelled ticks on clip samples where the finest step is kept', () => {
    // At and past the zoom where the table's step would be under one sample.
    const cases: Array<[number, number]> = [
      [44100, 2_800_000],
      [48000, 2_800_000],
      [96000, 2_800_000],
      [192000, 6_400_000],
    ];
    for (const [sampleRate, switchAt] of cases) {
      for (const pixelsPerSecond of [switchAt, switchAt * 1.7]) {
        const samplesPerPixel = sampleRate / pixelsPerSecond;
        const ticks = computeTimeTicks({
          samplesPerPixel,
          sampleRate,
          width: 20_000,
          startPixel: 0,
          endPixel: 20_000,
        });
        expect(ticks.length).toBeGreaterThan(20);
        expect(new Set(ticks.map((tick) => tick.pixel)).size).toBe(ticks.length);
        for (const tick of ticks) {
          const clip = clipTimelineSamples({ start: tick.seconds, duration: 1 }, sampleRate);
          expect(tick.pixel).toBe(Math.floor(clip.startSample / samplesPerPixel));
        }
        expect(labelled(ticks).length).toBeGreaterThanOrEqual(2);
        expectNoCollisions(ticks);
      }
    }
  });

  it('draws a tick on the clip sample also at a rate that is not whole grid units a sample', () => {
    // 56108 Hz, 3 samples per pixel: 0.125 s is 7013.5 samples. A clip at 0.125 s
    // starts at sample 7013 (through the clip-time grid), so the tick is at pixel
    // 2337, where rounding 7013.5 itself would give 7014 and pixel 2338.
    const ticks = computeTimeTicks({
      samplesPerPixel: 3,
      sampleRate: 56108,
      width: 3000,
      startPixel: 2000,
      endPixel: 3000,
    });
    expect(ticks).toContainEqual(expect.objectContaining({ seconds: 0.125, pixel: 2337 }));
  });

  it('rounds k * num * rate / den itself past the clip-time limit, ties up', () => {
    // 44100 Hz, 5 samples per pixel, 1/200 s: from tick 10^11 (5e8 s) every odd
    // tick is a half sample. Exact in integers while k * 44100 is below 2^53.
    const kFrom = 100_000_000_000;
    const startPixel = Math.floor((kFrom * 220.5) / 5);
    const ticks = computeTimeTicks({
      samplesPerPixel: 5,
      sampleRate: 44100,
      width: startPixel + 50_000,
      startPixel,
      endPixel: startPixel + 50_000,
    });
    expect(ticks.length).toBeGreaterThan(1000);
    for (const tick of ticks) {
      const k = BigInt(Math.round(tick.seconds * 200));
      const sample = (2n * k * 44100n + 200n) / 400n;
      expect(tick.pixel).toBe(Number(sample / 5n));
    }
  });

  it('takes the clip sample up to the clip-time limit and k * num * rate / den past it', () => {
    // 56108 Hz is not whole grid units a sample, so on a half sample the two
    // paths differ by one sample: 4194294.125 s (below 2^22 s) is sample
    // 235333454765 for a clip, 235333454766 rounded directly; 4194304.625 s
    // (past it) is 235334043899 and 235334043900.
    const at = (seconds: number) => {
      const pixel = Math.floor((seconds * 56108) / 3);
      return computeTimeTicks({
        samplesPerPixel: 3,
        sampleRate: 56108,
        width: pixel + 1000,
        startPixel: pixel - 500,
        endPixel: pixel + 500,
      }).find((tick) => tick.seconds === seconds);
    };
    expect(at(4194294.125)?.pixel).toBe(Math.floor(235333454765 / 3));
    expect(at(4194304.625)?.pixel).toBe(Math.floor(235334043900 / 3));
  });

  it('matches the clip and the snap pixel at random integer rates and fractional zooms', () => {
    const next = random(10);
    let checked = 0;
    for (let n = 0; n < 2000; n++) {
      const sampleRate = 8000 + Math.floor(next() * 184_001);
      const samplesPerPixel = 2 ** (next() * 18 - 6);
      const step = timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)!.minorMinor;
      // Up to the clip-time limit (2^22 s), weighted toward it, the range ending below it.
      const top = 2 ** 22 - (3000 * samplesPerPixel) / sampleRate - 1;
      const startPixel = Math.floor((top * Math.sqrt(next()) * sampleRate) / samplesPerPixel);
      const ticks = computeTimeTicks({
        samplesPerPixel,
        sampleRate,
        width: startPixel + 3000,
        startPixel,
        endPixel: startPixel + 3000,
      });
      for (const tick of ticks) {
        const clip = clipTimelineSamples({ start: tick.seconds, duration: 1 }, sampleRate);
        const snapped = snapSampleToStep(tick.seconds * sampleRate, step, sampleRate);
        if (
          tick.pixel !== Math.floor(clip.startSample / samplesPerPixel) ||
          tick.pixel !== Math.floor(snapped / samplesPerPixel)
        ) {
          throw new Error(
            `${tick.seconds} s at ${sampleRate} Hz, ${samplesPerPixel} spp: tick ${tick.pixel}, ` +
              `clip ${clip.startSample}, snap ${snapped}`
          );
        }
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(20_000);
  });

  it('keeps every drawn label clear of the next one with a fractional character width', () => {
    // 7.5 px is the React timescale's default (0.625 x 0.75rem at a 16 px root).
    for (const labelCharWidth of [7.5, 6.5, 8.4, 9.375]) {
      for (const sampleRate of [8000, 44100, 48000]) {
        for (const samplesPerPixel of [100, 120, 441, 1024, 1430, 2858, 4096]) {
          for (const start of [0, 3599, 359_999]) {
            const startPixel = Math.floor((start * sampleRate) / samplesPerPixel);
            const ticks = computeTimeTicks({
              samplesPerPixel,
              sampleRate,
              width: startPixel + 20_001,
              startPixel,
              endPixel: startPixel + 20_000,
              labelCharWidth,
            });
            expectNoCollisions(ticks, labelCharWidth);
          }
        }
      }
    }
  });

  it('gives the same ticks in 1000 px chunks as in one call', () => {
    const cases: Array<[number, number]> = [
      [RATE, 1024],
      [RATE, 600],
      [RATE, 128],
      // 44100 Hz, 5 and 4 samples per pixel: a tick whose sample rounds up lands
      // on the first pixel of the next chunk (0:04.195 at 37000, 0:34.195 at 377000).
      [44100, 5],
      [44100, 4],
      [22050, 4],
    ];
    for (const [sampleRate, samplesPerPixel] of cases) {
      for (const from of [0, 360_000]) {
        const base = { samplesPerPixel, sampleRate, width: from + 40_000 };
        const whole = computeTimeTicks({ ...base, startPixel: from, endPixel: from + 40_000 });
        const chunks: TimeTick[] = [];
        for (let start = from; start < from + 40_000; start += 1000) {
          chunks.push(...computeTimeTicks({ ...base, startPixel: start, endPixel: start + 1000 }));
        }
        expect(chunks).toEqual(whole);
        expect(new Set(chunks.map((tick) => tick.seconds)).size).toBe(chunks.length);
      }
    }
    // The tick that crosses into the next chunk is there, once, in that chunk.
    const crossing = computeTimeTicks({
      samplesPerPixel: 5,
      sampleRate: 44100,
      width: 40_000,
      startPixel: 37_000,
      endPixel: 38_000,
    });
    expect(crossing[0]).toMatchObject({ seconds: 839 / 200, pixel: 37_000 });
  });

  it('never lets a drawn label reach the next one, at any row or start time', () => {
    for (const pixelsPerSecond of ROW_THRESHOLDS) {
      const steps = timeRulerSteps(pixelsPerSecond, RATE)!;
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
