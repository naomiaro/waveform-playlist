// The transport of a NativePlayoutAdapter plays the tempos and time signatures
// it is told (`setMusicalTime`), and refuses to have them changed on it while an
// engine plays it: the arrangement owns them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  type MusicalTime,
  type TempoInterpolation,
  tempoOf,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { NativePlayoutAdapter, type NativePlayoutAdapterOptions } from '../adapter';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';
import type { Transport } from '../transport';
import type { Tick } from '../types';

function mockContext() {
  const node = () => ({
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  return {
    sampleRate: 48000,
    currentTime: 1,
    outputLatency: 0,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
    createBuffer: vi.fn(() => ({ getChannelData: () => new Float32Array(4800) })),
  };
}

const make = (options?: NativePlayoutAdapterOptions, context = mockContext()) =>
  new NativePlayoutAdapter(context as unknown as AudioContext, options);

const NOTHING: MusicalTime = { tempos: [], meters: [] };
const TIME: MusicalTime = {
  tempos: [
    { beat: 0, bpm: 90, interpolation: 'step' },
    { beat: 1, bpm: 60, interpolation: 'step' },
    { beat: 3, bpm: 150, interpolation: 'linear' },
    { beat: 10, bpm: 80, interpolation: { type: 'curve', slope: 0.3 } },
  ],
  meters: [
    { beat: 0, numerator: 3, denominator: 4 },
    { beat: 6, numerator: 7, denominator: 8 },
  ],
};

const TICKS = [0, 500, 960, 2000, 2880, 5000, 9600, 20000] as Tick[];
/** Everything a page can read of the transport's tempos and time signatures. */
const played = ({ transport }: NativePlayoutAdapter) =>
  TICKS.map((tick) => [
    transport.tickToTime(tick),
    transport.getTempo(tick),
    transport.getMeter(tick),
    transport.tickToBar(tick),
  ]);

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe('NativePlayoutAdapter.setMusicalTime', () => {
  it('replaces both lists, and says so once each', async () => {
    const adapter = make();
    const heard = vi.fn();
    adapter.transport.on('tempochange', (event) => heard('tempo', event));
    adapter.transport.on('meterchange', (event) => heard('meter', event));
    adapter.setMusicalTime(TIME);
    expect(heard).not.toHaveBeenCalled();
    await Promise.resolve();
    const { beatToSeconds } = tempoOf(TIME);
    TICKS.forEach((tick) =>
      expect(adapter.transport.tickToTime(tick)).toBeCloseTo(beatToSeconds(tick / 960), 10)
    );
    expect(adapter.transport.tickToBar(5760 as Tick)).toBe(3);
    expect(adapter.transport.barToTick(4)).toBe(5760 + 3360);
    expect(heard.mock.calls).toEqual([
      ['tempo', { bpm: 90, atTick: 0 }],
      ['meter', { numerator: 3, denominator: 4, atTick: 0 }],
    ]);
  });

  it('says nothing about a list that is the same', async () => {
    const adapter = make();
    adapter.setMusicalTime(TIME);
    await Promise.resolve();
    const heard = vi.fn();
    adapter.transport.on('tempochange', () => heard('tempo'));
    adapter.transport.on('meterchange', () => heard('meter'));
    adapter.setMusicalTime({ ...TIME });
    await Promise.resolve();
    expect(heard).not.toHaveBeenCalled();
    adapter.setMusicalTime({ ...TIME, meters: [] });
    await Promise.resolve();
    expect(heard.mock.calls).toEqual([['meter']]);
  });

  it('an empty list is 120 bpm, or 4/4', () => {
    const adapter = make();
    adapter.setMusicalTime(TIME);
    adapter.setMusicalTime(NOTHING);
    expect(played(adapter)).toEqual(played(make()));
  });

  const tempo = (beat: number, bpm: number, interpolation?: unknown) => ({
    beat,
    bpm,
    ...(interpolation !== undefined && { interpolation: interpolation as TempoInterpolation }),
  });
  it.each([
    ['a tempo of 0', { ...TIME, tempos: [tempo(0, 0)] }],
    ['no tempo at beat 0', { ...TIME, tempos: [tempo(1, 100)] }],
    ['a beat twice', { ...TIME, tempos: [tempo(0, 100), tempo(1, 90), tempo(1, 80)] }],
    ['a beat below 0', { ...TIME, tempos: [tempo(0, 100), tempo(-1, 90)] }],
    [
      'a slope of 1',
      { ...TIME, tempos: [tempo(0, 100), tempo(9, 90, { type: 'curve', slope: 1 })] },
    ],
    ['an unknown interpolation', { ...TIME, tempos: [tempo(0, 100), tempo(9, 90, 'ease')] }],
    [
      'a meter off its bar line',
      { ...TIME, meters: [TIME.meters[0], { ...TIME.meters[1], beat: 6.01 }] },
    ],
  ])('throws for %s, and nothing has changed', (_, time) => {
    const adapter = make({ tempo: 77, numerator: 5 });
    const before = played(adapter);
    expect(() => adapter.setMusicalTime(time)).toThrow(/^\[waveform-playlist\] /);
    expect(played(adapter)).toEqual(before);
    expect(warn).not.toHaveBeenCalled();
    adapter.transport.setTempo(78); // still the page's own
  });
});

it('plays on in 4/4, with a warning, when its ppqn cannot count the time signatures', () => {
  const adapter = make({ ppqn: 1 });
  adapter.setMusicalTime(TIME); // 7/8: half a tick to the eighth
  expect(adapter.transport.getMeter(7 as Tick)).toEqual({ numerator: 4, denominator: 4 });
  expect(adapter.transport.tickToTime(10 as Tick)).toBeCloseTo(tempoOf(TIME).beatToSeconds(10), 10);
  expect(warn.mock.calls).toEqual([[expect.stringMatching(/ppqn 1 cannot count .* 4\/4/)]]);
});

describe('a listener of tempochange', () => {
  /** An engine with a clip on beat 4. */
  function playing() {
    const clip = createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 9 });
    const arrangement = createArrangement({
      tracks: [createTrack({ name: 't', timebase: 'beats', clips: [clip] })],
    });
    const adapter = make();
    const engine = new EditorEngine({ arrangement, adapter });
    return { arrangement, engine, transport: adapter.transport };
  }

  it('reads the new tempos and time signatures on the transport, the engine and the arrangement', async () => {
    const { arrangement, engine, transport } = playing();
    const read: unknown[] = [];
    transport.on('tempochange', () =>
      read.push(
        engine.getState().bpm,
        transport.getTempo(),
        transport.getMeter(),
        arrangement.musicalTime
      )
    );
    arrangement.setMusicalTime(TIME);
    await Promise.resolve();
    expect(read).toEqual([90, 90, { numerator: 3, denominator: 4 }, TIME]);
  });

  it('may set another tempo: the clip is drawn where the transport plays it', async () => {
    const { arrangement, engine, transport } = playing();
    let isSet = false;
    transport.on('tempochange', () => {
      if (isSet) return;
      isSet = true;
      engine.setTempo(60);
    });
    engine.setTempo(100);
    await Promise.resolve();
    expect(engine.getState().bpm).toBe(60);
    expect(transport.getTempo()).toBe(60);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(4);
    expect(transport.tickToTime(3840 as Tick)).toBe(4);
  });
});

