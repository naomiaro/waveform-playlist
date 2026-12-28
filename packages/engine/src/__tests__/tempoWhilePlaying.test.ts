// The tempos do not change while something plays, waits to, or is recorded:
// the arrangement, which owns them, refuses. At rest what stands on a beat stays.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack, type MusicalTime } from '@waveform-playlist/core';
import { attachPlayback, createArrangement, type RecordingTake } from '../arrangement';
import { TicksEngine as EditorEngine } from './helpers/ticksEngine';
import { mapAdapter, single, throwsAt } from './helpers/mapAdapter';

const WHILE_PLAYING =
  'the tempo cannot be changed while the arrangement plays. Pause or stop it first';
const DURING_TAKE =
  'the tempo cannot be changed while a take is being recorded or saved. Stop the take first';

/** An arrangement at 120 with a clip on beat 8 (4 s), and the engine that plays it. */
function setup() {
  const arrangement = createArrangement();
  arrangement.setTracks([
    createTrack({
      name: 't',
      clips: [createClipFromSeconds({ start: 4, duration: 1, sourceDuration: 9 })],
    }),
  ]);
  const adapter = mapAdapter();
  const seek = vi.spyOn(adapter, 'seek');
  const engine = new EditorEngine({ arrangement, adapter });
  const clipStart = () => arrangement.getTracks()[0].clips[0].start as number;
  return { arrangement, adapter, engine, seek, clipStart };
}

const fakeTake = (phase: 'starting' | 'recording' | 'stopping'): RecordingTake => ({
  trackId: 't',
  phase: { getSnapshot: () => phase, subscribe: () => () => undefined },
  captureStart: () => null,
  stop: () => Promise.resolve(),
});

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => undefined));
afterEach(() => vi.restoreAllMocks());

describe('a tempo change is refused, and changes nothing', () => {
  it.each<[string, MusicalTime]>([
    ['another tempo', single(90)],
    [
      'one that lies after the playhead',
      {
        tempos: [
          { tick: 0, bpm: 120 },
          { tick: 96000, bpm: 60 },
        ],
        meters: [],
      },
    ],
  ])('while the engine plays: %s', (_, time) => {
    const { arrangement, adapter, engine, clipStart } = setup();
    engine.play(1);
    const { musicalTime } = arrangement;
    const told = [...adapter.log];
    const heard = vi.fn();
    arrangement.subscribe(heard);
    expect(() => arrangement.setMusicalTime(time)).toThrow(`setMusicalTime: ${WHILE_PLAYING}`);
    expect(arrangement.musicalTime).toBe(musicalTime);
    expect(adapter.log).toEqual(told);
    expect(heard).not.toHaveBeenCalled();
    expect(clipStart()).toBe(4);
  });

  it('through engine.setTempo(), which the error names', () => {
    const { engine } = setup();
    engine.play(1);
    expect(() => engine.setTempo(90)).toThrow(`setTempo(90): ${WHILE_PLAYING}`);
    expect(() => engine.setTempo(90, 960)).toThrow(WHILE_PLAYING);
    expect(engine.getState().bpm).toBe(120);
  });

  it('while a play waits in the editor around the engine, also before it has one', () => {
    const arrangement = createArrangement();
    let isPlaying = true;
    attachPlayback(arrangement, { isPlaying: () => isPlaying, position: () => 0 });
    expect(() => arrangement.setMusicalTime(single(90))).toThrow(WHILE_PLAYING);
    isPlaying = false;
    arrangement.setMusicalTime(single(90));
    expect(arrangement.musicalTime.tempos[0].bpm).toBe(90);
  });

  it.each(['starting', 'recording', 'stopping'] as const)(
    'during a take without playback: %s',
    (phase) => {
      const { arrangement } = setup();
      const over = arrangement.addTake(fakeTake(phase));
      expect(() => arrangement.setMusicalTime(single(90))).toThrow(DURING_TAKE);
      over();
      arrangement.setMusicalTime(single(90));
      expect(arrangement.musicalTime.tempos[0].bpm).toBe(90);
    }
  );

  it('a list that cannot be played is named as that', () => {
    const { arrangement, engine } = setup();
    engine.play();
    expect(() => arrangement.setMusicalTime(single(-1))).toThrow(RangeError);
  });
});

describe('what is no tempo change goes through while the engine plays', () => {
  it.each<[string, MusicalTime]>([
    ['the same tempo again', { tempos: [{ tick: 0, bpm: 120 }], meters: [] }],
    ['only a time signature', { tempos: [], meters: [{ tick: 0, numerator: 3, denominator: 4 }] }],
  ])('%s', (_, time) => {
    const { arrangement, engine } = setup();
    engine.play(1);
    arrangement.setMusicalTime(time);
    expect(arrangement.musicalTime.meters).toHaveLength(time.meters.length);
  });

  it('the same bpm again', () => {
    const { arrangement, engine } = setup();
    engine.play(1);
    engine.setTempo(120);
    engine.setTempo(120, 0);
    expect(arrangement.musicalTime.tempos).toHaveLength(1);
  });
});

