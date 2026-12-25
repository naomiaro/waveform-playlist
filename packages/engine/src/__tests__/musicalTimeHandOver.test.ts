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

  it('that throws on them stops the build, and the next adapter gets them all', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = mapAdapter();
    Object.defineProperty(adapter, 'musicalTime', {
      get: () => ({ tempos: [], meters: [] }),
      set: () => {
        throw new Error('no tempos');
      },
    });
    const arrangement = leftAt(TIME);
    const before = arrangement.getTracks();
    expect(() => new EditorEngine({ adapter, arrangement })).toThrow('no tempos');
    expect(arrangement.getTracks()).toBe(before);
    const after = mapAdapter();
    new EditorEngine({ adapter: after, arrangement });
    expect(after.musicalTime).toEqual(TIME);
    expect(warn).not.toHaveBeenCalled();
  });

  it('that throws on a given bpm half-way does not hand on what it has by then', () => {
    const adapter = mapAdapter();
    const setTempo = adapter.setTempo!.bind(adapter);
    adapter.setTempo = (bpm, tick) => {
      setTempo(bpm, tick);
      throw new Error('half-way');
    };
    const arrangement = leftAt(single(140));
    expect(() => new EditorEngine({ adapter, arrangement, bpm: 100 })).toThrow('half-way');
    expect(nextTempos(arrangement)).toEqual(single(140).tempos);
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

  it('keeps both lists when the app changed the time signatures only', () => {
    const adapter = mapAdapter();
    new EditorEngine({ adapter, arrangement: leftAt(TIME, 'a') }).dispose({ keepAdapter: true });
    const own = { tempos: TIME.tempos, meters: [{ tick: 0, numerator: 5, denominator: 4 }] };
    adapter.musicalTime = own;
    new EditorEngine({ adapter, arrangement: leftAt(single(140), 'b') });
    expect(adapter.musicalTime).toEqual(own);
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

/** An adapter that plays one tempo and has no `musicalTime`; it converts, or not (`isMute`). */
function plainAdapter(own: Partial<MusicalTime> = {}, isMute = false) {
  const adapter = mapAdapter(own);
  const hidden = isMute
    ? ['musicalTime', 'ticksToSeconds', 'secondsToTicks', 'secondsToTicksExact']
    : ['musicalTime'];
  return new Proxy(adapter, {
    get: (target, key) => (hidden.includes(String(key)) ? undefined : Reflect.get(target, key)),
  });
}

const nextTempos = (arrangement: Arrangement) => {
  const adapter = mapAdapter();
  new EditorEngine({ adapter, arrangement }).dispose();
  return adapter.musicalTime.tempos;
};

describe.each([false, true])('several tempos behind an adapter with one (mute: %s)', (isMute) => {
  const between = (bpm?: number) => {
    const arrangement = leftAt(TIME);
    const adapter = plainAdapter({}, isMute);
    return { arrangement, engine: new EditorEngine({ adapter, arrangement, bpm }) };
  };

  it.each([undefined, 100, 120])('are not lost to a given bpm (%s)', (bpm) => {
    const { arrangement, engine } = between(bpm);
    expect(engine.getState().bpm).toBe(bpm ?? 120);
    engine.dispose();
    expect(nextTempos(arrangement)).toEqual(TIME.tempos);
  });

  it('one tempo is replaced by a given bpm', () => {
    const arrangement = leftAt(single(140));
    new EditorEngine({ adapter: plainAdapter({}, isMute), arrangement, bpm: 100 }).dispose();
    expect(nextTempos(arrangement)).toEqual(single(100).tempos);
  });

  it.each([80, 100])(
    'are replaced by a setTempo(%s) of the app, also to the bpm there is',
    (bpm) => {
      const { arrangement, engine } = between(100);
      engine.setTempo(bpm);
      engine.dispose();
      expect(nextTempos(arrangement)).toEqual(single(bpm).tempos);
    }
  );
});

it('the time signatures stay in the ppqn they were counted in, behind a tempo set elsewhere', () => {
  const meters = [TIME.meters[0], { tick: 2880, numerator: 7, denominator: 8 }];
  const arrangement = leftAt({ ...single(140), meters }, 't', 480);
  const engine = new EditorEngine({ adapter: plainAdapter(), arrangement });
  engine.setTempo(100);
  engine.dispose();
  const adapter = mapAdapter();
  new EditorEngine({ adapter, arrangement });
  expect(adapter.musicalTime.meters).toEqual([meters[0], { ...meters[1], tick: 5760 }]);
});

it('an arrangement played at 120 on a kept adapter that says nothing is at 120 again', () => {
  const adapter = plainAdapter({}, true);
  const [a, b] = [createArrangement(), leftAt(single(90), 'b')];
  new EditorEngine({ adapter, arrangement: a }).dispose({ keepAdapter: true });
  new EditorEngine({ adapter, arrangement: b }).dispose({ keepAdapter: true });
  expect(new EditorEngine({ adapter, arrangement: a }).getState().bpm).toBe(120);
});

it('an adapter without `musicalTime` that has several tempos of its own keeps them', () => {
  const adapter = mapAdapter(TIME);
  const setTempo = vi.spyOn(adapter, 'setTempo');
  Object.defineProperty(adapter, 'musicalTime', { value: undefined });
  const arrangement = leftAt(single(140));
  const engine = new EditorEngine({ adapter, arrangement });
  expect(setTempo).not.toHaveBeenCalled();
  expect(engine.getState().bpm).toBe(120); // it does not say what it starts with
  const [drawn, heard] = drawnAndHeard(arrangement, adapter);
  expect(drawn).toBeCloseTo(heard, 8);
});

it('the tempo an adapter converts at is read without the last bits of the division', () => {
  for (const bpm of [91.7, 107, 143]) {
    const engine = new EditorEngine({ adapter: plainAdapter(single(bpm)) });
    expect(engine.getState().bpm).toBe(bpm);
  }
});

describe('an engine that was not disposed', () => {
  const warned = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

  it('its adapter hands over, and the clips are on their beats at the second one', () => {
    warned();
    const arrangement = createArrangement();
    const first = new EditorEngine({ adapter: mapAdapter(single(90)), arrangement });
    arrangement.setTracks([track('t', (4 * 60) / 90)]);
    first.setTempo(60, 960);
    const start = startOf(arrangement);
    const adapter = mapAdapter();
    const second = new EditorEngine({ adapter, arrangement });
    expect(adapter.musicalTime.tempos).toHaveLength(2);
    expect(startOf(arrangement)).toBe(start);
    second.setTempo(150, 0);
    second.dispose();
    // The first one lets go last: what the second one had stays.
    first.dispose();
    expect(nextTempos(arrangement)[0].bpm).toBe(150);
  });

  it('the same for one tempo and an adapter without `musicalTime`', () => {
    warned();
    const arrangement = createArrangement();
    new EditorEngine({ adapter: plainAdapter({}, true), arrangement }).setTempo(75);
    expect(nextTempos(arrangement)).toEqual(single(75).tempos);
  });

  it('after a build that failed at the tracks, the next one starts at what it had', () => {
    const arrangement = leftAt(TIME);
    const broken = mapAdapter();
    broken.setTracks = () => {
      throw new Error('tracks');
    };
    expect(() => new EditorEngine({ adapter: broken, arrangement })).toThrow('tracks');
    expect(nextTempos(arrangement)).toEqual(TIME.tempos);
  });
});

describe('a `musicalTime` that is not one', () => {
  const entry = { tick: 0, numerator: 4, denominator: 4 };
  const junk: [string, unknown][] = [
    ['an empty object', {}],
    ['one list', { tempos: [] }],
    ['a number', 5],
    ['no lists', { tempos: null, meters: null }],
    ['a tempo that is none', { tempos: [{ tick: 0, bpm: NaN }], meters: [] }],
    ['an empty entry', { tempos: [null], meters: [] }],
    ['a first tempo that is not at the start', { tempos: [{ tick: 9, bpm: 90 }], meters: [] }],
    ['two at one tick', { tempos: [TIME.tempos[0], TIME.tempos[0]], meters: [] }],
    ['half a tick', { tempos: [TIME.tempos[0], { tick: 9.5, bpm: 90 }], meters: [] }],
    ['a signature that is none', { tempos: [], meters: [{ ...entry, numerator: 0 }] }],
    ['a signature without a denominator', { tempos: [], meters: [{ tick: 0, numerator: 4 }] }],
    ['a signature nowhere', { tempos: [], meters: [{ ...entry, tick: -1 }] }],
    ['signatures out of order', { tempos: [], meters: [{ ...entry, tick: 9 }, entry] }],
    ['two signatures at one tick', { tempos: [], meters: [entry, entry] }],
  ];

  it.each(junk)('%s does not stop the build, and is named', (_name, value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const adapter = mapAdapter();
    const set = vi.fn();
    Object.defineProperty(adapter, 'musicalTime', { get: () => value, set });
    const arrangement = leftAt(single(140));
    const engine = new EditorEngine({ adapter, arrangement });
    // Used as an adapter without one: it is told the one tempo.
    expect(engine.getState().bpm).toBe(140);
    expect(adapter.log).toEqual(['tempo 140', 'tracks 1']);
    expect(set).not.toHaveBeenCalled();
    engine.dispose();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('musicalTime'), expect.anything());
    expect(nextTempos(arrangement)).toEqual(single(140).tempos);
  });

  it.each([...junk, ['a getter that throws', undefined] as [string, unknown]])(
    '%s at the end is not kept',
    (_name, value) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const adapter = mapAdapter();
      const arrangement = leftAt(TIME);
      const engine = new EditorEngine({ adapter, arrangement });
      Object.defineProperty(adapter, 'musicalTime', {
        get: () => {
          if (value === undefined) throw new Error('no');
          return value;
        },
      });
      engine.dispose();
      expect(nextTempos(arrangement)).toEqual(TIME.tempos);
    }
  );
});

it('at one ppqn a clip is put on its beat however near it is, and not for the rounding of another', () => {
  // Beat 1 at 24 ticks: 125 bpm puts the tick nearest to 0.5 s one further on.
  const arrangement = createArrangement();
  new EditorEngine({ adapter: mapAdapter(single(120), 24), arrangement }).dispose();
  const first = new EditorEngine({ adapter: mapAdapter({}, 24), arrangement });
  arrangement.setTracks([track('t', 0.5)]);
  first.dispose();
  const adapter = mapAdapter(single(125), 24);
  new EditorEngine({ adapter, arrangement }).dispose();
  expect(drawnAndHeard(arrangement, adapter)).toEqual([0.48, 0.48]);
  // At 130 bpm it is 12.48 of 12 ticks after the start: no more than the rounding.
  new EditorEngine({ adapter: mapAdapter(single(130), 12), arrangement }).dispose();
  expect(startOf(arrangement)).toBe(0.48);
  // Counted in 24 as it was placed, one tick is a tempo.
  new EditorEngine({ adapter: mapAdapter(single(130), 24), arrangement }).dispose();
  expect(startOf(arrangement)).toBeCloseTo(60 / 130, 8);
  // And so is one of 12 at 145 bpm.
  new EditorEngine({ adapter: mapAdapter(single(145), 12), arrangement });
  expect(startOf(arrangement)).toBeCloseTo(60 / 145, 8);
});
