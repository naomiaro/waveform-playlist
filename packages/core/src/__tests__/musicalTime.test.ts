import { describe, expect, it } from 'vitest';
import { beatOfUnits, beatUnits, tickOfBeatUnits } from '../beatTime';
import { clipTimeSeconds, clipTimeUnits, clipEndUnits } from '../clipTime';
import { musicalTimeProblem, tempoChangesProblem, type TempoChange } from '../musicalTime';
import { TempoMap, tempoOf } from '../tempoMap';

/** mulberry32 */
function random(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 1 to 6 tempos of 20 to 300 bpm, on ticks of 960, reached in all three ways. */
function randomTempos(next: () => number): TempoChange[] {
  let tick = 0;
  return Array.from({ length: 1 + Math.floor(next() * 6) }, (_, i) => {
    tick += i === 0 ? 0 : 1 + Math.floor(next() * 20_000);
    const way = Math.floor(next() * 3);
    return {
      beat: tick / 960,
      bpm: 20 + next() * 280,
      interpolation:
        way === 0 ? 'step' : way === 1 ? 'linear' : { type: 'curve', slope: 0.05 + next() * 0.9 },
    };
  });
}

describe('tempoChangesProblem', () => {
  it('takes steps, ramps and curves', () => {
    const list = [
      { beat: 0, bpm: 120 },
      { beat: 4, bpm: 90, interpolation: 'linear' },
      { beat: 4 + 1 / 3, bpm: 60, interpolation: { type: 'curve', slope: 0.3 } },
    ];
    expect(tempoChangesProblem(list)).toBeNull();
  });

  it.each([
    [[], 'needs at least one entry'],
    ['x', 'needs at least one entry'],
    [new Array(1), 'entry 0 is not a tempo'],
    [[{ beat: 1, bpm: 120 }], 'the first entry must be at beat 0, got 1'],
    [[{ beat: 0, bpm: 0 }], 'entry 0: bpm must be a number from 1 to 1000, got 0'],
    [[{ beat: 0, bpm: 1000.5 }], 'entry 0: bpm must be a number from 1 to 1000, got 1000.5'],
    [[{ beat: 0, bpm: '120' }], 'got the string "120"'],
    [[{ tick: 0, bpm: 120 }], 'entry 0: a beat must be a number'],
    [[{ beat: 0, bpm: 120, interpolation: 'ramp' }], "interpolation must be 'step'"],
    [[{ beat: 0, bpm: 120, interpolation: { type: 'curve', slope: 1 } }], 'curve slope'],
    [[{ beat: 0, bpm: 120, interpolation: { type: 'curve', slope: NaN } }], 'curve slope'],
    [
      [
        { beat: 0, bpm: 120 },
        { beat: 4, bpm: 90 },
        { beat: 4 + 1e-7, bpm: 60 },
      ],
      'entry 2 (beat 4.0000001) must come after entry 1 (beat 4)',
    ],
  ] as [unknown, string][])('refuses %j', (list, message) => {
    expect(tempoChangesProblem(list)).toContain(message);
  });
});

describe('musicalTimeProblem', () => {
  it('takes empty lists and says which list is wrong', () => {
    expect(musicalTimeProblem({ tempos: [], meters: [] })).toBeNull();
    expect(musicalTimeProblem({ tempos: [{ beat: 2, bpm: 90 }], meters: [] })).toMatch(/^tempos: /);
    const meters = [{ beat: 2, numerator: 4, denominator: 4 }];
    expect(musicalTimeProblem({ tempos: [], meters })).toMatch(/^meters: /);
    expect(musicalTimeProblem({ tempos: null, meters: [] } as never)).toMatch(/^tempos: /);
  });
});

describe('tempoOf', () => {
  it('is 120 bpm without tempos', () => {
    const tempo = tempoOf({ tempos: [] });
    expect([tempo.beatToSeconds(4), tempo.secondsToBeat(3), tempo.bpmAt(9)]).toEqual([2, 6, 120]);
  });

  it('refuses tempos that are no list', () => {
    expect(() => tempoOf({ tempos: [{ beat: 1, bpm: 90 }] })).toThrow(RangeError);
  });

  it('has the new tempo at the beat where it jumps, also a third of one', () => {
    for (const beat of [4, 1 / 3, 7 + 2 / 7]) {
      const tempo = tempoOf({
        tempos: [
          { beat: 0, bpm: 120 },
          { beat, bpm: 60 },
        ],
      });
      expect([tempo.bpmAt(beat - 0.01), tempo.bpmAt(beat)]).toEqual([120, 60]);
      // Less than half a unit before it is the same place.
      expect(tempo.bpmAt(beat - 1e-7)).toBe(60);
      expect(tempo.beatToSeconds(beat + 1) - tempo.beatToSeconds(beat)).toBeCloseTo(1, 12);
    }
  });

  it('gives the seconds that the same song has in ticks', () => {
    const next = random(11);
    for (let i = 0; i < 300; i++) {
      const tempos = randomTempos(next);
      const inBeats = tempoOf({ tempos });
      const inTicks = new TempoMap(960, tempos[0].bpm);
      const map = tempos
        .slice(1)
        .reduce(
          (sum, { beat, bpm, interpolation }) =>
            sum.withTempo(bpm, Math.round(beat * 960), { interpolation }),
          inTicks
        );
      const beat = next() * 150;
      const seconds = map.ticksToSeconds(beat * 960);
      expect(Math.abs(inBeats.beatToSeconds(beat) - seconds)).toBeLessThan(1e-9);
      expect(Math.abs(inBeats.secondsToBeat(seconds) - beat)).toBeLessThan(1e-9);
    }
  });

  it('keeps clips that touch in beats together, in seconds and in ticks of any ppqn', () => {
    const next = random(3);
    for (let song = 0; song < 200; song++) {
      const { beatToSeconds, secondsToBeat } = tempoOf({ tempos: randomTempos(next) });
      const secondsOf = (units: number) =>
        clipTimeSeconds(clipTimeUnits(beatToSeconds(beatOfUnits(units))));
      let units = 0;
      for (let i = 0; i < 40; i++) {
        const startBeat = beatOfUnits(units);
        const durationBeats = beatOfUnits(1 + Math.floor(next() * 3_000_000));
        // As a clip holds them, read back.
        const end = beatUnits(startBeat) + beatUnits(durationBeats);
        const start = secondsOf(units);
        const clip = { start, duration: secondsOf(end) - start };
        expect(clip.duration).toBeGreaterThan(0);
        expect(clipEndUnits(clip)).toBe(clipTimeUnits(secondsOf(end)));
        expect(beatUnits(secondsToBeat(start))).toBe(units);
        for (const ppqn of [24, 100, 192, 960]) {
          expect(tickOfBeatUnits(end, ppqn)).toBeGreaterThanOrEqual(tickOfBeatUnits(units, ppqn));
        }
        units = end;
      }
    }
  });
});