const CHANGES: Array<[string, (transport: Transport) => void]> = [
  ['setTempo', (t) => t.setTempo(60)],
  ['setTempo', (t) => t.setTempo(60, 960 as Tick)],
  ['removeTempo', (t) => t.removeTempo(960 as Tick)],
  ['clearTempos', (t) => t.clearTempos()],
  ['setMeter', (t) => t.setMeter(7, 8)],
  ['removeMeter', (t) => t.removeMeter(5760 as Tick)],
  ['clearMeters', (t) => t.clearMeters()],
];

describe('a change on the transport itself', () => {
  it("that throws does not make the tempos the page's own", () => {
    const adapter = make();
    expect(() => adapter.transport.setTempo(NaN)).toThrow();
    expect(() => adapter.transport.setMeter(0, 4)).toThrow();
    adapter.setMusicalTime(TIME);
    expect(warn).not.toHaveBeenCalled();
    adapter.setMusicalTime(null);
    adapter.transport.setTempo(77);
    adapter.setMusicalTime(TIME);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is refused again once the newer of two engines has let the adapter go', () => {
    const adapter = make();
    const first = new EditorEngine({ adapter, bpm: 100 });
    new EditorEngine({ adapter, bpm: 70 }).dispose({ keepAdapter: true });
    const last = new EditorEngine({ adapter, bpm: 60 });
    last.dispose({ keepAdapter: true });
    expect(adapter.transport.getTempo()).toBe(100);
    expect(() => adapter.transport.setTempo(77)).toThrow(/setMusicalTime/);
    first.dispose({ keepAdapter: true });
    adapter.transport.setTempo(77);
  });

  it.each(CHANGES)('%s() is refused while an engine plays it', (method, change) => {
    const arrangement = createArrangement({ musicalTime: TIME });
    const adapter = make();
    const engine = new EditorEngine({ arrangement, adapter });
    const before = played(adapter);
    const heard = vi.fn();
    adapter.transport.on('tempochange', heard);
    adapter.transport.on('meterchange', heard);
    expect(() => change(adapter.transport)).toThrow(
      new RegExp(`Transport\\.${method}: .*arrangement\\.setMusicalTime\\(\\)`)
    );
    expect(played(adapter)).toEqual(before);
    expect(heard).not.toHaveBeenCalled();
    engine.dispose({ keepAdapter: true });
    expect(() => change(adapter.transport)).not.toThrow();
    expect(arrangement.musicalTime).toEqual(TIME);
  });

  it('is refused also at the defaults, and by an engine that made its own arrangement', () => {
    const adapter = make();
    new EditorEngine({ adapter });
    expect(() => adapter.transport.setTempo(60)).toThrow(/arrangement\.setMusicalTime/);
  });

  it('is refused for the engine that has the adapter now, not for one before it', () => {
    const adapter = make();
    const first = new EditorEngine({ adapter });
    const second = new EditorEngine({ adapter });
    first.dispose({ keepAdapter: true });
    expect(() => adapter.transport.setTempo(60)).toThrow();
    second.dispose({ keepAdapter: true });
    expect(() => adapter.transport.setTempo(60)).not.toThrow();
  });

  it('is made on a transport of its own', () => {
    for (const [, change] of CHANGES) {
      const { transport } = make();
      transport.setTempo(90, 960 as Tick);
      transport.setMeter(3, 4, 7680 as Tick);
      expect(() => change(transport)).not.toThrow();
    }
  });
});

