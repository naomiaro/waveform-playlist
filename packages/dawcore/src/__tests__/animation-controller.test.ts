import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { AnimationController } from '../controllers/animation-controller';

describe('AnimationController', () => {
  let rafCallbacks: Array<(time: number) => void>;

  beforeEach(() => {
    rafCallbacks = [];
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: (time: number) => void) => {
        rafCallbacks.push(cb);
        return rafCallbacks.length;
      })
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('calls callback on each animation frame', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    expect(rafCallbacks.length).toBe(1);

    rafCallbacks[0](16);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('stops the animation loop', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    controller.stop();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });

  it.each(['stopped', 'started again'])(
    'a loop %s in its own frame leaves no second one',
    (what) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const controller = new AnimationController({ addController: vi.fn() } as any);
      const second = vi.fn();
      controller.start(() => {
        controller.stop();
        if (what === 'started again') controller.start(second);
      });
      rafCallbacks[0](16);

      // The frame that ran, and the new loop's own.
      expect(rafCallbacks).toHaveLength(what === 'stopped' ? 1 : 2);
      rafCallbacks[1]?.(32);
      expect(second).toHaveBeenCalledTimes(what === 'stopped' ? 0 : 1);
    }
  );

  it('cleans up on hostDisconnected', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    controller.hostDisconnected();
    expect(cancelAnimationFrame).toHaveBeenCalled();
  });
});
