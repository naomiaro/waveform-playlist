// `musicalTime`: every tempo and time signature that was set, as plain data,
// and the hand-over of it from one engine's adapter to the next (#1340).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  type MusicalTime,
  type TempoInterpolation,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { NativePlayoutAdapter, type NativePlayoutAdapterOptions } from '../adapter';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';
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
    { tick: 0, bpm: 90, interpolation: 'step' },
    { tick: 960, bpm: 60, interpolation: 'step' },
    { tick: 2880, bpm: 150, interpolation: 'linear' },
    { tick: 9600, bpm: 80, interpolation: { type: 'curve', slope: 0.3 } },
  ],
  meters: [
    { tick: 0, numerator: 3, denominator: 4 },
    { tick: 5760, numerator: 7, denominator: 8 },
  ],
};

describe('NativePlayoutAdapter.musicalTime', () => {
  it('is empty until something is set, each list on its own', () => {
    expect(make().musicalTime).toEqual(NOTHING);
    expect(make({ ppqn: 480 }).musicalTime).toEqual(NOTHING);
    expect(make({ tempo: 120 }).musicalTime).toEqual({
      tempos: [{ tick: 0, bpm: 120, interpolation: 'step' }],
      meters: [],
    });
    for (const options of [{ numerator: 4 }, { denominator: 4 }]) {
      expect(make(options).musicalTime).toEqual({
        tempos: [],
        meters: [{ tick: 0, numerator: 4, denominator: 4 }],
      });
    }
  });

  it.each([
    ['setTempo', (a: NativePlayoutAdapter) => a.setTempo(120), 'tempos'],
    ['clearTempos', (a: NativePlayoutAdapter) => a.transport.clearTempos(), 'tempos'],
    ['setMeter', (a: NativePlayoutAdapter) => a.setMeter(4, 4), 'meters'],
    ['clearMeters', (a: NativePlayoutAdapter) => a.transport.clearMeters(), 'meters'],
  ] as const)('%s() counts as set, also at the default', (_, set, list) => {
    const adapter = make();
    set(adapter);
    expect(adapter.musicalTime[list]).toHaveLength(1);
    expect(adapter.musicalTime[list === 'tempos' ? 'meters' : 'tempos']).toEqual([]);
  });

  it('has every change that was made on the transport', () => {
    const adapter = make();
    adapter.setTempo(90);
    adapter.setTempo(60, 960);
    adapter.transport.setTempo(150, 2880 as Tick, { interpolation: 'linear' });
    const slope = { type: 'curve', slope: 0.3 } as const;
    adapter.transport.setTempo(80, 9600 as Tick, { interpolation: slope });
    adapter.setMeter(3, 4);
    adapter.setMeter(7, 8, 5760);
    expect(adapter.musicalTime).toEqual(TIME);
    // Plain data: it survives a copy through JSON.
    expect(JSON.parse(JSON.stringify(adapter.musicalTime))).toEqual(TIME);
  });

  it('replaces both lists, and says so', () => {
    const adapter = make({ tempo: 77, numerator: 5 });
    adapter.setTempo(200, 100);
    const heard = vi.fn();
    adapter.transport.on('tempochange', (event) => heard('tempo', event));
    adapter.transport.on('meterchange', (event) => heard('meter', event));
    adapter.musicalTime = TIME;
    expect(adapter.musicalTime).toEqual(TIME);
    expect(adapter.transport.tickToBar(5760 as Tick)).toBe(3);
    expect(adapter.transport.barToTick(4)).toBe(5760 + 3360);
    expect(heard.mock.calls).toEqual([
      ['tempo', { bpm: 90, atTick: 0 }],
      ['meter', { numerator: 3, denominator: 4, atTick: 0 }],
    ]);
  });

  it('an empty list is the default, as if nothing had been set', () => {
    const adapter = make({ tempo: 77, numerator: 5 });
    adapter.musicalTime = NOTHING;
    expect(adapter.musicalTime).toEqual(NOTHING);
    expect(adapter.transport.getTempo()).toBe(120);
    expect(adapter.transport.getMeter()).toEqual({ numerator: 4, denominator: 4 });
  });

  const tempo = (tick: number, bpm: number, interpolation?: unknown) => ({
    tick,
    bpm,
    ...(interpolation !== undefined && { interpolation: interpolation as TempoInterpolation }),
  });
  it.each([
    ['a tempo of 0', { ...TIME, tempos: [tempo(0, 0)] }],
    ['no tempo at tick 0', { ...TIME, tempos: [tempo(960, 100)] }],
    ['a tick twice', { ...TIME, tempos: [tempo(0, 100), tempo(960, 90), tempo(960, 80)] }],
    ['a fraction of a tick', { ...TIME, tempos: [tempo(0, 100), tempo(1.5, 90)] }],
    [
      'a slope of 1',
      { ...TIME, tempos: [tempo(0, 100), tempo(9, 90, { type: 'curve', slope: 1 })] },
    ],
    ['an unknown interpolation', { ...TIME, tempos: [tempo(0, 100), tempo(9, 90, 'ease')] }],
    [
      'a meter off its bar line',
      { ...TIME, meters: [TIME.meters[0], { ...TIME.meters[1], tick: 5761 }] },
    ],
  ])('throws for %s, and changes nothing', (_, time) => {
    const adapter = make({ tempo: 77, numerator: 5 });
    const before = adapter.musicalTime;
    expect(() => (adapter.musicalTime = time)).toThrow(/^\[waveform-playlist\] /);
    expect(adapter.musicalTime).toEqual(before);
  });
});

