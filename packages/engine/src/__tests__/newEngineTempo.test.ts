// A new engine starts at the tempo of the engine before it on the arrangement,
// whose clips are on beats of that tempo. These adapters have no `musicalTime`:
// only one tempo for the whole timeline is carried over to them.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createArrangement, takeLatency, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import type { EditorEngineOptions, PlayoutAdapter } from '../types';

/** Tempos by tick, 120 bpm at the start; `null` for an adapter that converts nothing. */
function makeAdapter({ ppqn = 960, tempos = [[0, 120]] as [number, number][] | null } = {}) {
  const log: string[] = [];
  let map = tempos;
  const ticksToSeconds = (tick: number) =>
    (map ?? []).reduce((seconds, [from, bpm], i, all) => {
      const to = Math.min(tick, all[i + 1]?.[0] ?? Infinity);
      return seconds + (Math.max(0, to - from) * 60) / (bpm * ppqn);
    }, 0);
  const adapter = {
    audioContext: { sampleRate: 48000, currentTime: 0 } as unknown as AudioContext,
    ppqn,
    init: () => Promise.resolve(),
    setTracks: () => log.push('tracks'),
    play: () => undefined,
    pause: () => undefined,
    stop: () => undefined,
    seek: () => undefined,
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume: () => undefined,
    setTrackVolume: () => undefined,
    setTrackMute: () => undefined,
    setTrackSolo: () => undefined,
    setTrackPan: () => undefined,
    setLoop: () => undefined,
    dispose: () => undefined,
    setTempo: vi.fn((bpm: number, tick = 0): boolean | void => {
      log.push(`tempo ${bpm}`);
      if (map) map = [...map.filter(([from]) => from < tick), [tick, bpm]];
    }),
    ...(tempos && { ticksToSeconds }),
  };
  return { adapter: adapter as typeof adapter & PlayoutAdapter, log };
}

const buffer = { duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 };
const clip = {
  id: 'c',
  audioBuffer: buffer as unknown as AudioBuffer,
  start: 2,
  duration: 1,
  offset: 0,
  sourceDuration: 9,
  gain: 1,
};

const track = {
  id: 't',
  kind: 'audio' as const,
  name: 't',
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [clip],
};

/** An arrangement whose engine has set `bpm`, and is gone. */
function leftAt(bpm: number, tick?: number, made = makeAdapter()): Arrangement {
  const arrangement = createArrangement();
  const engine = new EditorEngine({ adapter: made.adapter, arrangement });
  arrangement.setTracks([track]);
  engine.setTempo(bpm, tick);
  engine.dispose();
  return arrangement;
}

function next(options: EditorEngineOptions, { adapter, log } = makeAdapter()) {
  const engine = new EditorEngine({ adapter, ...options });
  return { engine, adapter, log, bpm: () => engine.getState().bpm };
}

afterEach(() => vi.restoreAllMocks());

