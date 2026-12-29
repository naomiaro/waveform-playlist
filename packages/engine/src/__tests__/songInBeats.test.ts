// A song is whole without an engine: every clip has its beat, and a tempo set
// before anything plays moves what stays on its beat.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BEAT_LIMIT, createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { TrackClip } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { attachPlayback } from '../arrangement/attach';
import { EditorEngine } from '../EditorEngine';
import { single } from './helpers/mapAdapter';

const clip = (start: number) => ({
  ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }),
  id: 'c',
});
const songOf = (held: ReturnType<typeof clip>) =>
  createArrangement({ tracks: [{ ...createTrack({ name: 'A' }), id: 'A', clips: [held] }] });
const placeOf = (arrangement: Arrangement) => {
  const { start, startBeat } = arrangement.getTracks()[0].clips[0] as TrackClip;
  return [start, startBeat];
};

afterEach(() => vi.restoreAllMocks());

describe('a song without an engine', () => {
  it('has the beat of a clip after it came in, moved and was trimmed', () => {
    const arrangement = songOf(clip(1));
    expect(placeOf(arrangement)).toEqual([1, 2]);
    arrangement.moveClip('c', 1);
    expect(placeOf(arrangement)).toEqual([2, 4]);
    arrangement.trimClip('c', 'left', 0.5);
    expect(placeOf(arrangement)).toEqual([2.5, 5]);
  });

  it('moves audio with a tempo by what the editor that waits for an engine says', () => {
    const arrangement = songOf(clip(4));
    const detach = attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      audioTimebase: () => 'beats',
    });
    arrangement.setMusicalTime(single(60));
    expect(placeOf(arrangement)).toEqual([8, 8]);
    // The engine that is there says it.
    new EditorEngine({ arrangement, audioTimebase: 'seconds' });
    arrangement.setMusicalTime(single(120));
    expect(placeOf(arrangement)).toEqual([8, 16]);
    detach();
  });

  it('has a beat for a clip near the limit of clip times at the fastest tempo', () => {
    const arrangement = songOf(clip(4_000_000));
    arrangement.setMusicalTime(single(1000));
    const [start, beat] = placeOf(arrangement);
    expect(start).toBe(4_000_000);
    expect(beat).toBeLessThan(BEAT_LIMIT);
    expect(() => arrangement.setTracks(arrangement.getTracks())).not.toThrow();
  });
});

it('a clip saved with a tick is placed by its seconds, and that is said once', () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  // As saved in JSON: no buffer, so it is still loading.
  songOf({ id: 'c', start: 3, duration: 1, src: 'a.mp3', startTick: 960 } as never);
  expect(warn).toHaveBeenCalledTimes(1);
  for (let i = 0; i < 2; i++) {
    expect(placeOf(songOf({ ...clip(3), startTick: 960 } as never))).toEqual([3, 6]);
  }
  expect(warn).toHaveBeenCalledTimes(1);
  expect(String(warn.mock.calls[0][0])).toContain('Give startBeat');
});
