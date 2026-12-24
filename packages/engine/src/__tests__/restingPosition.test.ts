import { describe, expect, it, vi } from 'vitest';
import { EditorEngine } from '../EditorEngine';
import { createArrangement } from '../arrangement';
import { takePosition } from '../arrangement/attach';
import type { PlayoutAdapter } from '../types';

/** The clock of a page: Tone.js has one transport for every adapter on it. */
function createClock() {
  return { seconds: 0, running: false };
}

function adapterOn(clock: ReturnType<typeof createClock>): PlayoutAdapter {
  return {
    audioContext: { currentTime: 0, outputLatency: 0 } as unknown as AudioContext,
    ppqn: 960,
    init: async () => {},
    setTracks: () => {},
    play: (from) => {
      clock.seconds = from;
      clock.running = true;
    },
    pause: vi.fn(() => {
      clock.running = false;
    }),
    stop: () => {
      clock.running = false;
      clock.seconds = 0;
    },
    seek: (to) => {
      clock.seconds = to;
    },
    getCurrentTime: () => clock.seconds,
    isPlaying: () => clock.running,
    setMasterVolume: () => {},
    setTrackVolume: () => {},
    setTrackMute: () => {},
    setTrackSolo: () => {},
    setTrackPan: () => {},
    setLoop: () => {},
    dispose: () => {},
  };
}

describe('the position while nothing plays is the engine’s own (#1296)', () => {
  it('a new engine on an adapter that was used before is at 0, and does not move the adapter', () => {
    const clock = createClock();
    clock.seconds = 9;
    const engine = new EditorEngine({ adapter: adapterOn(clock) });
    expect(engine.getCurrentTime()).toBe(0);
    expect(engine.getState().currentTime).toBe(0);
    expect(engine.getAudibleTime()).toBe(0);
    expect(clock.seconds).toBe(9);
  });

  it('a pause while nothing plays does not take over the position of the adapter', () => {
    const clock = createClock();
    clock.seconds = 9;
    const adapter = adapterOn(clock);
    const engine = new EditorEngine({ adapter });
    engine.pause();
    expect(engine.getState().currentTime).toBe(0);
    expect(engine.getCurrentTime()).toBe(0);
    // The adapter is still told, as before.
    expect(adapter.pause).toHaveBeenCalledTimes(1);
  });

  it('while it plays it is the position of the adapter, and a pause keeps that', () => {
    const clock = createClock();
    const engine = new EditorEngine({ adapter: adapterOn(clock) });
    engine.play(2);
    clock.seconds = 3.5;
    expect(engine.getCurrentTime()).toBe(3.5);
    engine.pause();
    clock.seconds = 7;
    expect(engine.getCurrentTime()).toBe(3.5);
    expect(engine.getState().currentTime).toBe(3.5);
    // A second pause is one while nothing plays.
    engine.pause();
    expect(engine.getCurrentTime()).toBe(3.5);
  });

  it('a listener of the adapter’s own pause reads where the play got to', () => {
    const clock = createClock();
    const adapter = adapterOn(clock);
    const engine = new EditorEngine({ adapter });
    const read: number[] = [];
    adapter.pause = () => {
      clock.running = false;
      read.push(engine.getCurrentTime(), engine.getState().currentTime, engine.getAudibleTime());
    };
    engine.play(2);
    clock.seconds = 3.5;
    engine.pause();
    expect(read).toEqual([3.5, 3.5, 3.5]);
  });

  it('a pause the adapter throws on keeps where the play got to, for a second pause and the next play', () => {
    const clock = createClock();
    const adapter = adapterOn(clock);
    const played = vi.spyOn(adapter, 'play');
    vi.mocked(adapter.pause).mockImplementationOnce(() => {
      throw new Error('pause refused');
    });
    const engine = new EditorEngine({ adapter });
    engine.play(2);
    clock.seconds = 3.5;
    expect(() => engine.pause()).toThrow('pause refused');
    expect(engine.getCurrentTime()).toBe(3.5);
    engine.pause();
    expect(engine.getCurrentTime()).toBe(3.5);
    engine.play();
    expect(played).toHaveBeenLastCalledWith(3.5, undefined);
  });

  it.each([
    ['is reset', 0],
    ['plays for the next engine', 9],
  ])(
    'an engine disposed in the adapter’s own pause keeps its place when the adapter %s',
    (_name, seconds) => {
      const clock = createClock();
      const adapter = adapterOn(clock);
      const engine = new EditorEngine({ adapter });
      adapter.pause = () => {
        engine.dispose();
        clock.seconds = seconds;
      };
      engine.play(2);
      clock.seconds = 3.5;
      engine.pause();
      expect(engine.getCurrentTime()).toBe(3.5);
      expect(engine.getState().currentTime).toBe(3.5);
    }
  );

  it('a pause is sent to an adapter that cannot say where it is, and its error comes out', () => {
    const clock = createClock();
    const adapter = adapterOn(clock);
    const engine = new EditorEngine({ adapter });
    engine.play(2);
    adapter.getCurrentTime = () => {
      throw new Error('no position');
    };
    expect(() => engine.pause()).toThrow('no position');
    expect(adapter.pause).toHaveBeenCalledTimes(1);
    expect(clock.running).toBe(false);
    expect(engine.getState().isPlaying).toBe(false);
  });

  it('a pause keeps the position the adapter has once it is paused', () => {
    const clock = createClock();
    const adapter = adapterOn(clock);
    const engine = new EditorEngine({ adapter });
    // The clock moves on until the adapter has stopped it.
    adapter.pause = () => {
      clock.seconds = 3.6;
      clock.running = false;
    };
    engine.play(2);
    clock.seconds = 3.5;
    engine.pause();
    expect(engine.getCurrentTime()).toBe(3.6);
  });

  it('a stop leaves the adapter where the engine is, for a page that reads its transport', () => {
    const clock = createClock();
    const adapter = adapterOn(clock);
    const engine = new EditorEngine({ adapter });
    const whileStopping: number[] = [];
    const stop = adapter.stop;
    adapter.stop = () => {
      stop();
      whileStopping.push(engine.getCurrentTime());
    };
    engine.play(2);
    clock.seconds = 3.5;
    engine.stop();
    expect(whileStopping).toEqual([2]);
    expect(engine.getCurrentTime()).toBe(2);
    // stop() alone put the adapter's clock at 0.
    expect(clock.seconds).toBe(2);
  });

  it('two engines over one transport: the one at rest keeps its place while the other plays', () => {
    const clock = createClock();
    const arrangements = [createArrangement(), createArrangement()];
    const [playing, resting] = arrangements.map(
      (arrangement) => new EditorEngine({ adapter: adapterOn(clock), arrangement })
    );
    resting.seek(3);
    playing.play(0);
    clock.seconds = 5;
    expect(playing.getCurrentTime()).toBe(5);
    expect(resting.getCurrentTime()).toBe(3);
    // Where a take that begins on the resting engine's arrangement would go.
    expect(takePosition(arrangements[1])).toBe(3);
    expect(takePosition(arrangements[0])).toBe(5);
  });
});
