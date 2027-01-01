import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { Transport } from '../transport';
import { NativePlayoutAdapter } from '../adapter';
import type { Tick } from '../types';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';

// How far ahead a play starts is the subject of start-lead.test.ts: here it starts now.
vi.mock('../core/start-lead', () => ({ startLead: () => 0 }));

const RATE = 48000;
const CLICK_SECONDS = 0.04;

/** What one source was told. A click is a source started with a time alone. */
interface Played {
  start: number;
  offset: number | undefined;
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
      const sound: Played = { start: NaN, offset: undefined, end: NaN };
      let ownEnd = NaN;
      return {
        buffer: null,
        connect: vi.fn(),
        disconnect: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        start: (when: number, offset?: number, duration = CLICK_SECONDS) => {
          sound.start = Math.max(when, context.currentTime);
          sound.offset = offset;
          ownEnd = sound.start + duration;
          sound.end = ownEnd;
          played.push(sound);
        },
        // As in a browser: the last stop() counts, a past time is now, and a
        // source that has stopped stays stopped.
        stop: (when = 0) => {
          if (context.currentTime >= sound.end) return;
          sound.end = Math.min(ownEnd, Math.max(when, context.currentTime));
        },
      };
    }),
  };
  return { context, played };
}

/** Clips [start, duration] that hold their own time: `offset` is `start`. */
function trackWith(...clips: [start: number, duration: number][]): ClipTrack {
  return {
    id: 'track',
    kind: 'audio',
    name: 'Track',
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    clips: clips.map(
      ([start, duration], index) =>
        ({
          id: 'clip-' + index,
          start,
          offset: start,
          duration,
          sourceDuration: 60,
          gain: 1,
          audioBuffer: { duration: 60, length: 60 * RATE, sampleRate: RATE, numberOfChannels: 1 },
        }) as unknown as AudioClip
    ),
  };
}

function setUp(...clips: [start: number, duration: number][]) {
  const { context, played } = mockContext();
  const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
  const transport: Transport = adapter.transport;
  transport.setTracks([trackWith(...clips)]);
  const events: string[] = [];
  for (const name of ['play', 'stop', 'ended', 'seek', 'countInEnd'] as const) {
    transport.on(name, () => events.push(name));
  }
  let now = 0;
  const advanceTo = (seconds: number) => {
    while (now < seconds - 1e-9) {
      now += DEFAULT_TIMER_INTERVAL_MS / 1000;
      context.currentTime = now;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    }
  };
  const audio = () => played.filter((sound) => sound.offset !== undefined);
  const clicks = () => played.filter((sound) => sound.offset === undefined);
  /** The clip times that sound at a context time. */
  const heardAt = (time: number) =>
    audio()
      .filter((sound) => sound.start <= time && time < sound.end)
      .map((sound) => Number((sound.offset! + time - sound.start).toFixed(6)));
  return { context, adapter, transport, events, advanceTo, audio, clicks, heardAt };
}

/** One source, from the start of the play: nothing was started again. */
function expectOneSource(audio: Played[], end: number) {
  expect(audio).toHaveLength(1);
  expect(audio[0].start).toBe(0);
  expect(audio[0].end).toBeCloseTo(end);
}

