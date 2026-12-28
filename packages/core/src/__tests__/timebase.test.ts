import { describe, expect, it } from 'vitest';
import { assertTimebase, createTrack, isTimebase, splitTrackByKind, timebaseOf } from '../index';
import type { Timebase, TrackKind } from '../index';

describe('timebaseOf', () => {
  it.each<[TrackKind, Timebase | undefined, Timebase, Timebase]>([
    ['audio', undefined, 'seconds', 'seconds'],
    ['audio', undefined, 'ticks', 'ticks'],
    ['audio', 'ticks', 'seconds', 'ticks'],
    ['audio', 'seconds', 'ticks', 'seconds'],
    ['midi', undefined, 'seconds', 'ticks'],
    ['midi', 'ticks', 'seconds', 'ticks'],
  ])('%s track, its own %s, audio in %s: %s', (kind, timebase, audio, expected) => {
    expect(timebaseOf({ kind, timebase }, audio)).toBe(expected);
  });
});

describe('assertTimebase', () => {
  const check = (kind: TrackKind, timebase: unknown) => () =>
    assertTimebase({ id: 'a', kind, timebase: timebase as Timebase });

  it('takes what a track may have, null and undefined as left out', () => {
    for (const timebase of ['ticks', undefined, null]) {
      expect(check('audio', timebase)).not.toThrow();
      expect(check('midi', timebase)).not.toThrow();
    }
    expect(check('audio', 'seconds')).not.toThrow();
  });

  it('refuses another value, and seconds for a MIDI track', () => {
    expect(check('audio', 'beats')).toThrow(/"a": timebase must be 'seconds' or 'ticks', got/);
    expect(check('midi', 'seconds')).toThrow(/a MIDI track's timebase is 'ticks'/);
    expect(check('midi', 'seconds')).toThrow(TypeError);
  });
});

it('isTimebase is true for the two alone', () => {
  expect(['seconds', 'ticks', 'Ticks', '', null].map(isTimebase)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

it('createTrack gives the timebase it is given, and no field without one', () => {
  expect(createTrack({ name: 'a', timebase: 'ticks' }).timebase).toBe('ticks');
  expect(createTrack({ name: 'a' })).not.toHaveProperty('timebase');
});

it('splitTrackByKind keeps the timebase on the audio track only', () => {
  const track = createTrack({ name: 'a', timebase: 'seconds' });
  const audio = { id: 'c' } as never;
  const midi = { id: 'm', midiNotes: [] } as never;
  const split = splitTrackByKind({ ...track, clips: [audio, midi] });
  expect(split.map(({ timebase }) => timebase)).toEqual(['seconds', undefined]);
  expect(splitTrackByKind({ ...track, clips: [midi] })[0]).not.toHaveProperty('timebase');
});
