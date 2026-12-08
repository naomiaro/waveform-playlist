/**
 * The arrangement's two limits on a source that is loading (#840):
 * `sourceTimeout`, a total time the arrangement enforces around any
 * `loadSource` (off unless set), and `sourceStallTimeout`, which it hands to
 * `loadSource` (30 seconds unless set; the default loader applies it).
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, ClipSource, LoadingClip } from '@waveform-playlist/core';
import { attachDecodeContext, createArrangement } from '../index';
import type { Arrangement, CreateArrangementOptions, LoadSource } from '../index';

const fakeBuffer = (seconds = 4): AudioBuffer =>
  ({
    sampleRate: 48000,
    length: seconds * 48000,
    duration: seconds,
    numberOfChannels: 1,
  }) as AudioBuffer;

const loading = (id: string, src: ClipSource) =>
  ({ id, src, start: 0, duration: 1 }) as LoadingClip;

function track(id: string, clips: ArrangementTrack['clips']) {
  return { ...createTrack({ name: id, clips: [] }), id, clips } as ArrangementTrack;
}

type LoadContext = Parameters<LoadSource>[1];
interface PendingLoad {
  src: ClipSource;
  context: LoadContext;
  resolve(buffer: AudioBuffer): void;
  reject(error: unknown): void;
}

/** A `loadSource` that ignores its signal and keeps every call pending until the test settles it. */
function fakeLoads() {
  const calls: PendingLoad[] = [];
  const loadSource: LoadSource = (src, context) =>
    new Promise<AudioBuffer>((resolve, reject) => {
      calls.push({ src, context, resolve, reject });
    });
  return { calls, loadSource };
}

const CONTEXT = { fake: 'decode context' } as unknown as BaseAudioContext;
const attach = (arrangement: Arrangement) => attachDecodeContext(arrangement, async () => CONTEXT);
const advance = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const stateOf = (arrangement: Arrangement, src: ClipSource) =>
  arrangement.sources.getSnapshot().sources.get(src);

const SRC = 'https://x.test/a.mp3?token=secret';

