import { describe, it, expect, vi } from 'vitest';
import { scheduleClipFades, scheduleLiveClipFades } from '../clipFades';
import { fadeGainAt, generateCurve } from '../fades';
import { DEFAULT_FADE_TYPE } from '../fadeTypes';

type Call =
  | { kind: 'set'; value: number; time: number }
  | { kind: 'linear'; value: number; time: number }
  | { kind: 'exponential'; value: number; time: number }
  | { kind: 'curve'; values: Float32Array; time: number; duration: number };

/** An AudioParam that records what was scheduled on it, in order. */
function recordingParam() {
  const calls: Call[] = [];
  const param = {
    value: 1,
    setValueAtTime: (value: number, time: number) => {
      calls.push({ kind: 'set', value, time });
    },
    linearRampToValueAtTime: (value: number, time: number) => {
      calls.push({ kind: 'linear', value, time });
    },
    exponentialRampToValueAtTime: (value: number, time: number) => {
      calls.push({ kind: 'exponential', value, time });
    },
    setValueCurveAtTime: (values: Float32Array, time: number, duration: number) => {
      calls.push({ kind: 'curve', values, time, duration });
    },
  };
  return { param: param as unknown as AudioParam, calls };
}

function curves(calls: Call[]) {
  return calls.filter((c): c is Extract<Call, { kind: 'curve' }> => c.kind === 'curve');
}

