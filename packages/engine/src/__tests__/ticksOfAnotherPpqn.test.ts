// Counting in another ppqn is no tempo change: whatever engines come and go, a
// clip keeps its seconds, and a loading clip and a loaded one stay together.
import { describe, expect, it, vi } from 'vitest';
import {
  clipEndUnits,
  clipTimeSeconds,
  clipTimeUnits,
  createClipFromSeconds,
  createTrack,
  type AudioClip,
  type LoadingClip,
} from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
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

describe('a clip the app gives again while an engine counts in fewer ticks', () => {
  /** Tick 187 of 960 at 120 bpm (37 of 192), given again as `change` says, then at 960 and 100 bpm. */
  function givenAgain(change: Partial<AudioClip & LoadingClip>) {
    const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
    const start = 187 / 1920;
    const build = (bpm: number, ppqn: number) =>
      new EditorEngine({ adapter: mapAdapter(single(bpm), ppqn), arrangement });
    const first = build(120, 960);
    arrangement.setTracks([
      trackOf('a', [loaded('a1', start, 1)]),
      trackOf('b', [{ id: 'b1', src: 'x', start }]),
    ]);
    first.dispose();
    const coarse = build(120, 192);
    for (const id of ['a', 'b']) {
      arrangement.updateTrack(id, (track) => ({
        ...track,
        clips: track.clips.map((clip) => ({ ...clip, ...change }) as typeof clip),
      }));
    }
    coarse.dispose();
    build(100, 960);
    return arrangement.getTracks().map((track) => ((track.clips[0].start ?? 0) * 100 * 960) / 60);
  }

  it('is on the beat it had when it is a copy', () => {
    for (const tick of givenAgain({ name: 'x' })) expect(tick).toBeCloseTo(187, 4);
  });

  it('is on the beat of the time it is given', () => {
    const [a, b] = givenAgain({ start: 2, startTick: undefined });
    expect(a).toBeCloseTo(3840, 4);
    expect(b).toBeCloseTo(3840, 4);
  });

  it('is on the tick it is given', () => {
    expect(givenAgain({ startTick: 40 })[0]).toBeCloseTo(200, 4);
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

  it('those the app gave the next adapter stay, whatever its ppqn', () => {
    const arrangement = createArrangement();
    const signature = { tick: 0, numerator: 3, denominator: 4 };
    const adapter = mapAdapter({ ...single(120), meters: [signature] });
    new EditorEngine({ adapter, arrangement }).dispose();
    for (const own of [single(75), { tempos: [], meters: [{ ...signature, numerator: 5 }] }]) {
      new EditorEngine({ adapter: mapAdapter(own, 480), arrangement }).dispose();
      const next = mapAdapter({}, 960);
      new EditorEngine({ adapter: next, arrangement }).dispose();
      const { tempos, meters } = next.musicalTime;
      if (own.tempos.length > 0) expect(tempos).toEqual(own.tempos);
      else expect(meters).toEqual(own.meters);
    }
  });

  it('time signatures a ppqn cannot count are there again after it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement();
    const meters = [
      { tick: 0, numerator: 7, denominator: 8 },
      { tick: 3360, numerator: 4, denominator: 4 },
    ];
    new EditorEngine({ adapter: mapAdapter({ meters }), arrangement }).dispose();
    const coarse = mapAdapter({}, 1);
    new EditorEngine({ adapter: coarse, arrangement }).dispose();
    expect(coarse.musicalTime.meters).toEqual([]);
    const next = mapAdapter({});
    new EditorEngine({ adapter: next, arrangement });
    expect(next.musicalTime.meters).toEqual(meters);
  });

  it('a clip a coarse count put on another beat goes back to its own', () => {
    for (let i = 0; i < 100; i++) {
      const arrangement = createArrangement();
      const start = 2 + 0.0137 * i;
      const first = new EditorEngine({ adapter: mapAdapter(single(120)), arrangement });
      first.setTempo(60, 1165);
      arrangement.setTracks([trackOf('a', [loaded('a1', start, 1)])]);
      first.dispose();
      new EditorEngine({ adapter: mapAdapter({}, 100), arrangement }).dispose();
      new EditorEngine({ adapter: mapAdapter({}, 960), arrangement });
      // Half a tick of 960 at 60 bpm.
      const moved = Math.abs((arrangement.getTracks()[0].clips[0].start as number) - start);
      expect(moved).toBeLessThan(0.000521);
    }
  });

  it('a list that is set on the coarse one leaves the other as it was', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const meters = [
      { tick: 0, numerator: 7, denominator: 8 },
      { tick: 3360, numerator: 4, denominator: 4 },
    ];
    const tempos = [
      { tick: 0, bpm: 120 },
      { tick: 1165, bpm: 60 },
    ];
    const play = (arrangement: Arrangement, ppqn: number, set?: (a: MapAdapter) => void) => {
      const adapter = mapAdapter({}, ppqn);
      const engine = new EditorEngine({ adapter, arrangement });
      set?.(adapter);
      engine.dispose();
      return adapter.musicalTime;
    };
    const made = () => {
      const arrangement = createArrangement();
      const adapter = mapAdapter({ tempos, meters });
      new EditorEngine({ adapter, arrangement }).dispose();
      return arrangement;
    };
    const a = made();
    play(
      a,
      1,
      (adapter) => (adapter.musicalTime = { ...adapter.musicalTime, tempos: single(100).tempos })
    );
    expect(play(a, 960)).toEqual({ ...single(100), meters });
    const b = made();
    const own = [{ tick: 0, numerator: 3, denominator: 4 }];
    play(b, 100, (adapter) => (adapter.musicalTime = { ...adapter.musicalTime, meters: own }));
    expect(play(b, 960)).toEqual({ tempos, meters: own });
  });

  it('an adapter that rounds what it is given hands on what it was given', () => {
    const arrangement = createArrangement();
    new EditorEngine({ adapter: mapAdapter(single(140.4)), arrangement }).dispose();
    const rounds = mapAdapter();
    let time = rounds.musicalTime;
    Object.defineProperty(rounds, 'musicalTime', {
      get: () => time,
      set: (next: typeof time) => {
        time = { ...next, tempos: next.tempos.map((t) => ({ ...t, bpm: Math.round(t.bpm) })) };
      },
    });
    new EditorEngine({ adapter: rounds, arrangement }).dispose();
    expect(rounds.musicalTime.tempos[0].bpm).toBe(140);
    const next = mapAdapter();
    new EditorEngine({ adapter: next, arrangement });
    expect(next.musicalTime.tempos[0].bpm).toBe(140.4);
  });

  it('what was set on the coarser one counts', () => {
    const { tempos } = through([480, 960], (adapter) => adapter.setTempo(90, 583));
    expect(tempos).toEqual([
      { tick: 0, bpm: 120 },
      { tick: 1166, bpm: 90 },
    ]);
  });
});

describe('a tempo change on a coarser count', () => {
  it.each(['loaded', 'loading'])('leaves a %s clip the tick it was placed on', (kind) => {
    const arrangement = createArrangement({ loadSource: () => new Promise(() => {}) });
    const start = 7 / 1920;
    const clip = kind === 'loaded' ? loaded('c', start, 1) : { id: 'c', src: 'c', start };
    const first = new EditorEngine({ adapter: mapAdapter(single(120)), arrangement });
    arrangement.setTracks([trackOf('t', [clip])]);
    first.dispose();
    const coarse = new EditorEngine({ adapter: mapAdapter(single(120), 192), arrangement });
    coarse.setTempo(60);
    expect(arrangement.getTracks()[0].clips[0].start).toBeCloseTo(1 / 192, 8);
    coarse.dispose();
    new EditorEngine({ adapter: mapAdapter(single(60)), arrangement });
    expect(arrangement.getTracks()[0].clips[0].start).toBeCloseTo(7 / 960, 8);
  });
});