describe('what the transport had before an engine plays it', () => {
  const taken = (options?: NativePlayoutAdapterOptions, set?: (t: Transport) => void) => {
    const adapter = make(options);
    set?.(adapter.transport);
    new EditorEngine({ adapter, arrangement: createArrangement({ musicalTime: TIME }) });
    const told = make();
    told.setMusicalTime(TIME);
    expect(played(adapter)).toEqual(played(told));
    return warn.mock.calls.length;
  };

  it.each<[string, NativePlayoutAdapterOptions | undefined, ((t: Transport) => void) | undefined]>([
    ['a tempo option', { tempo: 77 }, undefined],
    ['a meter option', { numerator: 5 }, undefined],
    ['the defaults, given', { tempo: 120 }, undefined],
    ['a tempo that was set', undefined, (t) => t.setTempo(77)],
    ['a meter that was set', undefined, (t) => t.setMeter(5, 4)],
  ])('is replaced, with a warning: %s', (_, options, set) => {
    expect(taken(options, set)).toBe(1);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('arrangement.setMusicalTime()'));
  });

  it.each<[string, NativePlayoutAdapterOptions]>([
    ['tempo', { tempo: 77 }],
    ['time signature', { numerator: 5 }],
  ])('a %s alone is warned of once, not again when the arrangement changes', (_, options) => {
    const arrangement = createArrangement();
    new EditorEngine({ adapter: make(options), arrangement });
    expect(warn).toHaveBeenCalledTimes(1);
    arrangement.setMusicalTime(TIME);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('is replaced without a warning when nobody set it', () => {
    expect(taken()).toBe(0);
    expect(taken({ ppqn: 960 })).toBe(0);
  });

  it('is kept without a warning when it is what the arrangement has', () => {
    expect(
      taken(undefined, (t) => {
        t.setTempo(90);
        t.setTempo(60, 960 as Tick);
        t.setTempo(150, 2880 as Tick, { interpolation: 'linear' });
        t.setTempo(80, 9600 as Tick, { interpolation: { type: 'curve', slope: 0.3 } });
        t.setMeter(3, 4);
        t.setMeter(7, 8, 5760 as Tick);
      })
    ).toBe(0);
  });

  it('is replaced without a warning when the engine before this one left it', () => {
    const adapter = make();
    new EditorEngine({
      adapter,
      arrangement: createArrangement({ musicalTime: TIME }),
    }).dispose({ keepAdapter: true });
    new EditorEngine({ adapter });
    expect(warn).not.toHaveBeenCalled();
    expect(played(adapter)).toEqual(played(make()));
  });
});

/** An arrangement and an engine on a new native adapter, with a clip at each start. */
function playedClips(starts: readonly number[]) {
  const arrangement = createArrangement();
  const adapter = make();
  const engine = new EditorEngine({ adapter, arrangement });
  const audioBuffer = { duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 };
  const clips = starts.map((start, i) => ({
    ...createClipFromSeconds({
      audioBuffer: audioBuffer as unknown as AudioBuffer,
      start,
      duration: 0.5,
    }),
    id: `c${i}`,
  }));
  arrangement.setTracks([{ ...createTrack({ name: 't', timebase: 'beats', clips }), id: 't' }]);
  return { arrangement, adapter, engine };
}

const startsOf = (arrangement: Arrangement) =>
  arrangement.getTracks()[0].clips.map((clip) => clip.start!);
const beatTimes = (arrangement: Arrangement, adapter: NativePlayoutAdapter) =>
  arrangement
    .getTracks()[0]
    .clips.map((clip) =>
      adapter.transport.tickToTime(
        ((clip as { startBeat: number }).startBeat * adapter.transport.ppqn) as Tick
      )
    );

describe('random maps, handed over', () => {
  let state = 11;
  const random = (from: number, to: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return from + (state / 2 ** 32) * (to - from);
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random(0, list.length))];

  function anyTime(): MusicalTime {
    const { transport } = make(); // a transport of its own makes the list
    const tempos = [{ beat: 0, bpm: random(30, 300) }] as Array<MusicalTime['tempos'][number]>;
    const at = new Set<number>();
    for (let i = Math.floor(random(1, 30)); i > 0; i--) {
      const tick = Math.floor(random(1, 200000));
      const curve = { type: 'curve', slope: random(0.05, 0.95) } as const;
      const interpolation = pick<TempoInterpolation>(['step', 'linear', curve]);
      if (!at.has(tick)) tempos.push({ beat: tick / 960, bpm: random(30, 300), interpolation });
      at.add(tick);
      // A ramp, and a jump one tick after its end.
      if (random(0, 1) < 0.2 && !at.has(tick + 1)) {
        tempos.push({ beat: (tick + 1) / 960, bpm: random(30, 300) });
        at.add(tick + 1);
      }
    }
    const meters = [];
    for (let tick = 0, i = 0; i < 5; i++) {
      const numerator = Math.floor(random(1, 13));
      const denominator = pick([2, 4, 8, 16]);
      transport.setMeter(numerator, denominator, tick as Tick);
      meters.push({ beat: tick / 960, numerator, denominator });
      tick += Math.floor(random(1, 9)) * numerator * 960 * (4 / denominator);
    }
    return { tempos: tempos.sort((a, b) => a.beat - b.beat), meters };
  }

  it.each([960, 1920, 480, 192, 100])('at ppqn %i no beat moves', (ppqn) => {
    state = 11;
    for (let run = 0; run < 150; run++) {
      const { arrangement, adapter, engine } = playedClips([1.23456, 7.7, 31.4159]);
      arrangement.setMusicalTime(anyTime()); // every clip on its beat
      const starts = startsOf(arrangement);
      const ticks = Array.from({ length: 40 }, () => Math.floor(random(0, 260000)));
      const seconds = ticks.map((tick) => adapter.transport.tickToTime(tick as Tick));
      const bars = ticks.map((tick) => adapter.transport.tickToBar(tick as Tick));
      engine.dispose();

      const next = make({ ppqn });
      const nextEngine = new EditorEngine({ adapter: next, arrangement });
      ticks.forEach((tick, i) => {
        const at = (tick * ppqn) / 960;
        expect(Math.abs(next.transport.tickToTime(at as Tick) - seconds[i])).toBeLessThan(1e-9);
        expect(next.transport.tickToBar(Math.floor(at) as Tick)).toBe(bars[i]);
      });
      expect(startsOf(arrangement)).toEqual(starts);
      beatTimes(arrangement, next).forEach((at, i) =>
        expect(Math.abs(at - starts[i])).toBeLessThan(1e-8)
      );
      nextEngine.dispose();
    }
  });
});

