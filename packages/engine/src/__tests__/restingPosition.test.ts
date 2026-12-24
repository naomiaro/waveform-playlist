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
