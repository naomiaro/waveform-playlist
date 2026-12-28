import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';
import type { Tick } from '../types';

/**
 * The engine and this adapter together: a loop stays on its beats when the
 * tempo changes, and the engine reports the times the transport loops over.
 */
function setUp(arrangement = createArrangement(), outputLatency = 0) {
  const node = () => ({
    gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
    connect: vi.fn(),
    disconnect: vi.fn(),
  });
  const context = {
    sampleRate: 48000,
    currentTime: 1,
    outputLatency,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
  };
  const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
  const engine = new EditorEngine({ adapter, arrangement });
  const loopOver = (start: number, end: number) => {
    engine.setLoopRegion(start, end);
    engine.setLoopEnabled(true);
  };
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
  return { engine, adapter, context, arrangement, run, region, loopOver };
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

  it('at a pause, for the play that goes on', () => {
    const { engine, run, region, loopOver } = setUp();
    loopOver(2, 2.6);
    engine.play(2.1);
    run(0.4);
    engine.pause();
    const beat = engine.getCurrentTime() * 2;
    engine.setTempo(140);
    expect(engine.getCurrentTime()).toBeCloseTo((beat * 60) / 140, 8);
    engine.play();
    expect(engine.getCurrentTime()).toBeCloseTo((beat * 60) / 140, 6);
    expect(region()[0]).toBeCloseTo(AT_140[0], 8);
    expect(region()[1]).toBeCloseTo(AT_140[1], 8);
    expectPasses(run(3), region());
    engine.dispose();
  });

  it('at rest, for the play after it', () => {
    const { engine, run, region, loopOver } = setUp();
    loopOver(2, 2.6);
    engine.setTempo(140);
    engine.play(1.8);
    expectPasses(run(3), region());
    expect(region()[0]).toBeCloseTo(AT_140[0], 8);
    engine.dispose();
  });

  it('an undo after it: a clip is where the transport plays it', () => {
    const { engine, adapter, arrangement } = setUp();
    const audioBuffer = { duration: 9, sampleRate: 48000, length: 432000, numberOfChannels: 1 };
    const times = { start: 2, duration: 1, offset: 0, sourceDuration: 9, gain: 1 };
    const clip = { id: 'c', audioBuffer: audioBuffer as unknown as AudioBuffer, ...times };
    const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
    arrangement.setTracks([
      { id: 't', kind: 'audio', timebase: 'ticks', name: 't', ...mix, clips: [clip] },
    ]);
    const drawnAndPlayed = () => {
      const { start, startTick } = engine.getState().tracks[0].clips[0];
      return [start, adapter.transport.tickToTime(startTick as Tick)];
    };
    engine.moveClip('c', 1);
    engine.setTempo(140);
    engine.undo();
    for (const time of drawnAndPlayed()) expect(time).toBeCloseTo(AT_140[0], 8);
    engine.setTempo(120);
    // A tempo at 1 s, before the clip: its second of 120 bpm takes two.
    engine.setTempo(60, 1920);
    engine.redo();
    for (const time of drawnAndPlayed()) expect(time).toBeCloseTo(5, 8);
    engine.dispose();
  });

  it('a tempo at a tick after the loop leaves it, one inside it moves its end', () => {
    const { engine, run, region, loopOver } = setUp();
    loopOver(2, 2.6);
    engine.setTempo(60, 960 * 6); // 3 s
    expect(region()).toEqual([2, 2.6]);
    engine.setTempo(60, 960 * 4.5); // 2.25 s
    expect(region()[0]).toBe(2);
    expect(region()[1]).toBeCloseTo(2.25 + 0.35 * 2, 8);
    engine.play(2.1);
    expectPasses(run(3), region());
    engine.dispose();
  });

  it('a new engine that plays while the tempo is set again: neither the loop nor the position moves', () => {
    const first = setUp();
    first.loopOver(2, 2.6);
    first.engine.setTempo(140);
    const [start, end] = first.region();
    first.engine.dispose();

    const { engine, adapter, run, region, loopOver } = setUp(first.arrangement);
    // Before the app sets a tempo: the transport plays the beats where they are drawn.
    expect(adapter.transport.tickToTime((960 * 4) as Tick)).toBeCloseTo(start, 8);
    loopOver(start, end);
    engine.play(1.8);
    run(0.25);
    const position = engine.getCurrentTime();
    engine.setTempo(140);
    expect(engine.getCurrentTime()).toBeCloseTo(position, 6);
    expect(region()).toEqual([start, end]);
    expectPasses(run(3), region());
    engine.dispose();
  });

  it.each<[string, (engine: EditorEngine) => void]>([
    [
      'while it plays',
      (engine) => expect(() => engine.setTempo(100, 0)).toThrow('Pause or stop it'),
    ],
    ['that would replace several', (engine) => engine.setTempo(100)],
  ])('a tempo %s changes nothing in the transport', (_, change) => {
    const { engine, adapter, run, loopOver } = setUp();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    loopOver(2, 2.6);
    // Two tempos: the loop, in ticks, is from 3.5 to 4.7 s now.
    engine.setTempo(60, 960);
    engine.play(3.6);
    run(0.1);
    const setLoop = vi.spyOn(adapter, 'setLoop');
    const position = engine.getCurrentTime();
    change(engine);
    expect(engine.getState().bpm).toBe(120);
    expect(setLoop).not.toHaveBeenCalled();
    expect(engine.getCurrentTime()).toBe(position);
    engine.dispose();
  });

  it.each([0, 0.03, 0.3])(
    'the playhead is where the sound is, with an output latency of %s s',
    (latency) => {
      const STEP = 0.001;
      let state = 7;
      const random = (from: number, to: number) => {
        state = (Math.imul(state, 1103515245) + 12345) >>> 0;
        return from + (state / 2 ** 32) * (to - from);
      };
      const wrong: string[] = [];
      for (let play = 0; play < 60; play++) {
        const { engine, adapter, context, loopOver } = setUp(undefined, latency);
        const start = random(0.5, 3);
        loopOver(start, start + random(0.3, 2));
        const from = random(start - 0.4, start + 0.2);
        const began = context.currentTime;
        engine.play(from);
        const was = [{ time: began, position: adapter.getCurrentTime() }];
        const record = () =>
          was.push({ time: context.currentTime, position: adapter.getCurrentTime() });
        let nextTempo = began + random(0.1, 1);
        let changes = '';
        // What was still to be heard at a pause is not heard.
        let resumed = began;
        while (context.currentTime < began + 4) {
          const frame = random(0, 1) < 0.03 ? random(0.1, 1.5) : random(0.004, 0.04);
          for (let i = 0; i < frame / STEP; i++) {
            context.currentTime += STEP;
            vi.advanceTimersByTime(1);
            record();
          }
          if (context.currentTime > nextTempo) {
            const bpm = Math.round(random(60, 240));
            engine.pause();
            engine.setTempo(bpm);
            engine.play();
            resumed = context.currentTime;
            record();
            changes += ` ${bpm} at ${(context.currentTime - began).toFixed(3)}`;
            nextTempo += random(0.05, 1);
          }
          const drawn = engine.getAudibleTime();
          const at = Math.max(resumed, context.currentTime - latency);
          const heard = was.filter(({ time }) => Math.abs(time - at) < 2.5 * STEP);
          if (!heard.some(({ position }) => Math.abs(position - drawn) < 0.005)) {
            wrong.push(
              `play ${play},${changes}: at ${(context.currentTime - began).toFixed(3)} drawn ` +
                `${drawn.toFixed(3)}, heard ${heard[0].position.toFixed(3)}`
            );
            break;
          }
        }
        engine.dispose();
      }
      expect(wrong).toEqual([]);
    }
  );
});
