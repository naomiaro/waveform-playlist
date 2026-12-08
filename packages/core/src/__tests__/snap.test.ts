import { describe, it, expect } from 'vitest';
import {
  snapSampleToStep,
  snapSampleToBeats,
  snapTick,
  snapTickLine,
  snapSample,
  constantTempo,
  type SampleSnapGrid,
} from '../utils/snap';
import type { SnapTo } from '../utils/musicalTicks';
import { computeMusicalTicks, type MeterEntry } from '../utils/musicalTicks';
import {
  samplesToTicks,
  ticksToSamples,
  snapToGrid,
  ticksPerBar,
  ticksPerBeat,
} from '../utils/beatsAndBars';

describe('snapSampleToStep', () => {
  it('snaps to the nearest whole-sample tick', () => {
    const half = { num: 1, den: 2 };
    expect(snapSampleToStep(24100, half, 48000)).toBe(24000);
    expect(snapSampleToStep(36001, half, 48000)).toBe(48000);
  });

  it('lands on the exact tick when the step is not a whole number of samples', () => {
    // 1/200 s at 44100 Hz is 220.5 samples; tick 1000 is sample 220500. A grid
    // rounded to 221 samples would put it at 221000.
    const step = { num: 1, den: 200 };
    expect(snapSampleToStep(220510, step, 44100)).toBe(Math.round((1000 * 44100) / 200));
    expect(snapSampleToStep(220510, step, 44100)).toBe(220500);
    expect(snapSampleToStep(220.4, step, 44100)).toBe(221); // tick 1 = round(220.5)
  });

  it('snaps a negative position to a tick', () => {
    const step = { num: 1, den: 200 };
    // Ticks are at k * 220.5: -110 is nearer tick 0 (answered as +0, never
    // -0, which a readout would print as "-0.00"), -111 nearer tick -1 (-220.5 -> -220).
    expect(Object.is(snapSampleToStep(-110, step, 44100), 0)).toBe(true);
    expect(snapSampleToStep(-111, step, 44100)).toBe(-220);
    expect(snapSampleToStep(-441, step, 44100)).toBe(-441);
  });

  it('returns the position when the step is under one sample', () => {
    expect(snapSampleToStep(12.3, { num: 1, den: 200000 }, 48000)).toBe(12.3);
  });

  it('snaps with a step of exactly one sample, and not with one a hair under', () => {
    expect(snapSampleToStep(10.4, { num: 1, den: 20000 }, 20000)).toBe(10);
    expect(snapSampleToStep(10.4, { num: 1, den: 20001 }, 20000)).toBe(10.4);
  });

  it('lands on the sample a clip at the tick starts at, at a rate that is not whole grid units a sample', () => {
    // 56108 Hz: 0.125 s (tick 25 of 1/200 s) is 7013.5 samples; a clip at 0.125 s
    // starts at sample 7013.
    expect(snapSampleToStep(7013.4, { num: 1, den: 200 }, 56108)).toBe(7013);
  });

  it.each([
    ['sampleRate 0', { num: 1, den: 2 }, 0],
    ['sampleRate NaN', { num: 1, den: 2 }, NaN],
    ['num 0', { num: 0, den: 2 }, 48000],
    ['den 0', { num: 1, den: 0 }, 48000],
    ['num Infinity', { num: Infinity, den: 2 }, 48000],
    ['den negative', { num: 1, den: -2 }, 48000],
  ])('returns the position for %s', (_name, step, sampleRate) => {
    expect(snapSampleToStep(1234.5, step, sampleRate)).toBe(1234.5);
  });
});

