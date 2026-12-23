import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';

/**
 * The engine and this adapter together: a loop stays on its beats when the
 * tempo changes, and the engine reports the times the transport loops over.
 */
function setUp() {
  const node = () => ({
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const context = {
    sampleRate: 48000,
    currentTime: 1,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
  };
  const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
  const engine = new EditorEngine({ adapter });
  engine.setLoopRegion(2, 2.6);
  engine.setLoopEnabled(true);
  /** The lowest and the highest position in the time that passes. */
  const run = (seconds: number) => {
    let low = Infinity;
    let high = -Infinity;
    for (let step = 0; step < (seconds * 1000) / DEFAULT_TIMER_INTERVAL_MS; step++) {
      context.currentTime += DEFAULT_TIMER_INTERVAL_MS / 1000;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      low = Math.min(low, engine.getCurrentTime());
      high = Math.max(high, engine.getCurrentTime());
    }
    return { low, high };
  };
  const region = () => [engine.getState().loopStart, engine.getState().loopEnd];
  return { engine, run, region };
}

/** The passes went over the loop and nowhere else. */
function expectPasses({ low, high }: { low: number; high: number }, [start, end]: number[]) {
  expect(low).toBeGreaterThan(start - 1e-6);
  expect(low).toBeLessThan(start + 0.03);
  expect(high).toBeLessThanOrEqual(end + 1e-6);
  expect(high).toBeGreaterThan(end - 0.03);
}

const AT_140 = [(2 * 120) / 140, (2.6 * 120) / 140];

describe('EditorEngine with NativePlayoutAdapter: the loop after a tempo change', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('while it plays', () => {
    const { engine, run, region } = setUp();
    engine.play(2.1);
    run(0.4);
    engine.setTempo(140);
    expect(region()[0]).toBeCloseTo(AT_140[0], 8);
    expect(region()[1]).toBeCloseTo(AT_140[1], 8);
    expectPasses(run(3), region());
    engine.dispose();
  });

  it('at rest, for the play after it', () => {
    const { engine, run, region } = setUp();
    engine.setTempo(140);
    engine.play(1.8);
    expectPasses(run(3), region());
    expect(region()[0]).toBeCloseTo(AT_140[0], 8);
    engine.dispose();
  });

  it('a tempo at a tick after the loop leaves it, one inside it moves its end', () => {
    const { engine, run, region } = setUp();
    engine.setTempo(60, 960 * 6); // 3 s
    expect(region()).toEqual([2, 2.6]);
    engine.setTempo(60, 960 * 4.5); // 2.25 s
    expect(region()[0]).toBe(2);
    expect(region()[1]).toBeCloseTo(2.25 + 0.35 * 2, 8);
    engine.play(2.1);
    expectPasses(run(3), region());
    engine.dispose();
  });
});