async function setup(options: CreateArrangementOptions = {}, attached = true) {
  const loads = fakeLoads();
  const arrangement = createArrangement({
    tracks: [track('t1', [loading('c1', SRC)])],
    loadSource: loads.loadSource,
    ...options,
  });
  const detach = attached ? attach(arrangement) : undefined;
  await advance(0);
  return { arrangement, loads, detach };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('createArrangement: the two limits are checked when the arrangement is made', () => {
  it.each([
    ['sourceTimeout', 0, RangeError, /sourceTimeout must be > 0, got 0/],
    ['sourceTimeout', -5, RangeError, /sourceTimeout must be > 0, got -5/],
    ['sourceTimeout', NaN, TypeError, /sourceTimeout must be a number of milliseconds/],
    ['sourceTimeout', '5000', TypeError, /sourceTimeout must be a number of milliseconds/],
    ['sourceStallTimeout', 0, RangeError, /sourceStallTimeout must be > 0, got 0/],
    ['sourceStallTimeout', NaN, TypeError, /sourceStallTimeout must be a number of milliseconds/],
  ] as Array<[string, unknown, ErrorConstructor, RegExp]>)(
    '%s: %s throws',
    (name, value, type, message) => {
      const make = () => createArrangement({ [name]: value } as CreateArrangementOptions);
      expect(make).toThrow(type);
      expect(make).toThrow(message);
    }
  );

  it.each([
    ['Infinity', Infinity],
    ['null', null],
    ['undefined', undefined],
    ['a fraction of a millisecond', 0.5],
  ])('accepts %s for both', (_name, value) => {
    expect(() =>
      createArrangement({
        sourceTimeout: value,
        sourceStallTimeout: value,
      } as CreateArrangementOptions)
    ).not.toThrow();
  });
});

describe('sourceTimeout: a total time per load', () => {
  it('is off by default: a load may take any time', async () => {
    const { arrangement, loads } = await setup();
    expect(vi.getTimerCount()).toBe(0);
    await advance(24 * 60 * 60 * 1000);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    expect(loads.calls[0].context.signal.aborted).toBe(false);
  });

  it.each([
    ['Infinity', Infinity],
    ['null', null],
  ])('is off for %s', async (_name, sourceTimeout) => {
    const { arrangement } = await setup({ sourceTimeout } as CreateArrangementOptions);
    expect(vi.getTimerCount()).toBe(0);
    await advance(60 * 60 * 1000);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
  });

  it('fails a load that ignores its signal, and aborts that signal with the same error', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 });
    await advance(4999);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    expect(loads.calls[0].context.signal.aborted).toBe(false);

    await advance(1);
    const state = stateOf(arrangement, SRC);
    expect(state?.status).toBe('failed');
    expect(state?.error).toMatchObject({
      name: 'TimeoutError',
      message: 'Loading https://x.test/a.mp3 took longer than 5 s',
    });
    expect(loads.calls[0].context.signal.aborted).toBe(true);
    // The very object, not a wrapped copy: an Error, so its name survives everywhere.
    expect(loads.calls[0].context.signal.reason).toBe(state?.error);
    expect(state?.error).toBeInstanceOf(Error);
    const value = arrangement.sources.getSnapshot();
    expect(value.pendingCount).toBe(0);
    expect(value.failedCount).toBe(1);
    expect(value.isLoading).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('fails a load that honours its signal by rejecting with the reason', async () => {
    const loadSource: LoadSource = (_src, { signal }) =>
      new Promise<AudioBuffer>((_resolve, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      });
    const { arrangement } = await setup({ sourceTimeout: 2000, loadSource });
    await advance(2000);
    expect(stateOf(arrangement, SRC)).toMatchObject({
      status: 'failed',
      error: { name: 'TimeoutError' },
    });
  });

  it('a load that settles after its time is up changes nothing', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 1000 });
    await advance(1000);
    const failed = stateOf(arrangement, SRC);
    loads.calls[0].resolve(fakeBuffer());
    await advance(0);
    expect(stateOf(arrangement, SRC)).toBe(failed);
    expect(arrangement.getTracks()[0].clips[0]).not.toHaveProperty('audioBuffer');
  });

  it('a load that finishes in time is loaded and leaves no timer', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 });
    await advance(4000);
    loads.calls[0].resolve(fakeBuffer());
    await advance(0);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'loaded' });
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'loaded' });
  });

  it('a load that fails by itself keeps its own error and leaves no timer', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 });
    const error = new Error('404');
    loads.calls[0].reject(error);
    await advance(0);
    expect(stateOf(arrangement, SRC)?.error).toBe(error);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('a loadSource that throws at once fails the source with its error and leaves no timer', async () => {
    const error = new Error('cannot even start');
    const { arrangement } = await setup({
      sourceTimeout: 5000,
      loadSource: () => {
        throw error;
      },
    });
    expect(stateOf(arrangement, SRC)).toMatchObject({ status: 'failed' });
    expect(stateOf(arrangement, SRC)?.error).toBe(error);
    expect(vi.getTimerCount()).toBe(0);
    await advance(10_000);
    expect(stateOf(arrangement, SRC)?.error).toBe(error);
  });

  it('does not count the wait for a decode context', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 }, false);
    await advance(60_000);
    expect(loads.calls).toHaveLength(0);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });

    attach(arrangement);
    await advance(0);
    expect(loads.calls).toHaveLength(1);
    await advance(4999);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    await advance(1);
    expect(stateOf(arrangement, SRC)?.status).toBe('failed');
  });

  it('retry starts the load again with its whole time', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 });
    await advance(5000);
    expect(stateOf(arrangement, SRC)?.status).toBe('failed');

    arrangement.retry(SRC);
    await advance(0);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    expect(loads.calls).toHaveLength(2);
    expect(loads.calls[1].context.signal.aborted).toBe(false);
    await advance(4999);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    loads.calls[1].resolve(fakeBuffer());
    await advance(0);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'loaded' });
  });

  it('a load the context was taken from is not failed: it stays pending and the next attach restarts its time', async () => {
    const { arrangement, loads, detach } = await setup({ sourceTimeout: 5000 });
    await advance(3000);
    detach?.();
    await advance(0);
    expect(loads.calls[0].context.signal.aborted).toBe(true);
    expect(loads.calls[0].context.signal.reason).toMatchObject({ name: 'AbortError' });
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });

    attach(arrangement);
    await advance(4999);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
    await advance(1);
    expect(stateOf(arrangement, SRC)?.status).toBe('failed');
  });

  it('a source that is no longer wanted leaves no timer and no entry', async () => {
    const { arrangement, loads } = await setup({ sourceTimeout: 5000 });
    arrangement.setTracks([]);
    await advance(0);
    expect(loads.calls[0].context.signal.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await advance(60_000);
    expect(stateOf(arrangement, SRC)).toBeUndefined();
  });

  it('times each source by itself', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('t1', [loading('c1', 'a.mp3')])],
      loadSource: loads.loadSource,
      sourceTimeout: 5000,
    });
    attach(arrangement);
    await advance(3000);
    arrangement.addTrack(track('t2', [loading('c2', 'b.mp3')]));
    await advance(2000);
    expect(stateOf(arrangement, 'a.mp3')?.status).toBe('failed');
    expect(stateOf(arrangement, 'b.mp3')).toEqual({ status: 'pending' });
    await advance(3000);
    expect(stateOf(arrangement, 'b.mp3')?.status).toBe('failed');
  });

  it('names a File by its name and never echoes a blob: URL', async () => {
    const file = new File(['x'], 'take 1.wav');
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('t1', [loading('c1', file)]), track('t2', [loading('c2', 'blob:abc-123')])],
      loadSource: loads.loadSource,
      sourceTimeout: 500,
    });
    attach(arrangement);
    await advance(500);
    expect(stateOf(arrangement, file)?.error?.message).toBe(
      'Loading take 1.wav took longer than 0.5 s'
    );
    expect(stateOf(arrangement, 'blob:abc-123')?.error?.message).toBe(
      'Loading blob: URL took longer than 0.5 s'
    );
  });
});

