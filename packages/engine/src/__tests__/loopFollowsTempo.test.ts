// The loop stays on its beats: a tempo change moves its seconds, as a clip's
// start, and gives the adapter the loop where it is then.
import { describe, it, expect, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import type { EngineState, PlayoutAdapter } from '../types';

type Tempo = Pick<
  PlayoutAdapter,
  'ticksToSeconds' | 'secondsToTicks' | 'secondsToTicksExact' | 'setTempo'
>;

/** One tempo, converted as the Tone.js adapter does. */
function oneTempo(ppqn: number): Tempo {
  let bpm = 120;
  return {
    setTempo: (next) => {
      bpm = next;
    },
    ticksToSeconds: (tick) => (tick * 60) / (bpm * ppqn),
    secondsToTicks: (seconds) => Math.round((seconds * bpm * ppqn) / 60),
    secondsToTicksExact: (seconds) => (seconds * bpm * ppqn) / 60,
  };
}

/** 120 bpm up to `tick`, then the tempo set there. */
function tempoAt(ppqn: number): Tempo {
  let change = { tick: Infinity, bpm: 120 };
  const perTick = (bpm: number) => 60 / (bpm * ppqn);
  return {
    setTempo: (bpm, tick) => {
      change = { tick: tick ?? 0, bpm };
    },
    ticksToSeconds: (tick) =>
      Math.min(tick, change.tick) * perTick(120) +
      Math.max(0, tick - change.tick) * perTick(change.bpm),
    secondsToTicksExact: (seconds) => {
      const at = change.tick * perTick(120);
      return seconds <= at
        ? seconds / perTick(120)
        : change.tick + (seconds - at) / perTick(change.bpm);
    },
  };
}

function setUp({
  tempo = oneTempo(960),
  ppqn = 960,
  arrangement = createArrangement(),
}: { tempo?: Tempo; ppqn?: number; arrangement?: Arrangement } = {}) {
  let position = 0;
  const loops: [boolean, number, number][] = [];
  const adapter = {
    audioContext: { sampleRate: 48000, currentTime: 0 } as unknown as AudioContext,
    ppqn,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: vi.fn((start: number) => {
      position = start;
    }),
    setPlayEnd: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: () => position,
    isPlaying: () => true,
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: (enabled: boolean, start: number, end: number) => {
      loops.push([enabled, start, end]);
    },
    dispose: vi.fn(),
    ...tempo,
  } satisfies PlayoutAdapter;
  const engine = new EditorEngine({ adapter, arrangement });
  const loopOver = (start: number, end: number) => {
    engine.setLoopRegion(start, end);
    engine.setLoopEnabled(true);
  };
  const region = () => {
    const { loopStart, loopEnd } = engine.getState();
    return [loopStart, loopEnd];
  };
  return {
    engine,
    arrangement,
    loops,
    loopOver,
    region,
    at: (seconds: number) => {
      position = seconds;
    },
  };
}

const AT_140 = [(2 * 120) / 140, (2.6 * 120) / 140];

function expectRegion(actual: number[], [start, end]: number[]) {
  expect(actual[0]).toBeCloseTo(start, 8);
  expect(actual[1]).toBeCloseTo(end, 8);
}

describe('a tempo change moves the loop', () => {
  it('its seconds, with the clips, in one statechange', () => {
    const { engine, loopOver, region } = setUp();
    engine.setTracks([
      createTrack({
        name: 'a',
        clips: [createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 1 })],
      }),
    ]);
    loopOver(2, 2.6);
    const states: EngineState[] = [];
    engine.on('statechange', (state) => states.push(state));
    engine.setTempo(140);
    expect(states).toHaveLength(1);
    expect(states[0].bpm).toBe(140);
    expectRegion([states[0].loopStart, states[0].loopEnd], AT_140);
    expect(region()).toEqual([states[0].loopStart, states[0].loopEnd]);
    // The same time as a clip's that began with it, to the last bit.
    for (const bpm of [140, 97.3, 61, 233.7]) {
      engine.setTempo(bpm);
      const { loopStart, tracks } = engine.getState();
      expect(loopStart).toBe(tracks[0].clips[0].start);
    }
  });

  it('an engine with no adapter, and an adapter that converts nothing', () => {
    const engine = new EditorEngine();
    engine.setLoopRegion(2, 2.6);
    engine.setTempo(140);
    expectRegion([engine.getState().loopStart, engine.getState().loopEnd], AT_140);

    const plain = setUp({ tempo: { setTempo: () => {} } });
    plain.loopOver(2, 2.6);
    plain.engine.setTempo(140);
    expectRegion(plain.region(), AT_140);
  });

  it.each([192, 960])(
    'and moves it back: the times it was set to, at %i ticks to the beat',
    (ppqn) => {
      const { engine, region } = setUp({ tempo: oneTempo(ppqn), ppqn });
      // Neither end is on a tick at 192.
      engine.setLoopRegion(1.2345, 2.6);
      expect(region()).toEqual([1.2345, 2.6]);
      for (const bpm of [140, 97.3, 61, 233.7, 120]) engine.setTempo(bpm);
      expectRegion(region(), [1.2345, 2.6]);
    }
  );

  it('an adapter with whole ticks only: to the tick, once', () => {
    const { secondsToTicksExact: _, ...tempo } = oneTempo(192);
    const { engine, region } = setUp({ tempo, ppqn: 192 });
    engine.setLoopRegion(2, 2.6);
    expect(region()).toEqual([2, 2.6]);
    for (const bpm of [140, 97.3, 120]) engine.setTempo(bpm);
    expectRegion(region(), [2, 998 / 384]);
  });

  it('a start that alone goes to its tick reaches the adapter', () => {
    const { secondsToTicksExact: _, ...tempo } = oneTempo(192);
    const { engine, loops, region } = setUp({ tempo, ppqn: 192 });
    engine.setLoopRegion(1.2345, 2);
    engine.setTempo(120, 0);
    expectRegion(region(), [474 / 384, 2]);
    expect(loops[loops.length - 1]).toEqual([false, ...region()]);
  });

  it('a tempo set at a tick moves what comes after it, also at the bpm there is', () => {
    const { engine, loops, loopOver, region } = setUp({ tempo: tempoAt(960) });
    loopOver(1.2345, 3);
    loops.length = 0;
    engine.setTempo(60, 3840);
    expect(region()[0]).toBe(1.2345);
    expect(region()[1]).toBeCloseTo(4, 8);
    expect(loops).toEqual([[true, ...region()]]);
    // The bpm stays 60; what it applies to does not.
    engine.setTempo(60, 1920);
    expectRegion(region(), [1 + 2 * 0.2345, 5]);
  });

  it('a loop before the tempo that is set is not touched', () => {
    const { engine, loops, loopOver, region } = setUp({ tempo: tempoAt(960) });
    loopOver(1.2345, 1.777);
    loops.length = 0;
    engine.setTempo(60, 3840);
    expect(region()).toEqual([1.2345, 1.777]);
    expect(loops).toEqual([]);
  });

  it('a tempo that is refused moves nothing', () => {
    const refused = setUp({ tempo: { ...oneTempo(960), setTempo: () => false } });
    refused.loopOver(2, 2.6);
    refused.loops.length = 0;
    refused.engine.setTempo(140);
    expect(refused.region()).toEqual([2, 2.6]);
    expect(refused.loops).toEqual([]);

    const throwing = setUp({
      tempo: {
        ...oneTempo(960),
        setTempo: () => {
          throw new Error('no');
        },
      },
    });
    throwing.loopOver(2, 2.6);
    expect(() => throwing.engine.setTempo(140, 0)).toThrow('no');
    expect(throwing.region()).toEqual([2, 2.6]);
  });

  it('a region set after the change is at the new tempo', () => {
    const { engine, region } = setUp();
    engine.setTempo(60);
    engine.setLoopRegion(2, 4);
    engine.setTempo(120);
    expectRegion(region(), [1, 2]);
  });
});

