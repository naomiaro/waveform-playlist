import { describe, expect, it } from 'vitest';
import {
  BEAT_UNITS_PER_QUARTER as UNITS,
  beatsAxis,
  computeMusicalTicks,
  computeTimeTicks,
  snapSample,
  songGrid,
  timeAxis,
  timeGrid,
  type SnapTo,
  type TempoChange,
} from '../index';

const RATE = 48000;
const METERS = [{ beat: 0, numerator: 4, denominator: 4 }];
const SLOWER: TempoChange[] = [
  { beat: 0, bpm: 120 },
  { beat: 8, bpm: 60 },
];
const FAST_PART: TempoChange[] = [
  { beat: 0, bpm: 20 },
  { beat: 16, bpm: 900 },
  { beat: 400, bpm: 20 },
];
const RAMP: TempoChange[] = [
  { beat: 0, bpm: 70 },
  { beat: 40, bpm: 210, interpolation: 'linear' },
];
const on = (kind: typeof timeAxis, tempos: TempoChange[], samplesPerPixel = 1024) => {
  const axis = kind.create({ tempos, sampleRate: RATE, samplesPerPixel });
  const song = { tempos, meters: METERS };
  return { axis, beats: songGrid(song, axis), time: timeGrid(song, axis) };
};

describe('bars over even bars', () => {
  it('are as far apart at every tempo', () => {
    const { axis, beats } = on(beatsAxis, SLOWER);
    expect(beats.axis).toBeUndefined();
    const { ticks } = computeMusicalTicks({ ...beats, startPixel: 0, endPixel: 1200 });
    const bars = ticks.filter(({ type }) => type === 'major').map(({ pixel }) => pixel);
    expect(bars.length).toBeGreaterThan(5);
    expect(bars).toEqual(bars.map((_, i) => Math.round(axis.pixelAtBeat(4 * i))));
  });

  it('are drawn where a clip that starts on them is', () => {
    const { axis, beats } = on(beatsAxis, RAMP, 377);
    for (let beat = 0; beat < 80; beat += 0.5) {
      const start = beats.tempo.ticksToSeconds(beat * UNITS);
      expect(beats.pixelOf(beat * UNITS)).toBe(axis.clipBox({ start, duration: 1 }).left);
    }
  });
});

describe('minutes over even time', () => {
  it('need no axis', () => {
    expect(on(timeAxis, SLOWER).time).toEqual({ sampleRate: RATE, samplesPerPixel: 1024 });
  });
});

