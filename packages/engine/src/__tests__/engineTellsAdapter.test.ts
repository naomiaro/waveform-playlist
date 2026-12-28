// The arrangement owns the tempos and time signatures; an engine tells its
// adapter what they are (`PlayoutAdapter.setMusicalTime`), and when it has let go.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  tempoOf,
  type MusicalTime,
} from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { TicksEngine as EditorEngine } from './helpers/ticksEngine';
import { mapAdapter, playAt, single, throwsAt } from './helpers/mapAdapter';

const TIME: MusicalTime = {
  tempos: [
    { tick: 0, bpm: 90, interpolation: 'step' },
    { tick: 960, bpm: 60, interpolation: 'step' },
    { tick: 2880, bpm: 150, interpolation: { type: 'curve', slope: 0.3 } },
  ],
  meters: [
    { tick: 0, numerator: 3, denominator: 4 },
    { tick: 5760, numerator: 7, denominator: 8 },
  ],
};
const BPM_140 = [{ tick: 0, bpm: 140, interpolation: 'step' }];

const track = (start: number) =>
  createTrack({
    name: 't',
    clips: [{ ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }), id: 'c' }],
  });
/** An arrangement at `time` with a clip on beat 4, that an engine has played. */
function playedAt(time: MusicalTime): Arrangement {
  const arrangement = createArrangement({ musicalTime: time });
  new EditorEngine({ arrangement }).dispose();
  arrangement.setTracks([track(0)]);
  arrangement.updateTrack(arrangement.getTracks()[0].id, (t) => ({
    ...t,
    clips: t.clips.map((c) => ({ ...c, startTick: 3840 })) as never,
  }));
  new EditorEngine({ arrangement }).dispose();
  return arrangement;
}
const startOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips[0].start as number;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('a new engine', () => {
  it('tells its adapter every tempo and time signature once, before the tracks', () => {
    const arrangement = playedAt(TIME);
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement });
    expect(adapter.log).toEqual(['time', 'tracks 1']);
    expect(adapter.time).toEqual({ ...TIME, ppqn: 960 });
    expect(engine.getState().bpm).toBe(90);
    expect(adapter.ticksToSeconds(3840)).toBeCloseTo(startOf(arrangement), 8);
  });

  it('tells it also that nothing was set: it plays at 120 bpm and 4/4', () => {
    const adapter = mapAdapter();
    new EditorEngine({ adapter });
    expect(adapter.log).toEqual(['time']);
    expect(adapter.time).toEqual({ ppqn: 960, tempos: [], meters: [] });
  });

  it('tells it in the ticks of its ppqn, and two tempos stay two', () => {
    const tempos = [
      { tick: 0, bpm: 60, interpolation: 'step' as const },
      { tick: 9600, bpm: 180, interpolation: 'linear' as const },
      { tick: 9601, bpm: 60, interpolation: 'step' as const },
      { tick: 9602, bpm: 90, interpolation: 'step' as const },
    ];
    const arrangement = playedAt({ tempos, meters: TIME.meters });
    const adapter = mapAdapter(96);
    new EditorEngine({ adapter, arrangement });
    expect(adapter.time.tempos.map(({ tick }) => tick)).toEqual([0, 960, 961, 962]);
    expect(adapter.time.meters.map(({ tick }) => tick)).toEqual([0, 576]);
  });

  it('leaves out time signatures its ppqn cannot count, with a warning', () => {
    const adapter = mapAdapter(5);
    new EditorEngine({ adapter, arrangement: playedAt(TIME) });
    expect(adapter.time.meters).toEqual([]);
    expect(adapter.time.tempos).toHaveLength(3);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/time signatures.*ppqn 5/));
  });

  it('is not built when its adapter cannot play them, and the next one gets them all', () => {
    const arrangement = playedAt(TIME);
    const before = arrangement.getTracks();
    const heard = vi.fn();
    arrangement.subscribe(heard);
    const adapter = throwsAt(90, mapAdapter(480));
    expect(() => new EditorEngine({ adapter, arrangement })).toThrow('no tempo');
    expect(adapter.log).toEqual(['let go']);
    expect(arrangement.getTracks()).toBe(before);
    expect(arrangement.musicalTime).toEqual({ ...TIME, ppqn: 960 });
    expect(heard).not.toHaveBeenCalled();
    const next = mapAdapter();
    new EditorEngine({ adapter: next, arrangement });
    expect(next.time).toEqual({ ...TIME, ppqn: 960 });
    expect(warn).not.toHaveBeenCalled(); // not "a second engine was built"
  });

  it('needs no adapter that listens: the clips are on their beats without', () => {
    const arrangement = playedAt(single(90));
    const adapter = mapAdapter();
    delete (adapter as Partial<typeof adapter>).setMusicalTime;
    const engine = new EditorEngine({ adapter, arrangement });
    arrangement.setMusicalTime(TIME);
    expect(engine.getState().bpm).toBe(90);
    expect(startOf(arrangement)).toBeCloseTo(tempoOf(TIME, 960).ticksToSeconds(3840), 8);
    expect(() => engine.dispose({ keepAdapter: true })).not.toThrow();
  });
});

