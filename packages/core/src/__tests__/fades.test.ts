import { describe, it, expect, vi } from 'vitest';
import {
  applyFadeIn,
  applyFadeOut,
  linearCurve,
  exponentialCurve,
  sCurveCurve,
  logarithmicCurve,
  generateCurve,
  fadeGainAt,
  scheduleFadePart,
} from '../fades';
import { DEFAULT_FADE_TYPE } from '../fadeTypes';
import { scheduleClipFades } from '../clipFades';

describe('linearCurve', () => {
  it('produces correct length', () => {
    const curve = linearCurve(100, true);
    expect(curve).toBeInstanceOf(Float32Array);
    expect(curve.length).toBe(100);
  });

  it('fade in: starts at 0 and ends at 1', () => {
    const curve = linearCurve(100, true);
    expect(curve[0]).toBeCloseTo(0, 5);
    expect(curve[99]).toBeCloseTo(1, 5);
  });

  it('fade out: starts at 1 and ends at 0', () => {
    const curve = linearCurve(100, false);
    expect(curve[0]).toBeCloseTo(1, 5);
    expect(curve[99]).toBeCloseTo(0, 5);
  });

  it('values are linearly spaced (fade in)', () => {
    const curve = linearCurve(11, true);
    // Values should be 0, 0.1, 0.2, ..., 1.0
    for (let i = 0; i < 11; i++) {
      expect(curve[i]).toBeCloseTo(i / 10, 5);
    }
  });

  it('all values are in [0, 1] range', () => {
    const curve = linearCurve(1000, true);
    for (let i = 0; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(0);
      expect(curve[i]).toBeLessThanOrEqual(1);
    }
  });

  it('fade in is the reverse of fade out', () => {
    const fadeIn = linearCurve(50, true);
    const fadeOut = linearCurve(50, false);
    for (let i = 0; i < 50; i++) {
      expect(fadeIn[i]).toBeCloseTo(fadeOut[49 - i], 5);
    }
  });

  it('length=2: two values at 0 and 1', () => {
    const curve = linearCurve(2, true);
    expect(curve.length).toBe(2);
    expect(curve[0]).toBeCloseTo(0, 5);
    expect(curve[1]).toBeCloseTo(1, 5);
  });

  it("length=1: the fade's first value, not NaN", () => {
    expect(Array.from(linearCurve(1, true))).toEqual([0]);
    expect(Array.from(linearCurve(1, false))).toEqual([1]);
  });
});

describe('exponentialCurve', () => {
  it('produces correct length', () => {
    const curve = exponentialCurve(100, true);
    expect(curve).toBeInstanceOf(Float32Array);
    expect(curve.length).toBe(100);
  });

  it('fade in: the played ramp, from the floor (0.001) to exactly 1', () => {
    const curve = exponentialCurve(100, true);
    expect(curve[0]).toBe(Math.fround(0.001));
    expect(curve[99]).toBe(1);
    // An exponential: each step multiplies by the same factor.
    expect(curve[50] / curve[49]).toBeCloseTo(curve[2] / curve[1], 4);
  });

  it('fade out: its mirror, from exactly 1 to the floor', () => {
    const curve = exponentialCurve(100, false);
    expect(curve[0]).toBe(1);
    expect(curve[99]).toBe(Math.fround(0.001));
    const rise = exponentialCurve(100, true);
    for (let i = 0; i < 100; i++) {
      expect(curve[i]).toBeCloseTo(rise[99 - i], 7);
    }
  });

  it('fade in is monotonically non-decreasing', () => {
    const curve = exponentialCurve(100, true);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1] - 1e-7);
    }
  });

  it('all values are positive', () => {
    const curve = exponentialCurve(1000, true);
    for (let i = 0; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThan(0);
    }
  });

  it('length=2 produces valid curve', () => {
    const curve = exponentialCurve(2, true);
    expect(curve.length).toBe(2);
    expect(Array.from(curve)).toEqual([Math.fround(0.001), 1]);
  });
});