describe('the adapter gets the loop that has moved', () => {
  it('at rest, for the next play', () => {
    const { engine, loops, loopOver, region } = setUp();
    loopOver(2, 2.6);
    loops.length = 0;
    engine.setTempo(140);
    expect(loops).toEqual([[true, ...region()]]);
    engine.play(1.8);
    expect(loops[loops.length - 1]).toEqual([true, ...region()]);
  });

  it('while it loops, also when the position is past the new end', () => {
    const { engine, loops, loopOver, region, at } = setUp();
    loopOver(2, 2.6);
    engine.play(2.1);
    at(2.5);
    loops.length = 0;
    engine.setTempo(140);
    expect(loops).toEqual([[true, ...region()]]);
  });

  it('switched off as it is, for a play with an end and one that began past the loop', () => {
    const { engine, loops, loopOver, region } = setUp();
    loopOver(2, 2.6);
    engine.play(2.1, 5);
    loops.length = 0;
    engine.setTempo(140);
    expect(loops).toEqual([[false, ...region()]]);

    engine.play(2.3);
    loops.length = 0;
    engine.setTempo(100); // the end is past the position again
    expect(loops).toEqual([[false, ...region()]]);
  });

  it('switched off during a take, and on for the play after it', () => {
    const { engine, arrangement, loops, loopOver, region } = setUp();
    loopOver(2, 2.6);
    const remove = arrangement.addTake(fakeTake('a').take);
    engine.play(2.1);
    loops.length = 0;
    engine.setTempo(140);
    expect(loops).toEqual([[false, ...region()]]);
    engine.stop();
    remove();
    engine.play(1.8);
    expect(loops[loops.length - 1]).toEqual([true, ...region()]);
  });
});

