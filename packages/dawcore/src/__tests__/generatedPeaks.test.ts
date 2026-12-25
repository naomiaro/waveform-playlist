// Core's store of generated peaks, over the real `waveform-data` (which core does
// not have): base ones that stay, finer ones that go (#1262).
import { describe, it, expect } from 'vitest';
import WaveformData from 'waveform-data';
import { GeneratedPeaks } from '@waveform-playlist/core';

const BASE = 128;
const audio = () => ({}) as AudioBuffer;

/** 1024 samples whose peak in each bin is the number of its last sample. */
function peaksAt(scale: number): WaveformData {
  const length = 1024 / scale;
  return WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: 48000,
    samples_per_pixel: scale,
    bits: 16,
    length,
    data: Array.from({ length: length * 2 }, (_, i) => {
      const last = ((i >> 1) + 1) * scale - 1;
      return i % 2 ? last : -last;
    }),
  });
}

/** Free the finer peaks of every buffer but these. */
function free(store: GeneratedPeaks<WaveformData>, needed: AudioBuffer[]) {
  store.releaseFineAtRest(() => needed);
  store.releaseFineNow();
}

describe('GeneratedPeaks', () => {
  it('gives a zoom the base ones serve those, also beside finer ones', () => {
    const store = new GeneratedPeaks<WaveformData>(BASE);
    const a = audio();
    const [base, fine] = [peaksAt(BASE), peaksAt(4)];
    store.set(a, base);
    expect(store.at(a, 64)).toBeUndefined();
    expect(store.has(a)).toBe(true);
    store.set(a, fine);
    expect(store.at(a, BASE)).toBe(base);
    expect(store.at(a, 64)).toBe(fine);
    expect(store.at(a, 4)).toBe(fine);
    expect(store.at(a, 2)).toBeUndefined();
  });

  it('makes the base ones from finer ones, once, the same as the worker would', () => {
    const store = new GeneratedPeaks<WaveformData>(BASE);
    const a = audio();
    store.set(a, peaksAt(4));
    const base = store.at(a, BASE)!;
    expect(base.scale).toBe(BASE);
    expect(base.channel(0).max_array()).toEqual(peaksAt(BASE).channel(0).max_array());
    expect(base.channel(0).min_array()).toEqual(peaksAt(BASE).channel(0).min_array());
    expect(store.at(a, BASE)).toBe(base);
    free(store, []);
    expect(store.at(a, BASE)).toBe(base);
  });

  it('frees the finer ones of every buffer but those named', () => {
    const store = new GeneratedPeaks<WaveformData>(BASE);
    const [a, b, c] = [audio(), audio(), audio()];
    const fine = peaksAt(4);
    store.set(a, fine);
    store.set(b, peaksAt(4));
    free(store, [a, c]);
    expect(store.at(a, 4)).toBe(fine);
    expect(store.has(b)).toBe(false);
    free(store, [c]);
    expect(store.has(a)).toBe(false);
  });

  it('takes an answer coarser than asked for what it was asked for', () => {
    const store = new GeneratedPeaks<WaveformData>(BASE);
    const a = audio();
    const coarse = peaksAt(256);
    store.set(a, coarse, 32);
    expect(store.at(a, 32)).toBe(coarse);
    expect(store.at(a, BASE)).toBe(coarse);
  });
});
