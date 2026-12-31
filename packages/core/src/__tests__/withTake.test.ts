import { describe, it, expect } from 'vitest';
import { clipTimeUnits } from '../clipTime';
import { createClipFromSeconds, createTrack } from '../types/clip';
import type { ArrangementTrack, AudioClip, LoadingClip } from '../types/clip';
import { withTake } from '../utils/withTake';

const RATE = 48000;

function clip(id: string, startSample: number, durationSamples: number): AudioClip {
  return {
    ...createClipFromSeconds({
      start: startSample / RATE,
      duration: durationSamples / RATE,
      offset: 0,
      sourceDuration: 10,
    }),
    id,
  };
}

const track = (clips: ArrangementTrack['clips']): ArrangementTrack => ({
  ...createTrack({ name: 'T', clips: [] }),
  id: 't',
  clips,
});

describe('withTake: the take owns its range (#579, #859)', () => {
  it('carves a loading clip under it in seconds, so the track has no overlap', () => {
    // An undo during the take brought back a loading clip at 1 s to 3 s.
    const loading: LoadingClip = { id: 'L', src: 'l.opus', start: 1, duration: 2 };
    const take = clip('take', 2 * RATE, 2 * RATE);
    const result = withTake(track([loading]), take, []);
    expect(result).toEqual({
      track: track([{ ...loading, duration: 1 }, take]),
      removedClips: [],
    });
  });

  it('keeps the order of the clips it does not remove, the take last', () => {
    const a = clip('a', 0, RATE);
    const later: LoadingClip = { id: 'L', src: 'l.opus', start: 5 };
    const take = clip('take', RATE, RATE);
    expect(withTake(track([later, a]), take, []).track.clips).toEqual([later, a, take]);
  });

  it('a loading tail with less than a grid unit of its peaks left is dropped and listed (#1067)', () => {
    // The peaks end 1 to 3 grid units after the take's end: the tail the
    // carve would keep has no length that can be told, so it is dropped, and
    // the arrangement is told its id with the update.
    const loading: LoadingClip = {
      id: 'L',
      src: 'l.opus',
      start: 15.578131028451025,
      offset: 0.021211865125223994,
      waveformData: { sample_rate: 48000, scale: 256, duration: 10.274555078474805 } as never,
    };
    const take = {
      ...clip('take', 0, RATE),
      start: 18.515633475818287,
      duration: 25.83147423823696 - 18.515633475818287,
    };
    const result = withTake(track([loading]), take, []);
    expect(result.track.clips.map((c) => c.id)).toEqual(['L', 'take']);
    expect(result.removedClips).toEqual([`L-carve-${clipTimeUnits(take.start + take.duration)}`]);
  });

  it('the tail of a clip it splits takes no id another track holds (#1119)', () => {
    const a = clip('a', 0, 4 * RATE);
    const take = clip('take', RATE, RATE);
    const tail = `a-carve-${clipTimeUnits(2)}`;
    const other: ArrangementTrack = { ...track([clip(tail, 0, RATE)]), id: 'other' };
    const result = withTake(track([a]), take, [track([a]), other]);
    expect(result.track.clips.map((c) => c.id)).toEqual(['a', `${tail}-2`, 'take']);
  });

  it('nor the id of the take itself (#1119)', () => {
    const a = clip('a', 0, 4 * RATE);
    const tail = `a-carve-${clipTimeUnits(2)}`;
    const take = clip(tail, RATE, RATE);
    const result = withTake(track([a]), take, [track([a])]);
    expect(result.track.clips.map((c) => c.id)).toEqual(['a', `${tail}-2`, tail]);
  });
});
