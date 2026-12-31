import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { driveFrames, type HandDrivenFrames } from './helpers/frames';
import { AnimationController } from '../controllers/animation-controller';

describe('AnimationController', () => {
  let frames: HandDrivenFrames;

  beforeEach(() => {
    frames = driveFrames();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('calls callback on each animation frame', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    expect(frames.pending).toHaveLength(1);

    frames.step(16);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it('stops the animation loop', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    controller.stop();
    expect(frames.pending).toHaveLength(0);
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
      frames.step(16);

      // The new loop's own frame only.
      expect(frames.pending).toHaveLength(what === 'stopped' ? 0 : 1);
      frames.step(32);
      expect(second).toHaveBeenCalledTimes(what === 'stopped' ? 0 : 1);
    }
  );

  it('cleans up on hostDisconnected', () => {
    const callback = vi.fn();
    const host = { addController: vi.fn() } as any;
    const controller = new AnimationController(host);

    controller.start(callback);
    controller.hostDisconnected();
    expect(frames.pending).toHaveLength(0);
  });
});