describe('snapSampleToBeats', () => {
  const entries = (numerator: number, denominator: number) => [{ tick: 0, numerator, denominator }];
  const base = { bpm: 120, sampleRate: 48000, meterEntries: entries(4, 4) };

  it('snaps to a beat (24000 samples at 120 bpm, 48000 Hz)', () => {
    expect(snapSampleToBeats(11000, { ...base, snapTo: 'beat' })).toBe(0);
    expect(snapSampleToBeats(13000, { ...base, snapTo: 'beat' })).toBe(24000);
    expect(snapSampleToBeats(60000, { ...base, snapTo: 'beat' })).toBe(72000);
  });

  it('snaps to a bar (96000 samples)', () => {
    expect(snapSampleToBeats(40000, { ...base, snapTo: 'bar' })).toBe(0);
    expect(snapSampleToBeats(50000, { ...base, snapTo: 'bar' })).toBe(96000);
  });

  it('follows the meter and the tempo', () => {
    // 6/8 at 90 bpm: a beat is an eighth, 96 ticks = 96*60*44100/(90*192) samples.
    const beat = Math.round((96 * 60 * 44100) / (90 * 192));
    const options = {
      snapTo: 'beat' as const,
      bpm: 90,
      sampleRate: 44100,
      meterEntries: entries(6, 8),
    };
    expect(snapSampleToBeats(beat + 5, options)).toBe(beat);
  });

  it('follows a meter change', () => {
    // 4/4 for one bar (768 ticks), then 3/4: bars are 576 ticks after that.
    const meterEntries = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 768, numerator: 3, denominator: 4 },
    ];
    const at = (ticks: number) => Math.round((ticks * 60 * 48000) / (120 * 192));
    const options = { snapTo: 'bar' as const, bpm: 120, sampleRate: 48000, meterEntries };
    expect(snapSampleToBeats(at(768 + 576) + 20, options)).toBe(at(768 + 576));
  });

  it.each([
    ['bpm 0', { bpm: 0 }],
    ['bpm NaN', { bpm: NaN }],
    ['bpm negative', { bpm: -120 }],
    ['sampleRate 0', { sampleRate: 0 }],
    ['sampleRate NaN', { sampleRate: NaN }],
    ['sampleRate negative', { sampleRate: -48000 }],
    ['ppqn 0', { ppqn: 0 }],
    ['ppqn NaN', { ppqn: NaN }],
    ['ppqn 1.5', { ppqn: 1.5 }],
    ['ppqn 0.5', { ppqn: 0.5 }],
    ['ppqn negative', { ppqn: -1 }],
    ['meterEntries not an array', { meterEntries: undefined as unknown as never[] }],
  ])('returns the position for %s', (_name, override) => {
    // Not a whole sample: a position returned by snapSample and then rounded would be 13000.
    expect(snapSampleToBeats(13000.4, { ...base, snapTo: 'beat', ...override })).toBe(13000.4);
  });

  it('snaps a negative position to a beat line', () => {
    // A beat is 24000 samples: -11000 is nearer the line at 0, -13000 nearer -24000.
    expect(Object.is(snapSampleToBeats(-11000, { ...base, snapTo: 'beat' }), 0)).toBe(true);
    expect(snapSampleToBeats(-13000, { ...base, snapTo: 'beat' })).toBe(-24000);
  });

  it('returns +0, not -0, through a meter entry at tick -0', () => {
    const result = snapSampleToBeats(-11000, {
      ...base,
      snapTo: 'beat',
      meterEntries: [{ tick: -0, numerator: 4, denominator: 4 }],
    });
    expect(Object.is(result, 0)).toBe(true);
  });

  it("returns the position for 'off'", () => {
    expect(snapSampleToBeats(777, { ...base, snapTo: 'off' })).toBe(777);
  });

  // The arithmetic the move modifier and the trim snap each had before they
  // shared this function: ticks at 192 per quarter note, a grid of ticksPerBar
  // or ticksPerBeat, Math.round to the nearest line. It rounded the position to
  // a whole tick first; the snap no longer does (#1139), so within half a tick
  // of a midpoint between two lines it goes to the line nearest the position.
  describe('gives the samples the earlier bar and beat snap gave, away from midpoints', () => {
    const earlier = (
      pos: number,
      snapTo: 'bar' | 'beat',
      bpm: number,
      sampleRate: number,
      [num, den]: [number, number]
    ) => {
      const grid = snapTo === 'bar' ? ticksPerBar([num, den]) : ticksPerBeat([num, den]);
      const ticks = samplesToTicks(pos, bpm, sampleRate);
      return ticksToSamples(snapToGrid(ticks, grid), bpm, sampleRate);
    };
    const meters: Array<[number, number]> = [
      [4, 4],
      [3, 4],
      [7, 8],
    ];
    it.each(meters)('in %i/%i', (num, den) => {
      let compared = 0;
      let nearMidpoint = 0;
      for (const bpm of [60, 90, 120, 133.5, 174]) {
        for (const sampleRate of [44100, 48000]) {
          for (const snapTo of ['bar', 'beat'] as const) {
            for (let pos = 0; pos < sampleRate * 20; pos += 977) {
              const got = snapSampleToBeats(pos, {
                snapTo,
                bpm,
                sampleRate,
                meterEntries: entries(num, den),
              });
              const grid = snapTo === 'bar' ? ticksPerBar([num, den]) : ticksPerBeat([num, den]);
              const exactLines = (pos * 192 * bpm) / (60 * sampleRate) / grid;
              const fromMidpoint = Math.abs(exactLines - Math.floor(exactLines) - 0.5) * grid;
              const expected =
                fromMidpoint < 0.5
                  ? ticksToSamples(Math.floor(exactLines + 0.5) * grid, bpm, sampleRate)
                  : earlier(pos, snapTo, bpm, sampleRate, [num, den]);
              if (fromMidpoint < 0.5) nearMidpoint++;
              expect(got, `${snapTo} ${num}/${den} ${bpm} bpm ${sampleRate} Hz at ${pos}`).toBe(
                expected
              );
              compared++;
            }
          }
        }
      }
      expect(compared).toBeGreaterThan(10000);
      expect(nearMidpoint).toBeGreaterThan(0);
    });

    it.each(meters)('on every tick, ties included, in %i/%i', (num, den) => {
      for (const snapTo of ['bar', 'beat'] as const) {
        for (let tick = 0; tick < 4000; tick++) {
          const pos = ticksToSamples(tick, 120, 48000);
          expect(
            snapSampleToBeats(pos, {
              snapTo,
              bpm: 120,
              sampleRate: 48000,
              meterEntries: entries(num, den),
            }),
            `${snapTo} ${num}/${den} tick ${tick}`
          ).toBe(earlier(pos, snapTo, 120, 48000, [num, den]));
        }
      }
    });
  });
});

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe('snapTick', () => {
  const grid = (ticksPerPixel: number, meterEntries: MeterEntry[] = []) => ({
    meterEntries,
    ppqn: 960,
    ticksPerPixel,
  });

  it('smart takes the beats ruler step: 1/32 of a beat at 1000 px a beat', () => {
    expect(snapTick(44, 'smart', grid(0.96))).toBe(30);
  });

  it('an unusable meter or ppqn leaves the tick, never NaN', () => {
    const zero: MeterEntry[] = [{ tick: 0, numerator: 4, denominator: 0 }];
    expect(snapTick(1234, 'beat', grid(1, zero))).toBe(1234);
    expect(snapTick(1234, 'smart', grid(1, zero))).toBe(1234);
    expect(snapTick(1234, 'beat', { ...grid(1), ppqn: NaN })).toBe(1234);
  });

  it('a ppqn isValidPpqn refuses has no grid: no line, the tick unchanged', () => {
    for (const ppqn of [0, -1, NaN, Infinity, 1.5, 0.5]) {
      for (const snapTo of ['beat', 'smart'] as const) {
        expect(snapTickLine(100.3, snapTo, { ...grid(1), ppqn })).toBeNull();
        expect(snapTick(100.3, snapTo, { ...grid(1), ppqn })).toBe(100.3);
      }
    }
  });

  it('smart takes groups of bars when zoomed far out (16 bars at 0.3 px a beat)', () => {
    expect(snapTick(40000, 'smart', grid(3200))).toBe(61440);
  });

  it('musical values go through snapTickToGrid', () => {
    expect(snapTick(1000, 'beat', grid(10))).toBe(960);
  });

  it('leaves the tick for a value that does not snap in ticks, or no ruler step', () => {
    expect(snapTick(1000, 'centisecond', grid(10))).toBe(1000);
    expect(snapTick(1000, 'off', grid(10))).toBe(1000);
    expect(snapTick(1000, 'nope' as never, grid(10))).toBe(1000);
    expect(snapTick(1000, 'smart', grid(NaN))).toBe(1000);
  });

  it('smart lands on the nearest drawn tick', () => {
    const meters: MeterEntry[][] = [
      [{ tick: 0, numerator: 4, denominator: 4 }],
      [{ tick: 0, numerator: 3, denominator: 4 }],
      [{ tick: 0, numerator: 7, denominator: 8 }],
      [{ tick: 0, numerator: 5, denominator: 4 }],
      [{ tick: 0, numerator: 6, denominator: 8 }],
    ];
    const pixelsPerBeatList = [0.05, 0.3, 1, 3, 7, 13, 50, 100, 300, 600, 1000];
    const random = mulberry32(1139);
    let checked = 0;
    for (const ppqn of [960, 192]) {
      // 4/4 for four bars, then 7/8
      const map: MeterEntry[] = [
        { tick: 0, numerator: 4, denominator: 4 },
        { tick: 16 * ppqn, numerator: 7, denominator: 8 },
      ];
      for (const meterEntries of [...meters, map]) {
        for (const pixelsPerBeat of pixelsPerBeatList) {
          // pixels per quarter note: the zoom is the same for every segment
          const ticksPerPixel = ppqn / pixelsPerBeat;
          for (let i = 0; i < 200; i++) {
            const input = random() * 64 * ppqn * (1 + 1 / pixelsPerBeat);
            const snapped = snapTick(input, 'smart', { meterEntries, ppqn, ticksPerPixel });
            const inputPx = input / ticksPerPixel;
            const { ticks } = computeMusicalTicks({
              meterEntries,
              ticksPerPixel,
              startPixel: Math.max(0, Math.floor(inputPx) - 3000),
              endPixel: Math.floor(inputPx) + 3000,
              ppqn,
            });
            const drawn = ticks.map((tick) => tick.pixel);
            const px = Math.round(snapped / ticksPerPixel);
            const nearest = Math.min(...drawn.map((d) => Math.abs(d - inputPx)));
            const context = { ppqn, meterEntries, pixelsPerBeat, input, snapped };
            expect(drawn, JSON.stringify(context)).toContain(px);
            expect(Math.abs(px - inputPx), JSON.stringify(context)).toBeLessThanOrEqual(
              nearest + 1
            );
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(2 * 6 * 11 * 200);
  });
});

describe('snapTickLine', () => {
  const grid = (ticksPerPixel: number, meterEntries: MeterEntry[] = []) => ({
    meterEntries,
    ppqn: 960,
    ticksPerPixel,
  });

  it('is the line, also a line equal to the tick', () => {
    expect(snapTickLine(1234, 'beat', grid(1))).toBe(960);
    expect(snapTickLine(960, 'beat', grid(1))).toBe(960);
    expect(snapTickLine(44, 'smart', grid(0.96))).toBe(30);
  });

  it('is null where there is no grid', () => {
    const zero: MeterEntry[] = [{ tick: 0, numerator: 4, denominator: 0 }];
    expect(snapTickLine(1234, 'off', grid(1))).toBeNull();
    expect(snapTickLine(1234, 'second', grid(1))).toBeNull();
    expect(snapTickLine(1234, 'nope' as SnapTo, grid(1))).toBeNull();
    expect(snapTickLine(1234, 'smart', grid(NaN))).toBeNull();
    expect(snapTickLine(1234, 'beat', grid(1, zero))).toBeNull();
    expect(snapTickLine(1234, 'smart', grid(1, zero))).toBeNull();
  });
});

describe('snapSample', () => {
  const T: SampleSnapGrid = { scaleMode: 'temporal', sampleRate: 48000, samplesPerPixel: 1024 };
  const tempo = constantTempo(120, [4, 4]);

  it('snaps to each time unit', () => {
    expect(snapSample(30000, 'second', T)).toBe(48000);
    expect(snapSample(7000, 'decisecond', T)).toBe(4800);
    expect(snapSample(1234, 'centisecond', T)).toBe(1440);
    expect(snapSample(1234, 'millisecond', T)).toBe(1248);
  });

  it('a tempo whose ppqn isValidPpqn refuses has no musical grid, as in snapSampleToBeats', () => {
    for (const ppqn of [1.5, 0.5]) {
      const grid: SampleSnapGrid = {
        ...T,
        scaleMode: 'beats',
        tempo: constantTempo(120, [4, 4], ppqn),
        ticksPerPixel: 1,
      };
      expect(snapSample(30000, 'beat', grid)).toBe(30000);
      expect(snapSample(30000, 'smart', grid)).toBe(30000);
    }
  });

  it('sample is the nearest whole sample', () => {
    expect(snapSample(1234.4, 'sample', T)).toBe(1234);
    expect(snapSample(1234.6, 'sample', T)).toBe(1235);
  });

  it('smart in time mode is the time ruler step (1 s at 1024 samples per pixel)', () => {
    expect(snapSample(30000, 'smart', T)).toBe(48000);
  });

  it('smart where the time ruler draws no step leaves the position', () => {
    expect(snapSample(30000, 'smart', { ...T, samplesPerPixel: NaN })).toBe(30000);
  });

  it('a musical value with no tempo leaves the position', () => {
    expect(snapSample(30000, 'beat', T)).toBe(30000);
  });

  it('a musical value snaps on the tempo, in time mode too', () => {
    expect(snapSample(30000, 'beat', { ...T, tempo })).toBe(24000);
    expect(snapSample(36000, 'beat', { ...T, tempo })).toBe(48000); // a tie snaps up
  });

  it('converts samples to ticks without rounding (11.52 ticks snaps to 0 on 1/32)', () => {
    expect(snapSample(1440, '1/32', { ...T, tempo })).toBe(0);
  });

  it('smart in beats mode is the beats ruler step (1 beat at 23.4 px a beat)', () => {
    expect(
      snapSample(30000, 'smart', { ...T, scaleMode: 'beats', ticksPerPixel: 8.192, tempo })
    ).toBe(24000);
  });

  it('an unusable tempo or meter leaves the position, never NaN', () => {
    const bad = [
      constantTempo(0, [4, 4]),
      constantTempo(NaN, [4, 4]),
      constantTempo(Infinity, [4, 4]),
      constantTempo(120, [4, 0]),
    ];
    for (const t of bad) {
      for (const value of ['beat', 'bar', '1/16', '1/8T'] as SnapTo[]) {
        expect(snapSample(30000, value, { ...T, tempo: t }), `${value}`).toBe(30000);
      }
      expect(
        snapSample(30000, 'smart', { ...T, scaleMode: 'beats', ticksPerPixel: 8.192, tempo: t })
      ).toBe(30000);
    }
  });

  it('a tick the snap leaves is the position exactly, not a round trip through ticks', () => {
    const grid: SampleSnapGrid = {
      scaleMode: 'beats',
      sampleRate: 48000,
      samplesPerPixel: 2.63,
      ticksPerPixel: 0,
      tempo: constantTempo(183.088587410748, [4, 0]),
    };
    expect(Object.is(snapSample(26237958.622723818, 'bar', grid), 26237958.622723818)).toBe(true);
  });

  it('lands on the line under a tempo that rounds to whole ticks (0.3 tick past a beat)', () => {
    const exact = constantTempo(126, [4, 4], 960);
    const rounding = {
      ...exact,
      secondsToTicks: (s: number) => Math.round(exact.secondsToTicks(s)),
    };
    const line = exact.ticksToSeconds(7680) * 48000;
    const input = exact.ticksToSeconds(7680.3) * 48000;
    expect(Object.is(snapSample(input, 'beat', { ...T, tempo: rounding }), line)).toBe(true);
  });

  it('smart with no ruler step leaves the position exactly under a tempo that rounds', () => {
    const exact = constantTempo(126, [4, 4], 960);
    const rounding = {
      ...exact,
      secondsToTicks: (s: number) => Math.round(exact.secondsToTicks(s)),
    };
    const input = exact.ticksToSeconds(7680.3) * 48000;
    const grid: SampleSnapGrid = { ...T, scaleMode: 'beats', ticksPerPixel: NaN, tempo: rounding };
    expect(Object.is(snapSample(input, 'smart', grid), input)).toBe(true);
  });

  it('off and an unknown value leave the position', () => {
    expect(snapSample(1440, 'off', T)).toBe(1440);
    expect(snapSample(1440, 'nope' as SnapTo, T)).toBe(1440);
  });

  it('snapSampleToBeats converts without rounding too', () => {
    expect(
      snapSampleToBeats(1440, {
        snapTo: '1/32',
        bpm: 120,
        sampleRate: 48000,
        meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
      })
    ).toBe(0);
  });

  it('constantTempo converts at its bpm and ppqn, unrounded', () => {
    expect(tempo.ppqn).toBe(192);
    expect(tempo.secondsToTicks(0.03)).toBeCloseTo(11.52, 12);
    expect(tempo.ticksToSeconds(384)).toBe(1);
    expect(tempo.meterEntries).toEqual([{ tick: 0, numerator: 4, denominator: 4 }]);
  });
});
