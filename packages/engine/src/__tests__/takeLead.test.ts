/**
 * What a take has captured before its playback begins, a count-in included, is
 * skipped too, so that the clip lands where it was heard, in both editors.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement, takePosition, takeSkip } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { fakeTake } from './helpers/fakeTake';
import { recordingAdapter } from './helpers/recordingAdapter';

const LATE = 0.12; // the look-ahead and the output latency

/**
 * An adapter on a clock of its own whose position rests for `rest` seconds
 * after each play (a count-in), and a take captured on `capture`.
 */
async function overdub({ rest = 0, hasPlayEnd = true, lookAhead = 0.1 } = {}) {
  const arrangement = createArrangement({
    tracks: [{ ...createTrack({ name: 'A', clips: [] }), id: 'A' }],
  });
  const context = { currentTime: 50, outputLatency: 0.02 };
  const capture = { currentTime: 7 };
  let playing: { from: number; at: number } | null = null;
  const position = () =>
    playing ? playing.from + Math.max(0, context.currentTime - playing.at) : 0;
  const adapter = {
    ...recordingAdapter(),
    audioContext: context as unknown as AudioContext,
    lookAhead,
    play: (from: number) => void (playing = { from, at: context.currentTime + rest }),
    stop: () => void (playing = null),
    pause: () => void (playing = null),
    // As the native transport: moved during a count-in it stops.
    seek: (to: number) => {
      if (!playing) return;
      playing = context.currentTime < playing.at ? null : { from: to, at: context.currentTime };
    },
    getCurrentTime: position,
    isPlaying: () => playing !== null,
    ...(hasPlayEnd && { setPlayEnd: () => {} }),
  };
  const engine = new EditorEngine({ arrangement, adapter });
  await engine.init();
  const start = capture.currentTime;
  const take = fakeTake('A', 'recording', () => ({ context: capture, time: start }));
  const remove = arrangement.addTake(take.take);
  /** Both clocks run. */
  const pass = (seconds: number) => {
    context.currentTime += seconds;
    capture.currentTime += seconds;
  };
  const skipped = () => takeSkip(arrangement, take.take);
  return { arrangement, engine, take, remove, pass, skipped, context, capture };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('takeSkip: what was captured before the playback began', () => {
  it('is added to the latency, on two audio contexts with clocks of their own', async () => {
    const { engine, pass, skipped } = await overdub();
    pass(0.016);
    engine.play(5);
    pass(0.02);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
    pass(3);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('is known from the first reading: a seek and a loop later change nothing', async () => {
    const { engine, pass, skipped } = await overdub();
    pass(0.016);
    engine.play(5);
    pass(0.5);
    // Nothing asked before the seek.
    engine.seek(1);
    pass(0.5);
    engine.setLoopRegion(1, 2);
    engine.setLoopEnabled(true);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('stays while the browser does not say its latency yet', async () => {
    const { engine, pass, skipped, context } = await overdub();
    context.outputLatency = 0;
    pass(0.016);
    engine.play(5);
    pass(0.5);
    engine.seek(1);
    pass(0.5);
    expect(skipped()).toBeCloseTo(0.016 + 0.1, 9);
    context.outputLatency = 0.02;
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('is known when the first reading is the stop', async () => {
    const { engine, take, pass, skipped } = await overdub();
    pass(0.016);
    engine.play();
    pass(1);
    engine.stop();
    take.publish('stopping');
    pass(1);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('a count-in: more than was captured until the bar, then all of the count-in', async () => {
    const { engine, pass, skipped } = await overdub({ rest: 2 });
    pass(0.01);
    engine.play(5);
    for (const _ of [0, 1, 2, 3]) {
      expect(skipped()).toBeGreaterThan(2.01);
      pass(0.5);
    }
    pass(0.1);
    expect(skipped()).toBeCloseTo(2.01 + LATE, 9);
  });

  it('a stop before the bar: more than was captured, what arrives after the stop too', async () => {
    const { engine, take, pass, skipped } = await overdub({ rest: 2 });
    engine.play();
    pass(1);
    engine.stop();
    take.publish('stopping');
    pass(1.2);
    expect(skipped()).toBeGreaterThan(2.2);
  });

  it('a seek during the count-in counts in again: up to the new bar', async () => {
    const { engine, pass, skipped } = await overdub({ rest: 2 });
    engine.play(5);
    pass(1);
    expect(skipped()).toBeGreaterThan(1);
    engine.seek(9);
    pass(1.5);
    expect(skipped()).toBeGreaterThan(2.5);
    pass(1);
    expect(skipped()).toBeCloseTo(3 + LATE, 9);
  });

  it('an end moved on an adapter that has to play again leaves it as it was', async () => {
    const { engine, pass, skipped } = await overdub({ hasPlayEnd: false });
    pass(0.016);
    engine.play(5, 20);
    pass(0.5);
    engine.setPlayEnd(10);
    pass(0.5);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('a play that starts again while it plays leaves it as it was', async () => {
    const { engine, pass, skipped } = await overdub();
    pass(0.016);
    engine.play(5);
    pass(0.5);
    engine.play(8);
    pass(0.5);
    expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
  });

  it('a capture that began after the playback skips the latency alone', async () => {
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    engine.play();
    pass(0.4);
    begin();
    capture.currentTime += 0.1;
    pass(0.1);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9);
  });

  /** A take that is asked for, and begins to capture when `begin` is called. */
  function startingTake() {
    const capture = { currentTime: 3 };
    let start: number | null = null;
    const held = fakeTake('A', 'starting', () =>
      start === null ? null : { context: capture, time: start }
    );
    const begin = () => {
      start = capture.currentTime;
      held.publish('recording');
    };
    return { ...held, capture, begin };
  }

  it('a capture that begins during the count-in skips the rest of it', async () => {
    const { arrangement, engine, remove, pass } = await overdub({ rest: 2 });
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    engine.play();
    pass(1.5);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9); // nothing captured
    begin();
    capture.currentTime += 0.6;
    pass(0.6);
    expect(takeSkip(arrangement, take)).toBeCloseTo(0.5 + LATE, 9);
  });

  it('a capture that begins after the playback was moved back skips the latency alone', async () => {
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    engine.play(5);
    pass(0.5);
    engine.seek(1);
    pass(0.5);
    begin();
    capture.currentTime += 0.1;
    pass(0.1);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9);
  });

  it('a capture that begins a little after the playback is late in the audio: less is skipped', async () => {
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    // Placed at rest: the clip starts where the playback does.
    expect(takePosition(arrangement)).toBe(0);
    engine.play();
    pass(0.016);
    capture.currentTime += 0.016;
    begin();
    pass(0.2);
    capture.currentTime += 0.2;
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE - 0.016, 9);
  });

  it('placed in the middle of a play: only what passed since that position counts', async () => {
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    engine.play(5);
    pass(0.4);
    capture.currentTime += 0.4;
    expect(takePosition(arrangement)).toBeCloseTo(5.4, 9);
    pass(0.01);
    capture.currentTime += 0.01;
    begin();
    pass(0.2);
    capture.currentTime += 0.2;
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE - 0.01, 9);
  });

  it('a position asked for while the take records does not place it again', async () => {
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    takePosition(arrangement);
    begin();
    engine.play();
    pass(0.3);
    capture.currentTime += 0.3;
    takePosition(arrangement);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9);
  });

  // Without a look-ahead a position ahead of the capture can mean a late sound
  // (Firefox) or a late capture (WebKit), and the clocks do not say which.
  it.each([
    [0.1, 0.02],
    [0, 0.02],
  ])('a late capture takes the look-ahead away at most: of %s s', async (lookAhead, left) => {
    const { arrangement, engine, remove, pass } = await overdub({ lookAhead });
    remove();
    const { take, capture, begin } = startingTake();
    arrangement.addTake(take);
    takePosition(arrangement);
    engine.play();
    pass(LATE + 0.05);
    capture.currentTime += LATE + 0.05;
    begin();
    pass(0.2);
    capture.currentTime += 0.2;
    expect(takeSkip(arrangement, take)).toBeCloseTo(left, 9);
  });

  describe('a clock that moves between two readings', () => {
    /** Both clocks move by `step` at the reads of the capture's clock `moves` says. */
    async function jumping(step: number, moves: (read: number) => boolean) {
      const all = await overdub();
      const { capture, context, engine, pass } = all;
      pass(0.016);
      engine.play(5);
      pass(0.5);
      let now = capture.currentTime;
      let reads = 0;
      Object.defineProperty(capture, 'currentTime', {
        get: () => {
          // It has moved since the position was read.
          if (moves(++reads)) {
            now += step;
            context.currentTime += step;
          }
          return now;
        },
      });
      return { ...all, reads: () => reads };
    }

    it('is read again until it stood still', async () => {
      const { skipped, reads } = await jumping(0.0087, (read) => read <= 3);
      expect(skipped()).toBeCloseTo(0.016 + LATE, 9);
      expect(reads()).toBe(4);
    });

    it('that never stands still: a bounded number of times, off by one step at most', async () => {
      const step = 0.0001;
      const { skipped, reads } = await jumping(step, () => true);
      expect(Math.abs(skipped() - (0.016 + LATE))).toBeLessThan(step * 1.01);
      expect(reads()).toBeLessThan(50);
      const first = skipped();
      expect(skipped()).toBe(first);
    });

    it('that never stands still: the reading with the smallest step counts', async () => {
      const { capture, context, skipped } = await jumping(0, () => false);
      let now = capture.currentTime;
      const { currentTime } = context;
      const from = now;
      let reads = 0;
      Object.defineProperty(capture, 'currentTime', {
        get: () => {
          now += ++reads === 5 ? 0.0001 : 0.01;
          context.currentTime = currentTime + now - from;
          return now;
        },
      });
      expect(Math.abs(skipped() - (0.016 + LATE))).toBeLessThan(0.00011);
    });
  });

  it('a take without playback skips nothing, however long it runs', async () => {
    const { pass, skipped } = await overdub();
    pass(10);
    expect(skipped()).toBe(0);
  });

  it('a capture that cannot say when it began: the latency alone, warned once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { arrangement, engine, remove, pass } = await overdub();
    remove();
    const { take } = fakeTake('A', 'recording', () => {
      throw new Error('no clock');
    });
    arrangement.addTake(take);
    engine.play();
    pass(0.5);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9);
    expect(takeSkip(arrangement, take)).toBeCloseTo(LATE, 9);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});