describe('scheduleClipFades', () => {
  it('holds the clip gain when the clip has no fades', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, { startTime: 3, clipDuration: 2, gain: 0.5 });
    expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 3 }]);
  });

  it('treats null fades and fades of no length as no fade', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 2,
      gain: 1,
      fadeIn: null,
      fadeOut: { duration: 0, type: 'sCurve' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 1, time: 0 }]);
  });

  it('ramps a linear fade-in from 0 to the clip gain, and a linear fade-out back to 0', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 10,
      clipDuration: 4,
      gain: 0.8,
      fadeIn: { duration: 1, type: 'linear' },
      fadeOut: { duration: 0.5, type: 'linear' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0, time: 10 },
      { kind: 'linear', value: 0.8, time: 11 },
      { kind: 'set', value: 0.8, time: 13.5 },
      { kind: 'linear', value: 0, time: 14 },
    ]);
  });

  it.each(['sCurve', 'logarithmic'] as const)(
    'plays a %s fade-in as that curve scaled to the clip gain, not as a line',
    (type) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 2,
        clipDuration: 4,
        gain: 0.5,
        fadeIn: { duration: 1, type },
      });
      const [curve] = curves(calls);
      expect(curve.time).toBe(2);
      expect(curve.duration).toBe(1);
      const unit = generateCurve(type, curve.values.length, true);
      const quarter = Math.floor(curve.values.length / 4);
      expect(curve.values[quarter]).toBeCloseTo(unit[quarter] * 0.5, 6);
      // The point of the curve: a quarter of the way in it is not a quarter of the gain.
      expect(Math.abs(curve.values[quarter] - 0.125)).toBeGreaterThan(0.03);
      expect(calls.some((c) => c.kind === 'linear')).toBe(false);
    }
  );

  it.each(['sCurve', 'logarithmic'] as const)(
    'plays a %s fade-out as that curve, ending at the clip end',
    (type) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 2,
        clipDuration: 4,
        gain: 1,
        fadeOut: { duration: 1, type },
      });
      const [curve] = curves(calls);
      expect(curve.time).toBe(5);
      expect(curve.duration).toBe(1);
      const unit = generateCurve(type, curve.values.length, false);
      const quarter = Math.floor(curve.values.length / 4);
      expect(curve.values[quarter]).toBeCloseTo(unit[quarter], 6);
      expect(curve.values[0]).toBeGreaterThan(0.99);
      expect(curve.values[curve.values.length - 1]).toBeLessThan(0.01);
    }
  );

  it('plays an exponential fade with exponential ramps', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain: 1,
      fadeIn: { duration: 1, type: 'exponential' },
      fadeOut: { duration: 1, type: 'exponential' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0.001, time: 0 },
      { kind: 'exponential', value: 1, time: 1 },
      { kind: 'set', value: 1, time: 3 },
      { kind: 'exponential', value: 0.001, time: 4 },
    ]);
  });

  describe('a start part-way into the clip', () => {
    it('continues a linear fade-in from where it had got to', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 0.8,
        elapsed: 0.25,
        fadeIn: { duration: 1, type: 'linear' },
      });
      expect(calls[0].kind).toBe('set');
      expect((calls[0] as { value: number }).value).toBeCloseTo(0.2, 9);
      expect(calls[0].time).toBe(5);
      expect(calls[1]).toEqual({ kind: 'linear', value: 0.8, time: 5.75 });
    });

    it('continues an sCurve fade-in with the rest of the same curve', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 0.5,
        elapsed: 0.25,
        fadeIn: { duration: 1, type: 'sCurve' },
      });
      const [curve] = curves(calls);
      expect(curve.time).toBe(5);
      expect(curve.duration).toBeCloseTo(0.75, 9);
      // The rest is as many points as remain after the seek (0.25 × 9999 =
      // 2499.75: 7501), spread over the rest; the first is the fade's value
      // at the seek exactly, between points 2499 and 2500.
      expect(curve.values).toHaveLength(7501);
      expect(curve.values[0]).toBe(Math.fround(fadeGainAt('sCurve', 0.25, true) * 0.5));
      const unit = generateCurve('sCurve', 10000, true);
      expect(curve.values[0]).toBeGreaterThan(Math.fround(unit[2499] * 0.5));
      expect(curve.values[0]).toBeLessThan(Math.fround(unit[2500] * 0.5));
      // A quarter of the way through an sCurve: about 0.146 of the gain, not 0.25 of it.
      expect(curve.values[0]).toBeCloseTo(0.5 * 0.1464, 3);
      const last = curve.values[curve.values.length - 1];
      expect(last).toBeGreaterThan(0.495);
      expect(last).toBeLessThanOrEqual(0.5);
    });

    it('continues an exponential fade-in on the same exponential', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 1,
        elapsed: 0.5,
        fadeIn: { duration: 1, type: 'exponential' },
      });
      // Half-way from 0.001 to 1 on an exponential is their geometric mean.
      expect((calls[0] as { value: number }).value).toBeCloseTo(Math.sqrt(0.001), 9);
      expect(calls[1]).toEqual({ kind: 'exponential', value: 1, time: 5.5 });
    });

    it('past the fade-in: holds the gain, and the fade-out keeps its place at the clip end', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 0.8,
        elapsed: 2,
        fadeIn: { duration: 1, type: 'linear' },
        fadeOut: { duration: 0.5, type: 'linear' },
      });
      expect(calls).toEqual([
        { kind: 'set', value: 0.8, time: 5 },
        { kind: 'set', value: 0.8, time: 6.5 },
        { kind: 'linear', value: 0, time: 7 },
      ]);
    });

    it('inside the fade-out: continues it from where it had got to', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 0.8,
        elapsed: 3.75,
        fadeOut: { duration: 0.5, type: 'linear' },
      });
      expect(calls).toHaveLength(2);
      expect(calls[0].kind).toBe('set');
      expect((calls[0] as { value: number }).value).toBeCloseTo(0.4, 9);
      expect(calls[0].time).toBe(5);
      expect(calls[1]).toEqual({ kind: 'linear', value: 0, time: 5.25 });
    });

    it('inside an sCurve fade-out: the rest of the same curve', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 1,
        elapsed: 3.25,
        fadeOut: { duration: 1, type: 'sCurve' },
      });
      const [curve] = curves(calls);
      expect(curve.time).toBe(5);
      expect(curve.duration).toBeCloseTo(0.75, 9);
      expect(curve.values[0]).toBeCloseTo(1 - 0.1464, 3);
    });
  });

  it('shortens fades that together are longer than the clip, in proportion, and they do not overlap', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0.1,
      clipDuration: 0.3,
      gain: 1,
      fadeIn: { duration: 0.7, type: 'sCurve' },
      fadeOut: { duration: 0.2, type: 'sCurve' },
    });
    const [fadeIn, fadeOut] = curves(calls);
    expect(fadeIn.duration).toBeCloseTo(0.3 * (7 / 9), 9);
    expect(fadeOut.duration).toBeCloseTo(0.3 * (2 / 9), 9);
    // A value curve may not overlap another event: the browser throws.
    expect(fadeOut.time).toBeGreaterThanOrEqual(fadeIn.time + fadeIn.duration);
  });

  it('a clip of gain 0 stays at 0 whatever its fades', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 1,
      clipDuration: 4,
      gain: 0,
      fadeIn: { duration: 1, type: 'exponential' },
      fadeOut: { duration: 1, type: 'sCurve' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 0, time: 1 }]);
  });

  it('a start at the very end of the fade-in holds the gain', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 5,
      clipDuration: 4,
      gain: 0.8,
      elapsed: 1,
      fadeIn: { duration: 1, type: 'sCurve' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 0.8, time: 5 }]);
  });

  it('a start at or after the clip end, with a fade-out, is silent', () => {
    for (const elapsed of [4, 4.5]) {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        clipDuration: 4,
        gain: 0.8,
        elapsed,
        fadeOut: { duration: 1, type: 'sCurve' },
      });
      expect(calls).toEqual([{ kind: 'set', value: 0, time: 5 }]);
    }
  });

  it('a negative elapsed is a start at the clip start', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 5,
      clipDuration: 4,
      gain: 1,
      elapsed: -0.5,
      fadeIn: { duration: 1, type: 'linear' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0, time: 5 },
      { kind: 'linear', value: 1, time: 6 },
    ]);
  });

  it.each([NaN, -1, Infinity, '1' as unknown as number])(
    'a fade whose duration is %s is no fade',
    (duration) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 1,
        clipDuration: 4,
        gain: 0.5,
        fadeIn: { duration, type: 'sCurve' },
        fadeOut: { duration },
      });
      expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 1 }]);
    }
  );

  it('a fade-in of infinite length is no fade, and the fade-out still plays', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 1,
      clipDuration: 4,
      gain: 0.5,
      fadeIn: { duration: Infinity, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0.5, time: 1 },
      { kind: 'set', value: 0.5, time: 4 },
      { kind: 'linear', value: 0, time: 5 },
    ]);
  });

  it.each([0, -2])(
    'a clip of length %s has no room for fades: the gain is held',
    (clipDuration) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 1,
        clipDuration,
        gain: 0.5,
        fadeIn: { duration: 1, type: 'sCurve' },
        fadeOut: { duration: 1, type: 'linear' },
      });
      expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 1 }]);
    }
  );

  it('times that are not finite numbers never reach the param', () => {
    const fades = {
      fadeIn: { duration: 1, type: 'sCurve' as const },
      fadeOut: { duration: 1, type: 'linear' as const },
    };
    for (const bad of [NaN, Infinity]) {
      if (Number.isNaN(bad)) {
        const a = recordingParam();
        scheduleClipFades(a.param, { startTime: 1, clipDuration: bad, gain: 0.5, ...fades });
        expect(a.calls).toEqual([{ kind: 'set', value: 0.5, time: 1 }]);
      }

      const b = recordingParam();
      scheduleClipFades(b.param, {
        startTime: 1,
        clipDuration: 4,
        gain: 0.5,
        elapsed: bad,
        ...fades,
      });
      for (const call of b.calls) expect(Number.isFinite(call.time)).toBe(true);

      const c = recordingParam();
      scheduleClipFades(c.param, { startTime: bad, clipDuration: 4, gain: 0.5, ...fades });
      expect(c.calls).toEqual([]);
    }
  });

  it('an exponential fade of a clip quieter than the ramp floor is a line, not a rise to the floor', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain: 0.0005,
      fadeIn: { duration: 1, type: 'exponential' },
      fadeOut: { duration: 1, type: 'exponential' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0, time: 0 },
      { kind: 'linear', value: 0.0005, time: 1 },
      { kind: 'set', value: 0.0005, time: 3 },
      { kind: 'linear', value: 0, time: 4 },
    ]);
  });

  it('a start inside the fade-in of fades that touch: the fade-out starts where the fade-in ends', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 5,
      clipDuration: 2,
      gain: 1,
      elapsed: 0.25,
      fadeIn: { duration: 1, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0.25, time: 5 },
      { kind: 'linear', value: 1, time: 5.75 },
      { kind: 'set', value: 1, time: 5.75 },
      { kind: 'linear', value: 0, time: 6.75 },
    ]);
  });

  it('a clip exactly at the ramp floor: its exponential fade is a line from 0', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain: 0.001,
      fadeIn: { duration: 1, type: 'exponential' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0, time: 0 },
      { kind: 'linear', value: 0.001, time: 1 },
    ]);
  });

  it('a negative fade length is no fade: it does not count against the other fade', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 2.5,
      gain: 1,
      fadeIn: { duration: -1, type: 'linear' },
      fadeOut: { duration: 3, type: 'linear' },
    });
    // The 3s fade-out is longer than the 2.5s clip and is shortened to it.
    expect(calls).toEqual([
      { kind: 'set', value: 1, time: 0 },
      { kind: 'set', value: 1, time: 0 },
      { kind: 'linear', value: 0, time: 2.5 },
    ]);
  });

  describe('a start time already past (`now`)', () => {
    it('starts the envelope now, as the source does, with the same part of the clip', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 5,
        now: 5.002,
        clipDuration: 2,
        gain: 1,
        fadeIn: { duration: 1, type: 'sCurve' },
        fadeOut: { duration: 1, type: 'linear' },
      });
      const [curve] = curves(calls);
      expect(curve.time).toBe(5.002);
      expect(curve.duration).toBe(1);
      // The fade-out follows the moved curve; at 6 it would be inside it.
      expect(calls[1]).toEqual({ kind: 'set', value: 1, time: 5.002 + 1 });
    });

    it('changes nothing when the start is still ahead', () => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, { startTime: 5, now: 4.9, clipDuration: 2, gain: 0.5 });
      expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 5 }]);
    });
  });

  // A fade-in's end and the fade-out's start are one time. Computed by two
  // sums they differ by a rounding step for some inputs, and a browser
  // refuses an event inside a value curve (and a set before a ramp's end
  // flattens the ramp).
  describe('fades that touch never overlap, whatever the numbers', () => {
    /** Throws as a browser's AudioParam does, and for an event before the one before it. */
    function strictParam() {
      let last = -Infinity;
      let curveEnd = -Infinity;
      const at = (time: number, what: string) => {
        if (!Number.isFinite(time)) throw new Error(`${what}: time ${time}`);
        if (time < curveEnd) throw new Error(`${what} at ${time} is inside a curve to ${curveEnd}`);
        if (time < last) throw new Error(`${what} at ${time} is before an event at ${last}`);
        last = time;
      };
      const param = {
        value: 1,
        setValueAtTime: (_v: number, time: number) => at(time, 'set'),
        linearRampToValueAtTime: (_v: number, time: number) => at(time, 'linear ramp'),
        exponentialRampToValueAtTime: (value: number, time: number) => {
          if (!(value > 0)) throw new Error(`exponential ramp to ${value}`);
          at(time, 'exponential ramp');
        },
        setValueCurveAtTime: (values: Float32Array, time: number, duration: number) => {
          if (values.length < 2) throw new Error('a curve of fewer than 2 points');
          if (!(duration > 0)) throw new Error(`a curve of duration ${duration}`);
          at(time, 'curve');
          curveEnd = time + duration;
          last = curveEnd;
        },
      };
      return param as unknown as AudioParam;
    }

    it('two inputs that failed', () => {
      expect(() =>
        scheduleClipFades(strictParam(), {
          startTime: 0,
          clipDuration: 2,
          gain: 2,
          elapsed: 0.22507936507936507,
          fadeIn: { duration: 1.0084649357013404, type: 'logarithmic' },
          fadeOut: { duration: 0.9915350642986596, type: 'linear' },
        })
      ).not.toThrow();
      expect(() =>
        scheduleClipFades(strictParam(), {
          startTime: 22.723329134706137,
          clipDuration: 3.577,
          gain: 1,
          elapsed: 2.5346455248526083,
          fadeIn: { duration: 3.57, type: 'sCurve' },
          fadeOut: { duration: 0.007, type: 'sCurve' },
        })
      ).not.toThrow();
    });

    it('20000 random schedules', () => {
      // mulberry32: the same sequence on every run.
      let seed = 1049;
      const random = () => {
        seed = (seed + 0x6d2b79f5) | 0;
        let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      };
      const types = ['linear', 'sCurve', 'logarithmic', 'exponential'] as const;
      const failures: string[] = [];
      for (let i = 0; i < 20000; i++) {
        const clipDuration = 0.01 + random() * 6;
        const fadeIn = random() * clipDuration;
        // A third touch exactly, a third are longer than the clip, a third leave a gap.
        const kind = i % 3;
        const fadeOut =
          kind === 0
            ? clipDuration - fadeIn
            : kind === 1
              ? clipDuration * (0.5 + random())
              : random() * (clipDuration - fadeIn);
        const startTime = random() * 30;
        const schedule = {
          startTime,
          clipDuration,
          gain: random() < 0.1 ? 0.0004 : 0.05 + random() * 2,
          elapsed: random() < 0.2 ? 0 : random() * clipDuration * 1.1,
          now: random() < 0.3 ? startTime + random() * 0.01 : undefined,
          fadeIn: { duration: fadeIn, type: types[Math.floor(random() * 4)] },
          fadeOut: { duration: fadeOut, type: types[Math.floor(random() * 4)] },
        };
        try {
          scheduleClipFades(strictParam(), schedule);
        } catch (err) {
          failures.push(`${i}: ${String(err)} ${JSON.stringify(schedule)}`);
        }
      }
      expect(failures).toEqual([]);
    });
  });
});

