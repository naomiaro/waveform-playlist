import { describe, it, expect } from 'vitest';
import { beatRulerSteps, type BeatRulerSteps } from '../utils/beatRuler';
import {
  computeMusicalTicks,
  ticksToBarBeat,
  type MeterEntry,
  type MusicalTick,
  type MusicalTickParams,
} from '../utils/musicalTicks';
import { ticksToSamples } from '../utils/beatsAndBars';
import { estimateLabelWidth } from '../utils/rulerLabels';

const PPQN = 960;

function meter(tick: number, numerator: number, denominator: number): MeterEntry {
  return { tick, numerator, denominator };
}

function steps(
  stepBeats: number,
  minorEvery: number,
  majorEvery: number,
  labelBeats: boolean
): BeatRulerSteps {
  return { stepBeats, minorEvery, majorEvery, labelBeats };
}

function labelsByPixel(ticks: MusicalTick[]): Record<number, string> {
  return Object.fromEntries(
    ticks.filter((t) => t.label !== undefined).map((t) => [t.pixel, t.label as string])
  );
}

function timed<T>(run: () => T): { result: T; ms: number } {
  const started = performance.now();
  const result = run();
  return { result, ms: performance.now() - started };
}

/**
 * The default pixel rule, counting its calls: one per tick a segment visits,
 * and two more per segment that has a next one (`droppedLabelN` measures the
 * gap from its last drawn label to the next segment's first bar).
 */
function countingPixelOf(ticksPerPixel: number) {
  let calls = 0;
  return {
    pixelOf: (tick: number) => {
      calls++;
      return Math.round(tick / ticksPerPixel);
    },
    calls: () => calls,
  };
}

/**
 * The work bound in pixel-rule calls for a range of `width` pixels: the spec's
 * `w / 12 + 2` ticks, plus up to three calls per meter entry in view (a tick at
 * its segment's start and the two calls of the drop check).
 */
function workBound(width: number, entriesInView: number): number {
  return width / 12 + 2 + 3 * entriesInView;
}

/** `count` values from `from` to `to`, evenly spaced on a log scale. */
function logSweep(from: number, to: number, count: number): number[] {
  const ratio = Math.log(to / from);
  return Array.from({ length: count }, (_, i) => from * Math.exp((ratio * i) / (count - 1)));
}

