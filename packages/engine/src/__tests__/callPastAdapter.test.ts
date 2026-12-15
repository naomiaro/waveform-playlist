/**
 * `callPastAdapter` (#1224): a call that throws after the arrangement made its
 * change (a listener's error, as the engine's when its adapter throws) is
 * told apart from a refusal, which changes nothing.
 */
import { describe, it, expect } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { ArrangementImpl } from '../arrangement/Arrangement';
import type { ArrangementTimeBase } from '../arrangement/Arrangement';
import { callPastAdapter } from '../index';

const timeBase: ArrangementTimeBase = {
  ppqn: 960,
  secondsToTicks: (seconds) => Math.round(seconds * 1920),
  ticksToSeconds: (tick) => tick / 1920,
};

/** An arrangement with one track whose listener (the engine's place) throws from now on. */
function setup() {
  const arrangement = new ArrangementImpl({ timeBase });
  arrangement.setTracks([{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }]);
  const down = new Error('adapter down');
  arrangement.onChange(() => {
    throw down;
  });
  return { arrangement, down };
}

describe('callPastAdapter', () => {
  it('returns null when nothing throws', () => {
    const arrangement = new ArrangementImpl({ timeBase });
    arrangement.setTracks([{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }]);
    expect(callPastAdapter(arrangement, () => arrangement.setTrackVolume('A', 0.5))).toBeNull();
  });

  it('a track change a listener threw on stands: the error is returned', () => {
    const { arrangement, down } = setup();
    const failure = callPastAdapter(arrangement, () =>
      arrangement.updateTrack('A', (t) => ({ ...t, name: 'B' }))
    );
    expect(failure).toEqual({ error: down });
    expect(arrangement.getTracks()[0].name).toBe('B');
  });

  it('a mix change a listener threw on stands: the error is returned', () => {
    const { arrangement, down } = setup();
    const failure = callPastAdapter(arrangement, () => arrangement.setTrackVolume('A', 0.5));
    expect(failure).toEqual({ error: down });
    expect(arrangement.getMixer().get('A')?.volume).toBe(0.5);
  });

  it('a throw that changed nothing is a refusal: rethrown', () => {
    const { arrangement } = setup();
    expect(() =>
      callPastAdapter(arrangement, () => arrangement.setTrackVolume('A', Number.NaN))
    ).toThrow();
    expect(() =>
      callPastAdapter(arrangement, () => {
        throw new Error('refused');
      })
    ).toThrow('refused');
  });
});
