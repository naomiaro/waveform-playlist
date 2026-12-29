import type { SpectrogramConfig } from './types/spectrogram';

/**
 * The config a track's spectrogram is drawn with, in both editors: the fields
 * the track gives, and the shared config for those it does not (`null` and
 * `undefined` are not given). A track that gives an `fftSize` and no `hopSize`
 * does not take the shared one, which was chosen for another FFT size: it is
 * drawn at a quarter of its own, as without any.
 */
export function trackSpectrogramConfig(
  shared: SpectrogramConfig | null | undefined,
  own: SpectrogramConfig | null | undefined
): SpectrogramConfig {
  const config = { ...given(shared), ...given(own) };
  if (own?.fftSize == null || own.hopSize != null) return config;
  const { hopSize: _ofAnotherSize, ...rest } = config;
  return rest;
}

const given = (config: SpectrogramConfig | null | undefined): SpectrogramConfig =>
  Object.fromEntries(Object.entries(config ?? {}).filter(([, value]) => value != null));
