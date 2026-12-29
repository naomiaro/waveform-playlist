import { describe, expect, it } from 'vitest';
import { ownSpectrogramConfig, trackSpectrogramConfig } from '../spectrogramSettings';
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

describe('ownSpectrogramConfig', () => {
  const shared = { fftSize: 2048, hopSize: 300, minFrequency: 200, gainDb: 30 } as const;

  it('is the fields that differ from the shared config', () => {
    expect(ownSpectrogramConfig(shared, { ...shared, rangeDb: 60, gainDb: 5 })).toStrictEqual({
      gainDb: 5,
      rangeDb: 60,
    });
    expect(ownSpectrogramConfig(shared, shared)).toStrictEqual({});
    expect(ownSpectrogramConfig(null, { gainDb: 5 })).toStrictEqual({ gainDb: 5 });
  });

  it('leaves out a field that is not given, which is then the shared one', () => {
    const { gainDb: _, ...rest } = shared;
    expect(ownSpectrogramConfig(shared, rest)).toStrictEqual({});
    const undefinedGain = { ...shared, gainDb: undefined };
    expect(ownSpectrogramConfig(shared, undefinedGain)).toStrictEqual({});
  });

  it('keeps an FFT size and its hop size together', () => {
    // The hop size is the shared one, which another FFT size would not take.
    const sameHop = { ...shared, fftSize: 512 } as const;
    expect(ownSpectrogramConfig(shared, sameHop)).toStrictEqual({ fftSize: 512, hopSize: 300 });
    // No hop size, with the shared FFT size: only an FFT size of its own says so.
    const { hopSize: _, ...noHop } = shared;
    expect(ownSpectrogramConfig(shared, noHop)).toStrictEqual({ fftSize: 2048 });
  });

  it('gives no FFT size where neither config has a hop size', () => {
    const config = { fftSize: 2048, gainDb: 5 } as const;
    expect(ownSpectrogramConfig({ fftSize: 2048 }, config)).toStrictEqual({ gainDb: 5 });
  });

  it('gives back what the track is drawn with, for any two configs', () => {
    const sizes = [undefined, 512, 2048] as const;
    const values = [undefined, 0, 128, 512];
    const configs: SpectrogramConfig[] = sizes.flatMap((fftSize) =>
      values.flatMap((hopSize) => values.map((gainDb) => ({ fftSize, hopSize, gainDb })))
    );
    for (const common of configs) {
      for (const track of configs) {
        const drawn = trackSpectrogramConfig(common, track);
        const own = ownSpectrogramConfig(common, drawn);
        expect(trackSpectrogramConfig(common, own)).toStrictEqual(drawn);
      }
    }
  });
});