describe('sCurveCurve', () => {
  it('produces correct length', () => {
    const curve = sCurveCurve(100, true);
    expect(curve).toBeInstanceOf(Float32Array);
    expect(curve.length).toBe(100);
  });

  it('fade in: starts near 0 and ends near 1', () => {
    const curve = sCurveCurve(1000, true);
    expect(curve[0]).toBeCloseTo(0, 1);
    expect(curve[999]).toBeCloseTo(1, 1);
  });

  it('fade out: starts near 1 and ends near 0', () => {
    const curve = sCurveCurve(1000, false);
    expect(curve[0]).toBeCloseTo(1, 1);
    expect(curve[999]).toBeCloseTo(0, 1);
  });

  it('midpoint is near 0.5 (S-curve characteristic)', () => {
    const curve = sCurveCurve(1000, true);
    const mid = curve[500];
    expect(mid).toBeCloseTo(0.5, 1);
  });

  it('fade in is monotonically non-decreasing', () => {
    const curve = sCurveCurve(100, true);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1] - 1e-7);
    }
  });

  it('all values are in [0, 1] range', () => {
    const curve = sCurveCurve(1000, true);
    for (let i = 0; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(0);
      expect(curve[i]).toBeLessThanOrEqual(1);
    }
  });

  it('length=2 produces valid curve', () => {
    const curve = sCurveCurve(2, true);
    expect(curve.length).toBe(2);
  });
});

describe('logarithmicCurve', () => {
  it('produces correct length', () => {
    const curve = logarithmicCurve(100, true);
    expect(curve).toBeInstanceOf(Float32Array);
    expect(curve.length).toBe(100);
  });

  it('fade in: starts at 0 and ends at 1', () => {
    const curve = logarithmicCurve(100, true);
    expect(curve[0]).toBe(0);
    // The last point is at x = 1: log(1 + 10) / log(11).
    expect(curve[99]).toBe(1);
  });

  it('fade out: reverses the curve direction', () => {
    const fadeIn = logarithmicCurve(50, true);
    const fadeOut = logarithmicCurve(50, false);
    for (let i = 0; i < 50; i++) {
      expect(fadeIn[i]).toBeCloseTo(fadeOut[49 - i], 5);
    }
  });

  it('fade in is monotonically non-decreasing', () => {
    const curve = logarithmicCurve(100, true);
    for (let i = 1; i < curve.length; i++) {
      expect(curve[i]).toBeGreaterThanOrEqual(curve[i - 1] - 1e-7);
    }
  });

  it('logarithmic shape: grows quickly then plateaus', () => {
    const curve = logarithmicCurve(100, true);
    // First quarter gain should be more than 25% of total (log shape)
    const firstQuarterEnd = curve[25];
    const midpoint = curve[50];
    // Log curve reaches midpoint faster than linear
    expect(firstQuarterEnd).toBeGreaterThan(0.25);
    expect(midpoint).toBeGreaterThan(0.5);
  });

  it('custom base parameter changes curve shape', () => {
    const base2 = logarithmicCurve(100, true, 2);
    const base100 = logarithmicCurve(100, true, 100);
    // Higher base = more aggressive initial rise
    // Compare at midpoint: higher base should have a higher value
    expect(base100[50]).toBeGreaterThan(base2[50]);
  });

  it('length=2 produces valid curve', () => {
    const curve = logarithmicCurve(2, true);
    expect(curve.length).toBe(2);
    expect(curve[0]).toBeCloseTo(0, 5);
  });
});

describe('generateCurve', () => {
  it('dispatches to linearCurve for "linear" type', () => {
    const generated = generateCurve('linear', 100, true);
    const direct = linearCurve(100, true);
    expect(generated).toEqual(direct);
  });

  it('dispatches to exponentialCurve for "exponential" type', () => {
    const generated = generateCurve('exponential', 100, true);
    const direct = exponentialCurve(100, true);
    expect(generated).toEqual(direct);
  });

  it('dispatches to sCurveCurve for "sCurve" type', () => {
    const generated = generateCurve('sCurve', 100, true);
    const direct = sCurveCurve(100, true);
    expect(generated).toEqual(direct);
  });

  it('dispatches to logarithmicCurve for "logarithmic" type', () => {
    const generated = generateCurve('logarithmic', 100, true);
    const direct = logarithmicCurve(100, true);
    expect(generated).toEqual(direct);
  });

  it('gives the default curve (DEFAULT_FADE_TYPE) for an unknown type', () => {
    const generated = generateCurve('unknown' as never, 100, true);
    expect(generated).toEqual(generateCurve(DEFAULT_FADE_TYPE, 100, true));
    // The comparison can fail: another type's curve differs.
    const other = DEFAULT_FADE_TYPE === 'sCurve' ? 'logarithmic' : 'sCurve';
    expect(generated).not.toEqual(generateCurve(other, 100, true));
  });

  it('passes fadeIn parameter correctly', () => {
    const fadeIn = generateCurve('linear', 100, true);
    const fadeOut = generateCurve('linear', 100, false);
    expect(fadeIn[0]).toBeCloseTo(0, 5);
    expect(fadeIn[99]).toBeCloseTo(1, 5);
    expect(fadeOut[0]).toBeCloseTo(1, 5);
    expect(fadeOut[99]).toBeCloseTo(0, 5);
  });
});