describe('Transport.setPlayEnd', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('an end moved in cuts what plays there, and ends the play once', () => {
    const { transport, events, advanceTo, audio } = setUp([0, 20]);
    transport.play(0, 8);
    advanceTo(1);
    transport.setPlayEnd(3);
    advanceTo(9);
    expectOneSource(audio(), 3);
    expect(events).toEqual(['play', 'stop', 'ended']);
    expect(transport.isPlaying()).toBe(false);
  });

  it('an end moved out lets the source that plays go on: nothing is started again', () => {
    const { transport, events, advanceTo, audio } = setUp([0, 20]);
    transport.play(0, 3);
    advanceTo(1);
    transport.setPlayEnd(8);
    advanceTo(5);
    expectOneSource(audio(), 8);
    advanceTo(9);
    expect(events).toEqual(['play', 'stop', 'ended']);
  });

  it('no end plays on to the end of the clip and past it', () => {
    const { transport, events, advanceTo, audio } = setUp([0, 6]);
    transport.play(0, 3);
    advanceTo(1);
    transport.setPlayEnd();
    advanceTo(9);
    expectOneSource(audio(), 6);
    expect(events).toEqual(['play']);
    transport.stop();
  });

  it('gives an unbounded play an end', () => {
    const { transport, events, advanceTo, audio } = setUp([0, 20]);
    transport.play(0);
    advanceTo(1);
    transport.setPlayEnd(2);
    advanceTo(4);
    expectOneSource(audio(), 2);
    expect(events).toEqual(['play', 'stop', 'ended']);
  });

  it('a clip scheduled past the new end does not sound, and does when the end moves out again', () => {
    // The clip at 1.1 is scheduled ahead of its time by 1.0.
    const { transport, advanceTo, heardAt, audio } = setUp([0, 1], [1.1, 5]);
    transport.play(0);
    advanceTo(1);
    expect(audio()).toHaveLength(2);
    transport.setPlayEnd(1.05);
    expect(heardAt(1.2)).toEqual([]);
    transport.setPlayEnd(4);
    expect(heardAt(1.2)).toEqual([1.2]);
    advanceTo(5);
    expect(heardAt(3.9)).toEqual([3.9]);
    expect(heardAt(4)).toEqual([]);
  });

  it('a clip the old end left out is played once the end is past it', () => {
    const { transport, advanceTo, heardAt } = setUp([0, 2], [2, 5]);
    transport.play(0, 2);
    advanceTo(1.95);
    transport.setPlayEnd(4);
    // At once, not at the next timer tick.
    expect(heardAt(2)).toEqual([2]);
    advanceTo(5);
    expect(heardAt(3.9)).toEqual([3.9]);
    expect(heardAt(4)).toEqual([]);
  });

  it('metronome clicks scheduled past the new end do not sound, and come back once', () => {
    const { transport, advanceTo, clicks } = setUp([0, 20]);
    transport.setMetronomeEnabled(true); // 120 BPM: a click each half second
    transport.play(0);
    advanceTo(0.9); // the click at 1.0 is scheduled
    transport.setPlayEnd(0.95);
    expect(clicks().filter((c) => c.start >= 0.95 && c.end > c.start)).toEqual([]);
    transport.setPlayEnd(3);
    advanceTo(1.2);
    const atOne = clicks().filter((c) => c.start === 1 && c.end > c.start);
    expect(atOne).toHaveLength(1);
    transport.stop();
  });

  it.each([1, 0.5])('an end at or before the position (%s) ends the play at once', (end) => {
    const { transport, events, advanceTo, heardAt } = setUp([0, 20]);
    transport.play(0, 8);
    advanceTo(1);
    transport.setPlayEnd(end);
    expect(transport.isPlaying()).toBe(false);
    expect(events).toEqual(['play', 'stop', 'ended']);
    expect(heardAt(1.01)).toEqual([]);
    transport.setPlayEnd(5);
    expect(transport.isPlaying()).toBe(false);
  });

  // The sources have stopped at the old end; the timer finds it a little later.
  it.each([8, undefined])(
    'an old end already passed ends the play, whatever the new one (%s)',
    (end) => {
      const { transport, events, advanceTo, context } = setUp([0, 20]);
      transport.play(0, 2);
      advanceTo(1.9);
      context.currentTime = 2.01;
      transport.setPlayEnd(end);
      expect(transport.isPlaying()).toBe(false);
      expect(events).toEqual(['play', 'stop', 'ended']);
    }
  );

  // The clip has no `startBeat`: its tick is the one its seconds have now.
  it.each([75, 200])('after a tempo change to %s, what sounds goes on to the new end', (bpm) => {
    const { transport, advanceTo, heardAt } = setUp([4, 10]);
    transport.play(0);
    advanceTo(4.9);
    transport.setTempo(bpm);
    transport.setPlayEnd(6);
    expect(heardAt(5.9)).toEqual([5.9]);
    expect(heardAt(6)).toEqual([]);
    transport.stop();
  });

  it('after a slower tempo, a clip placed by its beat is past the end, and stops', () => {
    const { transport, advanceTo, heardAt } = setUp();
    const track = trackWith([4, 10]);
    const [clip] = track.clips;
    transport.setTracks([
      {
        ...track,
        clips: [{ ...clip, startBeat: transport.timeToTick(4) / transport.ppqn } as AudioClip],
      },
    ]);
    transport.play(0);
    advanceTo(4.9);
    transport.setTempo(75); // the clip is at 6.4 s now
    transport.setPlayEnd(6);
    expect(heardAt(5.9)).toEqual([]);
    transport.stop();
  });

  it('after a tempo change, a clip scheduled past the new end does not sound', () => {
    const { transport, advanceTo, heardAt } = setUp([0, 1], [1.1, 5]);
    transport.play(0);
    advanceTo(1);
    transport.setTempo(200);
    transport.setPlayEnd(1.05);
    transport.setPlayEnd(4);
    expect(heardAt(1.2)).toEqual([1.2]);
    transport.stop();
  });

  it('does nothing while nothing plays, and leaves no end behind', () => {
    const { transport, events, advanceTo, audio } = setUp([0, 20]);
    transport.setPlayEnd(1);
    transport.play(0);
    advanceTo(2);
    transport.pause();
    transport.setPlayEnd(2.5);
    transport.play();
    advanceTo(4);
    expect(transport.isPlaying()).toBe(true);
    expect(events).not.toContain('ended');
    expect(audio().slice(-1)[0].end).toBeCloseTo(20);
    transport.stop();
  });

  it('refuses an end that is not a finite time, and the old end stays', () => {
    const { transport, advanceTo } = setUp([0, 20]);
    transport.play(0, 2);
    expect(() => transport.setPlayEnd(NaN)).toThrow(/setPlayEnd/);
    expect(() => transport.setPlayEnd(Infinity)).toThrow(/setPlayEnd/);
    advanceTo(3);
    expect(transport.isPlaying()).toBe(false);
  });

  it('during a count-in the count goes on, and playback ends at the new end', () => {
    const { transport, events, advanceTo, audio, clicks, heardAt } = setUp([0, 4.05], [4.05, 15]);
    transport.setCountIn(true);
    transport.setCountInMode('always');
    transport.play(4, 8);
    advanceTo(1);
    transport.setPlayEnd(6);
    expect(transport.isCountingIn()).toBe(true);
    expect(audio()).toEqual([]);
    advanceTo(3); // a bar of 2 s, then 1 s of playback
    expect(clicks()).toHaveLength(4);
    expect(transport.getCurrentTime()).toBeCloseTo(5);
    advanceTo(5);
    expect(heardAt(3.99)).toEqual([5.99]);
    expect(heardAt(4)).toEqual([]);
    expect(events).toEqual(['countInEnd', 'play', 'stop', 'ended']);
  });

  it('during a count-in, an end at or before the start ends the play', () => {
    const { transport, events, advanceTo } = setUp([0, 20]);
    transport.setCountIn(true);
    transport.setCountInMode('always');
    transport.play(4, 8);
    advanceTo(1);
    transport.setPlayEnd(4);
    expect(transport.isPlaying()).toBe(false);
    expect(transport.isCountingIn()).toBe(false);
    expect(events).toEqual(['stop', 'ended']);
  });

  it('while the bar that ends the count-in is awaited, the start stays on the bar', () => {
    const { transport, advanceTo, audio } = setUp([0, 20]);
    transport.setCountIn(true);
    transport.setCountInMode('always');
    transport.play(4, 8);
    advanceTo(1.975); // playback is scheduled, the bar comes at 2
    transport.setPlayEnd(6);
    advanceTo(5);
    expect(audio()).toHaveLength(1);
    expect(audio()[0].start).toBeCloseTo(2);
    expect(audio()[0].end).toBeCloseTo(4);
  });

  it('while a loop is on, an end past it is not reached', () => {
    const { transport, advanceTo, heardAt } = setUp([0, 20]);
    transport.setLoopSeconds(true, 0, 4);
    transport.play(0);
    advanceTo(1);
    transport.setPlayEnd(6);
    advanceTo(9);
    expect(transport.isPlaying()).toBe(true);
    expect(heardAt(3.9)).toEqual([3.9]);
    expect(heardAt(7.9)).toEqual([3.9]);
    transport.stop();
  });

  it('while a loop is on, play(start, end) with an end inside it ends there too', () => {
    const { transport, events, advanceTo, heardAt } = setUp([0, 20]);
    transport.setLoopSeconds(true, 0, 4);
    transport.play(0, 3.95);
    advanceTo(4.1);
    expect(heardAt(3.94)).toEqual([3.94]);
    expect(events).toEqual(['play', 'stop', 'ended']);
  });

  it('while a loop is on, an end inside it holds for this pass and nothing is heard twice', () => {
    const { transport, advanceTo, heardAt } = setUp([0, 20]);
    transport.setLoopSeconds(true, 0, 4);
    transport.play(0);
    advanceTo(3.9); // the wrap at 4 is scheduled
    transport.setPlayEnd(3.95);
    expect(heardAt(3.92)).toEqual([3.92]);
    expect(heardAt(3.96)).toEqual([]);
    advanceTo(4.1);
    expect(transport.isPlaying()).toBe(false);
  });

  it('a tempo change keeps the moved end in seconds', () => {
    const { transport, advanceTo, audio } = setUp([0, 20]);
    transport.play(0, 8);
    advanceTo(1);
    transport.setPlayEnd(3);
    transport.setTempo(60, 0 as Tick);
    advanceTo(4);
    expect(audio()[0].end).toBeCloseTo(3);
    expect(transport.isPlaying()).toBe(false);
  });

  it('a seek afterwards goes on with no end, as after play(start, end)', () => {
    const { transport, advanceTo } = setUp([0, 20]);
    transport.play(0);
    transport.setPlayEnd(3);
    transport.seek(1);
    advanceTo(5);
    expect(transport.isPlaying()).toBe(true);
    transport.stop();
  });

  it('is what the adapter gives the engine, with the ended callback at the new end', () => {
    const { adapter, advanceTo } = setUp([0, 20]);
    const ended = vi.fn();
    adapter.onPlaybackEnded(ended);
    adapter.play(0, 8);
    adapter.setPlayEnd(2);
    advanceTo(1.9);
    expect(ended).not.toHaveBeenCalled();
    advanceTo(9);
    expect(ended).toHaveBeenCalledTimes(1);
  });
});
