// A new engine gives its adapter every tempo and time signature of the
// arrangement, through `PlayoutAdapter.musicalTime`, and puts the clips and
// itself at the tempo its adapter then plays (#1340, #1344).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const TIME: MusicalTime = {
  tempos: [
    { tick: 0, bpm: 90 },
    { tick: 960, bpm: 60, interpolation: 'step' },
    { tick: 2880, bpm: 150, interpolation: { type: 'curve', slope: 0.3 } },
  ],
  meters: [
    { tick: 0, numerator: 3, denominator: 4 },
    { tick: 5760, numerator: 7, denominator: 8 },
  ],
};

const track = (id: string, start: number) => ({
  ...createTrack({
    name: id,
    clips: [{ ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }), id: `${id}c` }],
  }),
  id,
});

const startOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips[0].start!;

/** An arrangement with a clip on beat 4 (tick 3840), left by an engine at `time`. */
function leftAt(time: MusicalTime, id = 't', ppqn = 960): Arrangement {
  const arrangement = createArrangement();
  const adapter = mapAdapter(time, ppqn);
  const engine = new EditorEngine({ adapter, arrangement });
  arrangement.setTracks([track(id, adapter.ticksToSeconds(4 * ppqn))]);
  engine.dispose();
  return arrangement;
}

const single = (bpm: number): MusicalTime => ({ tempos: [{ tick: 0, bpm }], meters: [] });
const drawnAndHeard = (arrangement: Arrangement, adapter: ReturnType<typeof mapAdapter>) => {
  const clip = arrangement.getTracks()[0].clips[0];
  return [clip.start!, adapter.ticksToSeconds((clip as { startTick: number }).startTick)];
};

afterEach(() => vi.restoreAllMocks());

describe('the adapter of a new engine', () => {
  it('gets every tempo and time signature before the tracks', () => {
    const arrangement = leftAt(TIME);
    const start = startOf(arrangement);
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement });
    expect(adapter.musicalTime).toEqual(TIME);
    expect(adapter.log).toEqual(['musicalTime', 'tracks 1']);
    expect(engine.getState().bpm).toBe(90);
    expect(startOf(arrangement)).toBe(start);
    expect(adapter.ticksToSeconds(3840)).toBeCloseTo(start, 8);
  });

  it('and the one after it, with nothing set in between', () => {
    const arrangement = leftAt(TIME);
    new EditorEngine({ adapter: mapAdapter(), arrangement }).dispose();
    const adapter = mapAdapter();
    new EditorEngine({ adapter, arrangement });
    expect(adapter.musicalTime).toEqual(TIME);
  });

  it('is given nothing for an arrangement no engine has played, or when nothing was set', () => {
    const fresh = mapAdapter(TIME);
    new EditorEngine({ adapter: fresh, arrangement: createArrangement() });
    expect(fresh.log).toEqual([]);
    const plain = mapAdapter();
    new EditorEngine({ adapter: plain, arrangement: leftAt({ tempos: [], meters: [] }) });
    expect(plain.log).toEqual(['tracks 1']);
  });

  it('keeps what the app set on it: each list on its own, also 120 bpm', () => {
    const tempos = mapAdapter(single(120));
    const arrangement = leftAt(TIME);
    const engine = new EditorEngine({ adapter: tempos, arrangement });
    expect(tempos.musicalTime).toEqual({ tempos: single(120).tempos, meters: TIME.meters });
    expect(engine.getState().bpm).toBe(120);
    // The clip is on beat 4, where it is heard.
    expect(drawnAndHeard(arrangement, tempos)).toEqual([2, 2]);

    const meters = [{ tick: 0, numerator: 6, denominator: 8 }];
    const own = mapAdapter({ meters });
    new EditorEngine({ adapter: own, arrangement: leftAt(TIME) });
    expect(own.musicalTime).toEqual({ tempos: TIME.tempos, meters });
  });

  it('gets the ticks in its own ppqn', () => {
    const adapter = mapAdapter({}, 480);
    const arrangement = leftAt(TIME);
    const start = startOf(arrangement);
    new EditorEngine({ adapter, arrangement });
    expect(adapter.musicalTime.tempos.map(({ tick }) => tick)).toEqual([0, 480, 1440]);
    expect(adapter.musicalTime.meters.map(({ tick }) => tick)).toEqual([0, 2880]);
    expect(startOf(arrangement)).toBeCloseTo(start, 8);
  });

  it('two tempos stay two at a coarse ppqn: the end of a ramp, and the jump after it', () => {
    const tempos = [
      { tick: 0, bpm: 60 },
      { tick: 9600, bpm: 180, interpolation: 'linear' as const },
      { tick: 9601, bpm: 60 },
      { tick: 9602, bpm: 90 },
    ];
    const adapter = mapAdapter({}, 96);
    new EditorEngine({ adapter, arrangement: leftAt({ tempos, meters: [] }) });
    expect(adapter.musicalTime.tempos).toEqual([
      tempos[0],
      { ...tempos[1], tick: 960 },
      { ...tempos[2], tick: 961 },
      { ...tempos[3], tick: 962 },
    ]);
  });

  it('gets no time signatures its ppqn cannot count, with a warning, and the tempos', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = mapAdapter({}, 5);
    new EditorEngine({ adapter, arrangement: leftAt(TIME) });
    expect(adapter.musicalTime.meters).toEqual([]);
    expect(adapter.musicalTime.tempos).toHaveLength(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/time signatures.*ppqn 5/));
  });

  it('that refuses them plays at its own tempo, and the clips are drawn there', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = mapAdapter();
    const own = { tempos: [], meters: [] };
    Object.defineProperty(adapter, 'musicalTime', {
      get: () => own,
      set: () => {
        throw new Error('no');
      },
    });
    const arrangement = leftAt(TIME);
    const engine = new EditorEngine({ adapter, arrangement });
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('tempos'), expect.any(Error));
    expect(engine.getState().bpm).toBe(120);
    expect(drawnAndHeard(arrangement, adapter)).toEqual([2, 2]);
  });

  it('without `musicalTime` in between: one tempo is handed on, the signatures come back', () => {
    const arrangement = leftAt({ ...single(140), meters: TIME.meters });
    const plain = mapAdapter();
    Object.defineProperty(plain, 'musicalTime', { value: undefined });
    const between = new EditorEngine({ adapter: plain, arrangement });
    expect(between.getState().bpm).toBe(140);
    between.setTempo(100);
    between.dispose();
    const adapter = mapAdapter();
    new EditorEngine({ adapter, arrangement });
    expect(adapter.musicalTime).toEqual({ ...single(100), meters: TIME.meters });
  });
});