describe('applyFadeIn / applyFadeOut', () => {
  function mockParam() {
    return {
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setValueCurveAtTime: vi.fn(),
    };
  }
  const asParam = (param: ReturnType<typeof mockParam>) => param as unknown as AudioParam;

  it('linear: a set at the start and a ramp to the end, between the given values', () => {
    const fadeIn = mockParam();
    applyFadeIn(asParam(fadeIn), 2, 0.5, 'linear', 0.25, 0.75);
    expect(fadeIn.setValueAtTime.mock.calls).toEqual([[0.25, 2]]);
    expect(fadeIn.linearRampToValueAtTime.mock.calls).toEqual([[0.75, 2.5]]);

    const fadeOut = mockParam();
    applyFadeOut(asParam(fadeOut), 2, 0.5, 'linear');
    expect(fadeOut.setValueAtTime.mock.calls).toEqual([[1, 2]]);
    expect(fadeOut.linearRampToValueAtTime.mock.calls).toEqual([[0, 2.5]]);
  });

  it('with no type: the default curve, DEFAULT_FADE_TYPE', () => {
    const untyped = mockParam();
    applyFadeIn(asParam(untyped), 1, 2);
    applyFadeOut(asParam(untyped), 4, 2);
    const typed = mockParam();
    applyFadeIn(asParam(typed), 1, 2, DEFAULT_FADE_TYPE);
    applyFadeOut(asParam(typed), 4, 2, DEFAULT_FADE_TYPE);
    expect(untyped.setValueCurveAtTime.mock.calls).toEqual(typed.setValueCurveAtTime.mock.calls);
    expect(untyped.setValueCurveAtTime).toHaveBeenCalledTimes(2);
    expect(untyped.linearRampToValueAtTime).not.toHaveBeenCalled();
  });

  it('exponential: both ends are held at the ramp floor or above', () => {
    const fadeIn = mockParam();
    applyFadeIn(asParam(fadeIn), 0, 1, 'exponential');
    expect(fadeIn.setValueAtTime.mock.calls).toEqual([[0.001, 0]]);
    expect(fadeIn.exponentialRampToValueAtTime.mock.calls).toEqual([[1, 1]]);

    const fadeOut = mockParam();
    applyFadeOut(asParam(fadeOut), 0, 1, 'exponential', 0.5, 0);
    expect(fadeOut.setValueAtTime.mock.calls).toEqual([[0.5, 0]]);
    expect(fadeOut.exponentialRampToValueAtTime.mock.calls).toEqual([[0.001, 1]]);
  });

  it('a value curve: the unit curve scaled between the given values', () => {
    const fadeIn = mockParam();
    applyFadeIn(asParam(fadeIn), 3, 2, 'sCurve', 0.2, 0.8);
    const [rise, riseTime, riseLength] = fadeIn.setValueCurveAtTime.mock.calls[0];
    expect([riseTime, riseLength]).toEqual([3, 2]);
    expect(rise).toHaveLength(10000);
    expect(rise[0]).toBeCloseTo(0.2, 6);
    expect(rise[9999]).toBeCloseTo(0.8, 6);

    const fadeOut = mockParam();
    applyFadeOut(asParam(fadeOut), 3, 2, 'logarithmic', 0.8, 0.2);
    const [fall] = fadeOut.setValueCurveAtTime.mock.calls[0];
    const unit = generateCurve('logarithmic', 10000, false);
    expect(fall[0]).toBeCloseTo(0.2 + unit[0] * 0.6, 6);
    expect(fall[5000]).toBeCloseTo(0.2 + unit[5000] * 0.6, 6);
    expect(fall[9999]).toBeCloseTo(0.2 + unit[9999] * 0.6, 6);
  });

  it('a fade of no length schedules nothing', () => {
    const param = mockParam();
    applyFadeIn(asParam(param), 0, 0, 'sCurve');
    applyFadeOut(asParam(param), 0, -1);
    expect(param.setValueAtTime).not.toHaveBeenCalled();
    expect(param.setValueCurveAtTime).not.toHaveBeenCalled();
  });
});

