// The playhead after tempo changes in a loop, over many random plays. The
// adapter here is one on Tone.js: it keeps the loop in seconds, makes its wraps
// on a timer (dated back to when they were due) and, when it gets a loop whose
// end is behind it, goes back once, from where it is. What is drawn is compared
// with where the adapter was `delay` seconds before.
import { describe, it, expect } from 'vitest';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';

/** The same numbers in every run. */
function seeded(seed: number) {
  let state = seed;
  return (from: number, to: number) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return from + (state / 2 ** 32) * (to - from);
  };
}

const STEP = 0.001;

/** What the context says, or the adapter for it (Tone.js), or the app. */
interface Latencies {
  context?: number;
  contextOutputLatency?: number;
  outputLatency?: number;
  roundTripLatency?: number;
}

function toneLike({ context: reported, ...latencies }: Latencies) {
  const context = { sampleRate: 48000, currentTime: 100, outputLatency: reported };
  let loop = { enabled: false, start: 0, end: 0 };
  let playing = false;
  // The position is `from` at the time `since`, and runs on from there.
  let line = { from: 0, since: 100 };
  let handled = 100; // the timer has made the wraps up to here
  let nextTimer = 100;
  let lines = [line];
  const setLine = (from: number, since: number) => {
    line = { from, since };
    lines.push(line);
  };
  const adapter = {
    audioContext: context as unknown as AudioContext,
    ppqn: 960,
    lookAhead: 0.1,
    ...latencies,
    init: () => Promise.resolve(),
    setTracks: () => undefined,
    play: (from: number) => {
      playing = true;
      lines = [];
      setLine(from, context.currentTime);
      handled = context.currentTime;
    },
    pause: () => (playing = false),
    stop: () => (playing = false),
    seek: (to: number) => setLine(to, context.currentTime),
    getCurrentTime: () => line.from + context.currentTime - line.since,
    isPlaying: () => playing,
    setMasterVolume: () => undefined,
    setTrackVolume: () => undefined,
    setTrackMute: () => undefined,
    setTrackSolo: () => undefined,
    setTrackPan: () => undefined,
    setTempo: () => undefined,
    setLoop: (enabled: boolean, start: number, end: number) => (loop = { enabled, start, end }),
    dispose: () => undefined,
  };
  const step = () => {
    context.currentTime += STEP;
    if (context.currentTime < nextTimer) return;
    nextTimer = context.currentTime + 0.05;
    for (;;) {
      if (!playing || !loop.enabled) break;
      const at = Math.max(handled, line.since + loop.end - line.from);
      if (at > context.currentTime) break;
      setLine(loop.start, at);
      handled = at;
    }
    handled = context.currentTime;
  };
  /** Where the adapter was at `time`, on both sides of a wrap close to it. */
  const positionsAt = (time: number) =>
    [time - 2 * STEP, time, time + 2 * STEP].map((at) => {
      const { from, since } = lines.filter((l) => l.since <= at).pop() ?? lines[0];
      return from + Math.max(0, at - since);
    });
  return { adapter: adapter as unknown as PlayoutAdapter & Latencies, context, step, positionsAt };
}

/** Plays loops with random tempo changes, and says where the playhead was wrong. */
function wrongPlays(plays: number, given: Latencies, latencies: readonly number[]): string[] {
  const random = seeded(7);
  const wrong: string[] = [];
  for (let play = 0; play < plays; play++) {
    const { adapter, context, step, positionsAt } = toneLike(given);
    const engine = new EditorEngine({ adapter });
    const start = random(0.5, 3);
    engine.setLoopRegion(start, start + random(0.3, 2));
    engine.setLoopEnabled(true);
    engine.play(random(start - 0.4, start + 0.2));
    const [first, ...changed] = latencies;
    let latency = first;
    // A latency that rises holds the playhead until the sound is there again.
    let settled = 0;
    let nextTempo = context.currentTime + random(0.1, 1.5);
    let nextLatency = changed.length > 0 ? context.currentTime + random(0.4, 1.2) : Infinity;
    const until = context.currentTime + 5;
    let changes = '';
    while (context.currentTime < until) {
      const frame = random(0, 1) < 0.03 ? random(0.1, 1.5) : random(0.004, 0.04);
      for (let i = 0; i < frame / STEP; i++) step();
      const at = (context.currentTime - 100).toFixed(3);
      if (context.currentTime > nextTempo) {
        const bpm = Math.round(random(60, 240));
        engine.setTempo(bpm);
        changes += ` ${bpm} at ${at}`;
        nextTempo += random(0.05, 1.5);
      }
      if (context.currentTime > nextLatency) {
        const next = changed[Math.floor(random(0, changed.length))];
        if (next > latency) settled = context.currentTime + 0.1 + next;
        latency = next;
        adapter.outputLatency = next;
        changes += ` latency ${next} at ${at}`;
        nextLatency += random(0.4, 1.2);
      }
      const drawn = engine.getAudibleTime();
      if (context.currentTime < settled) continue;
      const heard = positionsAt(context.currentTime - 0.1 - latency);
      if (!heard.some((position) => Math.abs(position - drawn) < 0.005)) {
        wrong.push(
          `play ${play},${changes}: at ${at} drawn ${drawn.toFixed(3)}, heard ${heard[1].toFixed(3)}`
        );
        break;
      }
    }
    engine.dispose();
  }
  return wrong;
}

describe('getAudibleTime() after tempo changes in a loop', () => {
  it.each<[string, Latencies, number]>([
    ['none', { context: 0 }, 0],
    ['0.03 s from the context', { context: 0.03 }, 0.03],
    ['0.3 s from the context', { context: 0.3 }, 0.3],
    ['0.024 s the adapter reads for its context', { contextOutputLatency: 0.024 }, 0.024],
    ['0.3 s from the app', { outputLatency: 0.3, contextOutputLatency: 0.024 }, 0.3],
    ['a round trip, which is for takes', { context: 0.03, roundTripLatency: 0.3 }, 0.03],
  ])('is where the sound is, with an output latency of %s', (_name, given, latency) => {
    expect(wrongPlays(700, given, [latency])).toEqual([]);
  });

  it('is there again after the app gives another latency in the middle of it', () => {
    expect(wrongPlays(700, { contextOutputLatency: 0.024 }, [0.024, 0, 0.1, 0.3])).toEqual([]);
  });
});
