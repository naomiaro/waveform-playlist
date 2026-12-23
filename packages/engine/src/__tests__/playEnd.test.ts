// setPlayEnd() moves the end of the running play, and seek() moves the play:
// neither is a new play. An adapter without setPlayEnd is started again.
import { describe, it, expect, vi } from 'vitest';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';

const LOOK_AHEAD = 0.1;

/** An adapter whose seek() while playing plays on; `counting` makes it stop
 *  there instead, as the native transport does during a count-in. */
function fakeAdapter({ movesEnd = true } = {}) {
  let playing = false;
  let position = 0;
  let counting = false;
  let ended: (() => void) | null = null;
  const calls: unknown[][] = [];
  const log =
    (name: string, effect?: (...args: never[]) => void) =>
    (...args: unknown[]) => {
      calls.push([name, ...args]);
      effect?.(...(args as never[]));
    };
  const adapter = {
    audioContext: { sampleRate: 48000, state: 'running' } as unknown as AudioContext,
    ppqn: 960,
    lookAhead: LOOK_AHEAD,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: vi.fn(
      log('play', (start: number) => {
        playing = true;
        position = start;
      })
    ),
    pause: vi.fn(() => {
      playing = false;
    }),
    stop: vi.fn(
      log('stop', () => {
        playing = false;
      })
    ),
    seek: vi.fn(
      log('seek', (time: number) => {
        position = time;
        if (counting) playing = false;
      })
    ),
    getCurrentTime: () => position,
    isPlaying: () => playing,
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: vi.fn(log('setLoop')),
    onPlaybackEnded: (callback: (() => void) | null) => {
      ended = callback;
    },
    dispose: vi.fn(),
    ...(movesEnd ? { setPlayEnd: vi.fn(log('setPlayEnd')) } : {}),
  } satisfies PlayoutAdapter;
  const engine = new EditorEngine({ adapter });
  const events: string[] = [];
  for (const name of ['play', 'pause', 'stop'] as const) engine.on(name, () => events.push(name));
  return {
    adapter,
    engine,
    calls,
    events,
    at: (time: number) => {
      position = time;
    },
    setCounting: (value: boolean) => {
      counting = value;
    },
    reportEnded: () => ended?.(),
  };
}

describe('EditorEngine.setPlayEnd', () => {
  it('gives the adapter the end: no restart, no event', () => {
    const { engine, calls, events, at } = fakeAdapter();
    engine.play(1, 5);
    at(2);
    calls.length = 0;
    events.length = 0;
    engine.setPlayEnd(4);
    expect(calls).toEqual([
      ['setLoop', false, 0, 0],
      ['setPlayEnd', 4],
    ]);
    expect(events).toEqual([]);
    engine.stop();
    expect(engine.getCurrentTime()).toBe(1);
    engine.dispose();
  });

  it('an end switches the loop off, no end switches it on again before the loop ends', () => {
    const { engine, calls, at } = fakeAdapter();
    engine.setLoopRegion(0, 8);
    engine.setLoopEnabled(true);
    engine.play(1, 5);
    at(2);
    calls.length = 0;
    engine.setPlayEnd();
    // The end goes first: with it, the loop would not wrap.
    expect(calls).toEqual([
      ['setPlayEnd', undefined],
      ['setLoop', true, 0, 8],
    ]);
    at(9);
    calls.length = 0;
    engine.setPlayEnd();
    expect(calls).toContainEqual(['setLoop', false, 0, 8]);
    engine.dispose();
  });

  it('does nothing while nothing plays, and refuses an end that is not a finite time', () => {
    const { engine, calls } = fakeAdapter();
    engine.setPlayEnd(4);
    engine.play(1);
    engine.pause();
    calls.length = 0;
    engine.setPlayEnd(4);
    expect(calls).toEqual([]);
    expect(() => engine.setPlayEnd(NaN)).toThrow(TypeError);
    engine.dispose();
  });

  it('an adapter that throws on it stops the engine, as a refused restart does', () => {
    const { adapter, engine, events } = fakeAdapter();
    engine.play(1, 5);
    adapter.setPlayEnd!.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    expect(() => engine.setPlayEnd(4)).toThrow('refused');
    expect(engine.getState().isPlaying).toBe(false);
    expect(events).toEqual(['play', 'stop']);
    engine.dispose();
  });
});