describe('a fade part with no room at its start time (WebKit: "Events are overlapping")', () => {
  type Event = [string, number, number] | [string, number[], number, number];
  function exactParam() {
    const events: Event[] = [];
    const param = {
      setValueAtTime: (v: number, t: number) => events.push(['set', v, t]),
      linearRampToValueAtTime: (v: number, t: number) => events.push(['linear', v, t]),
      exponentialRampToValueAtTime: (v: number, t: number) => events.push(['exponential', v, t]),
      setValueCurveAtTime: (v: Float32Array, t: number, d: number) =>
        events.push(['curve', Array.from(v.slice(0, 2)), t, d]),
    };
    return { param: param as unknown as AudioParam, events };
  }

  it.each([
    [1e6, 1e-12],
    [1, 4.8e-17],
  ])('at %s with %s left: no ramp or curve, the last value set', (time, remaining) => {
    expect(time + remaining).toBe(time);
    for (const type of ['linear', 'logarithmic', 'sCurve', 'exponential'] as const) {
      for (const fadeIn of [true, false]) {
        const { param, events } = exactParam();
        const to = fadeIn ? 0.8 : 0;
        const end = scheduleFadePart(param, fadeIn, type, time, remaining, 0.8 - to, to, 0.5);
        expect(end).toBe(time);
        expect(events).toEqual([['set', to, time]]);
      }
    }
  });

  it('a part with room schedules its ramp or curve as before', () => {
    const { param, events } = exactParam();
    scheduleFadePart(param, true, 'sCurve', 1e6, 1e-9, 0, 1);
    expect(events.map((e) => e[0])).toEqual(['curve']);
  });
});

describe('the unit curves are made once and never handed out', () => {
  function curveParam() {
    const curves: Float32Array[] = [];
    const param = {
      setValueAtTime: () => {},
      linearRampToValueAtTime: () => {},
      exponentialRampToValueAtTime: () => {},
      setValueCurveAtTime: (v: Float32Array) => curves.push(v),
    };
    return { param: param as unknown as AudioParam, curves };
  }

  it('a scheduled curve changed by its reader does not change the next one', () => {
    const first = curveParam();
    applyFadeIn(first.param, 0, 1, 'sCurve');
    const expected = Array.from(first.curves[0]);
    first.curves[0].fill(7);
    const second = curveParam();
    applyFadeIn(second.param, 0, 1, 'sCurve');
    expect(second.curves[0]).not.toBe(first.curves[0]);
    expect(Array.from(second.curves[0])).toEqual(expected);
  });

  it('a scaled curve is a new array: a gain does not reach the next fade', () => {
    const scaled = curveParam();
    applyFadeIn(scaled.param, 0, 1, 'logarithmic', 0, 0.5);
    const unit = curveParam();
    applyFadeIn(unit.param, 0, 1, 'logarithmic', 0, 1);
    expect(unit.curves[0][unit.curves[0].length - 1]).toBeCloseTo(
      2 * scaled.curves[0][scaled.curves[0].length - 1],
      6
    );
  });

  it('generateCurve still returns a fresh array', () => {
    const a = generateCurve('sCurve', 10000, true);
    a.fill(3);
    expect(generateCurve('sCurve', 10000, true)[0]).not.toBe(3);
  });
});

