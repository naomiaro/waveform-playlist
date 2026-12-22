// A take on the arrangement, as a capture adds one (#1294).
import { vi } from 'vitest';
import type { Mock } from 'vitest';
import { createValueSource } from '@waveform-playlist/core';
import type { Arrangement, RecordingTake, TakePhase } from '@waveform-playlist/engine';

/** Adds a running take whose methods do nothing; `end` removes it. */
export function addFakeTake(
  arrangement: Arrangement,
  trackId: string
): RecordingTake & { pause: Mock; end(): void } {
  const { source: phase } = createValueSource<TakePhase>('recording');
  const take = {
    trackId,
    phase,
    pause: vi.fn(),
    resume: vi.fn(),
    stop: vi.fn(async () => {}),
  };
  return { ...take, end: arrangement.addTake(take) };
}
