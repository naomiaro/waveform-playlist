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

/**
 * What a track has to give so that {@link trackSpectrogramConfig} draws it
 * with `config`: the fields that differ from the shared config, so that it
 * follows the shared one for the rest. A field `config` leaves out is the
 * shared one's.
 */
export function ownSpectrogramConfig(
  shared: SpectrogramConfig | null | undefined,
  config: SpectrogramConfig
): SpectrogramConfig {
  const common = given(shared);
  const wanted = given(config);
  const own = Object.fromEntries(
    Object.entries(wanted).filter(([key, value]) => value !== common[key as keyof typeof common])
  ) as SpectrogramConfig;
  // An FFT size of its own keeps the shared hop size out, so the two go together.
  if (own.fftSize !== undefined && wanted.hopSize !== undefined) {
    return { ...own, hopSize: wanted.hopSize };
  }
  if (common.hopSize !== undefined && wanted.hopSize === undefined && wanted.fftSize) {
    return { ...own, fftSize: wanted.fftSize };
  }
  return own;
}

/** Whether two configs give the same fields; `null` and `undefined` are not given, nor is a config that is. */
export function isSameSpectrogramConfig(
  a: SpectrogramConfig | null | undefined,
  b: SpectrogramConfig | null | undefined
): boolean {
  const [left, right] = [given(a), given(b)];
  const keys = Object.keys({ ...left, ...right }) as (keyof SpectrogramConfig)[];
  return keys.every((key) => left[key] === right[key]);
}

const given = (config: SpectrogramConfig | null | undefined): SpectrogramConfig =>
  Object.fromEntries(Object.entries(config ?? {}).filter(([, value]) => value != null));
