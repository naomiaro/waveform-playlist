import { describe, expect, it } from 'vitest';
import { isSameTempo, songTempoOf } from '../musicalTime';
import type { MusicalTime } from '@waveform-playlist/core';

const time = (tempos: MusicalTime['tempos']): MusicalTime => ({ tempos, meters: [] });

describe('songTempoOf', () => {
  it('is made once for each musicalTime: a drag asks at every move', () => {
    const arrangement = { musicalTime: time([{ beat: 0, bpm: 90 }]) };
    expect(songTempoOf(arrangement)).toBe(songTempoOf(arrangement));
    expect(songTempoOf({ musicalTime: time([]) })).not.toBe(songTempoOf(arrangement));
  });
});

describe('isSameTempo', () => {
  it('passes over how the first tempo is reached: nothing is before it', () => {
    const ramp = time([{ beat: 0, bpm: 90, interpolation: 'linear' }]);
    expect(isSameTempo(ramp, time([{ beat: 0, bpm: 90 }]))).toBe(true);
    const later = (interpolation: 'linear' | 'step') =>
      time([
        { beat: 0, bpm: 90 },
        { beat: 4, bpm: 60, interpolation },
      ]);
    expect(isSameTempo(later('linear'), later('step'))).toBe(false);
  });
});
