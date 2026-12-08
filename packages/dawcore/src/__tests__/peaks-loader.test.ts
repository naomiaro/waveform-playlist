import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createFetchQueue,
  MAX_CONCURRENT_PEAKS_FETCHES,
  yieldToNextTask,
} from '../interactions/peaks-loader';
import { makeFakeAdapter, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('createFetchQueue', () => {
  it('caps concurrent tasks and drains waiters in FIFO order', async () => {
    const queue = createFetchQueue(2);
    const started: number[] = [];
    const resolvers: Array<() => void> = [];
    let inFlight = 0;
    let maxInFlight = 0;

    const run = (id: number) =>
      queue.run(
        () =>
          new Promise<number>((resolve) => {
            started.push(id);
            inFlight++;
            maxInFlight = Math.max(maxInFlight, inFlight);
            resolvers.push(() => {
              inFlight--;
              resolve(id);
            });
          })
      );

    const p1 = run(1);
    const p2 = run(2);
    const p3 = run(3);
    const p4 = run(4);

    expect(started).toEqual([1, 2]);
    expect(maxInFlight).toBe(2);

    resolvers[0]();
    await expect(p1).resolves.toBe(1);
    expect(started).toEqual([1, 2, 3]);
    expect(maxInFlight).toBe(2);

    resolvers[1]();
    await expect(p2).resolves.toBe(2);
    expect(started).toEqual([1, 2, 3, 4]);

    resolvers[2]();
    resolvers[3]();
    await expect(Promise.all([p3, p4])).resolves.toEqual([3, 4]);
  });

  it('rejects queued waiters immediately when aborted without consuming a slot', async () => {
    const queue = createFetchQueue(1);
    let releaseFirst!: () => void;
    const first = queue.run(
      () =>
        new Promise<void>((resolve) => {
          releaseFirst = resolve;
        })
    );

    const controller = new AbortController();
    const reason = new DOMException('aborted', 'AbortError');
    const secondFn = vi.fn(async () => 'second');
    const second = queue.run(secondFn, controller.signal);

    const third = queue.run(async () => 'third');

    controller.abort(reason);
    await expect(second).rejects.toBe(reason);
    expect(secondFn).not.toHaveBeenCalled();

    releaseFirst();
    await first;
    await expect(third).resolves.toBe('third');
  });
});

describe('yieldToNextTask', () => {
  it('rejects if aborted before the macrotask runs', async () => {
    const controller = new AbortController();
    const reason = new DOMException('aborted', 'AbortError');
    const yielded = yieldToNextTask(controller.signal);
    controller.abort(reason);
    await expect(yielded).rejects.toBe(reason);
  });
});

describe('daw-editor peaks fetch scheduling (#1151)', () => {
  it('starts audio fetches before peaks fetches and caps concurrent peaks fetches', async () => {
    const fake = makeFakeAdapter();
    const requestedOrder: string[] = [];
    let activePeaks = 0;
    let maxActivePeaks = 0;
    const peakResolvers: Array<() => void> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn((url: string, init?: RequestInit) => {
        const s = String(url);
        requestedOrder.push(s);
        if (s.endsWith('.dat')) {
          activePeaks++;
          maxActivePeaks = Math.max(maxActivePeaks, activePeaks);
          return new Promise<Response>((resolve, reject) => {
            init?.signal?.addEventListener('abort', () => {
              activePeaks--;
              reject(init.signal!.reason);
            });
            peakResolvers.push(() => {
              activePeaks--;
              resolve(new Response(new Uint8Array(8), { status: 404, statusText: 'Not Found' }));
            });
          });
        }
        return Promise.resolve(new Response(new ArrayBuffer(8), { status: 200 }));
      })
    );

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const tracks = Array.from({ length: 6 }, (_, i) => {
      const n = i + 1;
      return `<daw-track name="T${n}"><daw-clip src="/audio-${n}.wav" peaks-src="/peaks-${n}.dat" duration="2"></daw-clip></daw-track>`;
    }).join('');

    const editor = await mountEditor({
      adapter: fake.adapter,
      html: tracks,
      before: (e) => stubPeakPipeline(e),
    });
    await tick(6);

    const audioCount = requestedOrder.filter((u) => u.endsWith('.wav')).length;
    const firstPeakIndex = requestedOrder.findIndex((u) => u.endsWith('.dat'));
    expect(audioCount).toBe(6);
    expect(firstPeakIndex).toBeGreaterThanOrEqual(6);
    expect(maxActivePeaks).toBe(MAX_CONCURRENT_PEAKS_FETCHES);

    // Swap arrangement to abort queued and in-flight peaks cleanly.
    (editor as unknown as { arrangement: null }).arrangement = null;
    await tick(3);
    expect(warn.mock.calls.some(([m]) => /peaks/i.test(String(m)))).toBe(false);
    while (peakResolvers.length > 0) peakResolvers.shift()!();
  });
});