describe('the bpm an engine is built with', () => {
  /** An editor whose Play was pressed at 4 s, and that builds its engine for it. */
  function waiting(time: MusicalTime) {
    const { arrangement, engine, clipStart } = setup();
    arrangement.setMusicalTime(time);
    engine.dispose();
    let cursor = clipStart();
    attachPlayback(arrangement, {
      isPlaying: () => true,
      position: () => cursor,
      followTempo: (moved) => (cursor = moved(cursor)),
    });
    return { arrangement, clipStart, cursor: () => cursor };
  }

  it('is set for a play that waits, whose cursor goes with the clips: nothing plays yet', () => {
    const { arrangement, clipStart, cursor } = waiting(single(60));
    expect([cursor(), clipStart()]).toEqual([8, 8]);
    const adapter = mapAdapter();
    new EditorEngine({ arrangement, adapter, bpm: 240 });
    expect(arrangement.musicalTime.tempos[0].bpm).toBe(240);
    expect(adapter.time.tempos[0].bpm).toBe(240);
    expect([cursor(), clipStart()]).toEqual([2, 2]);
    expect(() => arrangement.setMusicalTime(single(60))).toThrow(WHILE_PLAYING);
  });

  it('does not replace several tempos, also then', () => {
    const several = { tempos: [...single(60).tempos, { tick: 960, bpm: 90 }], meters: [] };
    const { arrangement, clipStart, cursor } = waiting(several);
    const before = arrangement.musicalTime;
    new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 240 });
    expect(arrangement.musicalTime).toEqual(before);
    expect(cursor()).toBe(clipStart());
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('bpm 240 is not set'));
  });

  it('is no way round: not set while the engine it replaces plays', () => {
    const { arrangement, engine, clipStart } = setup();
    engine.play(1);
    const next = new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 240 });
    expect(next.getState().bpm).toBe(120);
    expect(clipStart()).toBe(4);
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringMatching(/bpm 240 is not set.*still plays/)
    );
  });

  it.each(['starting', 'recording', 'stopping'] as const)(
    'nor during a take, which goes on to the next engine: %s',
    (phase) => {
      const { arrangement, engine, clipStart } = setup();
      arrangement.addTake(fakeTake(phase));
      engine.dispose();
      const next = new EditorEngine({ arrangement, adapter: mapAdapter(), bpm: 240 });
      expect(next.getState().bpm).toBe(120);
      expect(clipStart()).toBe(4);
    }
  );
});

describe('at rest everything stays on its beat', () => {
  it('the stopped cursor and the selection', () => {
    const { engine, seek, clipStart } = setup();
    engine.seek(4);
    engine.setSelection(4, 5);
    seek.mockClear();
    engine.setTempo(60);
    expect(engine.getState()).toMatchObject({
      currentTime: 8,
      selectionStart: 8,
      selectionEnd: 10,
    });
    expect(clipStart()).toBe(8);
    expect(seek.mock.calls).toEqual([[8]]);
    engine.setTempo(120);
    expect(engine.getState()).toMatchObject({ currentTime: 4, selectionStart: 4, selectionEnd: 5 });
  });

  it('the paused position, and where Stop returns to', () => {
    const { adapter, engine } = setup();
    engine.play(1);
    adapter.getCurrentTime = () => 3;
    engine.pause();
    engine.setTempo(60);
    expect(engine.getCurrentTime()).toBe(6);
    const play = vi.spyOn(adapter, 'play');
    engine.play();
    expect(play.mock.calls[0][0]).toBe(6);
    engine.pause();
    engine.stop();
    // The play from 6 began there.
    expect(engine.getCurrentTime()).toBe(6);
  });

  it('Stop after a pause returns to the beat the play began on', () => {
    const { adapter, engine } = setup();
    engine.play(1);
    adapter.getCurrentTime = () => 3;
    engine.pause();
    engine.setTempo(60);
    engine.stop();
    expect(engine.getCurrentTime()).toBe(2);
  });

  it('a cursor in front of the change stays, and the adapter is not moved', () => {
    const { engine, seek } = setup();
    engine.seek(0.3);
    seek.mockClear();
    engine.setTempo(60, 960);
    expect(engine.getCurrentTime()).toBe(0.3);
    expect(seek).not.toHaveBeenCalled();
  });

  it('a cursor inside a glide', () => {
    const { arrangement, engine, clipStart } = setup();
    engine.seek(4);
    arrangement.setMusicalTime({
      tempos: [
        { tick: 0, bpm: 120, interpolation: 'step' },
        { tick: 15360, bpm: 60, interpolation: 'linear' },
      ],
      meters: [],
    });
    expect(engine.getCurrentTime()).toBeCloseTo(clipStart(), 8);
    expect(engine.getCurrentTime()).toBeGreaterThan(4.3);
  });
});

