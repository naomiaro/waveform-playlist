// Counting in another ppqn is no tempo change: whatever engines come and go, a
// clip keeps its seconds, and a loading clip and a loaded one stay together.
import { describe, expect, it } from 'vitest';
import {
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
  type AudioClip,
  type LoadingClip,
} from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter, type MapAdapter } from './helpers/mapAdapter';

const single = (bpm: number) => ({ tempos: [{ tick: 0, bpm }], meters: [] });
const loaded = (id: string, start: number, duration: number): AudioClip => ({
  ...createClipFromSeconds({ start, duration, sourceDuration: 9 }),
  id,
});
const trackOf = (id: string, clips: (AudioClip | LoadingClip)[]) => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});
const STARTS = Array.from({ length: 60 }, (_, i) => 0.1 + 0.0613 * i);
const LENGTH = 0.777;
const endOf = (start: number) => clipTimeSeconds(clipTimeUnits(start) + clipTimeUnits(LENGTH));

/** For each start: a loaded clip that a loaded one touches, and the same two still loading. */
function played(engines: [ppqn: number, bpm: number][]) {
  const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
  engines.forEach(([ppqn, bpm], i) => {
    const adapter = mapAdapter(single(bpm), ppqn);
    const engine = new EditorEngine({ adapter, arrangement });
    if (i === 0) {
      arrangement.setTracks(
        STARTS.flatMap((start, n) => [
          trackOf(`a${n}`, [
            loaded(`a${n}1`, start, LENGTH),
            loaded(`a${n}2`, endOf(start), LENGTH),
          ]),
          trackOf(`b${n}`, [
            { id: `b${n}1`, src: 'x', start, duration: LENGTH },
            { id: `b${n}2`, src: 'y', start: endOf(start), duration: LENGTH },
          ]),
        ])
      );
    }
    engine.dispose();
  });
  return arrangement.getTracks();
}

const startsOf = (tracks: ReturnType<typeof played>) =>
  tracks.map((track) => track.clips.map((clip) => clipTimeUnits(clip.start ?? 0)));

describe('at one tempo', () => {
  it.each([
    { ppqns: [960, 192, 960] },
    { ppqns: [960, 192, 960, 960] },
    { ppqns: [960, 480, 480] },
    { ppqns: [192, 960, 192] },
    { ppqns: [960, 100, 960] },
    { ppqns: [960, 24, 96, 480, 7, 960, 1, 960] },
    { ppqns: [24, 960, 25, 24] },
  ])('no clip moves, whatever the ppqn of the next engine: $ppqns', ({ ppqns }) => {
    const before = startsOf(played([[ppqns[0], 120]]));
    for (let n = 2; n <= ppqns.length; n++) {
      const tracks = played(ppqns.slice(0, n).map((ppqn) => [ppqn, 120]));
      expect(startsOf(tracks)).toEqual(before);
      const adapter = mapAdapter(single(120), ppqns[n - 1]);
      for (const track of tracks) {
        const [first, second] = track.clips;
        const end = clipEndUnits({ start: first.start ?? 0, duration: first.duration ?? 0 });
        expect(clipTimeUnits(second.start ?? 0)).toBeGreaterThanOrEqual(end);
        // What is heard is the tick nearest to what is drawn.
        if ('startTick' in first) {
          expect(first.startTick).toBe(adapter.secondsToTicks?.(first.start as number));
        }
      }
    }
  });
});

describe('at other tempos', () => {
  it.each<{ engines: [ppqn: number, bpm: number][] }>([
    // prettier-ignore
    { engines: [[960, 120], [100, 125], [960, 127.3]] },
    // prettier-ignore
    { engines: [[24, 120], [12, 125], [12, 127.3]] },
    // prettier-ignore
    { engines: [[24, 120], [12, 135], [24, 135]] },
    // prettier-ignore
    { engines: [[960, 120], [192, 120], [192, 120.4]] },
  ])('a loading clip stays with a loaded one: $engines', ({ engines }) => {
    const starts = startsOf(played(engines));
    for (let i = 0; i < starts.length; i += 2) expect(starts[i + 1]).toEqual(starts[i]);
  });

  it('a clip that was counted in few ticks is on its first beat again, not on a rounded one', () => {
    // 0.1 s is tick 192 of 960 and 5 of 24 (4.8): 125 bpm puts tick 192 on 0.096.
    const through = startsOf(
      played([
        [960, 120],
        [24, 120],
        [960, 125],
      ])
    )[0][0];
    const direct = startsOf(
      played([
        [960, 120],
        [960, 125],
      ])
    )[0][0];
    expect(through).toBe(direct);
  });
});

describe('with several tempos', () => {
  /** A clip after a tempo change on tick 1165 of 960, which has no tick of its own in 480 or 100. */
  function through(ppqns: number[], change?: (adapter: MapAdapter) => void) {
    const arrangement = createArrangement();
    let adapter = mapAdapter(single(120));
    const first = new EditorEngine({ adapter, arrangement });
    first.setTempo(60, 1165);
    arrangement.setTracks([trackOf('a', [loaded('a1', 1.7001, 1)])]);
    first.dispose();
    ppqns.forEach((ppqn, i) => {
      adapter = mapAdapter({}, ppqn);
      const engine = new EditorEngine({ adapter, arrangement });
      if (i === 0) change?.(adapter);
      engine.dispose();
    });
    return { tempos: adapter.musicalTime.tempos, clip: arrangement.getTracks()[0].clips[0] };
  }

  it.each([[[480, 960]], [[100, 960]], [[480, 100, 7, 960]]])(
    'they and the clips are where they were when their ppqn is back: %j',
    (ppqns) => {
      const { tempos, clip } = through(ppqns);
      expect(tempos).toEqual([
        { tick: 0, bpm: 120 },
        { tick: 1165, bpm: 60 },
      ]);
      expect(clip.start).toBe(1.7001);
    }
  );

  it('what was set on the coarser one counts', () => {
    const { tempos } = through([480, 960], (adapter) => adapter.setTempo(90, 583));
    expect(tempos).toEqual([
      { tick: 0, bpm: 120 },
      { tick: 1166, bpm: 90 },
    ]);
  });
});
