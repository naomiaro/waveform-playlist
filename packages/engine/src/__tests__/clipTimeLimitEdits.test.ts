/**
 * Clip times end at 2^23 s (#1066), on the timeline and in the source: an
 * edit stops a unit before the limit,
 * as it stops at 0 and at a neighbour, so no edit makes a time the
 * arrangement would refuse.
 */
import { describe, it, expect } from 'vitest';
import {
  CLIP_TIME_LIMIT_UNITS,
  clipDurationUnits,
  clipEndUnits,
  clipTimeOverLimit,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
} from '@waveform-playlist/core';
import type { AudioClip } from '@waveform-playlist/core';
import { createArrangement } from '../index';
import type { Arrangement } from '../index';

const LAST_UNIT = CLIP_TIME_LIMIT_UNITS - 1;

function arrangementWith(clip: Omit<AudioClip, 'id'>): Arrangement {
  return createArrangement({
    tracks: [{ ...createTrack({ name: 't', clips: [{ ...clip, id: 'c' }] }), id: 't' }],
  });
}

const clipOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips[0] as AudioClip;

describe('an edit stops before the limit of clip times (#1066)', () => {
  it('a move to the right stops with the end a unit below the limit', () => {
    const arrangement = arrangementWith(
      createClipFromSeconds({ start: 2 ** 23 - 100, duration: 10, sourceDuration: 10 })
    );
    const applied = arrangement.moveClip('t', 'c', 1e12);
    expect(clipEndUnits(clipOf(arrangement))).toBe(LAST_UNIT);
    expect(applied).toBeGreaterThan(89);
    expect(applied).toBeLessThan(90);
    // At the stop, a further move to the right changes nothing.
    expect(arrangement.moveClip('t', 'c', 1)).toBe(0);
    expect(clipEndUnits(clipOf(arrangement))).toBe(LAST_UNIT);
  });

  it('a right trim stops with the end a unit below the limit', () => {
    const arrangement = arrangementWith(
      createClipFromSeconds({ start: 2 ** 23 - 100, duration: 10, sourceDuration: 1000 })
    );
    arrangement.trimClip('t', 'c', 'right', 500);
    expect(clipEndUnits(clipOf(arrangement))).toBe(LAST_UNIT);
  });

  it('a right trim stops with the end in the source a unit below the limit', () => {
    const arrangement = arrangementWith(
      createClipFromSeconds({
        start: 0,
        offset: 2 ** 23 - 100,
        duration: 10,
        sourceDuration: 2 ** 23 + 1000,
      })
    );
    arrangement.trimClip('t', 'c', 'right', 500);
    const clip = clipOf(arrangement);
    expect(clipTimeUnits(clip.offset) + clipDurationUnits(clip)).toBe(LAST_UNIT);
    expect(clipTimeOverLimit(clip)).toBeNull();
  });

  it('a split and a left trim of a clip whose source end is just below the limit stay valid', () => {
    const arrangement = arrangementWith(
      createClipFromSeconds({
        start: 0,
        offset: 2 ** 23 - 1001,
        duration: 1000,
        sourceDuration: 2 ** 23 + 1000,
      })
    );
    arrangement.splitClip('t', 'c', 500);
    const halves = arrangement.getTracks()[0].clips as AudioClip[];
    expect(halves).toHaveLength(2);
    expect(halves.map(clipTimeOverLimit)).toEqual([null, null]);
    const right = halves[1];
    arrangement.trimClip('t', right.id, 'left', 1e6);
    const trimmed = (arrangement.getTracks()[0].clips as AudioClip[])[1];
    expect(trimmed.duration).toBeCloseTo(0.1, 9);
    expect(clipTimeOverLimit(trimmed)).toBeNull();
  });

  it('far from the limit, a move is not limited by it', () => {
    const arrangement = arrangementWith(
      createClipFromSeconds({ start: 0, duration: 10, sourceDuration: 10 })
    );
    expect(arrangement.moveClip('t', 'c', 3600)).toBe(3600);
  });
});