describe('a `bpm` given to a new engine', () => {
  const given = (time: MusicalTime, bpm: number) => {
    const arrangement = playedAt(time);
    const adapter = mapAdapter();
    return { arrangement, adapter, engine: new EditorEngine({ adapter, arrangement, bpm }) };
  };

  it('is set on the arrangement: the clips move to their beats at it', () => {
    const { arrangement, adapter, engine } = given({ ...single(140), meters: TIME.meters }, 100);
    expect(startOf(arrangement)).toBeCloseTo(2.4, 8);
    expect(adapter.ticksToSeconds(3840)).toBeCloseTo(2.4, 8);
    expect(adapter.time.meters).toEqual(TIME.meters);
    expect(engine.getState().bpm).toBe(100);
    expect(arrangement.musicalTime.tempos).toMatchObject([{ tick: 0, bpm: 100 }]);
  });

  it('that is there already is told once', () => {
    expect(given({ tempos: BPM_140 as never, meters: [] }, 140).adapter.log).toEqual([
      'time',
      'tracks 1',
    ]);
  });

  it('does not replace several tempos: it is left out, with a warning', () => {
    const { arrangement, engine } = given(TIME, 100);
    expect(arrangement.musicalTime).toEqual({ ...TIME, ppqn: 960 });
    expect(engine.getState().bpm).toBe(90);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/bpm 100 is not set.*3 tempos/));
  });

  it('that would put a clip past the limit of clip times is left out, with a warning', () => {
    const { arrangement, engine } = given(single(120), 1e-6);
    expect(engine.getState().bpm).toBe(120);
    expect(startOf(arrangement)).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/bpm 0.000001 is not set.*less than/));
  });
});

describe('an engine that lets go', () => {
  it.each([undefined, { keepAdapter: true }])('says so to its adapter: dispose(%j)', (options) => {
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter });
    engine.dispose(options);
    engine.dispose(options);
    expect(adapter.log.filter((entry) => entry === 'let go')).toHaveLength(1);
  });

  it('also when it could not be built, for its bpm or its tracks', () => {
    const arrangement = playedAt(single(140));
    const refuses = throwsAt(100);
    expect(() => new EditorEngine({ adapter: refuses, arrangement, bpm: 100 })).toThrow('no tempo');
    expect(refuses.log).toEqual(['time', 'let go']);
    expect(arrangement.musicalTime.tempos).toMatchObject([{ bpm: 140 }]);

    const broken = mapAdapter();
    broken.setTracks = () => {
      throw new Error('no tracks');
    };
    expect(() => new EditorEngine({ adapter: broken, arrangement })).toThrow('no tracks');
    expect(broken.log).toEqual(['time', 'let go']);
  });

  it('the error is the one that failed the start, also when letting go throws', () => {
    const adapter = mapAdapter();
    adapter.setMusicalTime = (time) => {
      throw new Error(time ? 'first' : 'second');
    };
    expect(() => new EditorEngine({ adapter })).toThrow('first');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('not let go'), expect.any(Error));
  });

  it('says nothing when a newer engine plays the adapter by now', () => {
    const adapter = mapAdapter();
    const first = new EditorEngine({ adapter });
    const second = new EditorEngine({ adapter, bpm: 90 });
    first.dispose({ keepAdapter: true });
    expect(adapter.log).not.toContain('let go');
    second.dispose({ keepAdapter: true });
    expect(adapter.log.pop()).toBe('tracks 0');
    expect(adapter.log).toContain('let go');
  });

  it('is not told again after its end, when a newer one cannot be built', () => {
    const adapter = throwsAt(100);
    const first = new EditorEngine({ adapter, bpm: 90 });
    first.dispose({ keepAdapter: true });
    expect(() => new EditorEngine({ adapter, bpm: 100 })).toThrow();
    expect(adapter.log.pop()).toBe('let go');
  });

  it('a newer one that could not be built gives the adapter back', () => {
    const adapter = throwsAt(100);
    const arrangement = createArrangement({ musicalTime: TIME });
    const engine = new EditorEngine({ adapter, arrangement });
    expect(() => new EditorEngine({ adapter, bpm: 100 })).toThrow('no tempo');
    expect(adapter.time).toEqual({ ...TIME, ppqn: 960 });
    expect(adapter.log).not.toContain('let go');
    engine.dispose();
    expect(adapter.log).toContain('let go');
  });

  it('the adapter plays the next arrangement at its own time', () => {
    const adapter = mapAdapter();
    new EditorEngine({ adapter, arrangement: playedAt(TIME) }).dispose({ keepAdapter: true });
    new EditorEngine({ adapter });
    expect(adapter.time).toEqual({ ppqn: 960, tempos: [], meters: [] });
  });
});

