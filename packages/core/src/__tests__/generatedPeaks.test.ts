// How fine peaks are generated for a zoom, and when the finer ones are freed
// (#1262). The store over the real `waveform-data` is tested in dawcore.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { GeneratedPeaks, type ResampledPeaks } from '../generatedPeaks';

interface Peaks extends ResampledPeaks<Peaks> {
  readonly scale: number;
}
const peaks = (scale: number): Peaks => ({ scale, resample: (to) => peaks(to.scale) });

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

describe('GeneratedPeaks', () => {
  it.each([
    [1024, 128],
    [128, 128],
    [127, 64],
    [40, 32],
    [3, 2],
    [2, 1],
    [0.5, 1],
  ])('a zoom of %d is made at a scale of %i', (zoom, scale) => {
    expect(new GeneratedPeaks<Peaks>().scaleFor(zoom, 48000, 48000)).toBe(scale);
  });

  it('counts the scale in the samples of the peaks', () => {
    expect(new GeneratedPeaks<Peaks>().scaleFor(128, 48000, 44100)).toBe(64);
  });

  it('frees after 2 s without another call, by what is needed then', () => {
    const store = new GeneratedPeaks<Peaks>();
    const [a, b] = [{} as AudioBuffer, {} as AudioBuffer];
    for (const audio of [a, b]) store.set(audio, peaks(1));
    let needed = [a, b];
    store.releaseFineAtRest(() => needed);
    vi.advanceTimersByTime(1999);
    store.releaseFineAtRest(() => needed);
    vi.advanceTimersByTime(1999);
    needed = [a];
    expect(store.has(b)).toBe(true);
    vi.advanceTimersByTime(1);
    expect([store.has(a), store.has(b)]).toEqual([true, false]);
  });

  it('waits for nothing when there are no finer ones', () => {
    const store = new GeneratedPeaks<Peaks>();
    store.set({} as AudioBuffer, peaks(128));
    store.releaseFineAtRest(() => []);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('frees at once only what a running wait would', () => {
    const store = new GeneratedPeaks<Peaks>();
    const audio = {} as AudioBuffer;
    store.set(audio, peaks(1));
    store.releaseFineNow();
    expect(store.has(audio)).toBe(true);
    store.releaseFineAtRest(() => []);
    store.releaseFineNow();
    expect(store.has(audio)).toBe(false);
    expect(vi.getTimerCount()).toBe(0);
  });
});
