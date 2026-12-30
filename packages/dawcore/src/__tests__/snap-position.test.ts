import { describe, it, expect } from 'vitest';
import { computeTimeTicks, tempoOf, timeGrid } from '@waveform-playlist/core';
import {
  isSnapping,
  snapSecondsAt,
  beatSnapOf,
  type SnapHost,
} from '../interactions/snap-position';
import { songTempo } from './helpers/song-tempo';
import { drawnHost, ticksZoom } from './helpers/even-bars';

/** 48000 Hz, 120 bpm, 4/4. */
function host({ song = {}, ...overrides }: Partial<SnapHost> & { song?: Song } = {}): SnapHost {
  const drawn = drawnHost({ timebase: 'seconds', samplesPerPixel: 1024, ...song });
  return {
    snapTo: 'off',
    scaleMode: 'temporal',
    ...drawn,
    _songTempo: () => tempoOf(drawn._musicalTime),
    ...overrides,
  };
}

type Song = NonNullable<Parameters<typeof drawnHost>[0]>;
/** Bars drawn evenly, with a ruler of them. */
const beatsHost = ({ song, ...overrides }: Parameters<typeof host>[0] = {}): SnapHost =>
  host({
    scaleMode: 'beats',
    song: { timebase: 'beats', samplesPerPixel: ticksZoom(4), ...song },
    ...overrides,
  });

describe('isSnapping', () => {
  it('is false for off, null and an unknown value', () => {
    expect(isSnapping(host())).toBe(false);
    expect(isSnapping(host({ snapTo: null as never }))).toBe(false);
    expect(isSnapping(host({ snapTo: 'nope' as never }))).toBe(false);
    expect(isSnapping(host({ snapTo: 'beat' }))).toBe(true);
  });
});

describe('snapSecondsAt', () => {
  it('snaps seconds to a time unit in time mode', () => {
    expect(snapSecondsAt(host({ snapTo: 'centisecond' }), 1.234)).toBeCloseTo(1.23, 12);
  });

  it('over even bars "smart" snaps to the minutes that are drawn there', () => {
    // 60 px to a beat: at 240 bpm (the typical tempo) a second is 240 px, at 60 it is 60.
    const tempos = [
      { beat: 0, bpm: 60 },
      { beat: 8, bpm: 240 },
    ];
    const song = {
      tempos,
      timebase: 'beats' as const,
      ticksPerPixel: 16,
      samplesPerPixel: undefined,
    };
    const drawn = host({ snapTo: 'smart', song });
    const { sampleRate } = drawn._axis;
    const ticks = computeTimeTicks({
      ...timeGrid(drawn._musicalTime, drawn._axis),
      width: 1e4,
      startPixel: 0,
      endPixel: 1000,
    });
    const lines = ticks.map(({ seconds }) => seconds);
    for (const at of [0.61, 1.77, 3.3, 8.31, 9.12]) {
      const nearest = Math.min(...lines.map((line) => Math.abs(line - snapSecondsAt(drawn, at))));
      expect(nearest * sampleRate, String(at)).toBeLessThan(1e-6);
    }
  });

  it('snaps to beats in time mode through the tempo', () => {
    expect(snapSecondsAt(host({ snapTo: 'beat' }), 1.3)).toBe(1.5);
  });

  it('snaps a time unit in beats mode in seconds, not through beats', () => {
    // The beat given is another time: it is not read.
    const at = beatsHost({ snapTo: 'millisecond' });
    expect(snapSecondsAt(at, 1.2343, 7)).toBeCloseTo(1.234, 12);
  });

  it('snaps a musical value in beats mode from the beat given', () => {
    expect(snapSecondsAt(beatsHost({ snapTo: 'beat' }), 1.3, 4.1)).toBe(2);
  });

  it('smart follows the time ruler in time mode (1 s at 1024 samples per pixel)', () => {
    expect(snapSecondsAt(host({ snapTo: 'smart' }), 1.3)).toBe(1);
  });

  it('lands exactly on the line, a third of a tick past a beat', () => {
    const line = songTempo(126).beatToSeconds(8);
    const input = ((8 + 0.3 / 960) * 60) / 126;
    const at126 = { song: { bpm: 126 } };
    expect(snapSecondsAt(host({ snapTo: 'beat', ...at126 }), input)).toBe(line);
    expect(snapSecondsAt(host({ snapTo: '1/16', ...at126 }), input)).toBe(line);
  });

  it('goes to the nearest line of the scale that is drawn', () => {
    // 60 bpm from beat 2 on: bars at 0 and 3 s.
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ];
    const at = { snapTo: 'bar' as const, song: { tempos } };
    expect(snapSecondsAt(host(at), 1.1)).toBe(0);
    expect(beatSnapOf(host(at))!(2.1)).toBe(0);
    // In beats, 2.1 is past the middle of the bar.
    expect(snapSecondsAt(beatsHost(at), 1.1)).toBe(3);
    expect(beatSnapOf(beatsHost(at))!(2.1)).toBe(4);
  });

  it('leaves the time exactly where there is no grid', () => {
    const noGrid = host({
      snapTo: 'beat',
      song: { bpm: 126, meters: [{ beat: 0, numerator: 4, denominator: 0 }] },
    });
    expect(snapSecondsAt(noGrid, 0.12345)).toBe(0.12345);
    expect(snapSecondsAt({ ...noGrid, scaleMode: 'beats', snapTo: 'smart' }, 0.12345)).toBe(
      0.12345
    );
  });

  it('leaves the time for off and an unknown value', () => {
    expect(snapSecondsAt(host(), 1.234)).toBe(1.234);
    expect(snapSecondsAt(host({ snapTo: 'nope' as never }), 1.234)).toBe(1.234);
  });
});

describe('beatSnapOf', () => {
  it('snaps a musical value on the grid of the beats', () => {
    expect(beatSnapOf(host({ snapTo: 'beat' }))!(1.04)).toBe(1);
    expect(beatSnapOf(beatsHost({ snapTo: 'smart' }))!(0.995)).toBe(1);
  });

  it('is undefined where the editor snaps in time, or not at all', () => {
    expect(beatSnapOf(host({ snapTo: 'millisecond' }))).toBeUndefined();
    expect(beatSnapOf(host({ snapTo: 'smart' }))).toBeUndefined();
    expect(beatSnapOf(host())).toBeUndefined();
  });
});