describe('a clip with no end (`clipDuration: Infinity`, a stream)', () => {
  it('plays its fade-in and has no fade-out', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 2,
      clipDuration: Infinity,
      gain: 1,
      fadeIn: { duration: 0.5, type: 'linear' },
      fadeOut: { duration: 1, type: 'sCurve' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 0, time: 2 },
      { kind: 'linear', value: 1, time: 2.5 },
    ]);
  });

  it('continues the fade-in from a start part-way in, and holds the gain after it', () => {
    const a = recordingParam();
    scheduleClipFades(a.param, {
      startTime: 2,
      clipDuration: Infinity,
      gain: 1,
      elapsed: 0.25,
      fadeIn: { duration: 0.5, type: 'linear' },
    });
    expect(a.calls).toEqual([
      { kind: 'set', value: 0.5, time: 2 },
      { kind: 'linear', value: 1, time: 2.25 },
    ]);

    const b = recordingParam();
    scheduleClipFades(b.param, {
      startTime: 2,
      clipDuration: Infinity,
      gain: 1,
      elapsed: 30,
      fadeIn: { duration: 0.5, type: 'linear' },
      fadeOut: { duration: 1, type: 'linear' },
    });
    expect(b.calls).toEqual([{ kind: 'set', value: 1, time: 2 }]);
  });

  it('a clip of length -Infinity holds the gain', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 1,
      clipDuration: -Infinity,
      gain: 0.5,
      fadeIn: { duration: 1, type: 'linear' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 1 }]);
  });
});

