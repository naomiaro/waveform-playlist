// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { state, MockOfflineContext } = vi.hoisted(() => {
  const state = {
    ctorArgs: [] as unknown[][],
    render: vi.fn(),
    emit: vi.fn(),
    worklets: vi.fn(async () => {}),
    isNative: vi.fn(() => true),
    current: undefined as unknown,
  };
  class MockOfflineContext {
    // What `OfflineContext` has and its subclass uses: the native context, the clock's emitter.
    _context = { startRendering: () => state.render() };
    sampleRate = 48000;
    emit = (...args: unknown[]) => state.emit(...args);
    workletsAreReady = () => state.worklets();
    constructor(...args: unknown[]) {
      state.ctorArgs.push(args);
    }
  }
  return { state, MockOfflineContext };
});

vi.mock('tone', () => ({
  getContext: () => state.current,
  setContext: (context: unknown) => {
    state.current = context;
  },
  OfflineContext: MockOfflineContext,
}));
vi.mock('../audioContext', () => ({ isNativeGlobalContext: () => state.isNative() }));

import { createExportOfflineContext } from '../exportOfflineContext';

class FakeNativeOfflineAudioContext {
  constructor(readonly options: unknown) {}
}

/** Frames whose seconds, times the rate, are a rounding step short of them. */
const ROUNDS_SHORT = 15;

const live = { id: 'live' };
const renderedAudioBuffer = { length: 144000 };

describe('createExportOfflineContext', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.ctorArgs.length = 0;
    state.current = live;
    state.isNative.mockReturnValue(true);
    state.render.mockResolvedValue(renderedAudioBuffer);
    vi.stubGlobal('OfflineAudioContext', FakeNativeOfflineAudioContext);
  });

  it('native mode: wraps a native OfflineAudioContext with the right options', () => {
    createExportOfflineContext(2, 144000, 48000);
    const [wrapped] = state.ctorArgs[0];
    expect(wrapped).toBeInstanceOf(FakeNativeOfflineAudioContext);
    expect((wrapped as FakeNativeOfflineAudioContext).options).toEqual({
      numberOfChannels: 2,
      length: 144000,
      sampleRate: 48000,
    });
  });

  it('standardized mode: constructs OfflineContext(channels, duration, sampleRate)', () => {
    state.isNative.mockReturnValue(false);
    createExportOfflineContext(2, 144000, 48000);
    expect(state.ctorArgs[0]).toEqual([2, 3, 48000]);
  });

  it('standardized mode: every frame asked for is rendered, where seconds × rate rounds short', () => {
    state.isNative.mockReturnValue(false);
    const frames = [1, 2, 3, 5, 7, 11, 13].map((n) => n * 9973).concat(ROUNDS_SHORT);
    for (const count of frames) {
      state.ctorArgs.length = 0;
      createExportOfflineContext(2, count, 44100);
      const [, seconds, rate] = state.ctorArgs[0] as number[];
      expect(Math.floor(seconds * rate)).toBe(count);
    }
  });

  it('renders after its worklets are ready and its clock has run', async () => {
    let ready!: () => void;
    state.worklets.mockImplementationOnce(() => new Promise<void>((resolve) => (ready = resolve)));
    const rendered = createExportOfflineContext(2, 48000, 48000).renderAudio(1);
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(state.emit).not.toHaveBeenCalled();
    ready();
    expect(await rendered).toBe(renderedAudioBuffer);
    expect(state.render.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...state.emit.mock.invocationCallOrder)
    );
  });

  it('the clock ticks through the whole length without a timer, on the offline context', async () => {
    // A hidden tab runs timers once a second, later once a minute.
    const timer = vi.spyOn(globalThis, 'setTimeout');
    const times: number[] = [];
    const offline = createExportOfflineContext(2, 144000, 48000);
    state.emit.mockImplementation((name: string) => {
      expect(name).toBe('tick');
      expect(state.current).toBe(offline);
      expect(offline.currentTime).toBe(offline.now());
      times.push(offline.now());
    });
    await offline.renderAudio(3);
    expect(timer).not.toHaveBeenCalled();
    expect(times[0]).toBe(0);
    // Each a little before its frame, also after many: a time that is a hair
    // past it would start an oscillator a sample later.
    const early = times.slice(1).map((time, i) => (i + 1) * 128 - time * 48000);
    expect(Math.min(...early)).toBeGreaterThan(0.0005);
    expect(Math.max(...early)).toBeLessThan(0.0015);
    expect(times[times.length - 1]).toBeGreaterThan(3 - 129 / 48000);
    expect(state.current).toBe(live);
    timer.mockRestore();
    state.emit.mockReset();
  });

  it('ticks once more at the end: what falls after the last whole block is scheduled too', async () => {
    const offline = createExportOfflineContext(2, 1000, 48000);
    const times: number[] = [];
    state.emit.mockImplementation(() => void times.push(offline.now() * 48000));
    await offline.renderAudio(1000 / 48000);
    state.emit.mockReset();
    // The blocks at 896 and at 1024, for an event at 999.
    expect(times.slice(-2).map(Math.round)).toEqual([896, 1024]);
  });

  it('the clock lets other tasks run once a second of audio', async () => {
    let others = 0;
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      others++;
      port2.postMessage(null);
    };
    port2.postMessage(null);
    await createExportOfflineContext(2, 480000, 48000).renderAudio(10);
    port1.close();
    expect(others).toBeGreaterThanOrEqual(5);
  });
});