it('one without `musicalTime` in between that sets no tempo loses none of several', () => {
  const arrangement = leftAt(TIME);
  const plain = mapAdapter();
  Object.defineProperty(plain, 'musicalTime', { value: undefined });
  const between = new EditorEngine({ adapter: plain, arrangement });
  expect(between.getState().bpm).toBe(120);
  expect(drawnAndHeard(arrangement, plain)).toEqual([2, 2]);
  between.dispose();
  const adapter = mapAdapter();
  new EditorEngine({ adapter, arrangement });
  expect(adapter.musicalTime).toEqual(TIME);
});

describe('an adapter that is kept for the next arrangement (keepAdapter)', () => {
  const swap = (adapter: ReturnType<typeof mapAdapter>, from: Arrangement, to: Arrangement) => {
    new EditorEngine({ adapter, arrangement: from }).dispose({ keepAdapter: true });
    return new EditorEngine({ adapter, arrangement: to });
  };

  it('plays each arrangement at its own tempos and time signatures', () => {
    const adapter = mapAdapter();
    const [a, b] = [leftAt(TIME, 'a'), leftAt(single(140), 'b')];
    const engine = swap(adapter, a, b);
    // Both lists: `b` was in 4/4, not in the 3/4 of `a`.
    expect(adapter.musicalTime).toEqual(single(140));
    expect(drawnAndHeard(b, adapter)[0]).toBeCloseTo((2 * 120) / 140, 8);
    engine.dispose({ keepAdapter: true });
    new EditorEngine({ adapter, arrangement: a });
    expect(adapter.musicalTime).toEqual(TIME);
  });

  it('keeps what it has for an arrangement no engine has played', () => {
    const adapter = mapAdapter(TIME);
    swap(adapter, createArrangement(), createArrangement());
    expect(adapter.musicalTime).toEqual(TIME);
  });

  it('keeps what the app set on it since it was let go', () => {
    const adapter = mapAdapter();
    new EditorEngine({ adapter, arrangement: leftAt(TIME, 'a') }).dispose({ keepAdapter: true });
    adapter.musicalTime = single(75);
    new EditorEngine({ adapter, arrangement: leftAt(single(140), 'b') });
    expect(adapter.musicalTime.tempos).toEqual(single(75).tempos);
  });
});

