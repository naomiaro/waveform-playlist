import { describe, it, expect, vi } from 'vitest';
import { createSpectrogramWorkerPool } from '../src/worker/createSpectrogramWorkerPool';
import type { SpectrogramWorkerApi } from '../src/worker/createSpectrogramWorker';
import { ackComputeFFTs, postedMessages, trackingWorkerFactory } from './helpers/poolTestUtils';

/**
 * What audio each worker of the pool holds (#925). Worker k computes only
 * channel k; worker 0 also computes the mono mix, which reads every channel.
 * So worker 0 gets the whole clip and worker k ≥ 1 gets channel k alone,
 * stored at index 0 (where the pool already points its renderChunks).
 *
 * Channel k is filled with the marker value k + 1, so the first sample of each
 * array a worker received names the channel (the client sends copies, so the
 * arrays are not the same objects).
 */

function markedChannels(count: number, length = 64): Float32Array[] {
  return Array.from({ length: count }, (_, k) => new Float32Array(length).fill(k + 1));
}

/** The channel numbers in each message of `type` posted into `worker`. */
function channelsIn(worker: unknown, type: string): number[][] {
  return postedMessages(worker)
    .filter((m) => m.type === type)
    .map((m) => (m.channelDataArrays as Float32Array[]).map((arr) => arr[0] - 1));
}

/** Acknowledge the latest `compute-fft` posted to `worker`, without re-acking earlier ones. */
function ackLatestComputeFFT(worker: unknown, cacheKey = 'k'): void {
  const ffts = postedMessages(worker).filter((m) => m.type === 'compute-fft');
  const last = ffts[ffts.length - 1];
  if (last) {
    const w = worker as { onmessage: ((e: { data: unknown }) => void) | null };
    w.onmessage?.({ data: { id: last.id, type: 'cache-key', cacheKey } } as MessageEvent);
  }
}

const fftParams = {
  config: {},
  sampleRate: 48000,
  offsetSamples: 0,
  durationSamples: 64,
  mono: false,
};

