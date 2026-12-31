import { vi } from 'vitest';

/** Resolves in the next animation frame, after the callbacks queued before it. */
export const nextFrame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

export interface HandDrivenFrames {
  /** The callbacks that wait for a frame, oldest first; a cancelled one is not among them. */
  readonly pending: readonly FrameRequestCallback[];
  /** Runs one frame: what waits now, and nothing a callback asks for on the way. */
  step(time?: number): void;
}

/**
 * Replaces `requestAnimationFrame` until `vi.restoreAllMocks()`: a frame runs
 * only on `step()`. Call it after the element is set up: `connectedCallback`
 * and controllers wait for real frames.
 */
export function driveFrames(): HandDrivenFrames {
  const waiting = new Map<number, FrameRequestCallback>();
  let lastId = 0;
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    lastId += 1;
    waiting.set(lastId, callback);
    return lastId;
  });
  vi.spyOn(window, 'cancelAnimationFrame').mockImplementation((id) => {
    waiting.delete(id);
  });
  return {
    get pending() {
      return [...waiting.values()];
    },
    step(time = 0) {
      const callbacks = [...waiting.values()];
      waiting.clear();
      for (const callback of callbacks) callback(time);
    },
  };
}