describe('a time signature set during a play', () => {
  const meters = [{ tick: 0, numerator: 3, denominator: 4 }];

  it.each<[string, (arrangement: Arrangement, engine: EditorEngine) => void]>([
    ['a tempo', (arrangement) => arrangement.setMusicalTime(single(60))],
    [
      'a rename of a track',
      (arrangement) =>
        arrangement.updateTrack(arrangement.getTracks()[0].id, (t) => ({ ...t, name: 'x' })),
    ],
    [
      'a move the engine was told to skip, and the track sent on the drop',
      (_arrangement, engine) => {
        engine.moveClip('c', 0.5, true);
        engine.updateTrack(engine.getState().tracks[0].id);
      },
    ],
    ['a new track', (arrangement) => arrangement.addTrack(createTrack({ name: 'new' }))],
  ])('sends no track again after %s: what sounds goes on', (_name, change) => {
    const arrangement = playedAt(single(120));
    const adapter = mapAdapter();
    const updateTrack = vi.fn();
    const addTrack = vi.fn();
    const engine = new EditorEngine({
      adapter: Object.assign(adapter, { updateTrack, addTrack }),
      arrangement,
    });
    change(arrangement, engine);
    engine.play(0);
    updateTrack.mockClear();
    addTrack.mockClear();
    adapter.log.length = 0;
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters });
    expect(adapter.log).toEqual(['time']);
    expect(updateTrack).not.toHaveBeenCalled();
    expect(addTrack).not.toHaveBeenCalled();
  });
});

describe('after an adapter call that threw, a time signature sends every track', () => {
  function failsOnce() {
    const arrangement = playedAt(single(120));
    const adapter = mapAdapter();
    const updateTrack = vi.fn();
    const engine = new EditorEngine({
      adapter: Object.assign(adapter, { updateTrack }),
      arrangement,
    });
    adapter.log.length = 0;
    updateTrack.mockImplementationOnce(() => {
      throw new Error('gone');
    });
    const { id } = arrangement.getTracks()[0];
    const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
    const setMeter = () => arrangement.setMusicalTime({ ...arrangement.musicalTime, meters });
    return { adapter, engine, id, setMeter };
  }

  it('also when a skipped move came between', () => {
    const { adapter, engine, id, setMeter } = failsOnce();
    expect(() => engine.moveClip('c', 0.5)).toThrow('gone');
    engine.moveClip('c', 0.5, true);
    engine.updateTrack(id);
    setMeter();
    expect(adapter.log).toEqual(['time', 'tracks 1']);
  });

  it('also when it was the drop of a skipped move', () => {
    const { adapter, engine, id, setMeter } = failsOnce();
    engine.moveClip('c', 0.5, true);
    expect(() => engine.updateTrack(id)).toThrow('gone');
    setMeter();
    expect(adapter.log).toEqual(['time', 'tracks 1']);
  });

  it('but not when sending one track has already sent them all', () => {
    const arrangement = playedAt(single(120));
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement });
    vi.spyOn(adapter, 'setTracks').mockImplementationOnce(() => {
      throw new Error('gone');
    });
    expect(() => engine.moveClip('c', 0.5)).toThrow('gone');
    adapter.log.length = 0;
    engine.updateTrack(arrangement.getTracks()[0].id);
    const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters });
    expect(adapter.log).toEqual(['tracks 1', 'time']);
  });
});