describe('minutes over even bars', () => {
  it('choose their steps for the typical tempo, not the first', () => {
    // Of two the faster: a beat of 24000 / 1024 px is a quarter of a second at 240.
    const { time } = on(beatsAxis, [
      { beat: 0, bpm: 60 },
      { beat: 8, bpm: 240 },
    ]);
    expect(time.samplesPerPixel).toBeCloseTo(512, 9);
  });

  const ticksOf = (tempos: TempoChange[], spp = 1024, startPixel = 0, endPixel = 3000) => {
    const { axis, time } = on(beatsAxis, tempos, spp);
    const ticks = computeTimeTicks({ ...time, width: 1e6, startPixel, endPixel });
    return { axis, ticks };
  };

  it('are as at even time where the tempo is 120 throughout', () => {
    const { ticks } = ticksOf([]);
    const even = computeTimeTicks({
      sampleRate: RATE,
      samplesPerPixel: 1024,
      width: 1e6,
      startPixel: 0,
      endPixel: 3000,
    });
    expect(ticks.map(({ seconds, type }) => [seconds, type])).toEqual(
      even.map(({ seconds, type }) => [seconds, type])
    );
    ticks.forEach(({ pixel }, i) => expect(Math.abs(pixel - even[i].pixel)).toBeLessThan(2));
  });

  it('are drawn at their time, closer together where the song is slower', () => {
    const { axis, ticks } = ticksOf(SLOWER);
    for (const { seconds, pixel } of ticks) {
      expect(pixel).toBe(Math.round(axis.pixelAtSeconds(seconds)));
    }
    const gapAt = (from: number) => {
      const [a, b] = ticks.filter(({ seconds }) => seconds >= from);
      return (b.pixel - a.pixel) / (b.seconds - a.seconds);
    };
    // Whole pixels, up to one off at each end of a step of half a second or more.
    expect(Math.abs(gapAt(1) - 2 * gapAt(6))).toBeLessThanOrEqual(6);
    expect(gapAt(1)).toBeGreaterThan(1.8 * gapAt(6));
  });

  it.each([SLOWER, FAST_PART, RAMP])('stay 12 px apart, labels too (%#)', (...tempos) => {
    for (const spp of [64, 500, 1024, 9000]) {
      const { ticks } = ticksOf(tempos as TempoChange[], spp);
      expect(ticks.length).toBeGreaterThan(3);
      let labelEnd = -Infinity;
      ticks.forEach(({ pixel, label }, i) => {
        if (i > 0) expect(pixel - ticks[i - 1].pixel).toBeGreaterThanOrEqual(11);
        if (label === undefined) return;
        expect(pixel).toBeGreaterThanOrEqual(labelEnd - 1);
        labelEnd = pixel + label.length * 7;
      });
    }
  });

  it('have labels that never run into each other, whatever the tempos', () => {
    let seed = 11;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    for (let song = 0; song < 1500; song++) {
      let beat = 0;
      const tempos = Array.from({ length: 6 }, () => {
        const change = { beat, bpm: Math.round(20 * 45 ** random()) };
        beat += 1 + Math.round(random() * 60);
        return change;
      });
      let labelEnd = -Infinity;
      for (const { pixel, label } of ticksOf(tempos, Math.round(64 * 140 ** random())).ticks) {
        if (label === undefined) continue;
        expect(pixel, JSON.stringify(tempos)).toBeGreaterThanOrEqual(labelEnd - 1);
        labelEnd = pixel + label.length * 7;
      }
    }
  });

  it('are the same drawn in pieces', () => {
    for (const tempos of [SLOWER, FAST_PART, RAMP]) {
      const whole = ticksOf(tempos).ticks;
      const pieces = [0, 1000, 2000].flatMap((at) => ticksOf(tempos, 1024, at, at + 1000).ticks);
      expect(pieces).toEqual(whole);
    }
  });

  it('are what a smart snap goes to: the nearest one drawn', () => {
    for (const tempos of [SLOWER, FAST_PART, RAMP]) {
      const { axis, time } = on(beatsAxis, tempos);
      const { ticks } = ticksOf(tempos);
      for (let pixel = 3.3; pixel < 2500; pixel += 17.7) {
        const sample = axis.secondsAtPixel(pixel) * RATE;
        const snapped = snapSample(sample, 'smart', { ...time, scaleMode: 'temporal' }) / RATE;
        const off = (seconds: number) => Math.abs(axis.pixelAtSeconds(seconds) - pixel);
        const nearest = Math.min(...ticks.map(({ seconds }) => off(seconds)));
        expect(off(snapped)).toBeCloseTo(nearest, 1);
        expect(ticks.some(({ seconds }) => Math.abs(seconds - snapped) < 1e-4)).toBe(true);
      }
    }
  });
});

describe('a time value over even bars', () => {
  it('goes to the step that is nearest on the timeline drawn', () => {
    // 120 bpm up to 2 s, then 20: the second after the change is a sixth as wide.
    const { axis, time } = on(beatsAxis, [
      { beat: 0, bpm: 120 },
      { beat: 5, bpm: 20 },
    ]);
    const snap = (seconds: number, to: SnapTo = 'second') =>
      snapSample(seconds * RATE, to, { ...time, scaleMode: 'temporal' }) / RATE;
    expect(axis.pixelAtSeconds(2.45) - axis.pixelAtSeconds(2)).toBeGreaterThan(
      axis.pixelAtSeconds(3) - axis.pixelAtSeconds(2.45)
    );
    expect(snap(2.45)).toBe(3);
    expect(snap(1.45)).toBe(1);
    expect(snap(-0.4)).toBe(0);
  });
});