describe('a `bpm` given to a new engine', () => {
  const given = (time: MusicalTime, bpm: number, adapter = mapAdapter()) => {
    const arrangement = leftAt(time);
    const engine = new EditorEngine({ adapter, arrangement, bpm });
    return { arrangement, adapter, engine };
  };

  it('moves the clips to their beats at it, and its adapter plays them there', () => {
    const { arrangement, adapter, engine } = given(single(140), 100);
    for (const time of drawnAndHeard(arrangement, adapter)) expect(time).toBeCloseTo(2.4, 8);
    expect(engine.getState().bpm).toBe(100);
    engine.dispose();
    const next = new EditorEngine({ adapter: mapAdapter(), arrangement });
    expect(next.getState().bpm).toBe(100);
  });

  it('is refused by several tempos, and nothing is lost', () => {
    const { arrangement, adapter, engine } = given(TIME, 100);
    expect(adapter.musicalTime).toEqual(TIME);
    expect(engine.getState().bpm).toBe(90);
    const [drawn, heard] = drawnAndHeard(arrangement, adapter);
    expect(drawn).toBeCloseTo(heard, 8);
  });

  it('that is the first of several tempos is not set again', () => {
    expect(given(TIME, 90).adapter.log).toEqual(['musicalTime', 'tracks 1']);
  });

  it('wins over the one tempo its adapter came with', () => {
    const { adapter, engine } = given(single(140), 100, mapAdapter(single(75)));
    expect(adapter.musicalTime.tempos).toEqual(single(100).tempos);
    expect(engine.getState().bpm).toBe(100);
  });

  it('that would put a clip past the limit of clip times is warned about and not set', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { arrangement, engine } = given(single(120), 1e-6);
    expect(engine.getState().bpm).toBe(120);
    expect(startOf(arrangement)).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('bpm'), expect.any(RangeError));
  });
});

describe('the clips when an engine attaches', () => {
  it('a clip that is on its beat keeps its exact start', () => {
    const arrangement = createArrangement();
    new EditorEngine({ adapter: mapAdapter(TIME), arrangement }).dispose();
    const first = new EditorEngine({ adapter: mapAdapter(), arrangement });
    arrangement.setTracks([track('t', Math.PI)]);
    first.dispose();
    for (const ppqn of [960, 192, 1000]) {
      new EditorEngine({ adapter: mapAdapter({}, ppqn), arrangement }).dispose();
      expect(startOf(arrangement)).toBe(Math.PI);
    }
  });

  it('an undo brings a clip back to its beat, also when no track had a clip at the change', () => {
    const arrangement = leftAt(single(140));
    arrangement.removeTrack('t');
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement, bpm: 100 });
    engine.undo();
    for (const time of drawnAndHeard(arrangement, adapter)) expect(time).toBeCloseTo(2.4, 8);

    const own = leftAt(single(140));
    own.removeTrack('t');
    const at75 = mapAdapter(single(75));
    new EditorEngine({ adapter: at75, arrangement: own }).undo();
    for (const time of drawnAndHeard(own, at75)) expect(time).toBeCloseTo(3.2, 8);
  });
});

describe('getState().bpm', () => {
  it('is the tempo at the start, not one set at a tick', () => {
    const adapter = mapAdapter(single(90));
    const engine = new EditorEngine({ adapter });
    expect(engine.getState().bpm).toBe(90);
    engine.setTempo(60, 960);
    expect(engine.getState().bpm).toBe(90);
    engine.setTempo(100, 0);
    expect(engine.getState().bpm).toBe(100);
  });

  it('so a tempo is not taken for the one there is after it was set at a tick', () => {
    const adapter = mapAdapter(single(90));
    const engine = new EditorEngine({ adapter });
    engine.setTempo(60, 960);
    adapter.musicalTime = single(90);
    engine.setTempo(60);
    expect(adapter.musicalTime.tempos).toEqual(single(60).tempos);
  });

  it('is the one set at a tick when nothing converts: there is only one tempo', () => {
    const engine = new EditorEngine({});
    engine.setTempo(60, 960);
    expect(engine.getState().bpm).toBe(60);
  });

  it('is the one tempo of an adapter that converts and has no `musicalTime`', () => {
    const adapter = mapAdapter(single(130));
    Object.defineProperty(adapter, 'musicalTime', { value: undefined });
    const engine = new EditorEngine({ adapter });
    expect(engine.getState().bpm).toBe(130);
  });
});
