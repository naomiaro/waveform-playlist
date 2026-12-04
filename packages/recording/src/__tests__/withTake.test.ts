import { describe, it, expect } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, AudioClip, LoadingClip } from '@waveform-playlist/core';
import { withTake } from '../hooks/takeTarget';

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
    const result = withTake(track([loading]), take);
    expect(result.clips).toEqual([{ ...loading, duration: 1 }, take]);
  });

  it('keeps the order of the clips it does not remove, the take last', () => {
    const a = clip('a', 0, RATE);
    const later: LoadingClip = { id: 'L', src: 'l.opus', start: 5 };
    const take = clip('take', RATE, RATE);
    expect(withTake(track([later, a]), take).clips).toEqual([later, a, take]);
  });
});