describe('a clip that plays at a rate (`rate`, media seconds per second of the clock)', () => {
  const fades = {
    fadeIn: { duration: 2, type: 'linear' },
    fadeOut: { duration: 2, type: 'linear' },
  } as const;

  it('rate 1 and no rate schedule the same envelope', () => {
    const a = recordingParam();
    const b = recordingParam();
    scheduleClipFades(a.param, { startTime: 5, clipDuration: 10, gain: 1, elapsed: 1, ...fades });
    scheduleClipFades(b.param, {
      startTime: 5,
      clipDuration: 10,
      gain: 1,
      elapsed: 1,
      rate: 1,
      ...fades,
    });
    expect(b.calls).toEqual(a.calls);
  });

  it.each([
    [2, 101, 104, 105],
    [0.5, 104, 116, 120],
  ])(
    'at rate %s the fades cover the same part of the clip, on the clock',
    (rate, fadeInEnd, fadeOutStart, fadeOutEnd) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, { startTime: 100, clipDuration: 10, gain: 1, rate, ...fades });
      expect(calls).toEqual([
        { kind: 'set', value: 0, time: 100 },
        { kind: 'linear', value: 1, time: fadeInEnd },
        { kind: 'set', value: 1, time: fadeOutStart },
        { kind: 'linear', value: 0, time: fadeOutEnd },
      ]);
    }
  );

  it('elapsed is clip seconds: a start part-way in counts what is left at the rate', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 100,
      clipDuration: 10,
      gain: 1,
      elapsed: 4,
      rate: 2,
      fadeOut: { duration: 2, type: 'linear' },
    });
    expect(calls).toEqual([
      { kind: 'set', value: 1, time: 100 },
      { kind: 'set', value: 1, time: 102 },
      { kind: 'linear', value: 0, time: 103 },
    ]);
  });

  it.each([0, -1, NaN, Infinity])(
    'at rate %s the clip does not move forward: the gain holds the envelope at elapsed',
    (rate) => {
      const { param, calls } = recordingParam();
      scheduleClipFades(param, {
        startTime: 100,
        clipDuration: 10,
        gain: 0.8,
        elapsed: 1,
        rate,
        ...fades,
      });
      expect(calls).toEqual([{ kind: 'set', value: 0.4, time: 100 }]);
    }
  );

  it('a held value-curve fade holds the curve at elapsed', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 100,
      clipDuration: 10,
      gain: 1,
      elapsed: 9,
      rate: 0,
      fadeOut: { duration: 2, type: 'sCurve' },
    });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call.kind).toBe('set');
    expect(call.time).toBe(100);
    expect((call as { value: number }).value).toBeCloseTo(0.5, 2);
  });

  it('a fade duration that is not a number is no fade at any rate', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 100,
      clipDuration: 10,
      gain: 1,
      rate: 2,
      fadeIn: { duration: '2' as unknown as number, type: 'linear' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 1, time: 100 }]);
  });

  it('a rate so small that the clip times overflow the clock holds the gain, as at 0', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 100,
      clipDuration: 10,
      gain: 1,
      elapsed: 1,
      rate: 5e-324,
      fadeIn: { duration: 2, type: 'linear' },
    });
    expect(calls).toEqual([{ kind: 'set', value: 0.5, time: 100 }]);
  });

  it.each([
    [
      'the clip length',
      { clipDuration: 10, fadeIn: { duration: 1e-300, type: 'linear' as const } },
      0,
    ],
    [
      'elapsed',
      { clipDuration: 1e-300, elapsed: 10, fadeOut: { duration: 1e-301, type: 'linear' as const } },
      0,
    ],
    ['the fade-in', { clipDuration: 1e-300, fadeIn: { duration: 10, type: 'linear' as const } }, 0],
    [
      'the fade-out',
      { clipDuration: 1e-300, elapsed: 5e-301, fadeOut: { duration: 10, type: 'linear' as const } },
      0.5,
    ],
  ])('only %s overflowing the clock is enough to hold', (_name, fields, held) => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, { startTime: 100, gain: 1, rate: 1e-320, ...fields });
    expect(calls).toHaveLength(1);
    expect(calls[0].kind).toBe('set');
    expect((calls[0] as { value: number }).value).toBeCloseTo(held, 6);
  });

  it('a held clip starts at now when its start is past', () => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 100,
      now: 103,
      clipDuration: 10,
      gain: 1,
      rate: 0,
      ...fades,
    });
    expect(calls).toEqual([{ kind: 'set', value: 0, time: 103 }]);
  });
});