describe('a new engine on an arrangement', () => {
  it('has the tempo of the one before, and its adapter gets it before the tracks', () => {
    const { bpm, log, adapter } = next({ arrangement: leftAt(140) });
    expect(bpm()).toBe(140);
    expect(log).toEqual(['tempo 140', 'tracks']);
    expect(adapter.ticksToSeconds!(3840)).toBeCloseTo((2 * 120) / 140, 8);
  });

  it('hands it on again, with no tempo set in between', () => {
    const arrangement = leftAt(140);
    next({ arrangement }).engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(140);
  });

  it('at another ppqn, with no adapter, and with one that converts nothing', () => {
    expect(next({ arrangement: leftAt(140) }, makeAdapter({ ppqn: 192 })).bpm()).toBe(140);
    const arrangement = leftAt(140);
    const alone = new EditorEngine({ arrangement });
    expect(alone.getState().bpm).toBe(140);
    alone.dispose();
    const plain = next({ arrangement }, makeAdapter({ tempos: null }));
    expect(plain.bpm()).toBe(140);
    expect(plain.log[0]).toBe('tempo 140');
  });

  it('and the latency the app gave its own adapter, for the playhead and a take', () => {
    const arrangement = leftAt(140);
    const made = makeAdapter();
    const latencies = { outputLatency: 0.3, roundTripLatency: 0.35 };
    Object.assign(made.adapter, latencies, { getCurrentTime: () => 2 });
    const { engine, bpm } = next({ arrangement }, made);
    const { take } = fakeTake('t');
    arrangement.addTake(take);
    engine.play(1);
    expect(bpm()).toBe(140);
    expect(engine.getAudibleTime()).toBeCloseTo(1.7, 9);
    expect(takeLatency(arrangement, take)).toBeCloseTo(0.35, 9);
  });

  it('starts at 120 on an arrangement of its own, and on one no engine has played', () => {
    leftAt(140);
    expect(next({}).bpm()).toBe(120);
    const fresh = next({ arrangement: createArrangement() });
    expect(fresh.bpm()).toBe(120);
    expect(fresh.adapter.setTempo).not.toHaveBeenCalled();
  });

  it('keeps the bpm it is given, and hands that on when its clips are at it', () => {
    const arrangement = createArrangement();
    const given = next({ arrangement, bpm: 100 }, makeAdapter({ tempos: [[0, 100]] }));
    expect(given.bpm()).toBe(100);
    expect(given.adapter.setTempo).not.toHaveBeenCalled();
    given.engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(100);
  });

  it('hands on the bpm given to the first engine, also when the clips came before it', () => {
    const arrangement = createArrangement();
    arrangement.setTracks([track]);
    next({ arrangement, bpm: 100 }, makeAdapter({ tempos: [[0, 100]] })).engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(100);
  });

  it('a bpm given to one in between moves the clips, and is handed on', () => {
    const arrangement = leftAt(140);
    const between = next({ arrangement, bpm: 100 });
    expect(between.log).toEqual(['tempo 140', 'tempo 100', 'tracks']);
    expect(arrangement.getTracks()[0].clips[0].start).toBeCloseTo(2.4, 8);
    between.engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(100);

    const emptied = leftAt(140);
    emptied.setTracks([]);
    next({ arrangement: emptied, bpm: 100 }).engine.dispose();
    expect(next({ arrangement: emptied }).bpm()).toBe(100);
  });

  it('tells an adapter that converts nothing the bpm that is given, also 120', () => {
    const { adapter, bpm } = next({ bpm: 120 }, makeAdapter({ tempos: null }));
    expect(adapter.setTempo.mock.calls).toEqual([[120]]);
    expect(bpm()).toBe(120);
  });

  it('a bpm its adapter refuses is not handed on', () => {
    const arrangement = createArrangement();
    const refuses = makeAdapter();
    refuses.adapter.setTempo.mockReturnValue(false);
    const { engine, bpm } = next({ arrangement, bpm: 100 }, refuses);
    expect(bpm()).toBe(120);
    engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(120);
  });

  it('leaves an adapter with a tempo of its own as it is, and puts the clips there', () => {
    const arrangement = leftAt(140);
    const { bpm, adapter } = next({ arrangement }, makeAdapter({ tempos: [[0, 90]] }));
    expect(bpm()).toBe(90);
    expect(adapter.setTempo).not.toHaveBeenCalled();
    expect(arrangement.getTracks()[0].clips[0].start).toBeCloseTo((2 * 120) / 90, 8);
  });

  it('says the tempo of an adapter that has it already (keepAdapter)', () => {
    const made = makeAdapter();
    const arrangement = createArrangement();
    const first = new EditorEngine({ adapter: made.adapter, arrangement });
    first.setTempo(140);
    first.dispose({ keepAdapter: true });
    const { bpm, adapter } = next({ arrangement }, made);
    expect(bpm()).toBe(140);
    expect(adapter.setTempo).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['that converts', undefined],
    ['that converts nothing', null],
  ])('an adapter %s that is kept plays the next arrangement at its own tempo', (_, tempos) => {
    const made = makeAdapter({ tempos });
    const play = (arrangement: Arrangement) => next({ arrangement }, made);
    const release = (arrangement: Arrangement, bpm?: number) => {
      const { engine } = play(arrangement);
      if (bpm) engine.setTempo(bpm);
      engine.dispose({ keepAdapter: true });
    };
    const [a, b, atDefault] = [createArrangement(), leftAt(100), createArrangement()];
    next({ arrangement: atDefault }).engine.dispose();
    release(a, 140);
    release(b);
    expect(made.log.filter((entry) => entry !== 'tracks')).toEqual(['tempo 140', 'tempo 100']);
    expect(b.getTracks()[0].clips[0].start).toBeCloseTo(2.4, 8);
    release(a);
    expect(made.log.slice(-2)).toEqual(['tempo 140', 'tracks']);
    // One that no engine has played is at the tempo the adapter has.
    const fresh = play(createArrangement());
    expect(fresh.bpm()).toBe(140);
    fresh.engine.dispose({ keepAdapter: true });
    if (tempos === undefined) {
      expect(play(atDefault).bpm()).toBe(120);
      expect(made.log.slice(-1)).toEqual(['tempo 120']); // it has no tracks to send
    }
  });

  it('an adapter that is kept keeps the tempo the app has set on it since', () => {
    const made = makeAdapter();
    const first = next({ arrangement: leftAt(140) }, made).engine;
    first.dispose({ keepAdapter: true });
    made.adapter.setTempo(75);
    expect(next({ arrangement: leftAt(100) }, made).bpm()).toBe(75);
  });

  it('hands on the tempo an adapter came with', () => {
    const arrangement = leftAt(140);
    next({ arrangement }, makeAdapter({ tempos: [[0, 90]] })).engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(90);
  });

  it('starts at 120 after a tempo at a tick, until one tempo is set again', () => {
    expect(next({ arrangement: leftAt(60, 3840) }).bpm()).toBe(120);
    expect(next({ arrangement: leftAt(60, 3840, makeAdapter({ tempos: null })) }).bpm()).toBe(120);
    expect(next({ arrangement: leftAt(60, 0) }).bpm()).toBe(60);
    expect(next({ arrangement: leftAt(60, 0, makeAdapter({ tempos: null })) }).bpm()).toBe(60);
    const several = leftAt(140);
    const setsAtTick = next({ arrangement: several }).engine;
    setsAtTick.setTempo(60, 3840);
    setsAtTick.dispose();
    expect(next({ arrangement: several }).bpm()).toBe(120);

    const arrangement = leftAt(60, 3840);
    const between = next({ arrangement });
    between.engine.setTempo(140);
    between.engine.dispose();
    expect(next({ arrangement }).bpm()).toBe(140);
  });

  it('starts at 120 when its adapter refuses the tempo', () => {
    for (const refuses of [makeAdapter(), makeAdapter({ tempos: null })]) {
      refuses.adapter.setTempo.mockReturnValue(false);
      expect(next({ arrangement: leftAt(140) }, refuses).bpm()).toBe(120);
    }
  });

  it.each([undefined, 140, 100])(
    'is not built when its adapter throws on the tempo (bpm: %s); the next one is at it',
    (bpm) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const arrangement = leftAt(140);
      const [before] = arrangement.getTracks();
      const throws = makeAdapter();
      throws.adapter.setTempo.mockImplementation(() => {
        throw new Error('no tempo');
      });
      expect(() => next({ arrangement, bpm }, throws)).toThrow('no tempo');
      expect(arrangement.getTracks()[0]).toBe(before);
      expect(throws.log).toEqual([]);
      expect(next({ arrangement }).bpm()).toBe(140);
      // Not "a second engine was built on an arrangement".
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it('starts at 120 when its adapter plays on at 120 after the call, or cannot be asked', () => {
    const ignores = makeAdapter();
    ignores.adapter.setTempo.mockImplementation(() => undefined);
    expect(next({ arrangement: leftAt(140) }, ignores).bpm()).toBe(120);
    const cannot = makeAdapter();
    Object.assign(cannot.adapter, { setTempo: undefined });
    expect(next({ arrangement: leftAt(140) }, cannot).bpm()).toBe(120);
  });

  it('a tempo set again changes nothing, and an undo after it keeps the tempo', () => {
    const arrangement = leftAt(140);
    const { engine, bpm } = next({ arrangement });
    const at140 = arrangement.getTracks()[0].clips[0].start;
    const heard = vi.fn();
    engine.on('statechange', heard);
    engine.setTempo(140);
    expect(heard).not.toHaveBeenCalled();
    engine.moveClip('c', 1);
    engine.undo();
    expect(bpm()).toBe(140);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(at140);
    engine.setTempo(120);
    expect(arrangement.getTracks()[0].clips[0].start).toBeCloseTo(2, 8);
  });
});
