// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';

const { state, MockOfflineContext } = vi.hoisted(() => {
  const state = {
    created: vi.fn(),
    render: vi.fn(),
    getContext: vi.fn(),
    setContext: vi.fn(),
  };
  class MockOfflineContext {
    rawContext = {};
    renderAudio = (seconds: number) => state.render(seconds);
  }
  return { state, MockOfflineContext };
});

vi.mock('tone', () => ({
  getContext: (...a: unknown[]) => state.getContext(...a),
  setContext: (...a: unknown[]) => state.setContext(...a),
}));

vi.mock('@waveform-playlist/playout', () => ({
  createExportOfflineContext: (...args: unknown[]) => {
    state.created(...args);
    return new MockOfflineContext();
  },
}));

import { renderToneOffline } from '../utils/renderToneOffline';
import { awaitBeforeRender } from '../utils/beforeRender';

const previousContext = { id: 'previous' };
const renderedAudioBuffer = { length: 144000 };

describe('renderToneOffline', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    state.getContext.mockReturnValue(previousContext);
    state.render.mockResolvedValue(renderedAudioBuffer);
  });

  it('renders the frames of the duration on a context of that length', async () => {
    expect(await renderToneOffline(() => undefined, 3, 2, 48000)).toBe(renderedAudioBuffer);
    expect(state.created).toHaveBeenCalledWith(2, 144000, 48000);
    expect(state.render).toHaveBeenCalledWith(3);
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

    it('all the work of a build is waited for', async () => {
      // Two reverbs; the second one ends first.
      const open: Array<() => void> = [];
      const work = () => new Promise<void>((resolve) => open.push(resolve));
      const rendered = renderToneOffline(
        (context) => {
          awaitBeforeRender(context.rawContext, work());
          awaitBeforeRender(context.rawContext, work());
        },
        1,
        2,
        48000
      );
      for (const next of [1, 0]) {
        await new Promise((resolve) => setTimeout(resolve, 5));
        expect(open).toHaveLength(2);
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