describe('beatRulerSteps', () => {
  it('gives each tier row in 4/4', () => {
    expect(beatRulerSteps(1000, 4)).toEqual(steps(1 / 32, 4, 128, true));
    expect(beatRulerSteps(600, 4)).toEqual(steps(1 / 16, 4, 64, true));
    expect(beatRulerSteps(300, 4)).toEqual(steps(1 / 8, 4, 32, true));
    expect(beatRulerSteps(100, 4)).toEqual(steps(0.25, 4, 16, true));
    expect(beatRulerSteps(60, 4)).toEqual(steps(0.5, 2, 8, true));
    expect(beatRulerSteps(20, 4)).toEqual(steps(1, 0, 4, false));
    expect(beatRulerSteps(8, 4)).toEqual(steps(2, 2, 8, false));
    // under 6: f = 8, the 4-beat group is one bar
    expect(beatRulerSteps(4, 4)).toEqual(steps(4, 0, 8, false));
    // under 6: f = 16, the 8-beat group is two bars, kept
    expect(beatRulerSteps(2, 4)).toEqual(steps(8, 0, 8, false));
  });

  it('takes the lower bound of each row: 48 px labels beats, 12 px steps a beat', () => {
    expect(beatRulerSteps(48, 4)).toEqual(steps(0.5, 2, 8, true));
    expect(beatRulerSteps(12, 4)).toEqual(steps(1, 0, 4, false));
    expect(beatRulerSteps(6, 4)).toEqual(steps(2, 2, 8, false));
    expect(beatRulerSteps(47.9, 4)).toEqual(steps(1, 0, 4, false));
  });

  it('falls back to bar lines below 12 px when the group neither divides the bar nor is whole bars', () => {
    // 3/4: the 2-beat group does not fit the bar; every bar line, major every 4
    expect(beatRulerSteps(8, 3)).toEqual(steps(3, 0, 4, false));
    expect(beatRulerSteps(8, 5)).toEqual(steps(5, 0, 4, false));
    expect(beatRulerSteps(8, 7)).toEqual(steps(7, 0, 4, false));
    // under 6: f' = 2 keeps 3/4 bar lines 12 px apart (2 × 3 × 2 = 12)
    expect(beatRulerSteps(2, 3)).toEqual(steps(6, 0, 4, false));
    expect(beatRulerSteps(2, 5)).toEqual(steps(10, 0, 4, false));
    expect(beatRulerSteps(2, 7)).toEqual(steps(7, 0, 4, false));
    // 6/8 under 6: the 8-beat group fits neither way; f' = 1 (6 × 2 = 12)
    expect(beatRulerSteps(2, 6)).toEqual(steps(6, 0, 4, false));
  });

  it('draws a minor step that does not fit the bar as minorMinor (6/8 at 8 px a beat)', () => {
    expect(beatRulerSteps(8, 6)).toEqual(steps(2, 0, 12, false));
  });

  it('has no minor tier when the minor step is a multiple of the major step (1/4 at 8 px a beat)', () => {
    // 2-beat group (two bars), major every 4 bars = 4 beats; the 4-beat minor would be every major.
    expect(beatRulerSteps(8, 1)).toEqual(steps(2, 0, 2, false));
    // 2/4: the 4-beat minor is half the 8-beat major, and stays
    expect(beatRulerSteps(8, 2)).toEqual(steps(2, 2, 4, false));
  });

  it('keeps an under-6 group that divides the bar (12/8 at 4 px a beat)', () => {
    expect(beatRulerSteps(4, 12)).toEqual(steps(4, 0, 24, false));
  });

  it('reaches f = 2^1023 and no further', () => {
    // 2^1022 beats × 3e-307 px ≈ 13.5 px; 2^1021 beats are under 12 px
    expect(beatRulerSteps(3e-307, 1)).toEqual(steps(2 ** 1022, 0, 2, false));
    expect(beatRulerSteps(1e-320, 1)).toBeNull();
  });

  it('is null when an input is not a finite number above 0', () => {
    expect(beatRulerSteps(0, 4)).toBeNull();
    expect(beatRulerSteps(-5, 4)).toBeNull();
    expect(beatRulerSteps(NaN, 4)).toBeNull();
    expect(beatRulerSteps(Infinity, 4)).toBeNull();
    expect(beatRulerSteps(8, 0)).toBeNull();
    expect(beatRulerSteps(8, NaN)).toBeNull();
    expect(beatRulerSteps(8, Infinity)).toBeNull();
  });

  it('is null for a numerator that is not a whole number of 1 or more', () => {
    expect(beatRulerSteps(20, 2.5)).toBeNull();
    expect(beatRulerSteps(100, 0.5)).toBeNull();
  });
});