describe('EditorEngine.setPlayEnd with an adapter that has no such method', () => {
  it('starts it again where it is heard, with no event, and stop() still returns to the start', () => {
    const { engine, calls, events, at } = fakeAdapter({ movesEnd: false });
    engine.play(1, 5);
    at(2);
    calls.length = 0;
    const drawn = engine.getAudibleTime();
    expect(drawn).toBeCloseTo(1.9);
    engine.setPlayEnd(4);
    expect(calls).toEqual([['stop'], ['setLoop', false, 0, 0], ['play', drawn, 4]]);
    expect(events).toEqual(['play']);
    // The drawn position waits there for the audio, it does not jump ahead.
    expect(engine.getAudibleTime()).toBe(drawn);
    at(drawn + 0.05);
    expect(engine.getAudibleTime()).toBe(drawn);
    // Again before any of it was heard: from the same place, not further back.
    engine.setPlayEnd(4.5);
    expect(calls[calls.length - 1]).toEqual(['play', drawn, 4.5]);
    engine.stop();
    expect(engine.getCurrentTime()).toBe(1);
    engine.dispose();
  });

  it('the end it had, reached just before, does not end the play', async () => {
    const { engine, reportEnded } = fakeAdapter({ movesEnd: false });
    engine.play(1, 2);
    reportEnded();
    engine.setPlayEnd(4);
    await Promise.resolve();
    expect(engine.getState().isPlaying).toBe(true);
    engine.dispose();
  });

  it.each([3.9, 3])('an end at or behind what is heard (%s) ends the play', (end) => {
    const { engine, calls, events, at } = fakeAdapter({ movesEnd: false });
    engine.play(1, 8);
    at(4); // 3.9 is heard
    calls.length = 0;
    engine.setPlayEnd(end);
    expect(calls.map(([method]) => method)).not.toContain('play');
    expect(calls.map(([method]) => method)).toContain('stop');
    expect(events).toEqual(['play', 'stop']);
    expect(engine.getState().isPlaying).toBe(false);
    expect(engine.getCurrentTime()).toBe(1);
    engine.dispose();
  });

  it('a refused restart stops the engine', () => {
    const { adapter, engine } = fakeAdapter({ movesEnd: false });
    engine.play(1, 5);
    adapter.play.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    expect(() => engine.setPlayEnd(4)).toThrow('refused');
    expect(engine.getState().isPlaying).toBe(false);
    engine.dispose();
  });
});

describe('EditorEngine.seek while playing', () => {
  it('moves the play: the adapter is not started again', () => {
    const { engine, calls, events } = fakeAdapter();
    engine.play(1);
    calls.length = 0;
    engine.seek(6);
    expect(calls).toEqual([['seek', 6]]);
    expect(events).toEqual(['play']);
    engine.dispose();
  });

  it('holds the drawn position at the new place until its audio is heard', () => {
    const { engine, at } = fakeAdapter();
    engine.play(1);
    at(3);
    engine.seek(6);
    expect(engine.getAudibleTime()).toBe(6);
    at(6.05);
    expect(engine.getAudibleTime()).toBe(6);
    engine.seek(2);
    expect(engine.getAudibleTime()).toBe(2);
    at(2.5);
    expect(engine.getAudibleTime()).toBeCloseTo(2.4);
    engine.dispose();
  });

  it('the loop is on before its end and off past it, as for play() from there', () => {
    const { engine, calls } = fakeAdapter();
    engine.setLoopRegion(0, 4);
    engine.setLoopEnabled(true);
    engine.play(1);
    calls.length = 0;
    engine.seek(6);
    engine.seek(2);
    expect(calls).toEqual([
      ['setLoop', false, 0, 4],
      ['seek', 6],
      ['setLoop', true, 0, 4],
      ['seek', 2],
    ]);
    engine.dispose();
  });

  it('an adapter that stops when it is moved (a count-in) plays from the new place', () => {
    const { engine, calls, setCounting, events } = fakeAdapter();
    engine.play(1);
    setCounting(true);
    calls.length = 0;
    engine.seek(6);
    expect(calls).toEqual([
      ['seek', 6],
      ['play', 6, undefined],
    ]);
    expect(engine.getState().isPlaying).toBe(true);
    expect(events).toEqual(['play']);
    engine.dispose();
  });

  it('an adapter that throws on it stops the engine', () => {
    const { adapter, engine } = fakeAdapter();
    engine.play(1);
    adapter.seek.mockImplementationOnce(() => {
      throw new Error('refused');
    });
    expect(() => engine.seek(6)).toThrow('refused');
    expect(engine.getState().isPlaying).toBe(false);
    engine.dispose();
  });
});
