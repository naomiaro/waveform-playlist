import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { driveFrames, type HandDrivenFrames } from './helpers/frames';
import { PlaybackAnimationController } from '../controllers/playback-animation-controller';

describe('PlaybackAnimationController', () => {
  let frames: HandDrivenFrames;

  beforeEach(() => {
    frames = driveFrames();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function makeHost() {
    const dispatchEvent = vi.fn();
    const host = {
      addController: vi.fn(),
      dispatchEvent,
    } as any;
    return { host, dispatchEvent };
  }

  it('positions the playhead and dispatches daw-timeupdate each frame', () => {
    const { host, dispatchEvent } = makeHost();
    const setPosition = vi.fn();
    const controller = new PlaybackAnimationController(host, {
      timeToPixels: (t) => t * 100,
      getPlayhead: () => ({ setPosition }),
    });

    controller.start(() => 1.5);
    frames.step(16);

    expect(setPosition).toHaveBeenCalledWith(150);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.type).toBe('daw-timeupdate');
    expect(event.detail).toEqual({ time: 1.5 });
  });

  it('does not dispatch the time of a frame in which playback was stopped and started again', () => {
    const { host, dispatchEvent } = makeHost();
    const controller = new PlaybackAnimationController(host, {
      timeToPixels: (t) => t * 100,
      getPlayhead: () => null,
    });
    controller.start(() => {
      controller.stop(2);
      controller.start(() => 5);
      return 9;
    });
    frames.step(16);
    frames.step(32);
    // The stop's own, and the new loop's: never the 9.
    expect(dispatchEvent.mock.calls.map(([event]) => event.detail.time)).toEqual([2, 5]);
  });

  it('does not dispatch a trailing daw-timeupdate for a frame whose getTime() callback called stop() mid-frame', () => {
    // Mirrors the editor's stop of a play with an end (play(start, end)):
    // the frame callback (`getTime`) itself calls
    // controller.stop(finalTime), which synchronously dispatches its own
    // settle daw-timeupdate. The rAF wrapper must not dispatch a second,
    // stale one for the same frame afterward.
    const { host, dispatchEvent } = makeHost();
    const setPosition = vi.fn();
    const controller = new PlaybackAnimationController(host, {
      timeToPixels: (t) => t * 100,
      getPlayhead: () => ({ setPosition }),
    });

    controller.start(() => {
      // Simulate the editor's in-frame auto-stop: stop() dispatches its own
      // settle event at the resting position (0), distinct from the raw
      // playing time this callback would otherwise return.
      controller.stop(0);
      return 9.99;
    });
    frames.step(16);

    // Exactly one dispatch: the settle event from stop(0), never a trailing
    // one from the frame wrapper using the stale return value (9.99).
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.detail).toEqual({ time: 0 });

    // setPosition is called once too — by stop(), not a second time by the
    // frame wrapper with the stale 9.99 value.
    expect(setPosition).toHaveBeenCalledTimes(1);
    expect(setPosition).toHaveBeenCalledWith(0);
  });

  it('manual stop() still dispatches its settle daw-timeupdate (unaffected by the in-frame guard)', () => {
    const { host, dispatchEvent } = makeHost();
    const setPosition = vi.fn();
    const controller = new PlaybackAnimationController(host, {
      timeToPixels: (t) => t * 100,
      getPlayhead: () => ({ setPosition }),
    });

    controller.start(() => 2);
    frames.step(16);
    dispatchEvent.mockClear();
    setPosition.mockClear();

    controller.stop(3.25);

    expect(setPosition).toHaveBeenCalledWith(325);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent;
    expect(event.detail).toEqual({ time: 3.25 });
  });
});