describe('fadeGainAt: the gain of a unit fade as it is played', () => {
  function played(type: 'logarithmic' | 'sCurve', fadeIn: boolean): Float32Array {
    let values: Float32Array = new Float32Array(0);
    const param = {
      setValueAtTime: () => {},
      setValueCurveAtTime: (v: Float32Array) => {
        values = v;
      },
    } as unknown as AudioParam;
    if (fadeIn) applyFadeIn(param, 0, 1, type);
    else applyFadeOut(param, 0, 1, type);
    return values;
  }

  it.each([
    ['logarithmic', true],
    ['logarithmic', false],
    ['sCurve', true],
    ['sCurve', false],
  ] as const)('%s (fade-in %s): the points of the scheduled curve', (type, fadeIn) => {
    const values = played(type, fadeIn);
    const last = values.length - 1;
    for (const i of [0, 1, 777, 2500, 5000, 9998, last]) {
      expect(fadeGainAt(type, i / last, fadeIn)).toBe(values[i]);
    }
    // Between two points: on the line between them, as the browser reads a curve.
    const between = fadeGainAt(type, 2500.5 / last, fadeIn);
    expect(between).toBeCloseTo((values[2500] + values[2501]) / 2, 9);
  });

  it('linear and exponential: the ramps the players schedule', () => {
    expect(fadeGainAt('linear', 0.25, true)).toBe(0.25);
    expect(fadeGainAt('linear', 0.25, false)).toBe(0.75);
    // An exponential ramp from its floor: 0.001 to 1 (fade-in), 1 to 0.001 (fade-out).
    expect(fadeGainAt('exponential', 0, true)).toBeCloseTo(0.001, 12);
    expect(fadeGainAt('exponential', 1, true)).toBe(1);
    expect(fadeGainAt('exponential', 0.5, true)).toBeCloseTo(Math.sqrt(0.001), 12);
    expect(fadeGainAt('exponential', 0.5, false)).toBeCloseTo(Math.sqrt(0.001), 12);
    expect(fadeGainAt('exponential', 1, false)).toBeCloseTo(0.001, 12);
  });

  it('a value that is not a type is DEFAULT_FADE_TYPE; the fraction is held to 0..1', () => {
    for (const f of [0, 0.3, 1]) {
      expect(fadeGainAt('bogus' as never, f, true)).toBe(fadeGainAt(DEFAULT_FADE_TYPE, f, true));
    }
    expect(fadeGainAt('linear', -1, true)).toBe(0);
    expect(fadeGainAt('linear', 2, true)).toBe(1);
    expect(fadeGainAt('linear', NaN, true)).toBe(0);
  });
});

describe('the value curves end exactly where the fade ends', () => {
  it.each(['linear', 'logarithmic', 'sCurve'] as const)(
    '%s: a fade-in runs from exactly 0 to exactly 1, a fade-out from 1 to 0',
    (type) => {
      for (const length of [2, 3, 100, 10000]) {
        const rise = generateCurve(type, length, true);
        const fall = generateCurve(type, length, false);
        expect([rise[0], rise[length - 1]]).toEqual([0, 1]);
        expect([fall[0], fall[length - 1]]).toEqual([1, 0]);
      }
    }
  );

  it('logarithmic: its points are at i / (length - 1), the scheduled positions', () => {
    const curve = logarithmicCurve(5, true);
    for (let i = 0; i < 5; i++) {
      expect(curve[i]).toBe(Math.fround(Math.log(1 + 10 * (i / 4)) / Math.log(11)));
    }
  });

  it('sCurve: symmetric about its middle, 0.5 there', () => {
    const curve = sCurveCurve(5, true);
    expect(curve[2]).toBeCloseTo(0.5, 7);
    expect(curve[1]).toBeCloseTo(1 - curve[3], 7);
  });

  it("a curve of one point is the fade's first value, not NaN, for every type", () => {
    for (const type of ['linear', 'logarithmic', 'sCurve', 'exponential'] as const) {
      const first = type === 'exponential' ? Math.fround(0.001) : 0;
      expect(Array.from(generateCurve(type, 1, true))).toEqual([first]);
      expect(Array.from(generateCurve(type, 1, false))).toEqual([1]);
    }
  });

  it.each(['linear', 'logarithmic', 'sCurve'] as const)(
    '%s: fadeGainAt is 0 and 1 at the ends, both directions',
    (type) => {
      expect(fadeGainAt(type, 0, true)).toBe(0);
      expect(fadeGainAt(type, 1, true)).toBe(1);
      expect(fadeGainAt(type, 0, false)).toBe(1);
      expect(fadeGainAt(type, 1, false)).toBe(0);
    }
  );
});

