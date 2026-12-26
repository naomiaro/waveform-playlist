import { createValueSource } from '@waveform-playlist/core';
import { vi } from 'vitest';
import type { RecordingTake, TakePhase } from '../../arrangement/takes';

/**
 * A take whose `stop()` moves its phase as a capture does, and is a spy.
 * `captureStart`: when it began to capture; not known (`null`) by default.
 */
export function fakeTake(
  trackId: string,
  initial: TakePhase = 'recording',
  captureStart: RecordingTake['captureStart'] = () => null
) {
  const { source, publish } = createValueSource<TakePhase>(initial);
  const take = {
    trackId,
    phase: source,
    captureStart,
    stop: vi.fn(() => {
      publish('stopping');
      return Promise.resolve();
    }),
  } satisfies RecordingTake;
  return { ...take, take: take as RecordingTake, publish };
}