describe('worker pool — each worker holds only the channels it computes (#925)', () => {
  it('mono clip: worker 0 holds channel 0, worker 1 holds nothing', () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    pool.registerAudioData('clip', markedChannels(1), 48000);

    expect(channelsIn(workers[0], 'register-audio-data')).toEqual([[0]]);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
  });

  it('stereo clip: worker 0 holds both channels, worker 1 holds channel 1 only once requested non-mono (#1031)', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    pool.registerAudioData('clip', markedChannels(2), 48000);

    expect(channelsIn(workers[0], 'register-audio-data')).toEqual([[0, 1]]);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('4-channel clip on a pool of 4: worker k ≥ 1 holds channel k only once computed non-mono (#1031)', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 4);

    pool.registerAudioData('clip', markedChannels(4), 48000);
    expect(workers.map((w) => channelsIn(w, 'register-audio-data'))).toEqual([
      [[0, 1, 2, 3]],
      [],
      [],
      [],
    ]);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    expect(workers.map((w) => channelsIn(w, 'register-audio-data'))).toEqual([
      [[0, 1, 2, 3]],
      [[1]],
      [[2]],
      [[3]],
    ]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('with only mono requests, worker k ≥ 1 never receives or holds channel k (#1031)', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 4);

    pool.registerAudioData('clip', markedChannels(4), 48000);

    const promise = pool.computeFFT(
      { ...fftParams, mono: true, clipId: 'clip', channelDataArrays: [] },
      1
    );
    ackComputeFFTs(workers[0]);
    await promise;

    expect(channelsIn(workers[0], 'register-audio-data')).toEqual([[0, 1, 2, 3]]);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
    expect(channelsIn(workers[2], 'register-audio-data')).toEqual([]);
    expect(channelsIn(workers[3], 'register-audio-data')).toEqual([]);
  });

  it('repeated non-mono computeFFT does not re-send channel k to workers that already hold it (#1031)', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    pool.registerAudioData('clip', markedChannels(2), 48000);

    const p1 = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    for (const w of workers) ackLatestComputeFFT(w);
    await p1;

    const p2 = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 2);
    for (const w of workers) ackLatestComputeFFT(w);
    await p2;

    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);
  });

  it('a grown pool replays channel k alone into the new worker k', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(4), 48000);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);

    expect(workers).toHaveLength(4);
    expect(workers.map((w) => channelsIn(w, 'register-audio-data'))).toEqual([
      [[0, 1, 2, 3]],
      [[1]],
      [[2]],
      [[3]],
    ]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('every worker is asked for index 0 of what it holds', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(3), 48000);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);

    const filters = workers.map(
      (w) => postedMessages(w).find((m) => m.type === 'compute-fft')?.channelFilter
    );
    expect(filters).toEqual([0, 0, 0]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('a compute-fft for audio that was not registered sends each worker its channel only', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    const promise = pool.computeFFT(
      { ...fftParams, clipId: 'unregistered', channelDataArrays: markedChannels(3) },
      1
    );

    // Worker 0 too: this request computes channel 0 there, not the mono mix.
    expect(workers.map((w) => channelsIn(w, 'compute-fft'))).toEqual([[[0]], [[1]], [[2]]]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('an id registered again with fewer channels is dropped by the workers that already held it', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 3);
    pool.registerAudioData('clip', markedChannels(3), 48000);

    // Sync clip to workers 1 and 2 via a non-mono computeFFT first.
    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    for (const w of workers) ackComputeFFTs(w);
    await promise;

    pool.registerAudioData('clip', markedChannels(1), 48000);

    // Worker 0 holds the new audio; workers 1 and 2 are told to drop the
    // channels they held, which the new audio does not have.
    const last = workers.map((w) => {
      const forClip = postedMessages(w).filter((m) => m.clipId === 'clip');
      return forClip[forClip.length - 1].type;
    });
    expect(last).toEqual(['register-audio-data', 'unregister-audio-data', 'unregister-audio-data']);
    expect(channelsIn(workers[0], 'register-audio-data')).toEqual([[0, 1, 2], [0]]);
  });

  // A guard: it passes on the code from before the fewer-channels fix too. It
  // fails when the drop reaches a worker the new audio still has a channel for.
  it('guard: an id registered again with as many or more channels is not dropped anywhere', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 3);
    pool.registerAudioData('clip', markedChannels(2), 48000);

    const p1 = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    for (const w of workers.slice(0, 2)) ackLatestComputeFFT(w);
    await p1;

    pool.registerAudioData('clip', markedChannels(2), 48000);
    pool.registerAudioData('clip', markedChannels(3), 48000);

    const p2 = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 2);
    for (const w of workers) ackLatestComputeFFT(w);
    await p2;

    for (const w of workers) {
      expect(postedMessages(w).some((m) => m.type === 'unregister-audio-data')).toBe(false);
    }
    expect(channelsIn(workers[2], 'register-audio-data')).toEqual([[2]]);
  });

  it('pool growth for one clip does not replay unrelated mono-only clips into the new worker (#1031)', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    pool.registerAudioData('mono-only', markedChannels(4), 48000);
    pool.registerAudioData('multi', markedChannels(3), 48000);

    const pMono = pool.computeFFT(
      { ...fftParams, mono: true, clipId: 'mono-only', channelDataArrays: [] },
      1
    );
    ackLatestComputeFFT(workers[0]);
    await pMono;

    const pMulti = pool.computeFFT({ ...fftParams, clipId: 'multi', channelDataArrays: [] }, 2);
    expect(workers).toHaveLength(3);
    const replayedOnW2 = postedMessages(workers[2])
      .filter((m) => m.type === 'register-audio-data')
      .map((m) => m.clipId);
    expect(replayedOnW2).toEqual(['multi']);

    for (const w of workers) ackLatestComputeFFT(w);
    await pMulti;
  });

  it.each([
    ['unregistered', (pool: SpectrogramWorkerApi) => pool.unregisterAudioData('clip')],
    [
      'registered with one channel',
      (pool: SpectrogramWorkerApi) => pool.registerAudioData('clip', markedChannels(1), 48000),
    ],
  ])('a clip that was %s waits for its next request that is not mono', async (_, change) => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    const first = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    for (const w of workers) ackLatestComputeFFT(w);
    await first;

    change(pool);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);

    const second = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 2);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1], [1]]);
    for (const w of workers) ackLatestComputeFFT(w);
    await second;
  });

  it('an id registered again with no channels is dropped by worker 0', () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 1);
    pool.registerAudioData('clip', markedChannels(1), 48000);
    pool.registerAudioData('clip', [], 48000);
    expect(postedMessages(workers[0]).map((m) => m.type)).toEqual([
      'register-audio-data',
      'unregister-audio-data',
    ]);
  });

  it('a request sent with more channels than were registered sends the others itself', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(1), 48000);
    const promise = pool.computeFFT(
      { ...fftParams, clipId: 'clip', channelDataArrays: markedChannels(2) },
      1
    );
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
    expect(channelsIn(workers[1], 'compute-fft')).toEqual([[1]]);
    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('a mono request on a pool that started with no worker finds the audio on worker 0', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 0);
    pool.registerAudioData('clip', markedChannels(2), 48000);

    const promise = pool.computeFFT(
      { ...fftParams, mono: true, clipId: 'clip', channelDataArrays: [] },
      1
    );
    expect(channelsIn(workers[0], 'register-audio-data')).toEqual([[0, 1]]);
    ackComputeFFTs(workers[0]);
    await promise;
  });

  it('a channel that cannot be copied fails the request once the other channels have ended', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    const channels = markedChannels(2);
    pool.registerAudioData('clip', channels, 48000);
    vi.spyOn(channels[1], 'slice').mockImplementation(() => {
      throw new RangeError('Array buffer allocation failed');
    });
    const ended = vi.fn();

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    promise.catch(ended);
    // Channel 0 is under way: nobody would hear of its end if the request were over.
    await new Promise((resolve) => setTimeout(resolve));
    expect(ended).not.toHaveBeenCalled();
    ackComputeFFTs(workers[0]);
    await expect(promise).rejects.toThrow('Array buffer allocation failed');
  });

  // A guard: it passes on the code from before the fewer-channels fix too (a
  // worker added later is given the registration kept last).
  it('guard: an id registered again with fewer channels is not replayed into a worker added later', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 1);
    pool.registerAudioData('clip', markedChannels(3), 48000);
    pool.registerAudioData('clip', markedChannels(1), 48000);

    const promise = pool.computeFFT(
      { ...fftParams, clipId: 'other', channelDataArrays: markedChannels(3) },
      1
    );

    expect(workers).toHaveLength(3);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
    expect(channelsIn(workers[2], 'register-audio-data')).toEqual([]);

    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('mono computeFFT still sends worker 0 every channel', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);

    const promise = pool.computeFFT(
      { ...fftParams, mono: true, clipId: 'unregistered', channelDataArrays: markedChannels(2) },
      1
    );

    expect(channelsIn(workers[0], 'compute-fft')).toEqual([[0, 1]]);
    expect(channelsIn(workers[1], 'compute-fft')).toEqual([]);

    ackComputeFFTs(workers[0]);
    await promise;
  });
});
