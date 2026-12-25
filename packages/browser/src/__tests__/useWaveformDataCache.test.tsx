// @vitest-environment jsdom
//
// #692: worker results are looked up by AudioBuffer during render, and the
// hook's only state is a version counter bumped when a job finishes. A
// `tracks` change over already-generated buffers (every pointer move of a
// trim) must not set state, and must not start the job again.
import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderHook, waitFor, act } from '@testing-library/react';

vi.mock('../workers/peaksWorker', () => ({
  createPeaksWorker: vi.fn(),
}));

import { createPeaksWorker } from '../workers/peaksWorker';
import { useWaveformDataCache } from '../hooks/useWaveformDataCache';

function makeBuffer(length = 48000, sampleRate = 48000): AudioBuffer {
  return {
    length,
    duration: length / sampleRate,
    sampleRate,
    numberOfChannels: 1,
    getChannelData: () => new Float32Array(length),
  } as unknown as AudioBuffer;
}

function makeTrack(trackId: string, clips: Array<{ id: string; audioBuffer?: AudioBuffer }>): any {
  return { id: trackId, clips };
}

interface Deferred {
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
}

function mockWorker() {
  const jobs: Deferred[] = [];
  const worker = {
    generate: vi.fn(
      () =>
        new Promise((resolve, reject) => {
          jobs.push({ resolve, reject });
        })
    ),
    isTerminated: vi.fn(() => false),
    terminate: vi.fn(),
  };
  vi.mocked(createPeaksWorker).mockImplementation(() => worker as any);
  return { worker, jobs };
}

/** The length of the buffer of each job asked for. */
const lengthsOf = (worker: ReturnType<typeof mockWorker>['worker']) =>
  (worker.generate.mock.calls as unknown as [{ length: number }][]).map(([job]) => job.length);

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(createPeaksWorker).mockReset();
});