describe('fadeGainAt at a clip gain: the fraction of the gain the player reaches', () => {
  type Event = { kind: string; value: number; time: number };
  /** The value of a set + ramp pair at `t`, as the Web Audio spec computes it. */
  function rampAt(events: Event[], t: number): number {
    const [start, ramp] = events;
    const f = (t - start.time) / (ramp.time - start.time);
    if (ramp.kind === 'exponential') return start.value * (ramp.value / start.value) ** f;
    return start.value + (ramp.value - start.value) * f;
  }
  function scheduled(gain: number, fadeIn: boolean): Event[] {
    const events: Event[] = [];
    const param = {
      setValueAtTime: (value: number, time: number) => events.push({ kind: 'set', value, time }),
      linearRampToValueAtTime: (value: number, time: number) =>
        events.push({ kind: 'linear', value, time }),
      exponentialRampToValueAtTime: (value: number, time: number) =>
        events.push({ kind: 'exponential', value, time }),
      setValueCurveAtTime: () => {
        throw new Error('no curve expected');
      },
    } as unknown as AudioParam;
    // One fade of one second on a clip of four, at the given gain.
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain,
      fadeIn: fadeIn ? { duration: 1, type: 'exponential' } : undefined,
      fadeOut: fadeIn ? undefined : { duration: 1, type: 'exponential' },
    });
    // The fade's own set and ramp (a fade-out follows a hold at the gain).
    return fadeIn ? events.slice(0, 2) : events.slice(-2);
  }

  it.each([0.5, 2, 1, 0.001, 0.0005])('exponential at gain %s, both directions', (gain) => {
    for (const fadeIn of [true, false]) {
      const events = scheduled(gain, fadeIn);
      const fadeStart = events[0].time;
      for (const f of [0, 0.1, 0.25, 0.5, 0.9, 1]) {
        const played = rampAt(events, fadeStart + f) / gain;
        expect(fadeGainAt('exponential', f, fadeIn, gain)).toBeCloseTo(played, 12);
      }
    }
  });

  it('a gain at or below the floor plays, and draws, a line', () => {
    expect(scheduled(0.001, true)[1].kind).toBe('linear');
    expect(fadeGainAt('exponential', 0.25, true, 0.001)).toBe(0.25);
    expect(fadeGainAt('exponential', 0.25, false, 0)).toBe(0.75);
    expect(fadeGainAt('exponential', 0.25, true, NaN)).toBe(0.25);
  });

  it('the gain is 1 when not given; other types do not depend on it', () => {
    expect(fadeGainAt('exponential', 0.3, true)).toBe(fadeGainAt('exponential', 0.3, true, 1));
    expect(fadeGainAt('exponential', 0.3, true, 0.5)).not.toBe(
      fadeGainAt('exponential', 0.3, true, 1)
    );
    for (const type of ['linear', 'logarithmic', 'sCurve'] as const) {
      expect(fadeGainAt(type, 0.3, false, 0.5)).toBe(fadeGainAt(type, 0.3, false));
    }
  });
});

describe('every exported curve is the curve that plays (fadeGainAt at its points)', () => {
  const generators = {
    linear: linearCurve,
    exponential: exponentialCurve,
    logarithmic: (n: number, fadeIn: boolean) => logarithmicCurve(n, fadeIn),
    sCurve: sCurveCurve,
  } as const;

  it.each(
    (['linear', 'exponential', 'logarithmic', 'sCurve'] as const).flatMap((type) => [
      [type, true] as const,
      [type, false] as const,
    ])
  )('%s (fade-in %s)', (type, fadeIn) => {
    for (const length of [1, 2, 5, 101, 10000]) {
      const direct = generators[type](length, fadeIn);
      const dispatched = generateCurve(type, length, fadeIn);
      expect(Array.from(dispatched)).toEqual(Array.from(direct));
      const scale = Math.max(1, length - 1);
      for (let i = 0; i < length; i += length > 200 ? 37 : 1) {
        const played = fadeGainAt(type, i / scale, fadeIn);
        // Single precision, as the curve stores it (and as a param reads it);
        // the value curves are read between the 10,000 points that play.
        expect(direct[i]).toBeCloseTo(
          played,
          length === 10000 || type === 'linear' || type === 'exponential' ? 7 : 6
        );
      }
      // The ends are exact.
      expect(direct[0]).toBe(Math.fround(fadeGainAt(type, 0, fadeIn)));
      expect(direct[length - 1]).toBe(Math.fround(fadeGainAt(type, length === 1 ? 0 : 1, fadeIn)));
    }
  });
});