describe('scheduleLiveClipFades', () => {
  /** A param of a live context: records, and can refuse a value curve. */
  function liveParam() {
    const param = {
      value: 0.3,
      cancelScheduledValues: vi.fn(),
      setValueAtTime: vi.fn(),
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setValueCurveAtTime: vi.fn(),
    };
    return param;
  }
  const clip = {
    startTime: 5,
    clipDuration: 4,
    gain: 0.7,
    fadeIn: { duration: 1, type: 'sCurve' as const },
  };

  it('clears the param, then schedules the fades against the context clock', () => {
    const param = liveParam();
    scheduleLiveClipFades(param as unknown as AudioParam, { currentTime: 1 }, clip, 'clip "a"');
    expect(param.cancelScheduledValues.mock.calls).toEqual([[0]]);
    expect(param.cancelScheduledValues.mock.invocationCallOrder[0]).toBeLessThan(
      param.setValueCurveAtTime.mock.invocationCallOrder[0]
    );
    expect(param.setValueCurveAtTime.mock.calls[0].slice(1)).toEqual([5, 1]);
  });

  it('a start time already past starts now', () => {
    const param = liveParam();
    scheduleLiveClipFades(param as unknown as AudioParam, { currentTime: 5.25 }, clip, 'clip "a"');
    expect(param.setValueCurveAtTime.mock.calls[0].slice(1)).toEqual([5.25, 1]);
  });

  it('a schedule the browser refuses once is made again from a clean param, with the clock read again', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const param = liveParam();
    const context = { currentTime: 5.001 };
    param.setValueCurveAtTime.mockImplementationOnce(() => {
      context.currentTime = 5.004;
      throw new DOMException('overlaps', 'NotSupportedError');
    });
    scheduleLiveClipFades(param as unknown as AudioParam, context, clip, 'clip "a"');
    expect(param.setValueCurveAtTime.mock.calls.map((call) => call[1])).toEqual([5.001, 5.004]);
    expect(param.cancelScheduledValues.mock.calls).toEqual([[0], [0]]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a schedule refused twice leaves the clip at its gain, with a warning that names it', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const param = liveParam();
    param.setValueCurveAtTime.mockImplementation(() => {
      throw new DOMException('overlaps', 'NotSupportedError');
    });
    expect(() =>
      scheduleLiveClipFades(param as unknown as AudioParam, { currentTime: 1 }, clip, 'clip "a"')
    ).not.toThrow();
    expect(param.setValueCurveAtTime).toHaveBeenCalledTimes(2);
    // Cleared before each try, and after the last one.
    expect(param.cancelScheduledValues.mock.calls).toEqual([[0], [0], [0]]);
    expect(param.value).toBe(0.7);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls[0][0]).toMatch(/could not schedule the fades of clip "a"/);
    warn.mockRestore();
  });

  it.each([NaN, Infinity])(
    'a gain of %s does not throw: nothing is set, with a warning',
    (gain) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const param = liveParam();
      // As a browser does for a value that is not finite.
      param.setValueAtTime.mockImplementation((value: number) => {
        if (!Number.isFinite(value)) throw new TypeError('non-finite');
      });
      param.setValueCurveAtTime.mockImplementation((values: Float32Array) => {
        if (!values.every(Number.isFinite)) throw new TypeError('non-finite');
      });
      let stored = 0.3;
      Object.defineProperty(param, 'value', {
        get: () => stored,
        set: (value: number) => {
          if (!Number.isFinite(value)) throw new TypeError('non-finite');
          stored = value;
        },
      });
      expect(() =>
        scheduleLiveClipFades(
          param as unknown as AudioParam,
          { currentTime: 1 },
          { ...clip, gain },
          'clip "a"'
        )
      ).not.toThrow();
      expect(stored).toBe(0.3);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    }
  );
});