/** An arrangement and an engine on a new native adapter, with a clip at each start. */
function played(starts: readonly number[], options?: NativePlayoutAdapterOptions) {
  const arrangement = createArrangement();
  const adapter = make(options);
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
  arrangement.setTracks([{ ...createTrack({ name: 't', clips }), id: 't' }]);
  return { arrangement, adapter, engine };
}

const startsOf = (arrangement: Arrangement) =>
  arrangement.getTracks()[0].clips.map((clip) => clip.start!);
const beatTimes = (arrangement: Arrangement, adapter: NativePlayoutAdapter) =>
  arrangement
    .getTracks()[0]
    .clips.map((clip) => adapter.ticksToSeconds((clip as { startTick: number }).startTick));

describe('NativePlayoutAdapter.onMusicalTimeChange', () => {
  it('is told of every change, made on the adapter or on its transport', () => {
    const adapter = make();
    const told = vi.fn();
    adapter.onMusicalTimeChange(told);
    const { transport } = adapter;
    const changes: Array<() => void> = [
      () => adapter.setTempo(90),
      () => transport.setTempo(60, 960 as Tick),
      () => transport.removeTempo(960 as Tick),
      () => transport.clearTempos(),
      () => adapter.setMeter(3, 4),
      () => transport.setMeter(7, 8, 2880 as Tick),
      () => transport.removeMeter(2880 as Tick),
      () => transport.clearMeters(),
      () => (adapter.musicalTime = TIME),
    ];
    for (const change of changes) {
      told.mockClear();
      change();
      expect(told, String(change)).toHaveBeenCalled();
    }
  });

  it('has the new time already when it tells', () => {
    const adapter = make();
    const seen: MusicalTime[] = [];
    adapter.onMusicalTimeChange(() => seen.push(adapter.musicalTime));
    adapter.transport.setTempo(60);
    expect(seen).toEqual([{ tempos: [{ tick: 0, bpm: 60, interpolation: 'step' }], meters: [] }]);
  });

  it('keeps one listener; null and dispose() take it away', () => {
    const adapter = make();
    const first = vi.fn();
    const second = vi.fn();
    adapter.onMusicalTimeChange(first);
    adapter.onMusicalTimeChange(second);
    adapter.transport.setTempo(60);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    adapter.onMusicalTimeChange(null);
    adapter.transport.setTempo(70);
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('a new engine on a new native adapter', () => {
  function rebuilt(options?: NativePlayoutAdapterOptions) {
    const { arrangement, adapter, engine } = played([0.5, 1.5, 2.5, 4]);
    engine.setTempo(90);
    adapter.transport.setTempo(150, 2880 as Tick, { interpolation: 'linear' });
    adapter.setMeter(3, 4);
    engine.setTempo(60, 960);
    const starts = startsOf(arrangement);
    const time = adapter.musicalTime;
    engine.dispose();
    const next = make(options);
    const nextEngine = new EditorEngine({ adapter: next, arrangement });
    return { arrangement, starts, time, adapter: next, engine: nextEngine };
  }

  it('plays the clips where they are drawn, which is where they were', () => {
    const { arrangement, starts, time, adapter, engine } = rebuilt();
    expect(adapter.musicalTime).toEqual(time);
    expect(engine.getState().bpm).toBe(90);
    expect(startsOf(arrangement)).toEqual(starts);
    beatTimes(arrangement, adapter).forEach((at, i) => expect(at).toBeCloseTo(starts[i], 8));
  });

  it('at a tempo of its own: the clips are drawn and played there', () => {
    const { arrangement, adapter, engine } = rebuilt({ tempo: 100 });
    expect(engine.getState().bpm).toBe(100);
    [0.6, 1.8, 3, 4.8].forEach((at, i) => {
      expect(startsOf(arrangement)[i]).toBeCloseTo(at, 8);
      expect(beatTimes(arrangement, adapter)[i]).toBeCloseTo(at, 8);
    });
  });

  it('the same tempos set again change nothing; those of another song go in after clearTempos()', () => {
    const { arrangement, starts, time, adapter, engine } = rebuilt();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    engine.setTempo(90);
    engine.setTempo(60, 960);
    expect(adapter.musicalTime).toEqual(time);
    expect(startsOf(arrangement)).toEqual(starts);
    expect(warn).toHaveBeenCalledTimes(1); // 90 for the whole timeline is refused

    engine.setTempo(100); // so is this, as without a new engine
    expect(warn).toHaveBeenCalledTimes(2);
    expect(adapter.musicalTime).toEqual(time);
    expect(engine.getState().bpm).toBe(90);

    adapter.transport.clearTempos();
    engine.setTempo(100);
    engine.setTempo(80, 960);
    expect(adapter.musicalTime.tempos.map(({ tick, bpm }) => [tick, bpm])).toEqual([
      [0, 100],
      [960, 80],
    ]);
    warn.mockRestore();
  });
});

describe('random maps, handed over', () => {
  let state = 11;
  const random = (from: number, to: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return from + (state / 2 ** 32) * (to - from);
  };
  const pick = <T>(list: readonly T[]) => list[Math.floor(random(0, list.length))];

  function fill({ transport }: NativePlayoutAdapter) {
    transport.setTempo(random(30, 300));
    for (let i = Math.floor(random(1, 30)); i > 0; i--) {
      const tick = Math.floor(random(1, 200000)) as Tick;
      const curve = { type: 'curve', slope: random(0.05, 0.95) } as const;
      transport.setTempo(random(30, 300), tick, {
        interpolation: pick<TempoInterpolation>(['step', 'linear', curve]),
      });
      // A ramp, and a jump one tick after its end.
      if (random(0, 1) < 0.2) transport.setTempo(random(30, 300), (tick + 1) as Tick);
    }
    for (let tick = 0, i = 0; i < 5; i++) {
      const numerator = Math.floor(random(1, 13));
      const denominator = pick([2, 4, 8, 16]);
      transport.setMeter(numerator, denominator, tick as Tick);
      tick += Math.floor(random(1, 9)) * numerator * 960 * (4 / denominator);
    }
  }

  // The farthest a beat may move: nothing where every tick is a tick of the
  // new ppqn, else the rounding of up to 60 tempos.
  it.each([
    [960, 0],
    [1920, 1e-9],
    [480, 0.02],
    [192, 0.05],
    [100, 0.1],
  ])('at ppqn %i no beat moves by more than %d s', (ppqn, tolerance) => {
    state = 11;
    for (let run = 0; run < 150; run++) {
      const { arrangement, adapter, engine } = played([1.23456, 7.7, 31.4159]);
      fill(adapter);
      engine.setTempo(adapter.transport.getTempo(), 0); // every clip on its beat
      const starts = startsOf(arrangement);
      const ticks = Array.from({ length: 40 }, () => Math.floor(random(0, 260000)));
      const seconds = ticks.map((tick) => adapter.ticksToSeconds(tick));
      const bars = ticks.map((tick) => adapter.transport.tickToBar(tick as Tick));
      engine.dispose();

      const next = make({ ppqn });
      const nextEngine = new EditorEngine({ adapter: next, arrangement });
      ticks.forEach((tick, i) => {
        const at = (tick * ppqn) / 960;
        expect(Math.abs(next.ticksToSeconds(at) - seconds[i])).toBeLessThanOrEqual(tolerance);
        expect(next.transport.tickToBar(Math.floor(at) as Tick)).toBe(bars[i]);
      });
      const oneTick = 60 / (30 * ppqn);
      startsOf(arrangement).forEach((start, i) => {
        expect(Math.abs(start - starts[i])).toBeLessThanOrEqual(tolerance);
        expect(Math.abs(beatTimes(arrangement, next)[i] - start)).toBeLessThanOrEqual(
          tolerance === 0 ? 1e-8 : oneTick
        );
      });
      nextEngine.dispose();
    }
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
    const { arrangement, engine } = played([0.5]);
    engine.setTempo(240, 1920); // 120 bpm to 1 s, then 240
    engine.setLoopRegion(1.5, 3); // beats 4 to 10
    const { loopStart, loopEnd } = engine.getState();
    engine.dispose();

    const context = mockContext();
    const next = new EditorEngine({ adapter: make(undefined, context), arrangement });
    next.setLoopRegion(loopStart, loopEnd);
    next.setLoopEnabled(true);
    next.play(1.6);
    let last = next.getCurrentTime();
    const run = (seconds: number) => {
      for (let i = 0; i < (seconds * 1000) / DEFAULT_TIMER_INTERVAL_MS; i++) {
        context.currentTime += DEFAULT_TIMER_INTERVAL_MS / 1000;
        vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
        expect(next.getCurrentTime()).toBeGreaterThan(last);
        last = next.getCurrentTime();
      }
    };
    run(1);
    next.setTempo(240, 1920);
    expect(next.getCurrentTime()).toBeGreaterThanOrEqual(last);
    expect([next.getState().loopStart, next.getState().loopEnd]).toEqual([loopStart, loopEnd]);
    run(0.3);
    next.dispose();
  });
});
