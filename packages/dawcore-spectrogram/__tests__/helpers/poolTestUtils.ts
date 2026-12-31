import { vi } from 'vitest';

/**
 * Minimal native-Worker stand-in for pool tests. It keeps the audio it is given
 * and answers `read-channel` from it, a microtask later; the test answers the rest.
 */
export function createMockNativeWorker(): Worker {
  const audio = new Map<unknown, { channelDataArrays: Float32Array[]; sampleRate: number }>();
  const worker = {
    postMessage: vi.fn((message: unknown) => {
      const msg = message as Record<string, unknown>;
      if (msg.type === 'register-audio-data') {
        audio.set(msg.clipId, msg as unknown as Parameters<typeof audio.set>[1]);
      } else if (msg.type === 'unregister-audio-data') {
        audio.delete(msg.clipId);
      } else if (msg.type === 'read-channel') {
        const held = audio.get(msg.clipId);
        const channelData = held?.channelDataArrays[msg.channelIndex as number]?.slice();
        const answer = channelData
          ? { type: 'channel-audio', channelData, sampleRate: held?.sampleRate }
          : { type: 'error', error: 'no audio registered' };
        queueMicrotask(() => respondToWorker(worker, { id: msg.id, ...answer }));
      }
    }),
    terminate: vi.fn(),
    onmessage: null as ((e: MessageEvent) => void) | null,
    onerror: null as ((e: ErrorEvent) => void) | null,
  };
  return worker as unknown as Worker;
}

/** Deliver a message to a mock worker as if the worker thread had posted it. */
export function respondToWorker(worker: unknown, data: Record<string, unknown>): void {
  const w = worker as { onmessage: ((e: { data: unknown }) => void) | null };
  w.onmessage?.({ data } as MessageEvent);
}

/** All messages posted INTO a mock worker, in order. */
export function postedMessages(worker: unknown): Array<Record<string, unknown>> {
  return (worker as { postMessage: ReturnType<typeof vi.fn> }).postMessage.mock.calls.map(
    (c: unknown[]) => c[0] as Record<string, unknown>
  );
}

/** Acknowledge every pending compute-fft on a mock worker with a cache-key response. */
export function ackComputeFFTs(worker: unknown, cacheKey = 'k'): void {
  for (const msg of postedMessages(worker)) {
    if (msg.type === 'compute-fft') {
      respondToWorker(worker, { id: msg.id, type: 'cache-key', cacheKey });
    }
  }
}

/** After the workers have answered each other's `read-channel`. */
export const channelsGiven = () => new Promise<void>((resolve) => setTimeout(resolve));

/** Factory that records every worker it creates. */
export function trackingWorkerFactory(): { factory: () => Worker; workers: Worker[] } {
  const workers: Worker[] = [];
  const factory = () => {
    const w = createMockNativeWorker();
    workers.push(w);
    return w;
  };
  return { factory, workers };
}