describe('a fade with no type plays the default curve, DEFAULT_FADE_TYPE (logarithmic)', () => {
  const schedules = [
    ['from the start', { startTime: 1, clipDuration: 4, gain: 0.8 }],
    ['from part-way into the fade-in', { startTime: 1, clipDuration: 4, gain: 0.8, elapsed: 0.25 }],
    ['from part-way into the fade-out', { startTime: 1, clipDuration: 4, gain: 0.8, elapsed: 3.5 }],
    ['with fades longer than the clip, scaled', { startTime: 1, clipDuration: 1.2, gain: 0.8 }],
  ] as const;

  it.each(schedules)('%s: the same events as the default type written out', (_name, base) => {
    const untyped = recordingParam();
    scheduleClipFades(untyped.param, {
      ...base,
      fadeIn: { duration: 1 },
      fadeOut: { duration: 1, type: null as never },
    });
    const typed = recordingParam();
    scheduleClipFades(typed.param, {
      ...base,
      fadeIn: { duration: 1, type: DEFAULT_FADE_TYPE },
      fadeOut: { duration: 1, type: DEFAULT_FADE_TYPE },
    });
    expect(untyped.calls).toEqual(typed.calls);
    expect(curves(untyped.calls).length).toBeGreaterThan(0);
  });

  it('is logarithmic: a value curve, not a linear ramp', () => {
    expect(DEFAULT_FADE_TYPE).toBe('logarithmic');
    const { param, calls } = recordingParam();
    scheduleClipFades(param, { startTime: 0, clipDuration: 4, gain: 1, fadeIn: { duration: 1 } });
    const [curve] = curves(calls);
    expect(curve.values[0]).toBe(0);
    expect(Array.from(curve.values.slice(0, 50))).toEqual(
      Array.from(generateCurve('logarithmic', 10000, true).slice(0, 50))
    );
    expect(calls.some((c) => c.kind === 'linear')).toBe(false);
  });
});

