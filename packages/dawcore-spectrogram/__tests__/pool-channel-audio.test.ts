import { describe, it, expect, vi } from 'vitest';
import { createSpectrogramWorkerPool } from '../src/worker/createSpectrogramWorkerPool';
import {
  SpectrogramAbortError,
  type SpectrogramWorkerApi,
} from '../src/worker/createSpectrogramWorker';
import {
  ackComputeFFTs,
  channelsGiven,
  postedMessages,
  respondToWorker,
  trackingWorkerFactory,
} from './helpers/poolTestUtils';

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
    respondToWorker(worker, { id: last.id, type: 'cache-key', cacheKey });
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
    await channelsGiven();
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
    await channelsGiven();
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
    await channelsGiven();
    for (const w of workers) ackLatestComputeFFT(w);
    await p1;

    const p2 = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 2);
    await channelsGiven();
    for (const w of workers) ackLatestComputeFFT(w);
    await p2;

    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);
  });

  it('a grown pool replays channel k alone into the new worker k', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(4), 48000);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    await channelsGiven();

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
    await channelsGiven();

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
    await channelsGiven();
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

  it('new audio under an id reaches each worker with the next request, never the old', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    const request = async (generation: number) => {
      const done = pool.computeFFT(
        { ...fftParams, clipId: 'clip', channelDataArrays: [] },
        generation
      );
      await channelsGiven();
      for (const w of workers) ackLatestComputeFFT(w);
      await done;
    };
    pool.registerAudioData('clip', markedChannels(2), 48000);
    await request(1);
    pool.registerAudioData(
      'clip',
      [2, 3].map((k) => new Float32Array(64).fill(k + 1)),
      48000
    );
    await request(2);
    pool.registerAudioData('clip', markedChannels(3), 48000);
    await request(3);

    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1], [3], [1]]);
    expect(channelsIn(workers[2], 'register-audio-data')).toEqual([[2]]);
    // Told before it is given the new audio: what it computed from the old goes.
    expect(
      postedMessages(workers[1])
        .filter((m) => m.type !== 'compute-fft')
        .map((m) => m.type)
        .slice(-4)
    ).toEqual([
      'unregister-audio-data',
      'register-audio-data',
      'unregister-audio-data',
      'register-audio-data',
    ]);
  });

  it('audio registered after it was sent with a request: no worker keeps what it computed', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    const sent = pool.computeFFT(
      { ...fftParams, clipId: 'clip', channelDataArrays: markedChannels(2) },
      1
    );
    for (const w of workers) ackComputeFFTs(w);
    await sent;
    pool.registerAudioData('clip', markedChannels(2), 48000);
    expect(postedMessages(workers[1]).map((m) => m.type)).toEqual([
      'compute-fft',
      'unregister-audio-data',
    ]);
  });

  it('the arrays that were registered are not read again: Firefox empties them at a play', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    const channels = markedChannels(3);
    pool.registerAudioData('clip', channels, 48000);
    structuredClone(channels, { transfer: channels.map((arr) => arr.buffer) });
    expect(channels[1]).toHaveLength(0);

    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    await channelsGiven();
    // Worker 2 was added for this request.
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);
    expect(channelsIn(workers[2], 'register-audio-data')).toEqual([[2]]);
    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('worker 0 is asked for the channels before its own computation, once for two requests', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    const params = { ...fftParams, clipId: 'clip', channelDataArrays: [] };
    const both = Promise.all([pool.computeFFT(params, 1), pool.computeFFT(params, 1)]);
    await channelsGiven();
    expect(postedMessages(workers[0]).map((m) => m.type)).toEqual([
      'register-audio-data',
      'read-channel',
      'compute-fft',
      'compute-fft',
    ]);
    expect(postedMessages(workers[1]).map((m) => m.type)).toEqual([
      'unregister-audio-data',
      'register-audio-data',
      'compute-fft',
      'compute-fft',
    ]);
    for (const w of workers) ackComputeFFTs(w);
    await both;
  });

  it.each([
    ['removed', (pool: SpectrogramWorkerApi) => pool.unregisterAudioData('clip')],
    [
      'replaced',
      (pool: SpectrogramWorkerApi) => pool.registerAudioData('clip', markedChannels(2), 48000),
    ],
  ])('audio %s while its channel is read: aborted, and not given', async (_, change) => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    promise.catch(() => {});
    change(pool);
    await channelsGiven();
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
    expect(channelsIn(workers[1], 'compute-fft')).toEqual([]);
    ackComputeFFTs(workers[0]);
    await expect(promise).rejects.toBeInstanceOf(SpectrogramAbortError);
  });

  it.each([
    ['removed', (pool: SpectrogramWorkerApi) => pool.unregisterAudioData('clip')],
    [
      'replaced',
      (pool: SpectrogramWorkerApi) => pool.registerAudioData('clip', markedChannels(2), 48000),
    ],
  ])('audio %s right after a request for channels already given: aborted', async (_, change) => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    const params = { ...fftParams, clipId: 'clip', channelDataArrays: [] };
    const first = pool.computeFFT(params, 1);
    await channelsGiven();
    for (const w of workers) ackLatestComputeFFT(w);
    await first;

    const second = pool.computeFFT(params, 1);
    second.catch(() => {});
    change(pool);
    await channelsGiven();
    // Worker 1 has dropped the clip: a request sent now would find no audio.
    expect(channelsIn(workers[1], 'compute-fft')).toHaveLength(1);
    ackLatestComputeFFT(workers[0]);
    await expect(second).rejects.toBeInstanceOf(SpectrogramAbortError);
  });

  it('a pool terminated while a channel is read rejects, and gives nothing', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    pool.terminate();
    await expect(promise).rejects.toThrow('Worker terminated');
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([]);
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
    await channelsGiven();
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
    await channelsGiven();
    for (const w of workers) ackLatestComputeFFT(w);
    await first;

    change(pool);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);

    const second = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 2);
    await channelsGiven();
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
    // Nothing to drop on a pool that has no worker yet.
    const empty = createSpectrogramWorkerPool(factory, 0);
    expect(() => empty.registerAudioData('clip', [], 48000)).not.toThrow();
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

  it('the audio is handed over to a worker, not cloned on the way', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    const channels = markedChannels(2);
    pool.registerAudioData('clip', channels, 48000);
    const promise = pool.computeFFT({ ...fftParams, clipId: 'clip', channelDataArrays: [] }, 1);
    await channelsGiven();
    for (const w of workers) {
      const [message, transfer] = vi
        .mocked(w.postMessage)
        .mock.calls.find(([m]) => m.type === 'register-audio-data')!;
      expect(transfer).toEqual(message.channelDataArrays.map((arr: Float32Array) => arr.buffer));
    }
    // The page keeps its own.
    const given = vi.mocked(workers[0].postMessage).mock.calls[0][0].channelDataArrays;
    expect(given[0].buffer).not.toBe(channels[0].buffer);
    for (const w of workers) ackComputeFFTs(w);
    await promise;
  });

  it('a mono request that sends its audio starts the first worker of a pool that has none', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 0);
    const promise = pool.computeFFT(
      { ...fftParams, mono: true, clipId: 'clip', channelDataArrays: markedChannels(2) },
      1
    );
    expect(channelsIn(workers[0], 'compute-fft')).toEqual([[0, 1]]);
    ackComputeFFTs(workers[0]);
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

  it('a channel that cannot be read fails the request once the others have ended, not the next one', async () => {
    const { factory, workers } = trackingWorkerFactory();
    const pool = createSpectrogramWorkerPool(factory, 2);
    pool.registerAudioData('clip', markedChannels(2), 48000);
    vi.mocked(workers[0].postMessage).mockImplementationOnce(((msg: { id: string }) => {
      const error = 'Array buffer allocation failed';
      queueMicrotask(() => respondToWorker(workers[0], { id: msg.id, type: 'error', error }));
    }) as Worker['postMessage']);
    const params = { ...fftParams, clipId: 'clip', channelDataArrays: [] };
    const ended = vi.fn();

    const failing = pool.computeFFT(params, 1);
    failing.catch(ended);
    // Channel 0 is under way: nobody would hear of its end if the request were over.
    await channelsGiven();
    expect(ended).not.toHaveBeenCalled();
    ackLatestComputeFFT(workers[0]);
    await expect(failing).rejects.toThrow('Array buffer allocation failed');

    const next = pool.computeFFT(params, 2);
    await channelsGiven();
    for (const w of workers) ackLatestComputeFFT(w);
    await next;
    expect(channelsIn(workers[1], 'register-audio-data')).toEqual([[1]]);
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