describe('a play with an end does not loop (setLoopRegion, setLoopEnabled)', () => {
  it('a region that is set, and a loop that is switched on, wait for the next play', () => {
    const { engine, loops } = setUp();
    engine.setLoopRegion(1, 2);
    engine.play(1, 1.5);
    loops.length = 0;
    engine.setLoopEnabled(true);
    engine.setLoopRegion(1, 3);
    expect(loops).toEqual([
      [false, 1, 2],
      [false, 1, 3],
    ]);
    expect(engine.getState()).toMatchObject({ isLoopEnabled: true, loopStart: 1, loopEnd: 3 });
    engine.stop();
    engine.play(1);
    expect(loops[loops.length - 1]).toEqual([true, 1, 3]);
  });

  it('an end given during the play counts, and one that is taken away does not', () => {
    const { engine, loops } = setUp();
    engine.play(1);
    engine.setPlayEnd(4);
    engine.setLoopRegion(1, 2);
    engine.setLoopEnabled(true);
    expect(loops[loops.length - 1]).toEqual([false, 1, 2]);
    engine.setPlayEnd();
    expect(loops[loops.length - 1]).toEqual([true, 1, 2]);
    engine.setLoopRegion(1, 3);
    expect(loops[loops.length - 1]).toEqual([true, 1, 3]);
  });

  it('a seek during the play goes on with no end, and loops', () => {
    const { engine, loops, loopOver } = setUp();
    loopOver(1, 2);
    engine.play(1, 1.5);
    engine.seek(1.2);
    engine.setLoopRegion(1, 3);
    expect(loops[loops.length - 1]).toEqual([true, 1, 3]);
  });

  it('a play that is over has no end any more', () => {
    const { engine, loops } = setUp();
    engine.setLoopRegion(1, 2);
    engine.play(1, 1.5);
    engine.stop();
    engine.setLoopEnabled(true);
    expect(loops[loops.length - 1]).toEqual([true, 1, 2]);
  });
});

