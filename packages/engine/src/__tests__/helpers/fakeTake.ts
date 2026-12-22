import { createValueSource } from '@waveform-playlist/core';
import { vi } from 'vitest';
import type { RecordingTake, TakePhase } from '../../arrangement/takes';

/** A take whose methods move its phase as a capture does, and are spies. */
export function fakeTake(trackId: string, initial: TakePhase = 'recording') {
  const { source, publish } = createValueSource<TakePhase>(initial);
  const phaseIs = (phase: TakePhase) => source.getSnapshot() === phase;
  const take = {
    trackId,
    phase: source,
    pause: vi.fn(() => {
      if (phaseIs('recording')) publish('paused');
    }),
    resume: vi.fn(() => {
      if (phaseIs('paused')) publish('recording');
    }),
    stop: vi.fn(() => {
      publish('stopping');
      return Promise.resolve();
    }),
  } satisfies RecordingTake;
  return { ...take, take: take as RecordingTake, publish };
}