describe('a transport the page changes between two engines', () => {
  it.each<[string, (transport: Transport) => void]>([
    ['setTempo', (t) => t.setTempo(70, 960 as Tick)],
    ['removeTempo', (t) => t.removeTempo(960 as Tick)],
    ['clearTempos', (t) => t.clearTempos()],
    ['setMeter', (t) => t.setMeter(5, 4)],
    ['removeMeter', (t) => t.removeMeter(5760 as Tick)],
    ['clearMeters', (t) => t.clearMeters()],
  ])('%s is the page speaking: the next engine warns that it replaces it', (_name, change) => {
    const adapter = make();
    adapter.setMusicalTime(TIME);
    adapter.setMusicalTime(null);
    adapter.setMusicalTime(NOTHING); // what an engine told it is nobody's own
    adapter.setMusicalTime(TIME);
    adapter.setMusicalTime(null);
    expect(warn).not.toHaveBeenCalled();
    change(adapter.transport);
    adapter.setMusicalTime(TIME);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0])).toContain('replaced by those of the arrangement');
  });
});

describe('a play on the new engine, inside the loop', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('goes on when the app sets its tempo at a tick again', () => {
    const { arrangement, engine } = playedClips([0.5]);
    engine.setTempo(240, 2); // 120 bpm to 1 s, then 240
    engine.setLoopRegion(1.5, 3); // beats 4 to 10
    const { loopStart, loopEnd } = engine.getState();
    engine.dispose();

    const context = mockContext();
    const next = new EditorEngine({ adapter: make(undefined, context), arrangement });
    next.setLoopRegion(loopStart, loopEnd);
    next.setLoopEnabled(true);
    const tick = () => {
      context.currentTime += DEFAULT_TIMER_INTERVAL_MS / 1000;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    };
    next.play(1.6);
    tick(); // the position rests until the sound begins
    let last = next.getCurrentTime();
    const run = (seconds: number) => {
      for (let i = 0; i < (seconds * 1000) / DEFAULT_TIMER_INTERVAL_MS; i++) {
        tick();
        expect(next.getCurrentTime()).toBeGreaterThan(last);
        last = next.getCurrentTime();
      }
    };
    run(1);
    next.setTempo(240, 2);
    expect(next.getCurrentTime()).toBeGreaterThanOrEqual(last);
    expect([next.getState().loopStart, next.getState().loopEnd]).toEqual([loopStart, loopEnd]);
    run(0.3);
    next.dispose();
  });
});