describe('a new engine on the arrangement, given the loop in seconds, at 120 bpm', () => {
  /** The loop is from 2 to 2.6 s at 120 bpm; the first engine leaves it at 140. */
  function rebuilt(tempo: Tempo = oneTempo(960), ppqn = 960) {
    const first = setUp();
    first.loopOver(2, 2.6);
    first.engine.setTempo(140);
    const [start, end] = first.region();
    first.engine.dispose();
    const next = setUp({ tempo, ppqn, arrangement: first.arrangement });
    return { ...next, start, end };
  }

  it.each([960, 192])('stays where it is when the tempo is set again (%i ppqn)', (ppqn) => {
    const { engine, loops, loopOver, region, start, end } = rebuilt(oneTempo(ppqn), ppqn);
    loopOver(start, end);
    engine.play(1.8);
    loops.length = 0;
    const states: EngineState[] = [];
    engine.on('statechange', (state) => states.push(state));
    engine.setTempo(140);
    expect(region()).toEqual([start, end]);
    expect(states.map((state) => [state.loopStart, state.loopEnd])).toEqual([[start, end]]);
    // Before the tempo changes the adapter gets the loop's beats at 120 bpm,
    // for one that keeps ticks, and none after it: the loop has not moved.
    expect(loops).toEqual([
      [true, expect.closeTo(2, 8), expect.closeTo(2.6, 8)],
      [true, start, end],
    ]);
    engine.setTempo(120);
    expectRegion(region(), [2, 2.6]);
  });

  it('a tempo that is refused gives the adapter its loop back', () => {
    const refuses = rebuilt({ ...oneTempo(960), setTempo: () => false });
    refuses.loopOver(refuses.start, refuses.end);
    refuses.engine.play(1.8);
    refuses.engine.setTempo(140);
    expect(refuses.loops[refuses.loops.length - 1]).toEqual([true, refuses.start, refuses.end]);

    const throws = rebuilt({
      ...oneTempo(960),
      setTempo: () => {
        throw new Error('no');
      },
    });
    throws.loopOver(throws.start, throws.end);
    throws.engine.play(1.8);
    expect(() => throws.engine.setTempo(140)).toThrow('no');
    expect(throws.loops[throws.loops.length - 1]).toEqual([true, throws.start, throws.end]);
  });

  it('an adapter that does not loop is not told to: a play with an end, and a take', () => {
    const bounded = rebuilt();
    bounded.loopOver(bounded.start, bounded.end);
    bounded.engine.play(1.8, 5);
    bounded.loops.length = 0;
    bounded.engine.setTempo(140);
    expect(bounded.loops.filter(([enabled]) => enabled)).toEqual([]);

    const taking = rebuilt();
    taking.loopOver(taking.start, taking.end);
    taking.arrangement.addTake(fakeTake('a').take);
    taking.engine.play(1.8);
    taking.loops.length = 0;
    taking.engine.setTempo(140);
    expect(taking.loops.filter(([enabled]) => enabled)).toEqual([]);
  });

  it('an engine in between that was given no loop does not lose it', () => {
    const between = rebuilt();
    between.engine.dispose();
    const { engine, loopOver, region } = setUp({ arrangement: between.arrangement });
    loopOver(between.start, between.end);
    engine.setTempo(140);
    expect(region()).toEqual([between.start, between.end]);
  });

  it.each([
    ['start', 0.5, 0],
    ['end', 0, 0.5],
  ])('a region with another %s is at the tempo of the new engine', (_, from, to) => {
    const { engine, region, start, end } = rebuilt();
    engine.setLoopRegion(start + from, end + to);
    engine.setTempo(140);
    expectRegion(region(), [((start + from) * 120) / 140, ((end + to) * 120) / 140]);
  });

  it('another region, or the same one set later, is at the tempo of the new engine', () => {
    const other = rebuilt();
    other.engine.setLoopRegion(1, 2);
    other.engine.setLoopRegion(other.start, other.end);
    other.engine.setTempo(140);
    expectRegion(other.region(), [(other.start * 120) / 140, (other.end * 120) / 140]);

    const cleared = rebuilt();
    cleared.engine.setLoopRegion(0, 0);
    cleared.engine.setLoopRegion(cleared.start, cleared.end);
    cleared.engine.setTempo(140);
    expectRegion(cleared.region(), [(cleared.start * 120) / 140, (cleared.end * 120) / 140]);
  });
});