describe('an adapter kept for the next engine', () => {
  it('does not go on looping', () => {
    const adapter = mapAdapter();
    const setLoop = vi.spyOn(adapter, 'setLoop');
    const first = new EditorEngine({ adapter, arrangement: playedAt(single(120)) });
    first.setLoopRegion(1, 2);
    first.setLoopEnabled(true);
    expect(setLoop).toHaveBeenLastCalledWith(true, 1, 2);
    first.dispose({ keepAdapter: true });
    expect(setLoop.mock.lastCall![0]).toBe(false);
    const next = new EditorEngine({ adapter, arrangement: playedAt(single(120)) });
    next.play(0);
    expect(next.getState().isLoopEnabled).toBe(false);
    expect(setLoop.mock.lastCall![0]).toBe(false);
  });
});

describe('engine.setTempo()', () => {
  it('is a request to the arrangement, and keeps the time signatures', () => {
    const arrangement = createArrangement({ musicalTime: { tempos: [], meters: TIME.meters } });
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement });
    engine.setTempo(90);
    engine.setTempo(60, 960);
    expect(arrangement.musicalTime).toMatchObject({
      tempos: [
        { tick: 0, bpm: 90 },
        { tick: 960, bpm: 60 },
      ],
      meters: TIME.meters,
    });
    expect(adapter.time).toBe(arrangement.musicalTime);
    expect(engine.getState().bpm).toBe(90);
  });

  it('works with no adapter at all, a tempo at a tick too', () => {
    const arrangement = createArrangement({ tracks: [track(4)] });
    const engine = new EditorEngine({ arrangement });
    engine.setTempo(60, 960);
    expect(startOf(arrangement)).toBe(7.5);
    expect(engine.getState().bpm).toBe(120);
  });

  it('without a tick does not replace several tempos, and says so', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, arrangement });
    adapter.log.length = 0;
    engine.setTempo(100);
    expect(arrangement.musicalTime).toEqual({ ...TIME, ppqn: 960 });
    expect(adapter.log).toEqual([]);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('arrangement.setMusicalTime()'));
    engine.setTempo(100, 0);
    expect(engine.getState().bpm).toBe(100);
    expect(arrangement.musicalTime.tempos).toHaveLength(3);
  });

  it('at a tick keeps how the other tempos are reached', () => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const engine = new EditorEngine({ arrangement });
    engine.setTempo(100, 960);
    const [first, , last] = TIME.tempos;
    expect(arrangement.musicalTime.tempos).toMatchObject([first, { tick: 960, bpm: 100 }, last]);
  });

  it('that changes nothing tells nobody', () => {
    const adapter = mapAdapter();
    const engine = new EditorEngine({ adapter, bpm: 100 });
    adapter.log.length = 0;
    const heard = vi.fn();
    engine.on('statechange', heard);
    engine.setTempo(100);
    engine.setTempo(100, 0);
    expect(adapter.log).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });

  it('that the adapter cannot play throws, and nothing has changed', () => {
    const arrangement = createArrangement({ tracks: [track(2)] });
    const adapter = throwsAt(60);
    const engine = new EditorEngine({ adapter, arrangement });
    engine.setLoopRegion(1, 2);
    const before = arrangement.musicalTime;
    const heard = vi.fn();
    engine.on('statechange', heard);
    expect(() => engine.setTempo(60)).toThrow('no tempo');
    expect(() => arrangement.setMusicalTime(single(60))).toThrow('no tempo');
    expect(arrangement.musicalTime).toBe(before);
    expect(engine.getState()).toMatchObject({ bpm: 120, loopStart: 1, loopEnd: 2 });
    expect(startOf(arrangement)).toBe(2);
    expect(heard).not.toHaveBeenCalled();
  });

  it('on a disposed engine does nothing to the arrangement', () => {
    const arrangement = createArrangement();
    const engine = playAt(arrangement, 90);
    engine.dispose();
    engine.setTempo(60);
    expect(arrangement.musicalTime.tempos[0].bpm).toBe(90);
  });
});

it('a loop that cannot be sent does not keep the clips from being announced', () => {
  const arrangement = createArrangement({ tracks: [track(2)] });
  const adapter = mapAdapter();
  const engine = new EditorEngine({ adapter, arrangement });
  engine.setLoopRegion(1, 2);
  adapter.setLoop = () => {
    throw new Error('no loop');
  };
  const heard = vi.fn();
  arrangement.subscribe(heard);
  expect(() => engine.setTempo(60)).toThrow('no loop');
  expect(heard).toHaveBeenCalledTimes(1);
  expect(startOf(arrangement)).toBe(4);
});
