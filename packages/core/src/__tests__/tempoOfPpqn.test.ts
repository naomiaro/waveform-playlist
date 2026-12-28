import { describe, expect, it } from 'vitest';
import { tempoOf } from '../tempoMap';

const lists = {
  tempos: [
    { tick: 0, bpm: 120 },
    { tick: 960, bpm: 60 },
  ],
  meters: [
    { tick: 0, numerator: 4, denominator: 4 },
    { tick: 1920, numerator: 3, denominator: 4 },
  ],
};

describe('tempoOf: lists that say their ppqn', () => {
  it('answers in the ticks asked for', () => {
    const tempo = tempoOf({ ...lists, ppqn: 480 }, 960);
    expect(tempo.ppqn).toBe(960);
    expect(tempo.ticksToSeconds(1920)).toBe(1);
    expect(tempo.ticksToSeconds(2880)).toBe(2);
    expect(tempo.secondsToTicks(2)).toBe(2880);
    expect(tempo.meterEntries.map(({ tick }) => tick)).toEqual([0, 3840]);
  });

  it('puts a time signature on the nearest tick', () => {
    const third = [
      { tick: 0, numerator: 4, denominator: 4 },
      { ...lists.meters[1], tick: 1001 },
    ];
    const { meterEntries } = tempoOf({ ...lists, meters: third, ppqn: 480 }, 192);
    expect(meterEntries.map(({ tick }) => tick)).toEqual([0, 400]);
  });

  it('left out or the same, the ticks are those asked for', () => {
    for (const time of [lists, { ...lists, ppqn: 960 }]) {
      const tempo = tempoOf(time, 960);
      expect(tempo.ticksToSeconds(960)).toBe(0.5);
      expect(tempo.meterEntries).toBe(lists.meters);
    }
  });
});