describe('computeMusicalTicks', () => {
  const base44: MusicalTickParams = {
    meterEntries: [meter(0, 4, 4)],
    ticksPerPixel: 9.6,
    startPixel: 0,
    endPixel: 400,
    ppqn: PPQN,
  };

  it('4/4 at 100 px a beat: quarter-beat ticks, bar and bar.beat labels', () => {
    const { ticks } = computeMusicalTicks(base44);
    expect(ticks.map((t) => t.pixel)).toEqual(Array.from({ length: 16 }, (_, i) => i * 25));
    expect(labelsByPixel(ticks)).toEqual({ 0: '1', 100: '1.2', 200: '1.3', 300: '1.4' });
    expect(ticks.filter((t) => t.type === 'major').map((t) => t.pixel)).toEqual([0]);
    expect(ticks.filter((t) => t.type === 'minor').map((t) => t.pixel)).toEqual([100, 200, 300]);
    expect(ticks.filter((t) => t.beat !== undefined).map((t) => [t.pixel, t.beat])).toEqual([
      [0, 0],
      [100, 1],
      [200, 2],
      [300, 3],
    ]);
  });

  it('3/4 at 8 px a beat: every bar line, labelled majors every 4 bars', () => {
    const { ticks } = computeMusicalTicks({
      meterEntries: [meter(0, 3, 4)],
      ticksPerPixel: 120,
      startPixel: 0,
      endPixel: 300,
      ppqn: PPQN,
    });
    expect(ticks.map((t) => t.pixel)).toEqual(Array.from({ length: 13 }, (_, i) => i * 24));
    const majors = ticks.filter((t) => t.type === 'major');
    expect(majors.map((t) => t.pixel)).toEqual([0, 96, 192, 288]);
    expect(majors.map((t) => t.label)).toEqual(['1', '5', '9', '13']);
    expect(ticks.filter((t) => t.type !== 'major').every((t) => t.type === 'minorMinor')).toBe(
      true
    );
  });

  it('drops the old segment’s last label under 48 px before a meter change, keeps the new first bar', () => {
    const { ticks } = computeMusicalTicks({
      meterEntries: [meter(0, 4, 4), meter(17280, 3, 4)],
      ticksPerPixel: 76.8,
      startPixel: 0,
      endPixel: 400,
      ppqn: PPQN,
    });
    const at200 = ticks.find((t) => t.pixel === 200);
    expect(at200?.type).toBe('major');
    expect(at200?.label).toBeUndefined();
    const at225 = ticks.find((t) => t.pixel === 225);
    expect(at225?.type).toBe('major');
    expect(at225?.label).toBeDefined();
    // the labels before the dropped one stay
    expect(labelsByPixel(ticks)[150]).toBe('4');
  });

  it('drops the same label in every chunk that contains it', () => {
    const params = {
      meterEntries: [meter(0, 4, 4), meter(17280, 3, 4)],
      ticksPerPixel: 76.8,
      ppqn: PPQN,
    };
    const chunk = computeMusicalTicks({ ...params, startPixel: 190, endPixel: 210 });
    expect(chunk.ticks.find((t) => t.pixel === 200)?.label).toBeUndefined();
  });

  it('restarts bars at each meter segment (4/4 → 7/8 off the 4/4 bar grid)', () => {
    const entries = [meter(0, 4, 4), meter(9600, 7, 8)];
    const ticksPerPixel = 9.6;
    const { ticks } = computeMusicalTicks({
      meterEntries: entries,
      ticksPerPixel,
      startPixel: 0,
      endPixel: 3000,
      ppqn: PPQN,
    });
    const majors = ticks.filter((t) => t.type === 'major');
    const majorTicks = majors.map((t) => Math.round(t.pixel * ticksPerPixel));
    // 4/4 bars at 0 and 3840 and the partial bar at 7680, then 7/8 bars every 3360 from 9600
    expect(majorTicks).toEqual([0, 3840, 7680, 9600, 12960, 16320, 19680, 23040, 26400]);
    for (const tick of majorTicks) {
      expect(ticksToBarBeat(tick, entries, PPQN).beat, `tick ${tick}`).toBe(1);
    }
  });

  it('never lets labels collide', () => {
    for (let numerator = 1; numerator <= 7; numerator++) {
      const bar = numerator * PPQN;
      const second = 5 * bar + 480; // off the bar grid
      const third = second + 3 * 1440 + 240; // three bars of 3/8 and a sixteenth
      const entries = [meter(0, numerator, 4), meter(second, 3, 8), meter(third, 7, 8)];
      for (const ticksPerPixel of logSweep(0.5, 1e6, 200)) {
        const startPixel = Math.max(0, Math.floor(second / ticksPerPixel) - 1500);
        const endPixel = Math.ceil(third / ticksPerPixel) + 1500;
        const { ticks } = computeMusicalTicks({
          meterEntries: entries,
          ticksPerPixel,
          startPixel,
          endPixel,
          ppqn: PPQN,
        });
        const labelled = ticks.filter((t) => t.label !== undefined);
        const context = `numerator ${numerator}, ${ticksPerPixel} ticks per pixel`;
        for (let i = 1; i < labelled.length; i++) {
          const left = labelled[i - 1];
          const gap = labelled[i].pixel - left.pixel;
          expect(gap, `${context}: '${left.label}' at ${left.pixel}`).toBeGreaterThanOrEqual(
            estimateLabelWidth(left.label as string)
          );
        }
        const bars = labelled.filter((t) => t.type === 'major');
        for (let i = 1; i < bars.length; i++) {
          const left = bars[i - 1];
          const gap = bars[i].pixel - left.pixel;
          expect(gap, `${context}: bar '${left.label}' at ${left.pixel}`).toBeGreaterThanOrEqual(
            Math.max(48, estimateLabelWidth(left.label as string))
          );
        }
      }
    }
  });

  it('gives the same ticks in 1000 px chunks as in one call (default pixel rule)', () => {
    const entries = [meter(0, 4, 4), meter(38400, 3, 4), meter(38400 + 28800, 7, 8)];
    for (const ticksPerPixel of [2, 9.6, 30, 76.8, 120, 1000]) {
      const params = { meterEntries: entries, ticksPerPixel, ppqn: PPQN };
      const whole = computeMusicalTicks({ ...params, startPixel: 0, endPixel: 20000 }).ticks;
      const chunks: MusicalTick[] = [];
      for (let start = 0; start < 20000; start += 1000) {
        chunks.push(
          ...computeMusicalTicks({ ...params, startPixel: start, endPixel: start + 1000 }).ticks
        );
      }
      expect(chunks).toEqual(whole);
      expect(new Set(whole.map((t) => t.pixel)).size).toBe(whole.length);
    }
  });

  it('gives the same ticks in 1000 px chunks as in one call (the React pixel rule)', () => {
    const samplesPerPixel = 1024;
    const bpm = 120;
    const sampleRate = 48000;
    const ppqn = 192;
    const params = {
      meterEntries: [meter(0, 4, 4)],
      ticksPerPixel: (samplesPerPixel * bpm * ppqn) / (60 * sampleRate),
      ppqn,
      pixelOf: (tick: number) =>
        Math.floor(ticksToSamples(tick, bpm, sampleRate, ppqn) / samplesPerPixel),
    };
    const whole = computeMusicalTicks({ ...params, startPixel: 0, endPixel: 20000 }).ticks;
    const chunks: MusicalTick[] = [];
    for (let start = 0; start < 20000; start += 1000) {
      chunks.push(
        ...computeMusicalTicks({ ...params, startPixel: start, endPixel: start + 1000 }).ticks
      );
    }
    expect(whole.length).toBeGreaterThan(100);
    expect(chunks).toEqual(whole);
    expect(new Set(whole.map((t) => t.pixel)).size).toBe(whole.length);
  });

  it('keeps a tick the pixel rule moves across an end of the range (the one-pixel padding)', () => {
    // 250.125 px a beat: the bar line at tick 3840 is at 1000.5 px.
    const late = { meterEntries: [meter(0, 4, 4)], ticksPerPixel: 960 / 250.125, ppqn: PPQN };
    // A rule that puts a tick up to 0.9 px left of its exact pixel: 1000.5 → 999.
    const leftward = (tick: number) => Math.floor(tick / late.ticksPerPixel - 0.9);
    const before = computeMusicalTicks({
      ...late,
      startPixel: 900,
      endPixel: 1000,
      pixelOf: leftward,
    });
    expect(before.ticks.map((t) => t.pixel)).toContain(999);
    // 249.9 px a beat: the bar line is at 999.6 px, which the default rule rounds to 1000.
    const early = { meterEntries: [meter(0, 4, 4)], ticksPerPixel: 960 / 249.9, ppqn: PPQN };
    const after = computeMusicalTicks({ ...early, startPixel: 1000, endPixel: 1100 });
    expect(after.ticks[0]).toMatchObject({ pixel: 1000, type: 'major', label: '2' });
  });

  it('drops a beat label that is the old segment’s last label', () => {
    // 4/4 at 100 px a beat; the 3/4 entry at tick 5040 (525 px) is off the beat grid.
    const { ticks } = computeMusicalTicks({
      meterEntries: [meter(0, 4, 4), meter(5040, 3, 4)],
      ticksPerPixel: 9.6,
      startPixel: 0,
      endPixel: 600,
      ppqn: PPQN,
    });
    const labels = labelsByPixel(ticks);
    expect(labels[400]).toBe('2');
    expect(labels[500]).toBeUndefined();
    expect(ticks.find((t) => t.pixel === 500)?.type).toBe('minor');
    expect(labels[525]).toBeDefined();
  });

  it('numbers the first bar after a partial bar as ticksToBarBeat does', () => {
    // 2.5 bars of 4/4: the 3/4 segment starts at tick 9600 (1000 px).
    const entries = [meter(0, 4, 4), meter(9600, 3, 4)];
    const { ticks } = computeMusicalTicks({
      meterEntries: entries,
      ticksPerPixel: 9.6,
      startPixel: 950,
      endPixel: 1050,
      ppqn: PPQN,
    });
    expect(labelsByPixel(ticks)[1000]).toBe(String(ticksToBarBeat(9600, entries, PPQN).bar));
  });

  it('finds the segments in view without walking the meter map from the start', () => {
    const entries = Array.from({ length: 200_000 }, (_, i) => meter(i * 3840, 4, 4));
    const ticksPerPixel = 9.6;
    const startPixel = (199_990 * 3840) / ticksPerPixel;
    const counter = countingPixelOf(ticksPerPixel);
    const params = {
      meterEntries: entries,
      ticksPerPixel,
      ppqn: PPQN,
      startPixel,
      endPixel: startPixel + 1000,
      pixelOf: counter.pixelOf,
    };
    computeMusicalTicks(params); // the first call counts the bars before each segment
    const before = counter.calls();
    const { result, ms } = timed(() => computeMusicalTicks(params));
    expect(result.ticks.length).toBeGreaterThan(30);
    // bars are 400 px: four segments overlap the padded range
    expect(counter.calls() - before).toBeLessThanOrEqual(workBound(1000, 4));
    expect(ms).toBeLessThan(20);
  });

  it('counts bars again when the meter map array is changed in place (a push)', () => {
    const entries = [meter(0, 4, 4), meter(4 * 3840, 3, 4)];
    const params = { ticksPerPixel: 9.6, startPixel: 0, endPixel: 4000, ppqn: PPQN };
    computeMusicalTicks({ ...params, meterEntries: entries });
    entries.push(meter(4 * 3840 + 3 * 2880, 7, 8));
    const changed = computeMusicalTicks({ ...params, meterEntries: entries }).ticks;
    const fresh = computeMusicalTicks({ ...params, meterEntries: entries.map((e) => ({ ...e })) });
    expect(changed).toEqual(fresh.ticks);
    expect(labelsByPixel(changed)[2500]).toBe('8');
  });

  it('counts bars again when an entry of the meter map array is replaced in place', () => {
    const entries = [meter(0, 4, 4), meter(4 * 3840, 3, 4)];
    const params = { ticksPerPixel: 9.6, startPixel: 0, endPixel: 3000, ppqn: PPQN };
    computeMusicalTicks({ ...params, meterEntries: entries });
    entries[1] = meter(2 * 3840, 3, 4);
    const changed = computeMusicalTicks({ ...params, meterEntries: entries }).ticks;
    const fresh = computeMusicalTicks({ ...params, meterEntries: entries.map((e) => ({ ...e })) });
    expect(changed).toEqual(fresh.ticks);
    expect(labelsByPixel(changed)[800]).toBe('3');
  });

  it('returns a segment with more ticks than a call can take as arguments', () => {
    // 12 px a beat over 1.6e6 px: 133,334 beat ticks in one segment
    const { ticks } = computeMusicalTicks({
      meterEntries: [meter(0, 4, 4)],
      ticksPerPixel: 80,
      startPixel: 0,
      endPixel: 1.6e6,
      ppqn: PPQN,
    });
    expect(ticks.length).toBe(133_334);
    expect(ticks[ticks.length - 1].pixel).toBe(1_599_996);
  });

  it('keeps a tick when startPixel <= pixel < endPixel', () => {
    const { ticks } = computeMusicalTicks({ ...base44, startPixel: 25, endPixel: 100 });
    expect(ticks.map((t) => t.pixel)).toEqual([25, 50, 75]);
  });

  it('works in proportion to the range on a timeline of 1e300 s', () => {
    // 1e300 s at 120 bpm is 1.92e303 ticks: the first segment ends there.
    const entries = [meter(0, 4, 4), meter(1e300 * 2 * PPQN, 3, 4)];
    const counter = countingPixelOf(40.96);
    const { result, ms } = timed(() =>
      computeMusicalTicks({
        meterEntries: entries,
        ticksPerPixel: 40.96,
        startPixel: 5e8,
        endPixel: 5e8 + 1000,
        ppqn: PPQN,
        pixelOf: counter.pixelOf,
      })
    );
    expect(counter.calls()).toBeLessThanOrEqual(workBound(1000, 1));
    expect(ms).toBeLessThan(50);
    expect(result.ticks.length).toBeGreaterThan(10);
    expect(result.ticks.every((t) => t.pixel >= 5e8 && t.pixel < 5e8 + 1000)).toBe(true);
  });

  it('returns at once for 1e305 ticks per pixel', () => {
    const counter = countingPixelOf(1e305);
    const { result, ms } = timed(() =>
      computeMusicalTicks({
        meterEntries: [meter(0, 4, 4)],
        ticksPerPixel: 1e305,
        startPixel: 0,
        endPixel: 1000,
        ppqn: PPQN,
        pixelOf: counter.pixelOf,
      })
    );
    expect(counter.calls()).toBeLessThanOrEqual(workBound(1000, 1));
    expect(ms).toBeLessThan(50);
    expect(result.ticks.map((t) => t.pixel)).toEqual([0]);
  });

  it('keeps ticks at least 12 px apart inside a segment', () => {
    for (let numerator = 1; numerator <= 12; numerator++) {
      for (const pixelsPerBeat of logSweep(0.001, 12, 150)) {
        const { ticks } = computeMusicalTicks({
          meterEntries: [meter(0, numerator, 4)],
          ticksPerPixel: PPQN / pixelsPerBeat,
          startPixel: 0,
          endPixel: 3000,
          ppqn: PPQN,
        });
        for (let i = 1; i < ticks.length; i++) {
          expect(
            ticks[i].pixel - ticks[i - 1].pixel,
            `numerator ${numerator}, ${pixelsPerBeat} px a beat, at ${ticks[i].pixel}`
          ).toBeGreaterThanOrEqual(12);
        }
      }
    }
  });

  it('returns no ticks for inputs that are not finite numbers above 0, or a ppqn isValidPpqn refuses', () => {
    for (const ticksPerPixel of [0, -1, NaN, Infinity]) {
      expect(computeMusicalTicks({ ...base44, ticksPerPixel }).ticks).toEqual([]);
    }
    for (const ppqn of [0, -1, NaN, Infinity, 1.5, 0.5]) {
      expect(computeMusicalTicks({ ...base44, ppqn }).ticks).toEqual([]);
    }
    expect(computeMusicalTicks({ ...base44, startPixel: NaN }).ticks).toEqual([]);
    expect(computeMusicalTicks({ ...base44, endPixel: Infinity }).ticks).toEqual([]);
  });

  it('scales label widths with labelCharWidth', () => {
    // At 40 px a character '1.2' is 3 × 40 + 8 = 128 px, wider than the 100 px beat:
    // the beat labels go and the bar label ('1', 48 px) stays.
    const wide = computeMusicalTicks({ ...base44, labelCharWidth: 40 });
    expect(labelsByPixel(wide.ticks)).toEqual({ 0: '1' });
  });
});
