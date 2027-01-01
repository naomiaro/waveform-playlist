import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { Transport, DEFAULT_TIMER_INTERVAL_MS, type Tick } from '@dawcore/transport';
import { createWamTransportBridge } from '../src/transport-bridge';

// The bridge types the transport structurally (TransportQueryLike). This file
// is the one check against the REAL Transport (root CLAUDE.md pattern #11):
// names, event vocabulary and the tick-driven watcher, under the Timer's
// setTimeout fallback (no Worker under vitest) with fake timers.

function createMockAudioContext(): AudioContext {
  const node = () => ({
    gain: { value: 1, linearRampToValueAtTime: vi.fn(), setValueAtTime: vi.fn() },
    pan: { value: 0 },
    channelCount: 1,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    buffer: null,
  });
  return {
    sampleRate: 48000,
    currentTime: 0,
    state: 'running',
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    createGain: vi.fn(node),
    createChannelSplitter: vi.fn(node),
    createChannelMerger: vi.fn(node),
    createBufferSource: vi.fn(node),
    createBuffer: vi.fn((channels: number, length: number, sampleRate: number) => ({
      duration: length / sampleRate,
      length,
      sampleRate,
      numberOfChannels: channels,
      getChannelData: () => new Float32Array(length),
    })),
    resume: vi.fn(() => Promise.resolve()),
  } as unknown as AudioContext;
}

function tickData(node: { scheduleEvents: ReturnType<typeof vi.fn> }) {
  const calls = node.scheduleEvents.mock.calls;
  return calls[calls.length - 1][0].data;
}

describe('createWamTransportBridge against a real Transport', () => {
  let ctx: AudioContext;
  let transport: Transport;
  const node = { scheduleEvents: vi.fn() };

  beforeEach(() => {
    vi.useFakeTimers();
    node.scheduleEvents.mockClear();
    ctx = createMockAudioContext();
    transport = new Transport(ctx, { tempo: 120 }); // 1920 ticks = 1 s
  });

  afterEach(() => {
    transport.dispose();
    vi.useRealTimers();
  });

  const pass = (now: number) => {
    (ctx as { currentTime: number }).currentTime = now;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
  };

  it('tells the plugins when the bar began once the sound of a play or a seek has', () => {
    const bridge = createWamTransportBridge(transport, () => [node]);
    transport.play(0);
    for (const now of [0.1, 0.2]) pass(now);
    // The position says when 0 s was heard.
    const began = 0.2 - transport.getCurrentTime();
    expect(began).toBeGreaterThan(0);
    expect(tickData(node).currentBarStarted).toBeCloseTo(began, 9);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(2);

    transport.seek(2);
    for (const now of [0.3, 0.4]) pass(now);
    expect(tickData(node).currentBarStarted).toBeCloseTo(0.4 - (transport.getCurrentTime() - 2), 9);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(4);
    bridge.dispose();
  });

  it('rebroadcasts when playback crosses a tempo-map boundary (no transport event fires)', () => {
    transport.setTempo(90, 1920 as Tick); // 90 bpm from 1 s on
    const bridge = createWamTransportBridge(transport, () => [node]);
    transport.play(0);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(1);
    expect(tickData(node).tempo).toBe(120);
    pass(0.1); // the sound has begun: told once more
    expect(node.scheduleEvents).toHaveBeenCalledTimes(2);

    pass(0.5);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(2);

    pass(1.5);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(3);
    expect(tickData(node).tempo).toBe(90);
    expect(tickData(node).playing).toBe(true);
    bridge.dispose();
  });

  it('rebroadcasts after a loop wrap, which the Transport performs without an event', () => {
    transport.setLoop(true, 0 as Tick, 1920 as Tick); // [0, 1 s)
    const bridge = createWamTransportBridge(transport, () => [node]);
    transport.play(0.5);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(1);

    pass(0.1); // the sound has begun: told once more
    expect(transport.getCurrentTime()).toBeGreaterThan(0.5);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(2);

    // The 200 ms lookahead crosses loopEnd and the scheduler wraps, which is
    // not heard yet.
    pass(0.4);
    expect(transport.getCurrentTime()).toBeGreaterThan(0.8);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(2);

    pass(0.55);
    pass(0.55);
    expect(transport.getCurrentTime()).toBeLessThan(0.5);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(3);
    expect(tickData(node).currentBar).toBe(transport.tickToBar(transport.timeToTick(0)));
    bridge.dispose();
  });

  it('stop/seek/tempochange reach plugins and dispose detaches from the real emitter', () => {
    const bridge = createWamTransportBridge(transport, () => [node]);
    transport.play(0);
    transport.seek(2);
    transport.setTempo(100);
    transport.stop();
    expect(node.scheduleEvents).toHaveBeenCalledTimes(4);
    expect(tickData(node).playing).toBe(false);
    expect(tickData(node).tempo).toBe(100);
    bridge.dispose();
    transport.play(0);
    (ctx as { currentTime: number }).currentTime = 1;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(node.scheduleEvents).toHaveBeenCalledTimes(4);
  });
});
