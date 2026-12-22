// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { state, MockOfflineContext } = vi.hoisted(() => {
  const state = {
    ctorArgs: [] as unknown[][],
    render: vi.fn(),
    emit: vi.fn(),
    worklets: vi.fn(async () => {}),
    getContext: vi.fn(),
    setContext: vi.fn(),
    isNative: vi.fn(() => true),
  };
  class MockOfflineContext {
    // What `OfflineContext` has and its subclass uses: the native context, the clock's emitter.
    _context = { startRendering: () => state.render() };
    rawContext = this._context;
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
  getContext: (...a: unknown[]) => state.getContext(...a),
  setContext: (...a: unknown[]) => state.setContext(...a),
  OfflineContext: MockOfflineContext,
}));

vi.mock('@waveform-playlist/playout', () => ({
  isNativeGlobalContext: () => state.isNative(),
}));

import { renderToneOffline } from '../utils/renderToneOffline';
import { awaitBeforeRender } from '../utils/beforeRender';

class FakeNativeOfflineAudioContext {
  options: unknown;
  constructor(options: unknown) {
    this.options = options;
  }
}

/** Frames whose seconds, times the rate, are a rounding step short of them. */
const ROUNDS_SHORT = 15;

const previousContext = { id: 'previous' };
const renderedAudioBuffer = { length: 144000 };

