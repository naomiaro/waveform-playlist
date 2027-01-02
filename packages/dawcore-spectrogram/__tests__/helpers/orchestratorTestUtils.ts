import { vi } from 'vitest';
import { SpectrogramOrchestrator } from '../../src/orchestrator/SpectrogramOrchestrator';
import type { SpectrogramConfig } from '@waveform-playlist/core';

export function makeMockWorker(): Worker {
  return {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    onmessage: null,
    onerror: null,
  } as unknown as Worker;
}

export interface MockPool {
  registerCanvas: ReturnType<typeof vi.fn>;
  unregisterCanvas: ReturnType<typeof vi.fn>;
  registerAudioData: ReturnType<typeof vi.fn>;
  unregisterAudioData: ReturnType<typeof vi.fn>;
  computeFFT: ReturnType<typeof vi.fn>;
  renderChunks: ReturnType<typeof vi.fn>;
  abortGeneration: ReturnType<typeof vi.fn>;
  terminate: ReturnType<typeof vi.fn>;
}

export function makeMockPool(): MockPool {
  return {
    registerCanvas: vi.fn(),
    unregisterCanvas: vi.fn(),
    registerAudioData: vi.fn(),
    unregisterAudioData: vi.fn(),
    computeFFT: vi.fn(() => Promise.resolve({ cacheKey: 'k' })),
    renderChunks: vi.fn(async (_params, _generation, onShown?: () => void) => onShown?.()),
    abortGeneration: vi.fn(),
    terminate: vi.fn(),
  };
}

/** So many frames that no group goes to the workers together with another. */
export const ONE_BY_ONE: SpectrogramConfig = { fftSize: 256, hopSize: 2 };

/** Orchestrator wired to a mock pool via the test-only `pool` seam. */
export function makeOrchestratorWithMockPool(
  config: SpectrogramConfig,
  workerPoolSize = 1
): { orch: SpectrogramOrchestrator; mockPool: MockPool } {
  const mockPool = makeMockPool();
  const orch = new SpectrogramOrchestrator({
    workerFactory: () => makeMockWorker(),
    workerPoolSize,
    config,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (orch as any).pool = mockPool;
  return { orch, mockPool };
}

/** The clip whose registration sent the audio that a request to the workers names. */
export const clipOfAudio = (orch: SpectrogramOrchestrator, key: string) =>
  orch
    .registeredClipIds()
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    .find((id) => (orch as any).clips.get(id).audio.key === key);

/**
 * Lets a pass go on until it waits for something the test holds. In rounds, not
 * in milliseconds: the pass sets a timer of 0 ms before each group off screen,
 * and timers of one delay run in the order they were set, so each round lets it
 * go one further however slow the machine is.
 */
export async function settle(rounds = 20): Promise<void> {
  for (let i = 0; i < rounds; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}