describe('a value curve continued from part-way starts on the curve, exactly', () => {
  type Curve = { values: Float32Array; time: number; duration: number };
  function curveOf(type: 'logarithmic' | 'sCurve', fadeIn: boolean, progress: number, gain = 0.8) {
    let curve: Curve | undefined;
    const param = {
      setValueAtTime: () => {},
      setValueCurveAtTime: (values: Float32Array, time: number, duration: number) => {
        curve = { values, time, duration };
      },
    } as unknown as AudioParam;
    const from = fadeIn ? 0 : gain;
    const to = fadeIn ? gain : 0;
    const end = scheduleFadePart(param, fadeIn, type, 3, 2 * (1 - progress), from, to, progress);
    return { curve: curve as Curve, end };
  }

  const seeded = (() => {
    let a = 7;
    return () => (a = (a * 16807) % 2147483647) / 2147483647;
  })();
  const progresses = [0, 1e-6, 0.25, 0.5, 1 - 1e-6, seeded(), seeded(), seeded()];

  it.each(
    (['logarithmic', 'sCurve'] as const).flatMap((type) => [
      [type, true] as const,
      [type, false] as const,
    ])
  )('%s (fade-in %s)', (type, fadeIn) => {
    for (const progress of progresses) {
      const { curve, end } = curveOf(type, fadeIn, progress);
      const n = curve.values.length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(curve.time).toBe(3);
      expect(end).toBe(3 + curve.duration);
      // The first point is the fade's value at the seek, the last its end.
      expect(curve.values[0]).toBe(Math.fround(fadeGainAt(type, progress, fadeIn) * 0.8));
      expect(curve.values[n - 1]).toBe(fadeIn ? Math.fround(0.8) : 0);
      // Every point is the fade's value at its own time.
      const step = Math.max(1, Math.floor(n / 97));
      for (let j = 0; j < n; j += step) {
        const f = progress + (1 - progress) * (j / (n - 1));
        expect(curve.values[j]).toBeCloseTo(fadeGainAt(type, f, fadeIn) * 0.8, 6);
      }
      // Monotonic, as the whole fade is.
      for (let j = 1; j < n; j++) {
        if (fadeIn) expect(curve.values[j]).toBeGreaterThanOrEqual(curve.values[j - 1]);
        else expect(curve.values[j]).toBeLessThanOrEqual(curve.values[j - 1]);
      }
    }
  });

  it.each([
    ['logarithmic', true],
    ['logarithmic', false],
    ['sCurve', true],
    ['sCurve', false],
  ] as const)('a whole %s fade (fade-in %s) is the unit curve, point for point', (type, fadeIn) => {
    const { curve } = curveOf(type, fadeIn, 0, 1);
    expect(Array.from(curve.values)).toEqual(Array.from(generateCurve(type, 10000, fadeIn)));
  });
});

describe('one rule for an exponential fade at a gain, drawn and scheduled', () => {
  it.each([NaN, Infinity, -Infinity, -1, 0.0005, 0.001])('gain %s: a line in both', (gain) => {
    const kinds: string[] = [];
    const param = {
      setValueAtTime: () => kinds.push('set'),
      linearRampToValueAtTime: () => kinds.push('linear'),
      exponentialRampToValueAtTime: () => kinds.push('exponential'),
      setValueCurveAtTime: () => kinds.push('curve'),
    } as unknown as AudioParam;
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain,
      fadeIn: { duration: 1, type: 'exponential' },
    });
    expect(kinds).toContain('linear');
    expect(kinds).not.toContain('exponential');
    expect(fadeGainAt('exponential', 0.25, true, gain)).toBe(0.25);
  });

  it.each([0.0011, 0.5, 2, 1e6])('gain %s: an exponential in both', (gain) => {
    const kinds: string[] = [];
    const param = {
      setValueAtTime: () => kinds.push('set'),
      linearRampToValueAtTime: () => kinds.push('linear'),
      exponentialRampToValueAtTime: () => kinds.push('exponential'),
      setValueCurveAtTime: () => kinds.push('curve'),
    } as unknown as AudioParam;
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain,
      fadeIn: { duration: 1, type: 'exponential' },
    });
    expect(kinds).toContain('exponential');
    expect(fadeGainAt('exponential', 0.25, true, gain)).not.toBe(0.25);
  });
});