describe('renderToneOffline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.ctorArgs.length = 0;
    state.isNative.mockReturnValue(true);
    state.getContext.mockReturnValue(previousContext);
    state.render.mockResolvedValue(renderedAudioBuffer);
    vi.stubGlobal('OfflineAudioContext', FakeNativeOfflineAudioContext);
  });

  it('native mode: wraps a native OfflineAudioContext with the right options', async () => {
    const result = await renderToneOffline(() => undefined, 3, 2, 48000);
    expect(state.ctorArgs).toHaveLength(1);
    const [wrapped] = state.ctorArgs[0];
    expect(wrapped).toBeInstanceOf(FakeNativeOfflineAudioContext);
    expect((wrapped as FakeNativeOfflineAudioContext).options).toEqual({
      numberOfChannels: 2,
      length: 144000,
      sampleRate: 48000,
    });
    expect(result).toBe(renderedAudioBuffer);
  });

  it('standardized mode: constructs OfflineContext(channels, duration, sampleRate)', async () => {
    state.isNative.mockReturnValue(false);
    await renderToneOffline(() => undefined, 3, 2, 48000);
    expect(state.ctorArgs[0]).toEqual([2, 3, 48000]);
  });

  it('standardized mode: every frame asked for is rendered, where seconds × rate rounds short', async () => {
    state.isNative.mockReturnValue(false);
    const frames = [1, 2, 3, 5, 7, 11, 13].map((n) => n * 9973).concat(ROUNDS_SHORT);
    for (const count of frames) {
      state.ctorArgs.length = 0;
      await renderToneOffline(() => undefined, count / 44100, 2, 44100);
      const [, seconds, rate] = state.ctorArgs[0] as number[];
      expect(Math.floor(seconds * rate)).toBe(count);
    }
  });

  it('sets the offline context for the build and restores the previous one before rendering', async () => {
    const build = vi.fn();
    await renderToneOffline(build, 1, 2, 48000);
    expect(state.setContext.mock.calls[0][0]).toBeInstanceOf(MockOfflineContext);
    expect(state.setContext.mock.calls[1][0]).toBe(previousContext);
    // build runs between the two setContext calls; render runs after restore
    expect(build.mock.invocationCallOrder[0]).toBeGreaterThan(
      state.setContext.mock.invocationCallOrder[0]
    );
    expect(build.mock.invocationCallOrder[0]).toBeLessThan(
      state.setContext.mock.invocationCallOrder[1]
    );
    expect(state.setContext).toHaveBeenLastCalledWith(previousContext);
    expect(state.render.mock.invocationCallOrder[0]).toBeGreaterThan(
      Math.max(...state.setContext.mock.invocationCallOrder)
    );
  });

  it('restores the previous context when the build throws (upstream Tone.Offline leaks here)', async () => {
    const boom = new Error('graph build failed');
    await expect(
      renderToneOffline(
        () => {
          throw boom;
        },
        1,
        2,
        48000
      )
    ).rejects.toThrow('graph build failed');
    expect(state.setContext).toHaveBeenLastCalledWith(previousContext);
    expect(state.render).not.toHaveBeenCalled();
  });

  describe('while the render waits (#1305)', () => {
    let current: unknown;
    beforeEach(() => {
      current = previousContext;
      state.getContext.mockImplementation(() => current);
      state.setContext.mockImplementation((context: unknown) => {
        current = context;
      });
    });

    it('for work of the build, the global context is the live one', async () => {
      let ready!: () => void;
      const work = new Promise<void>((resolve) => (ready = resolve));
      const rendered = renderToneOffline(
        (context) => awaitBeforeRender(context.rawContext, work),
        1,
        2,
        48000
      );
      await new Promise((resolve) => setTimeout(resolve, 5));
      expect(state.getContext).toHaveBeenCalled();
      expect(current).toBe(previousContext);
      expect(state.render).not.toHaveBeenCalled();
      ready();
      expect(await rendered).toBe(renderedAudioBuffer);
    });

    it('all the work of a build is waited for, and the worklets of its effects', async () => {
      // Two reverbs, then a BitCrusher.
      const open: Array<() => void> = [];
      const work = () => new Promise<void>((resolve) => open.push(resolve));
      state.worklets.mockImplementationOnce(work);
      const rendered = renderToneOffline(
        (context) => {
          awaitBeforeRender(context.rawContext, work());
          awaitBeforeRender(context.rawContext, work());
        },
        1,
        2,
        48000
      );
      // The second one ends first; the worklets are asked for after both.
      for (const [asked, next] of [
        [2, 1],
        [2, 0],
        [3, 2],
      ]) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(open).toHaveLength(asked);
        expect(state.emit).not.toHaveBeenCalled();
        expect(state.render).not.toHaveBeenCalled();
        open[next]();
      }
      expect(await rendered).toBe(renderedAudioBuffer);
    });

    it('work that fails after its build has failed is not an unhandled rejection', async () => {
      const unhandled = vi.fn();
      process.on('unhandledRejection', unhandled);
      let fail!: (error: Error) => void;
      const work = new Promise<void>((_, reject) => (fail = reject));
      await expect(
        renderToneOffline(
          (context) => {
            awaitBeforeRender(context.rawContext, work);
            throw new Error('graph build failed');
          },
          1,
          2,
          48000
        )
      ).rejects.toThrow('graph build failed');
      fail(new Error('no IR'));
      await new Promise((resolve) => setTimeout(resolve, 5));
      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
    });

    it('work that fails fails the render', async () => {
      await expect(
        renderToneOffline(
          (context) => awaitBeforeRender(context.rawContext, Promise.reject(new Error('no IR'))),
          1,
          2,
          48000
        )
      ).rejects.toThrow('no IR');
      expect(state.render).not.toHaveBeenCalled();
    });

    it('the clock ticks through the whole length without a timer, on the offline context', async () => {
      // A hidden tab runs timers once a second, later once a minute.
      const timer = vi.spyOn(globalThis, 'setTimeout');
      const times: number[] = [];
      let offline!: { now: () => number; currentTime: number };
      state.emit.mockImplementation((name: string) => {
        expect(name).toBe('tick');
        expect(current).toBe(offline);
        expect(offline.currentTime).toBe(offline.now());
        times.push(offline.now());
      });
      await renderToneOffline(
        (context) => {
          offline = context;
        },
        3,
        2,
        48000
      );
      expect(timer).not.toHaveBeenCalled();
      expect(times[0]).toBe(0);
      expect(times[1]).toBe(128 / 48000);
      expect(times[times.length - 1]).toBeGreaterThan(3 - 129 / 48000);
      expect(current).toBe(previousContext);
      timer.mockRestore();
      state.emit.mockReset();
    });

    it('the clock lets other tasks run once a second of audio', async () => {
      let others = 0;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = () => {
        others++;
        port2.postMessage(null);
      };
      port2.postMessage(null);
      await renderToneOffline(() => undefined, 10, 2, 48000);
      port1.close();
      expect(others).toBeGreaterThanOrEqual(5);
    });
  });

  it('serializes concurrent renders — the global context is never restored to a spent offline context', async () => {
    // Stateful context tracking: getContext returns whatever setContext last set.
    let current: unknown = previousContext;
    state.getContext.mockImplementation(() => current);
    state.setContext.mockImplementation((ctx: unknown) => {
      current = ctx;
    });
    // Slow builds so the two renders would overlap without serialization.
    const slowBuild = () => new Promise<void>((r) => setTimeout(r, 20));
    const [a, b] = await Promise.all([
      renderToneOffline(slowBuild, 1, 2, 48000),
      renderToneOffline(slowBuild, 1, 2, 48000),
    ]);
    expect(a).toBe(renderedAudioBuffer);
    expect(b).toBe(renderedAudioBuffer);
    // After both complete, the global context must be the ORIGINAL previous
    // context — under interleaving, the last restore leaves an offline context.
    expect(current).toBe(previousContext);
    expect(current).not.toBeInstanceOf(MockOfflineContext);
  });
});
