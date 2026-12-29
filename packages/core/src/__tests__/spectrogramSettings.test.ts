import { describe, expect, it } from 'vitest';
import { trackSpectrogramConfig } from '../spectrogramSettings';
import type { SpectrogramConfig } from '../types/spectrogram';

describe('trackSpectrogramConfig', () => {
  const shared = { fftSize: 2048, hopSize: 512, frequencyScale: 'linear', gainDb: 10 } as const;

  it("takes the track's fields, and the shared ones for the rest", () => {
    expect(trackSpectrogramConfig(shared, { gainDb: 0, minFrequency: 80 })).toEqual({
      ...shared,
      gainDb: 0,
      minFrequency: 80,
    });
  });

  it('is the shared config for a track without one, and a config of its own without a shared one', () => {
    expect(trackSpectrogramConfig(shared, null)).toEqual(shared);
    expect(trackSpectrogramConfig(shared, undefined)).toEqual(shared);
    expect(trackSpectrogramConfig(null, { gainDb: 3 })).toEqual({ gainDb: 3 });
    expect(trackSpectrogramConfig(undefined, undefined)).toEqual({});
  });

  it('takes undefined and null as not given, in either config', () => {
    const own = { gainDb: undefined, frequencyScale: null } as unknown as SpectrogramConfig;
    expect(trackSpectrogramConfig({ ...shared, rangeDb: undefined }, own)).toStrictEqual(shared);
  });

  it('leaves the shared hop size out for a track with an FFT size of its own', () => {
    const { hopSize: _, ...rest } = shared;
    expect(trackSpectrogramConfig(shared, { fftSize: 256 })).toStrictEqual({
      ...rest,
      fftSize: 256,
    });
    expect(trackSpectrogramConfig(shared, { fftSize: 256, hopSize: 64 }).hopSize).toBe(64);
    expect(trackSpectrogramConfig(shared, { hopSize: 128 }).hopSize).toBe(128);
  });
});
