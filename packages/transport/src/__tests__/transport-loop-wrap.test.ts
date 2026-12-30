import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { Transport } from '../transport';
import type { Tick, TransportOptions } from '../types';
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
        // A click is started with a time alone.
        start: (when: number, offset: number, duration = 0.04) => {
          sound.start = Math.max(when, context.currentTime);
          sound.offset = offset;
          ownEnd = sound.start + duration;
          sound.end = ownEnd;
          played.push(sound);
        },
        // As in a browser: the last stop() counts, a past time is now, and one
        // that has stopped stays stopped.
        stop: (when = 0) => {
          if (context.currentTime >= sound.end) return;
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

function setUp(clipStart: number, clipDuration = 8, options?: TransportOptions) {
  const { context, played } = mockContext();
  const transport = new Transport(context as unknown as AudioContext, options);
  transport.setTracks([trackWithClip(clipStart, clipDuration)]);
  let now = 0;
  const advanceTo = (seconds: number) => {
    while (now < seconds - 1e-9) {
      now += DEFAULT_TIMER_INTERVAL_MS / 1000;
      context.currentTime = now;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    }
  };
  /** Time passes with no timer tick, then one comes. */
  const stall = (seconds: number) => {
    now += seconds;
    context.currentTime = now;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
  };
  /** Time passes, and no timer tick has come yet. */
  const hold = (seconds: number) => {
    now += seconds;
    context.currentTime = now;
  };
  /** From now on each reading of the context's clock finds it a quantum on. */
  const creep = () => {
    let reading = context.currentTime;
    Object.defineProperty(context, 'currentTime', {
      get: () => (reading += 128 / RATE),
      set: (seconds: number) => {
        reading = seconds;
      },
    });
  };
  /** The context's clock goes back, and the ticks go on from there. */
  const rebase = (seconds: number) => {
    now -= seconds;
    context.currentTime = now;
  };
  return { transport, played, advanceTo, stall, hold, creep, rebase };
}

/** The places in the clip that sound at a context time. The clips here hold
 *  their own time (`offset` is `start`), so it is the position that is heard. */
function heardAt(played: Played[], time: number): number[] {
  return played
    .filter((sound) => sound.start <= time && time < sound.end)
    .map((sound) => Number((sound.offset + time - sound.start).toFixed(6)));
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
    advanceTo(3.4); // the wrap at 3.5 is scheduled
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
      [0, 2, 1],
      [1, 2, 2],
    ]);
    transport.stop();
  });

  it('when the loop is switched on while a clip that runs past it plays', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1.5);
    advanceTo(0.5);
    transport.setLoopSeconds(true, 2, 3);
    advanceTo(2.4);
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

  it("when the context's clock moves on during a tick", () => {
    const { transport, played, advanceTo, creep } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    creep();
    advanceTo(3.4);
    expectPasses(played, [
      [0, 1.5, 1.5],
      [1.5, 2, 2.5],
      [2.5, 2, 3.5],
    ]);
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

describe('Transport: a change while playing', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // The wrap at 3 s is heard at 1.5 and scheduled from 1.3 on.
  const WHEN = [
    ['before the wrap is scheduled', 1.1],
    ['between scheduling the wrap and hearing it', 1.4],
  ] as const;

  it.each(WHEN)('a loop switched off %s: the clip plays on past its end', (_, at) => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(at);
    transport.setLoopSeconds(false, 2, 3);
    advanceTo(3);
    for (const time of [at + 0.01, 1.49, 1.51, 2.9]) {
      expect(heardAt(played, time), 'at ' + time).toEqual([Number((1.5 + time).toFixed(6))]);
    }
    expect(transport.getCurrentTime()).toBeCloseTo(4.5, 6);
    transport.stop();
  });

  it.each(WHEN)('a loop end moved later %s: the pass goes on to the new end', (_, at) => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(at);
    transport.setLoopSeconds(true, 2, 4);
    advanceTo(3);
    expect(heardAt(played, 2.49)).toEqual([3.99]);
    expect(heardAt(played, 2.51)).toEqual([2.01]);
    transport.stop();
  });

  it('a loop end moved into what is scheduled already is kept', () => {
    const { transport, played, advanceTo } = setUp(0);
    const later = trackWithClip(2.65, 1);
    transport.setTracks([trackWithClip(0, 8), { ...later, id: 'later' }]);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(1); // at 2.5 s, scheduled to 2.7 s
    transport.setLoopSeconds(true, 2, 2.6);
    advanceTo(1.6);
    expect(heardAt(played, 1.09)).toEqual([2.59]);
    expect(heardAt(played, 1.11)).toEqual([2.01]);
    expect(heardAt(played, 1.17)).toEqual([2.07]); // the clip at 2.65 s is not heard
    transport.stop();
  });

  it.each(WHEN)('a slower tempo %s: the pass goes on to the loop end of the new tempo', (_, at) => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(at);
    transport.setTempo(100); // the loop is 2.4 to 3.6 s now
    advanceTo(2.4);
    expect(heardAt(played, 1.6)).toEqual([3.1]);
    expect(heardAt(played, 2.09)).toEqual([3.59]);
    expect(heardAt(played, 2.11)).toEqual([2.41]);
    transport.stop();
  });

  it.each(WHEN)(
    'a faster tempo %s, which puts the position past the loop: it goes on inside',
    (_, at) => {
      const { transport, played, advanceTo } = setUp(0);
      transport.setLoopSeconds(true, 2, 3);
      transport.play(1.5);
      advanceTo(at);
      transport.setTempo(240); // the loop is 1 to 1.5 s now
      const position = 1 + ((1.5 + at - 1.5) % 0.5);
      expect(transport.getCurrentTime()).toBeCloseTo(position, 6);
      expect(heardAt(played, at + 1e-7)[0]).toBeCloseTo(position, 3);
      advanceTo(2.5);
      for (let time = at + 0.03; time < 2.5; time += 0.07) {
        const heard = heardAt(played, time);
        expect(heard, 'at ' + time).toHaveLength(1);
        expect(heard[0], 'at ' + time).toBeCloseTo(1 + ((time - at + position - 1) % 0.5), 3);
      }
      transport.stop();
    }
  );

  it('a tempo that puts the loop end nearer than the next timer tick wraps on time', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 4);
    transport.play(1);
    advanceTo(0.5);
    transport.setTempo((120 * 4) / 1.51); // the loop ends at 1.51 s, 10 ms on
    advanceTo(1);
    expect(heardAt(played, 0.52)[0]).toBeCloseTo(0.765, 2);
    transport.stop();
  });

  it('a tempo that puts a position past the loop back before its end: the loop goes on', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setTempo(240);
    transport.setLoop(true, 3840 as Tick, 4032 as Tick); // 1 to 1.05 s, and 2 to 2.1 s at 120
    transport.play(1.9);
    advanceTo(0.15);
    transport.setTempo(120); // at 2.05 s, and events are generated to 2.25 s
    advanceTo(0.6);
    expect(heardAt(played, 0.19)[0]).toBeCloseTo(2.09, 3);
    expect(heardAt(played, 0.21)[0]).toBeCloseTo(2.01, 3);
    transport.stop();
  });

  it.each([0.1, 0.3, 0.7, 1.1, 2.3])(
    'at the wrap itself the position is the start, %s',
    (start) => {
      const { transport, advanceTo } = setUp(0);
      transport.setLoopSeconds(true, start, start + 0.35);
      transport.play(start);
      for (let pass = 1; pass <= 6; pass++) {
        advanceTo(pass * 0.35);
        expect(transport.getCurrentTime(), 'pass ' + pass).toBeCloseTo(start, 6);
      }
      transport.stop();
    }
  );

  it.each([0.3, 0.45, 0.6])(
    'a track edited while the timer is held up plays a clip at %s once',
    (clipStart) => {
      const { transport, played, advanceTo, stall, hold } = setUp(clipStart);
      transport.play(0);
      advanceTo(0.1);
      hold(0.5);
      transport.updateTrack('track', trackWithClip(clipStart, 8));
      stall(0.025);
      advanceTo(1.5);
      expect(heardAt(played, 1)).toHaveLength(1);
      transport.stop();
    }
  );

  it('a loop shorter than the lookahead keeps only the wraps that are not heard', () => {
    const { transport, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 1, 1.05);
    transport.play(1);
    advanceTo(5);
    const wraps = (transport as unknown as { _wraps: readonly unknown[] })._wraps;
    expect(wraps.length).toBeLessThanOrEqual(5); // 0.2 s of 0.05 s, and the one just heard
    expect(transport.getCurrentTime()).toBeGreaterThanOrEqual(1);
    expect(transport.getCurrentTime()).toBeLessThan(1.05);
    transport.stop();
  });

  it('a loop set behind the position does not move it', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(5);
    advanceTo(0.5);
    transport.setLoopSeconds(true, 2, 3);
    advanceTo(1);
    expect(heardAt(played, 0.9)).toEqual([5.9]);
    expect(transport.getCurrentTime()).toBeCloseTo(6, 6);
    transport.stop();
  });

  it('the position is what is heard, through a wrap', () => {
    for (const [start, end] of [
      [2, 3],
      [2, 2.0625],
    ]) {
      const { transport, played, advanceTo } = setUp(0);
      transport.setLoopSeconds(true, start, end);
      transport.play(1.9);
      for (let time = 0.025; time < 2.5; time += 0.025) {
        advanceTo(time);
        const heard = heardAt(played, time + 1e-7);
        expect(heard, 'at ' + time).toHaveLength(1);
        expect(transport.getCurrentTime(), 'at ' + time).toBeCloseTo(heard[0], 5);
      }
      transport.stop();
    }
  });

  it.each(WHEN)('a track updated %s goes on from the position', (_, at) => {
    const { transport, played, advanceTo } = setUp(0);
    transport.setLoopSeconds(true, 2, 3);
    transport.play(1.5);
    advanceTo(at);
    transport.updateTrack('track', trackWithClip(0, 7));
    advanceTo(1.8);
    expect(heardAt(played, at + 0.01)).toEqual([Number((1.51 + at).toFixed(6))]);
    expect(heardAt(played, 1.6)).toEqual([2.1]);
    transport.stop();
  });

  it('a track added, or all tracks set, goes on from the position, and the others play on', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1);
    advanceTo(0.5);
    transport.addTrack({ ...trackWithClip(0, 8), id: 'second' });
    expect(played).toHaveLength(2);
    expect(heardAt(played, 0.6)).toEqual([1.6, 1.6]);
    transport.removeTrack('second');
    transport.setTracks([trackWithClip(0, 8)]);
    expect(heardAt(played, 0.6)).toEqual([1.6]);
    transport.stop();
  });

  it('a clip that an update moves into the scheduled window starts on time', () => {
    const { transport, played, advanceTo } = setUp(6, 1);
    transport.play(1);
    advanceTo(0.5); // at 1.5 s, scheduled to 1.7 s
    transport.updateTrack('track', trackWithClip(1.6, 1));
    advanceTo(1);
    expect(played).toHaveLength(1);
    expect(played[0].start).toBeCloseTo(0.6, 6);
    transport.stop();
  });

  it('a track updated while stopped or paused starts nothing', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.updateTrack('track', trackWithClip(0, 7));
    transport.play(1);
    advanceTo(0.1);
    transport.pause();
    const before = played.length;
    transport.updateTrack('track', trackWithClip(0, 6));
    transport.setLoopSeconds(true, 1, 2);
    expect(played).toHaveLength(before);
  });

  it('a clip that starts at the play or seek position starts at once', () => {
    const { transport, played } = setUp(2);
    transport.play(2);
    expect(played).toHaveLength(1);
    transport.seek(1);
    transport.seek(2);
    expect(played).toHaveLength(2);
    transport.stop();
  });

  it('a play with an end stops there, not at the tick after it', () => {
    const { transport, played, advanceTo } = setUp(0);
    transport.play(1, 1.51);
    advanceTo(1);
    expect(transport.isPlaying()).toBe(false);
    expect(played[0].end).toBeCloseTo(0.51, 6);

    transport.play(1); // without an end: not cut at the last one
    advanceTo(2);
    expect(played[1].end).toBeGreaterThan(5);
    transport.stop();
  });

  it('playback begins on the bar after a count-in, and the position is held until then', () => {
    const { transport, played, advanceTo } = setUp(0);
    const click = { duration: 0.04, length: 1920, sampleRate: RATE, numberOfChannels: 1 };
    transport.setMetronomeClickSounds(click as AudioBuffer, click as AudioBuffer);
    transport.setTempo(124); // a bar of 1.935 s ends between two ticks
    const bar = 240 / 124;
    transport.setCountIn(true);
    transport.setCountInMode('always');
    transport.setLoopSeconds(true, 2, 3);
    transport.play(2.9); // the loop wraps as soon as playback is scheduled
    advanceTo(1.925);
    expect(played.some((sound) => sound.end - sound.start > 0.05)).toBe(true); // scheduled
    expect(transport.isCountingIn()).toBe(true);
    expect(transport.getCurrentTime()).toBeCloseTo(2.9, 6);
    advanceTo(3);
    expect(transport.isCountingIn()).toBe(false);
    const clips = played.filter((sound) => sound.end - sound.start > 0.05);
    // A position is rounded to a whole tick (0.5 ms), the start and the place alike.
    expect(clips[0].start).toBeCloseTo(bar, 3);
    expect(clips[0].offset).toBeCloseTo(2.9, 3);
    expect(clips[0].end).toBeCloseTo(bar + 0.1, 3);
    expect(transport.getCurrentTime()).toBeCloseTo(2 + (3 - bar - 0.1), 3);
    transport.stop();
  });

  describe('between the scheduling of playback and the bar that ends a count-in', () => {
    const BAR = 240 / 124; // ends between two timer ticks
    function awaitingBar(playFrom = 1.5, bar = BAR, clipStart = 0, options?: TransportOptions) {
      const at = setUp(clipStart, 8, options);
      const { transport } = at;
      const click = { duration: 0.04, length: 1920, sampleRate: RATE, numberOfChannels: 1 };
      transport.setMetronomeClickSounds(click as AudioBuffer, click as AudioBuffer);
      transport.setTempo(240 / bar);
      transport.setCountIn(true);
      transport.setCountInMode('always');
      const events: string[] = [];
      for (const name of ['countInEnd', 'play', 'tick', 'pause', 'stop', 'seek'] as const) {
        transport.on(name, () => events.push(name));
      }
      transport.play(playFrom);
      at.advanceTo(1.925);
      return { ...at, events };
    }
    const clipsHeard = (played: Played[]) =>
      played.filter((sound) => sound.end - sound.start > 0.05);

    it('nothing is announced before the bar', () => {
      const { transport, advanceTo, events } = awaitingBar();
      expect(events).toEqual([]);
      advanceTo(BAR + 0.025);
      expect(events.slice(0, 3)).toEqual(['countInEnd', 'play', 'tick']);
      expect(transport.getCurrentTime()).toBeGreaterThanOrEqual(1.5);
      transport.stop();
    });

    it.each([
      ['pause', 1.5],
      ['stop', 0],
    ] as const)('%s() ends the count-in, and nothing is heard', (method, position) => {
      const { transport, played, advanceTo, events } = awaitingBar();
      transport[method]();
      advanceTo(2.5);
      expect(events).toEqual([method]);
      expect(clipsHeard(played)).toEqual([]);
      expect(transport.isCountingIn()).toBe(false);
      expect(transport.isPlaying()).toBe(false);
      expect(transport.getCurrentTime()).toBeCloseTo(position, 6);
    });

    it('seek() ends the count-in and stays stopped, as in the count-in', () => {
      const { transport, played, advanceTo, events } = awaitingBar();
      transport.seek(3);
      advanceTo(2.5);
      expect(events).toEqual(['seek']);
      expect(clipsHeard(played)).toEqual([]);
      expect(transport.isPlaying()).toBe(false);
      expect(transport.getCurrentTime()).toBe(3);
    });

    it('a play listener that stops the transport leaves nothing scheduled', () => {
      const { transport, played, advanceTo } = awaitingBar();
      transport.on('play', () => transport.stop());
      advanceTo(BAR + 0.025);
      const count = played.length;
      advanceTo(3);
      expect(played).toHaveLength(count);
      expect(heardAt(played, 2.5)).toEqual([]);
      expect(transport.getCurrentTime()).toBe(0);
    });

    it('a context clock that goes back does not hold the position longer', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { transport, advanceTo, events, rebase } = awaitingBar();
      rebase(1); // the bar is at BAR - 1 on this clock
      advanceTo(BAR - 1 + 0.05);
      expect(events.slice(0, 2)).toEqual(['countInEnd', 'play']);
      advanceTo(BAR - 1 + 0.2);
      expect(transport.getCurrentTime()).toBeGreaterThan(1.6);
      transport.stop();
      warn.mockRestore();
    });

    it('with a short lookahead, a clip just after the bar is on time', () => {
      // Scheduled at 1.925 up to 1.955; the tick at 1.95 is still before the bar.
      const bar = 1.952;
      const { transport, played, advanceTo } = awaitingBar(1.5, bar, 1.51, {
        schedulerLookahead: 0.03,
      });
      advanceTo(2.2);
      expect(clipsHeard(played)[0].start).toBeCloseTo(bar + 0.01, 3);
      transport.stop();
    });

    it('a pause in a countInEnd listener keeps the place playback began at', () => {
      const { transport, advanceTo } = awaitingBar();
      transport.on('countInEnd', () => transport.pause());
      advanceTo(BAR + 0.025);
      expect(transport.isPlaying()).toBe(false);
      expect(transport.getCurrentTime()).toBeCloseTo(1.5, 6);
    });

    it.each([
      ['on time', BAR + 0.025],
      ['too late', BAR + 0.3],
    ])('a listener that moves playback, told %s, leaves each click once', (_, until) => {
      const at = setUp(0);
      const { transport, played, advanceTo, stall } = at;
      const click = { duration: 0.04, length: 1920, sampleRate: RATE, numberOfChannels: 1 };
      transport.setMetronomeClickSounds(click as AudioBuffer, click as AudioBuffer);
      transport.setMetronomeEnabled(true);
      transport.setTempo(124);
      transport.setCountIn(true);
      transport.setCountInMode('always');
      transport.on('countInEnd', () => transport.seek(4.3)); // a beat is at 4.355
      transport.play(2);
      advanceTo(1.85); // before playback is scheduled
      if (until > 2) stall(until - 1.85);
      advanceTo(3);
      const starts = played
        .filter((sound) => sound.offset === undefined && sound.end - sound.start > 0.03)
        .map((sound) => sound.start)
        .filter((start) => start > BAR);
      expect(starts.length).toBeGreaterThan(0);
      expect(new Set(starts.map((start) => start.toFixed(3))).size).toBe(starts.length);
      transport.stop();
    });

    it('every beat is counted with a lookahead shorter than two timer ticks', () => {
      const { context } = mockContext();
      const counting = new Transport(context as unknown as AudioContext, {
        schedulerLookahead: 0.25,
        timerIntervalMs: 200,
        numerator: 16,
        denominator: 16,
        tempo: 300,
      });
      counting.setCountIn(true);
      counting.setCountInMode('always');
      let beats = 0;
      counting.on('countIn', () => beats++);
      counting.play(0);
      for (let tick = 1; tick <= 25; tick++) {
        context.currentTime = tick * 0.2;
        vi.advanceTimersByTime(200);
      }
      expect(beats).toBe(16);
      counting.stop();
    });

    it('a pause in the wait for the bar is over: the next play moves at once', () => {
      const { transport, advanceTo } = awaitingBar();
      transport.pause();
      transport.setCountIn(false);
      transport.play();
      advanceTo(1.975); // still before the bar the first play waited for
      expect(transport.getCurrentTime()).toBeCloseTo(1.55, 6);
      transport.stop();
    });

    it('a restart in a countInEnd listener goes on moving', () => {
      const { transport, advanceTo } = awaitingBar();
      transport.on('countInEnd', () => {
        transport.pause();
        transport.setCountIn(false);
        transport.play();
      });
      advanceTo(2.5);
      expect(transport.getCurrentTime()).toBeGreaterThan(1.9);
      transport.stop();
    });

    it('a context clock that goes back after the bar does not bring the start back', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { transport, advanceTo, rebase } = awaitingBar();
      advanceTo(2.2);
      const before = transport.getCurrentTime();
      rebase(1);
      expect(transport.getCurrentTime()).toBeCloseTo(before, 6);
      advanceTo(1.7);
      expect(transport.getCurrentTime()).toBeCloseTo(before + 0.5, 1);
      transport.stop();
      warn.mockRestore();
    });

    it('a tick a rounding short of the bar is at the bar', () => {
      const { transport, advanceTo, events } = awaitingBar(1.5, 1.950001);
      advanceTo(1.95);
      expect(events.slice(0, 2)).toEqual(['countInEnd', 'play']);
      transport.stop();
    });

    it('a faster tempo that puts the position past the loop still begins on the bar', () => {
      const { transport, played, advanceTo } = awaitingBar(2.5);
      transport.stop();
      transport.setLoopSeconds(true, 2, 3);
      transport.play(2.5);
      const bar = 1.925 + BAR;
      advanceTo(3.85); // the last tick before the bar
      transport.setTempo(248); // the loop is 1 to 1.5 s now
      expect(transport.getCurrentTime()).toBeCloseTo(1, 3);
      advanceTo(bar + 0.2);
      const first = clipsHeard(played).find((sound) => sound.start > 1.94)!;
      expect(first.start).toBeCloseTo(bar, 2);
      expect(heardAt(played, bar + 0.1)[0]).toBeCloseTo(1.1, 2);
      transport.stop();
    });
  });

  it('after the timer was held up, a clip and a pass that are late keep their place', () => {
    const { transport, played, advanceTo, stall } = setUp(2);
    transport.setLoopSeconds(true, 2, 4);
    transport.play(1);
    advanceTo(0.5);
    stall(1); // the clip was due at 1
    advanceTo(1.75);
    expect(heardAt(played, 1.6)).toEqual([2.6]);
    advanceTo(2.5);
    stall(5.2); // three passes, less a bit: 4 passes of 2 s end at 3, 5, 7
    expect(transport.getCurrentTime()).toBeLessThan(4);
    advanceTo(8.3);
    const heard = heardAt(played, 8.2);
    expect(heard).toHaveLength(1);
    expect(heard[0]).toBeCloseTo(3.2, 1);
    transport.stop();
  });
});