describe('a fade-in with no room left at a late start time (WebKit: "Events are overlapping")', () => {
  it('sets the gain and leaves the fade-out curve alone at its own start', () => {
    const { param, calls } = recordingParam();
    const elapsed = 1 - 1e-12;
    expect(1e6 + (1 - elapsed)).toBe(1e6);
    scheduleClipFades(param, {
      startTime: 1e6,
      clipDuration: 2,
      gain: 0.5,
      elapsed,
      fadeIn: { duration: 1, type: 'sCurve' },
      fadeOut: { duration: 1, type: 'sCurve' },
    });
    expect(calls.filter((c) => c.kind !== 'curve')).toEqual([
      { kind: 'set', value: 0.5, time: 1e6 },
    ]);
    const [fadeOut] = curves(calls);
    expect(curves(calls)).toHaveLength(1);
    expect(fadeOut.time).toBe(1e6);
    expect(fadeOut.values[0]).toBeCloseTo(0.5, 6);
  });
});

describe('a curve fade ends exactly at the clip gain, and a fade-out exactly at 0', () => {
  it.each([
    ['logarithmic', 1],
    ['logarithmic', 0.7],
    ['sCurve', 0.7],
  ] as const)('%s at gain %s', (type, gain) => {
    const { param, calls } = recordingParam();
    scheduleClipFades(param, {
      startTime: 0,
      clipDuration: 4,
      gain,
      fadeIn: { duration: 1, type },
      fadeOut: { duration: 1, type },
    });
    const [rise, fall] = curves(calls);
    // The param holds a curve's last value after it: the gain itself, as a
    // Float32Array stores it (an AudioParam's value is single precision too).
    expect(rise.values[0]).toBe(0);
    expect(rise.values[rise.values.length - 1]).toBe(Math.fround(gain));
    expect(fall.values[0]).toBe(Math.fround(gain));
    expect(fall.values[fall.values.length - 1]).toBe(0);
  });
});
