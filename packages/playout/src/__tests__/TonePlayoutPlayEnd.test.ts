import { describe, it, expect, vi, beforeEach } from 'vitest';

/** A Transport that keeps its one-time events, as Tone's does. */
const { transport } = vi.hoisted(() => {
  const events = new Map<number, { at: number; callback: () => void }>();
  let nextId = 0;
  const transport = {
    events,
    seconds: 0,
    toTicks: (seconds: number) => seconds * 384,
    state: 'stopped',
    loop: false,
    loopStart: 0,
    loopEnd: 0,
    _clock: { _lastUpdate: 0 },
    scheduleOnce: vi.fn((callback: () => void, at: number) => {
      events.set(nextId, { at, callback });
      return nextId++;
    }),
    clear: vi.fn((id: number) => events.delete(id)),
    start: vi.fn((_when: number, offset = 0) => {
      transport.state = 'started';
      transport.seconds = offset;
    }),
    stop: vi.fn(() => {
      transport.state = 'stopped';
    }),
    pause: vi.fn(),
    on: vi.fn(),
    off: vi.fn(),
  };
  return { transport };
});

vi.mock('tone', () => {
  const node = () => ({ volume: { value: 0 }, connect: vi.fn(), chain: vi.fn(), input: {} });
  return {
    Volume: vi.fn(function () {
      return node();
    }),
    Gain: vi.fn(function () {
      return node();
    }),
    getTransport: () => transport,
    getDestination: vi.fn(),
    getContext: () => ({ sampleRate: 48000 }),
    start: vi.fn().mockResolvedValue(undefined),
    now: () => 0.1,
    ToneAudioNode: vi.fn(),
  };
});

import { TonePlayout } from '../TonePlayout';

async function playing(end: number) {
  const playout = new TonePlayout({});
  await playout.init();
  const ended = vi.fn();
  playout.setOnPlaybackComplete(ended);
  playout.play(0.1, 1, end - 1);
  return { playout, ended };
}

const ends = () => [...transport.events.values()].map(({ at }) => at);

describe('TonePlayout.setPlayEnd', () => {
  beforeEach(() => {
    transport.events.clear();
    vi.clearAllMocks();
  });

  it('moves the event that ends the play, and starts nothing', async () => {
    const { playout } = await playing(5);
    expect(ends()).toEqual([5]);
    playout.setPlayEnd(3);
    expect(ends()).toEqual([3]);
    playout.setPlayEnd(8);
    expect(ends()).toEqual([8]);
    expect(transport.start).toHaveBeenCalledTimes(1);
    expect(transport.stop).not.toHaveBeenCalled();
  });

  it('no end leaves no event, and a later end is given one again', async () => {
    const { playout } = await playing(5);
    playout.setPlayEnd();
    expect(ends()).toEqual([]);
    playout.setPlayEnd(4);
    expect(ends()).toEqual([4]);
  });

  it('reports the end once, at the end as it is then', async () => {
    const { playout, ended } = await playing(5);
    playout.setPlayEnd(3);
    [...transport.events.values()][0].callback();
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it.each([2, 1.5])('an end at or before the position (%s) ends the play now', async (end) => {
    const { playout, ended } = await playing(5);
    transport.seconds = 2;
    playout.setPlayEnd(end);
    expect(ended).toHaveBeenCalledTimes(1);
    expect(ends()).toEqual([]);
  });
});

// Tone keeps an event at the floor of its tick (384 a second here) and, from a
// position at a fraction of one, visits the rounded tick first.
describe('an end within a tick of the position is at a tick that is still visited', () => {
  beforeEach(() => {
    transport.events.clear();
    transport.state = 'stopped';
    vi.clearAllMocks();
  });
  const position = 1000.7 / 384;
  const end = position + 0.1 / 384;

  it('moved there', async () => {
    const { playout, ended } = await playing(5);
    transport.seconds = position;
    playout.setPlayEnd(end);
    expect(ended).not.toHaveBeenCalled();
    expect(Math.floor(ends()[0] * 384)).toBe(1002);
  });

  it('given to a play', async () => {
    const playout = new TonePlayout({});
    await playout.init();
    playout.play(0.1, position, end - position);
    expect(Math.floor(ends()[0] * 384)).toBe(1002);
  });

  it('one further on is where it was asked for', async () => {
    const { playout } = await playing(5);
    transport.seconds = position;
    playout.setPlayEnd(position + 3 / 384);
    expect(ends()[0]).toBe(position + 3 / 384);
  });
});

describe('TonePlayout.play over a running Transport', () => {
  beforeEach(() => {
    transport.events.clear();
    transport.state = 'stopped';
    vi.clearAllMocks();
  });

  // Tone's clock can tick between two reads in one task. A stop at a time read
  // after the start's lies behind it: Tone ignores the start (the Transport is
  // still started then), and the stop leaves it silent at 0.
  it('stops it at the time the new play starts, not at a time read again', async () => {
    const { playout } = await playing(5);
    playout.play(0.3, 8);
    expect(transport.stop.mock.calls).toEqual([[0.3]]);
    expect(transport.start).toHaveBeenLastCalledWith(0.3, 8);
  });
});
