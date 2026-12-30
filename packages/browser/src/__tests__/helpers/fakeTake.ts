// A take on the arrangement, as a capture adds one (#1294).
import { vi } from 'vitest';
import { createValueSource } from '@waveform-playlist/core';
import type { Arrangement, RecordingTake, TakePhase } from '@waveform-playlist/engine';

/** Adds a take whose `stop()` moves its phase as a capture does and removes it. */
export function addFakeTake(
  arrangement: Arrangement,
  trackId: string,
  initial: TakePhase = 'recording',
  captureStart: RecordingTake['captureStart'] = () => null
) {
  const { source: phase, publish } = createValueSource<TakePhase>(initial);
  let remove = () => {};
  const take = {
    trackId,
    phase,
    captureStart,
    stop: vi.fn(async () => {
      publish('stopping');
      remove();
    }),
  } satisfies RecordingTake;
  remove = arrangement.addTake(take);
  return { ...take, publish, end: () => remove() };
}

const running = new WeakMap<Arrangement, ReturnType<typeof addFakeTake>>();

/** Records onto `trackId`, one take at a time; `null` ends the take. */
export function record(arrangement: Arrangement, trackId: string | null): void {
  running.get(arrangement)?.end();
  running.delete(arrangement);
  if (trackId !== null) running.set(arrangement, addFakeTake(arrangement, trackId));
}
