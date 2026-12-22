import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { Transport } from '../transport';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';

const RATE = 48000;

/** What one source was told: its context times, and where in the buffer it starts. */
interface Played {
  start: number;
  offset: number;
  /** When it goes quiet: its own length, or an earlier stop. */
  end: number;
}

function mockContext() {
  const played: Played[] = [];
  const param = () => ({
    value: 1,
    linearRampToValueAtTime: vi.fn(),
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  });
  const node = () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() });
  const context = {
    sampleRate: RATE,
    currentTime: 0,
    state: 'running',
    destination: node(),
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
    createBuffer: vi.fn((channels: number, length: number, rate: number) => ({
      duration: length / rate,
      length,
      sampleRate: rate,
      numberOfChannels: channels,
      getChannelData: () => new Float32Array(length),
    })),
    createBufferSource: vi.fn(() => {
      const sound: Played = { start: NaN, offset: NaN, end: NaN };
      let ownEnd = NaN;
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        start: (when: number, offset: number, duration: number) => {
          sound.start = Math.max(when, context.currentTime);
          sound.offset = offset;
          ownEnd = sound.start + duration;
          sound.end = ownEnd;
          played.push(sound);
        },
        // As in a browser: the last stop() counts, and a past time is now.
        stop: (when = 0) => {
          sound.end = Math.min(ownEnd, Math.max(when, context.currentTime));
        },
      };
    }),
  };
  return { context, played };
}

function trackWithClip(start: number, duration: number): ClipTrack {
  const clip = {
    id: 'clip',
    start,
    offset: start,
    duration,
    sourceDuration: 20,
    gain: 1,
    audioBuffer: { duration: 20, length: 20 * RATE, sampleRate: RATE, numberOfChannels: 1 },
  } as unknown as AudioClip;
  return {
    id: 'track',
    kind: 'audio',
    name: 'Track',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

function setUp(clipStart: number, clipDuration = 8) {
  const { context, played } = mockContext();
  const transport = new Transport(context as unknown as AudioContext);
  transport.setTracks([trackWithClip(clipStart, clipDuration)]);
  const advanceTo = (seconds: number) => {
    while (context.currentTime < seconds - 1e-9) {
      context.currentTime += DEFAULT_TIMER_INTERVAL_MS / 1000;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    }
  };
  return { transport, played, advanceTo };
}

/** Each source plays on from the one before it, with no gap and no overlap. */
function expectPasses(played: Played[], passes: [start: number, offset: number, end: number][]) {
  expect(played.length).toBeGreaterThanOrEqual(passes.length);
  passes.forEach(([start, offset, end], i) => {
    expect(played[i].start, 'start of pass ' + i).toBeCloseTo(start, 6);
    expect(played[i].offset, 'offset of pass ' + i).toBeCloseTo(offset, 6);
    expect(played[i].end, 'end of pass ' + i).toBeCloseTo(end, 6);
  });
}

describe('Transport: a pass of a loop is heard to its end (#1326)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('with a clip that starts before the loop', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(3.4);
    expectPasses(played, [
      [0, 1.5, 1.5],
      [1.5, 2, 2.5],
      [2.5, 2, 3.5],
    ]);
    transport.stop();
  });

  it('with a clip that starts at the start of the loop', () => {
    const { transport, played, advanceTo } = setUp(2);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(2);
    advanceTo(1.9);
    expectPasses(played, [
      [0.025, 2, 1], // made on the first timer tick
      [1, 2, 2],
    ]);
    transport.stop();
  });

  it('when the loop is switched on while a clip that runs past it plays', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1.5);
    advanceTo(0.5);
    transport.setLoopSeconds(true, 2, 3);
    advanceTo(1.9);
    expectPasses(played, [
      [0, 1.5, 1.5],
      [1.5, 2, 2.5],
    ]);
    transport.stop();
  });

  it('with a loop shorter than the lookahead, which wraps more than once in a tick', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 2.0625);
    transport.play(2);
    advanceTo(0.5);
    expectPasses(
      played,
      Array.from({ length: 8 }, (_, i): [number, number, number] => [
        i * 0.0625,
        2,
        (i + 1) * 0.0625,
      ])
    );
    transport.stop();
  });

  it('while a pause, a stop or a seek in the lookahead before the end is still at once', () => {
    for (const act of ['pause', 'stop', 'seek'] as const) {
      const { transport, played, advanceTo } = setUp(0);
      transport.setLoopSeconds(true, 2, 3);
      transport.play(1.5);
      advanceTo(1.4); // the next pass is scheduled, and not heard yet
      expect(played).toHaveLength(2);
      if (act === 'seek') transport.seek(5);
      else transport[act]();
      expect(played[0].end, act).toBeCloseTo(1.4, 6);
      expect(played[1].end, act).toBeLessThanOrEqual(played[1].start);
      transport.stop();
    }
  });
});
