import { describe, expect, it } from 'vitest';
import { assertTimebase, createTrack, isTimebase, splitTrackByKind, timebaseOf } from '../index';
import type { Timebase, TrackKind } from '../index';

describe('timebaseOf', () => {
  it.each<[TrackKind, Timebase | undefined, Timebase, Timebase]>([
    ['audio', undefined, 'seconds', 'seconds'],
    ['audio', undefined, 'beats', 'beats'],
    ['audio', 'beats', 'seconds', 'beats'],
    ['audio', 'seconds', 'beats', 'seconds'],
    ['midi', undefined, 'seconds', 'beats'],
    ['midi', 'beats', 'seconds', 'beats'],
  ])('%s track, its own %s, audio in %s: %s', (kind, timebase, audio, expected) => {
    expect(timebaseOf({ kind, timebase }, audio)).toBe(expected);
  });
});

describe('assertTimebase', () => {
  const check = (kind: TrackKind, timebase: unknown) => () =>
    assertTimebase({ id: 'a', kind, timebase: timebase as Timebase });

  it('takes what a track may have, null and undefined as left out', () => {
    for (const timebase of ['beats', undefined, null]) {
      expect(check('audio', timebase)).not.toThrow();
      expect(check('midi', timebase)).not.toThrow();
    }
    expect(check('audio', 'seconds')).not.toThrow();
  });

  it('refuses another value, and seconds for a MIDI track', () => {
    expect(check('audio', 'ticks')).toThrow(/"a": timebase must be 'seconds' or 'beats', got/);
    expect(check('midi', 'seconds')).toThrow(/a MIDI track's timebase is 'beats'/);
    expect(check('midi', 'seconds')).toThrow(TypeError);
  });
});

it('isTimebase is true for the two alone', () => {
  expect(['seconds', 'beats', 'Beats', '', null].map(isTimebase)).toEqual([
    true,
    true,
    false,
    false,
    false,
  ]);
});

it('createTrack gives the timebase it is given, and no field without one', () => {
  expect(createTrack({ name: 'a', timebase: 'beats' }).timebase).toBe('beats');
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