it('1,000 tempo changes at rest leave everything on its beat, to one unit of the clip times', () => {
  let state = 11;
  const random = (from: number, to: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return from + (state / 2 ** 32) * (to - from);
  };
  const UNIT = 1 / 282_240_000;
  const { arrangement, engine } = setup();
  // Between two units, on the clip, and far past the last clip.
  const places = [1.2345, 4, 98765.4321];
  engine.setSelection(places[0], places[1]);
  engine.setLoopRegion(places[0], places[1]);
  engine.seek(places[2]);
  const held = [...places];
  attachPlayback(arrangement, {
    isPlaying: () => false,
    position: () => 0,
    followTempo: (moved) => held.forEach((place, i) => (held[i] = moved(place))),
  });
  for (let change = 0; change < 1000; change++) {
    arrangement.setMusicalTime({
      tempos: [
        { tick: 0, bpm: random(30, 300), interpolation: 'step' },
        { tick: 960 * 3, bpm: random(30, 300), interpolation: 'linear' },
        { tick: 960 * 30, bpm: random(30, 300), interpolation: 'step' },
      ],
      meters: [],
    });
    const { currentTime, selectionStart, selectionEnd, loopStart, loopEnd } = engine.getState();
    expect([selectionStart, selectionEnd]).toEqual([loopStart, loopEnd]);
    expect(held).toEqual([selectionStart, selectionEnd, currentTime]);
  }
  arrangement.setMusicalTime(single(120));
  held.forEach((place, i) => expect(Math.abs(place - places[i])).toBeLessThanOrEqual(UNIT));
});

describe('the editor around the engine is told how its places move', () => {
  it('at a change, before it is announced, after the engine has moved', () => {
    const { arrangement, engine } = setup();
    engine.seek(4);
    const log: unknown[] = [];
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      followTempo: (moved) => log.push([moved(4), moved(Infinity), engine.getCurrentTime()]),
    });
    arrangement.subscribe(({ type }) => log.push(type));
    arrangement.setMusicalTime(single(60));
    arrangement.setMusicalTime({ ...arrangement.musicalTime, meters: [] });
    expect(log).toEqual([[8, Infinity, 8], 'recompute']);
  });

  it('also when the adapter throws on its way', () => {
    const { arrangement, engine, adapter } = setup();
    engine.seek(4);
    adapter.seek = () => {
      throw new Error('gone');
    };
    const followTempo = vi.fn();
    attachPlayback(arrangement, { isPlaying: () => false, position: () => 0, followTempo });
    expect(() => arrangement.setMusicalTime(single(60))).toThrow('gone');
    expect(followTempo).toHaveBeenCalledTimes(1);
  });

  it('not by the engine after a first one that could not be built: the clips stay too', () => {
    const arrangement = createArrangement();
    const clip = createClipFromSeconds({ start: 4, duration: 1, sourceDuration: 9 });
    arrangement.setTracks([createTrack({ name: 't', clips: [clip] })]);
    const followTempo = vi.fn();
    attachPlayback(arrangement, { isPlaying: () => false, position: () => 0, followTempo });
    const refuses = () => new EditorEngine({ arrangement, adapter: throwsAt(90), bpm: 90 });
    expect(refuses).toThrow('no tempo');
    arrangement.setMusicalTime(single(60));
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect(arrangement.getTracks()[0].clips[0].start).toBe(4);
    expect(followTempo).not.toHaveBeenCalled();
  });

  it('with no engine the clips and the places stay, and move when the next one plays', () => {
    const { arrangement, engine, clipStart } = setup();
    engine.dispose();
    const places: number[] = [];
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      followTempo: (moved) => places.push(moved(4)),
    });
    arrangement.setMusicalTime(single(60));
    expect([places, clipStart()]).toEqual([[], 4]);
    new EditorEngine({ arrangement, adapter: mapAdapter(480) });
    expect([places, clipStart()]).toEqual([[8], 8]);
  });

  it('an engine that could not be built puts them back', () => {
    const { arrangement, engine, clipStart } = setup();
    engine.dispose();
    let place = 4;
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      followTempo: (moved) => (place = moved(place)),
    });
    arrangement.setMusicalTime(single(60));
    const adapter = mapAdapter();
    adapter.setTracks = () => {
      throw new Error('no tracks');
    };
    const build = () => new EditorEngine({ arrangement, adapter, bpm: 30 });
    expect(build).toThrow('no tracks');
    expect(place).toBe(clipStart());
    // The adapter refuses the bpm: the clips are where they were, at 30.
    const refusing = throwsAt(200, mapAdapter(480));
    expect(() => new EditorEngine({ arrangement, adapter: refusing, bpm: 200 })).toThrow(
      'no tempo'
    );
    expect(place).toBe(clipStart());
    expect(place).toBe(16);
  });

  it('an engine whose bpm is refused leaves them, clips a new engine had moved included', () => {
    const { arrangement, engine, clipStart } = setup();
    engine.dispose();
    let place = 4;
    attachPlayback(arrangement, {
      isPlaying: () => false,
      position: () => 0,
      followTempo: (moved) => (place = moved(place)),
    });
    arrangement.setMusicalTime(single(60));
    const adapter = throwsAt(200);
    expect(() => new EditorEngine({ arrangement, adapter, bpm: 200 })).toThrow('no tempo');
    expect([place, clipStart()]).toEqual([4, 4]);
    new EditorEngine({ arrangement, adapter: mapAdapter() });
    expect([place, clipStart()]).toEqual([8, 8]);
  });
});
