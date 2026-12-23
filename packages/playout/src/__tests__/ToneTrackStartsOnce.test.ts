import { describe, it, expect, vi, beforeEach } from 'vitest';

/**
 * Every clip is started once, by its Transport event or by hand. The Transport
 * here keeps Tone's two roundings (`toneInternals.test.ts` checks them against
 * the installed build): an event is kept at the floor of its tick, a start at
 * a fraction of a tick visits the rounded tick first. Its clock moves at every
 * read, as the real one can between two lines of one task.
 */
const TICKS_PER_SECOND = 384;
const LOOKAHEAD = 0.1;

const { clock, transport, starts } = vi.hoisted(() => {
  const clock = { time: 10, step: 0 };
  const starts: { time: number; offset: number; duration: number; by: string }[] = [];
  let events: { id: number; tick: number; rest: number; callback: (time: number) => void }[] = [];
  let nextId = 0;
  const at = { time: 0, ticks: 0, next: 0 };
  const TPS = 384;
  const transport = {
    state: 'stopped',
    firing: false,
    reset: () => {
      events = [];
      transport.state = 'stopped';
    },
    toTicks: (seconds: number) => seconds * TPS,
    schedule: (callback: (time: number) => void, seconds: number) => {
      const tick = Math.floor(seconds * TPS);
      events.push({ id: nextId, tick, rest: seconds * TPS - tick, callback });
      return nextId++;
    },
    clear: (id: number) => {
      events = events.filter((event) => event.id !== id);
    },
    getSecondsAtTime: (time: number) => at.ticks / TPS + (time - at.time),
    get seconds() {
      clock.time += clock.step;
      return transport.getSecondsAtTime(clock.time + 0.1);
    },
    /** Starts at `offset` seconds, at the context time `time`. */
    start: (time: number, offset: number) => {
      Object.assign(at, { time, ticks: offset * TPS, next: 0 });
      transport.state = 'started';
    },
    /** What Tone's clock does now and then: every tick up to now + lookahead. */
    loop: () => {
      transport.firing = true;
      while (at.time + at.next / TPS < clock.time + 0.1) {
        const tick = Math.round(at.ticks + at.next);
        const time = at.time + at.next / TPS;
        [...events]
          .filter((event) => event.tick === tick)
          .forEach((event) => event.callback(time + event.rest / TPS));
        at.next++;
      }
      transport.firing = false;
    },
  };
  return { clock, transport, starts };
});

vi.mock('tone', () => {
  const param = () => ({
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setValueCurveAtTime: vi.fn(),
  });
  const context = {
    rawContext: {
      createGain: () => ({ gain: param(), connect: vi.fn(), disconnect: vi.fn() }),
      createBufferSource: () => ({
        connect: vi.fn(),
        disconnect: vi.fn(),
        stop: vi.fn(),
        start: (time: number, offset: number, duration: number) =>
          starts.push({ time, offset, duration, by: transport.firing ? 'event' : 'hand' }),
      }),
    },
    sampleRate: 48000,
    lookAhead: 0.1,
    get currentTime() {
      clock.time += clock.step;
      return clock.time;
    },
    now: () => (clock.time += clock.step) + 0.1,
  };
  const node = () => ({ connect: vi.fn(), disconnect: vi.fn(), dispose: vi.fn(), input: {} });
  return {
    connect: vi.fn(),
    Volume: vi.fn(function () {
      return { ...node(), volume: { value: 0 } };
    }),
    Gain: vi.fn(function () {
      return { ...node(), gain: { value: 1 } };
    }),
    getTransport: () => transport,
    getContext: () => context,
    getDestination: vi.fn(),
  };
});
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  createPanStage: vi.fn(() => ({ input: {}, output: { connect: vi.fn() } })),
}));

import { ToneTrack, type ClipInfo } from '../ToneTrack';

const buffer = { duration: 60 } as AudioBuffer;
const clip = (startTime: number, duration: number, offset = 0): ClipInfo => ({
  buffer,
  startTime,
  duration,
  offset,
  gain: 1,
});

function trackOf(...clips: ClipInfo[]): ToneTrack {
  return new ToneTrack({
    clips,
    track: {
      id: 't',
      name: 't',
      gain: 1,
      muted: false,
      soloed: false,
      stereoPan: 0,
      startTime: 0,
      endTime: 60,
    },
  });
}

/** What `TonePlayout.play(clock.time, offset)` does with one track. */
function play(track: ToneTrack, offset: number): void {
  track.setScheduleGuardOffset(offset);
  transport.start(clock.time, offset);
  track.startMidClipSources(offset, clock.time);
}

function run(seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) {
    clock.time += 0.05;
    transport.loop();
  }
}