describe('useWaveformDataCache', () => {
  it('generates once per buffer and bumps the version when the job finishes', async () => {
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();
    const waveformData = { scale: 128 } as any;
    const tracks = [
      makeTrack('t1', [
        { id: 'a', audioBuffer: buffer },
        { id: 'b', audioBuffer: buffer },
      ]),
    ];

    const { result } = renderHook(() => useWaveformDataCache(tracks, 128));
    expect(worker.generate).toHaveBeenCalledTimes(1);
    expect(result.current.getWaveformData(buffer)).toBeUndefined();
    expect(result.current.version).toBe(0);

    await act(async () => {
      jobs[0].resolve(waveformData);
    });

    expect(result.current.getWaveformData(buffer)).toBe(waveformData);
    expect(result.current.version).toBe(1);
  });

  it("makes the peaks at the scale the finest zoom needs in the buffer's samples (#1263)", () => {
    const { worker } = mockWorker();
    const tracks = [
      makeTrack('t1', [
        { id: 'a', audioBuffer: makeBuffer(44100, 44100) },
        { id: 'b', audioBuffer: makeBuffer(48000, 48000) },
      ]),
    ];

    renderHook(() => useWaveformDataCache(tracks, 256, 48000));

    const scales = (worker.generate.mock.calls as unknown as [{ scale: number }][]).map(
      ([job]) => job.scale
    );
    expect(scales).toEqual([235, 256]);
  });

  it.each([
    [0.5, 1],
    [1, 1],
    [1.5, 1],
    [2, 1],
    [2.5, 2],
    [4, 4],
  ])('a finest zoom of %d asks for a scale of %i', (finest, scale) => {
    const { worker } = mockWorker();
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer() }])];
    renderHook(() => useWaveformDataCache(tracks, finest, 48000));
    expect(worker.generate).toHaveBeenCalledWith(expect.objectContaining({ scale }));
  });

  it('makes them again when a finer scale is needed, also after a job asked for before', async () => {
    const { worker, jobs } = mockWorker();
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer() }])];
    const { rerender } = renderHook(({ base, rate }) => useWaveformDataCache(tracks, base, rate), {
      initialProps: { base: 256, rate: 48000 },
    });
    // Still running when the view turns out to be at another rate.
    rerender({ base: 256, rate: 96000 });
    expect(worker.generate).toHaveBeenCalledTimes(1);
    await act(async () => jobs[0].resolve({ scale: 256 }));
    expect(worker.generate).toHaveBeenCalledTimes(2);
    expect(worker.generate).toHaveBeenLastCalledWith(expect.objectContaining({ scale: 128 }));
    await act(async () => jobs[1].resolve({ scale: 128 }));

    // A coarser need is met by what there is.
    rerender({ base: 512, rate: 48000 });
    expect(worker.generate).toHaveBeenCalledTimes(2);
  });

  it('makes them again when the rate changes after the job finished', async () => {
    const { worker, jobs } = mockWorker();
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer() }])];
    const { rerender } = renderHook(({ rate }) => useWaveformDataCache(tracks, 256, rate), {
      initialProps: { rate: 48000 },
    });
    await act(async () => jobs[0].resolve({ scale: 256 }));

    rerender({ rate: 96000 });

    expect(worker.generate).toHaveBeenCalledTimes(2);
  });

  it('asks once for a scale, whatever scale the worker answers with', async () => {
    const { worker, jobs } = mockWorker();
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer(44100, 44100) }])];
    renderHook(() => useWaveformDataCache(tracks, 256, 48000));

    await act(async () => jobs[0].resolve({ scale: 256 }));

    expect(worker.generate).toHaveBeenCalledTimes(1);
  });

  /** Peaks of a clip's own that are 1 s long. */
  const own = (scale: number, rate: number) => ({
    scale,
    sample_rate: rate,
    duration: 1,
    length: rate / scale,
    channels: 1,
  });

  it('generates none for a clip with peaks of its own, however coarse (#1262)', () => {
    const { worker } = mockWorker();
    const tracks = [
      makeTrack('t1', [
        { id: 'a', audioBuffer: makeBuffer(1000), waveformData: own(256, 44100) },
        { id: 'b', audioBuffer: makeBuffer(2000), waveformData: own(512, 48000) },
        { id: 'c', audioBuffer: makeBuffer(3000) },
        // Numbers that cannot be used are no peaks.
        { id: 'd', audioBuffer: makeBuffer(4000), waveformData: own(256, NaN) },
        { id: 'e', audioBuffer: makeBuffer(5000), waveformData: own(NaN, 48000) },
        { id: 'f', audioBuffer: makeBuffer(6000), waveformData: null },
      ] as any),
    ];

    renderHook(() => useWaveformDataCache(tracks, 128, 48000));

    expect(lengthsOf(worker)).toEqual([3000, 4000, 5000, 6000]);
  });

  it('with regeneratePeaks for own peaks at another rate, once per buffer (#1262)', () => {
    const { worker } = mockWorker();
    const shared = makeBuffer(1000);
    const tracks = [
      makeTrack('t1', [
        { id: 'a', audioBuffer: shared, waveformData: own(64, 44100) },
        { id: 'b', audioBuffer: shared, waveformData: own(64, 44100) },
        { id: 'c', audioBuffer: makeBuffer(2000), waveformData: own(64, 48000) },
        { id: 'd', waveformData: own(64, 44100) },
      ] as any),
    ];
    const { rerender } = renderHook(
      ({ regeneratePeaks }) => useWaveformDataCache(tracks, 256, 48000, { regeneratePeaks }),
      { initialProps: { regeneratePeaks: false } }
    );
    expect(worker.generate).not.toHaveBeenCalled();

    for (const regeneratePeaks of [true, false, true]) rerender({ regeneratePeaks });
    expect(lengthsOf(worker)).toEqual([1000]);
  });

  it('with regeneratePeaks at the zoom that own peaks do not reach, and not before (#1262)', () => {
    const { worker } = mockWorker();
    const waveformData = own(256, 48000);
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer(), waveformData }] as any)];
    const { rerender } = renderHook(
      ({ samplesPerPixel }) =>
        useWaveformDataCache(tracks, 128, 48000, { regeneratePeaks: true, samplesPerPixel }),
      { initialProps: { samplesPerPixel: 1024 } }
    );
    rerender({ samplesPerPixel: 256 });
    expect(worker.generate).not.toHaveBeenCalled();
    rerender({ samplesPerPixel: 128 });
    expect(worker.generate).toHaveBeenCalledTimes(1);
    expect(worker.generate).toHaveBeenCalledWith(expect.objectContaining({ scale: 128 }));
  });

  it("without the view's rate own peaks are taken to be at it", () => {
    const { worker } = mockWorker();
    const waveformData = own(256, 44100);
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: makeBuffer(), waveformData }] as any)];
    renderHook(() => useWaveformDataCache(tracks, 256, undefined, { regeneratePeaks: true }));
    expect(worker.generate).not.toHaveBeenCalled();
  });

  it('does not set state or regenerate when tracks change over generated buffers', async () => {
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();
    let renderCount = 0;

    const { result, rerender } = renderHook(
      ({ tracks }) => {
        renderCount++;
        return useWaveformDataCache(tracks, 128);
      },
      { initialProps: { tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])] } }
    );
    await act(async () => {
      jobs[0].resolve({ scale: 128 });
    });
    const getter = result.current.getWaveformData;
    const rendersBefore = renderCount;

    // A trim: same buffer, new clip and track objects, plus a split-off clip.
    rerender({
      tracks: [
        makeTrack('t1', [
          { id: 'a', audioBuffer: buffer },
          { id: 'a2', audioBuffer: buffer },
        ]),
      ],
    });

    expect(renderCount).toBe(rendersBefore + 1);
    expect(result.current.version).toBe(1);
    expect(result.current.getWaveformData).toBe(getter);
    expect(worker.generate).toHaveBeenCalledTimes(1);
  });

  it('keeps a running job across a tracks change instead of starting it again', async () => {
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();
    const waveformData = { scale: 128 } as any;

    const { result, rerender } = renderHook(({ tracks }) => useWaveformDataCache(tracks, 128), {
      initialProps: { tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])] },
    });
    rerender({
      tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }]), makeTrack('t2', [])],
    });
    expect(worker.generate).toHaveBeenCalledTimes(1);

    await act(async () => {
      jobs[0].resolve(waveformData);
    });
    expect(result.current.getWaveformData(buffer)).toBe(waveformData);
    expect(result.current.version).toBe(1);
  });

  it('retries a failed buffer on the next tracks change', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();

    const { rerender } = renderHook(({ tracks }) => useWaveformDataCache(tracks, 128), {
      initialProps: { tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])] },
    });
    await act(async () => {
      jobs[0].reject(new Error('boom'));
    });
    expect(console.warn).toHaveBeenCalledTimes(1);

    rerender({ tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])] });
    await waitFor(() => expect(worker.generate).toHaveBeenCalledTimes(2));
  });

  // A buffer whose generation can never succeed (a CSP that blocks blob
  // workers, a buffer that crashes the worker) was started again on every
  // `tracks` change, i.e. on every pointer move of a trim, copying its channel
  // data each time.
  it('gives up on a buffer after three failed attempts', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();
    const tracksOf = () => [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])];

    const { rerender } = renderHook(({ tracks }) => useWaveformDataCache(tracks, 128), {
      initialProps: { tracks: tracksOf() },
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      await waitFor(() => expect(worker.generate).toHaveBeenCalledTimes(attempt + 1));
      await act(async () => {
        jobs[attempt].reject(new Error('boom'));
      });
      rerender({ tracks: tracksOf() });
    }

    for (let i = 0; i < 5; i++) rerender({ tracks: tracksOf() });
    await act(async () => {});

    expect(worker.generate).toHaveBeenCalledTimes(3);
    expect(vi.mocked(console.warn).mock.lastCall?.[0]).toMatch(/giving up/i);
  });

  it('a failure on one buffer does not stop another from being generated', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { worker, jobs } = mockWorker();
    const bad = makeBuffer();
    const good = makeBuffer();

    const { rerender } = renderHook(({ tracks }) => useWaveformDataCache(tracks, 128), {
      initialProps: { tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: bad }])] },
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      await waitFor(() => expect(worker.generate).toHaveBeenCalledTimes(attempt + 1));
      await act(async () => {
        jobs[attempt].reject(new Error('boom'));
      });
      rerender({ tracks: [makeTrack('t1', [{ id: 'a', audioBuffer: bad }])] });
    }

    rerender({
      tracks: [
        makeTrack('t1', [
          { id: 'a', audioBuffer: bad },
          { id: 'b', audioBuffer: good },
        ]),
      ],
    });
    await waitFor(() => expect(worker.generate).toHaveBeenCalledTimes(4));
  });

  it('under StrictMode ends up with one live job, and its result bumps the version', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Like the real worker: terminate() rejects the jobs still pending.
    const workers: Array<{ jobs: Deferred[]; terminated: boolean }> = [];
    vi.mocked(createPeaksWorker).mockImplementation(() => {
      const state = { jobs: [] as Deferred[], terminated: false };
      workers.push(state);
      return {
        generate: () =>
          new Promise((resolve, reject) => {
            state.jobs.push({ resolve, reject });
          }),
        isTerminated: () => state.terminated,
        terminate: () => {
          state.terminated = true;
          for (const job of state.jobs) job.reject(new Error('Worker terminated'));
        },
      } as any;
    });
    const buffer = makeBuffer();
    const waveformData = { scale: 128 } as any;
    const tracks = [makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])];

    const { result } = renderHook(() => useWaveformDataCache(tracks, 128), {
      wrapper: React.StrictMode,
    });
    await act(async () => {});

    // First mount's worker was terminated by the simulated unmount; the
    // remount started the job again on a second worker.
    expect(workers).toHaveLength(2);
    expect(workers[0].terminated).toBe(true);
    expect(workers[1].terminated).toBe(false);
    expect(workers[1].jobs).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();

    await act(async () => {
      workers[1].jobs[0].resolve(waveformData);
    });
    expect(result.current.getWaveformData(buffer)).toBe(waveformData);
    expect(result.current.version).toBe(1);
  });

  it('does not set state or warn for a job that settles after unmount', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { worker, jobs } = mockWorker();
    const buffer = makeBuffer();

    const { unmount } = renderHook(() =>
      useWaveformDataCache([makeTrack('t1', [{ id: 'a', audioBuffer: buffer }])], 128)
    );
    unmount();
    expect(worker.terminate).toHaveBeenCalled();

    await act(async () => {
      jobs[0].reject(new Error('Worker terminated'));
    });
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