describe('createArrangement(null) (#1074)', () => {
  it('takes null options as options not given: the defaults', () => {
    const made = createArrangement(null as unknown as CreateArrangementOptions);
    expect(made.getTracks()).toEqual([]);
    expect(made.undoLimit).toBe(100);
  });
});

describe('sourceStallTimeout: handed to loadSource', () => {
  it('is 30 seconds by default', async () => {
    const { loads } = await setup();
    expect(loads.calls[0].context.stallTimeout).toBe(30_000);
    expect(loads.calls[0].context.audioContext).toBe(CONTEXT);
  });

  it.each([
    ['a number', 1000, 1000],
    ['Infinity', Infinity, Infinity],
    ['null', null, 30_000],
  ])('is what the arrangement was made with: %s', async (_name, sourceStallTimeout, expected) => {
    const { loads } = await setup({ sourceStallTimeout } as CreateArrangementOptions);
    expect(loads.calls[0].context.stallTimeout).toBe(expected);
  });

  it('is handed over beside a sourceTimeout too', async () => {
    const { loads } = await setup({ sourceTimeout: 5000, sourceStallTimeout: 1000 });
    expect(loads.calls[0].context.stallTimeout).toBe(1000);
    expect(loads.calls[0].context.audioContext).toBe(CONTEXT);
  });

  it('is not enforced by the arrangement: a custom loadSource may take any time', async () => {
    const { arrangement } = await setup({ sourceStallTimeout: 1000 });
    expect(vi.getTimerCount()).toBe(0);
    await advance(60 * 60 * 1000);
    expect(stateOf(arrangement, SRC)).toEqual({ status: 'pending' });
  });
});