const seconds = (tick: number) => tick / TICKS_PER_SECOND;
/** Where in the audio `start` is heard to begin, moved back to `time`. */
const audioAt = (start: { time: number; offset: number }, time: number) =>
  start.offset - (start.time - time);

describe('each clip is started once', () => {
  beforeEach(() => {
    transport.reset();
    clock.time = 10;
    clock.step = 0;
    starts.length = 0;
  });

  it.each([1000, 1000.25, 1000.49, 1000.5, 1000.51, 1000.75, 1000.99])(
    'a play at its start, tick %s',
    (tick) => {
      const at = seconds(tick);
      play(trackOf(clip(at, 5)), at);
      run(1);
      expect(starts).toEqual([{ time: 10, offset: 0, duration: 5, by: 'hand' }]);
    }
  );

  it.each([-1.6, -0.6, -0.01, 0.01, 0.4, 0.6, 1, 1.4, 1.6, 2.2, 5])(
    'a play %s ticks before its start, from any fraction of a tick',
    (ticks) => {
      for (const from of [1000, 1000.3, 1000.5, 1000.7]) {
        starts.length = 0;
        transport.reset();
        clock.time = 10;
        play(trackOf(clip(seconds(from + ticks), 5)), seconds(from));
        run(1);
        expect(starts).toHaveLength(1);
        // Tone places an event within half a tick, 1.3 ms here.
        expect(audioAt(starts[0], 10)).toBeCloseTo(-seconds(ticks), 2);
      }
    }
  );

  // Ticks between the clock's last pass and now are still to be visited.
  it.each([0, 0.0001, 0.004])(
    'both halves of a split at the position, the clock moving %s s between reads',
    (step) => {
      for (const behind of [0, 0.001, 0.02, 0.05, LOOKAHEAD, 0.12]) {
        starts.length = 0;
        transport.reset();
        clock.time = 10;
        clock.step = 0;
        const track = trackOf(clip(0, 30));
        play(track, seconds(1000.3));
        run(0.3);
        clock.time += 0.03; // the clock's next pass is still to come
        const at = transport.seconds - behind;
        starts.length = 0;
        clock.step = step;
        track.replaceClips([clip(0, at), clip(at, 30 - at, at)]);
        clock.step = 0;
        const now = clock.time;
        run(1);
        const heard = seconds(1000.3) + (now - 10);
        const right = starts.filter(({ offset }) => offset >= at - 1e-9);
        const left = starts.filter(({ offset }) => offset < at - 1e-9);
        expect(right).toHaveLength(1);
        // Nothing is left of the first half once its end has been heard.
        expect(left).toHaveLength(at > heard + 1e-9 ? 1 : 0);
        // Each plays the audio of the place it is heard at.
        starts.forEach((start) => expect(audioAt(start, now)).toBeCloseTo(heard, 2));
      }
    }
  );

  it('a clip put on a tick the clock has just been through', () => {
    const track = trackOf(clip(0, 1));
    play(track, seconds(1000.3));
    run(0.5);
    // A hair after the clock visited tick `visited`, which the clip's event is on.
    const visited = Math.ceil(transport.toTicks(transport.getSecondsAtTime(clock.time + 0.1)));
    clock.time += seconds(visited + 0.35 - transport.toTicks(transport.seconds));
    transport.loop();
    const now = clock.time;
    const heard = transport.seconds - LOOKAHEAD;
    starts.length = 0;
    track.replaceClips([clip(seconds(visited + 0.6), 5)]);
    run(1);
    expect(starts).toHaveLength(1);
    expect(audioAt(starts[0], now)).toBeCloseTo(heard - seconds(visited + 0.6), 2);
  });

  it('a clip the edit leaves alone keeps an event that is still to come', () => {
    const track = trackOf(clip(0, 1), clip(3, 5));
    play(track, 2.6);
    run(0.25);
    clock.time += 0.06;
    track.replaceClips([clip(3, 5), clip(20, 1)]);
    run(1);
    expect(starts).toHaveLength(1);
    expect(starts[0]).toMatchObject({ offset: 0, by: 'event' });
  });

  it('a loop back to its start, and one it is inside of', () => {
    for (const from of [1000, 1000.6]) {
      starts.length = 0;
      transport.reset();
      const track = trackOf(clip(seconds(from), 5), clip(0, 20));
      play(track, 1);
      starts.length = 0;
      clock.time = 40;
      track.setScheduleGuardOffset(seconds(from));
      transport.start(40, seconds(from));
      track.startMidClipSources(seconds(from), 40);
      run(0.5);
      expect(starts.map(({ offset }) => offset)).toEqual([0, seconds(from)]);
    }
  });
});
