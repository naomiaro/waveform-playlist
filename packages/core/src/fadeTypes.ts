import type { FadeType } from './types';

/**
 * Every fade curve type a `Fade` can name. Frozen. A fade with any other
 * `type` is refused: by the arrangement (engine), and by `<daw-clip>`'s
 * `fade-in-type` / `fade-out-type` and `<daw-editor>`'s clip methods.
 */
export const FADE_TYPES: readonly FadeType[] = Object.freeze([
  'linear',
  'logarithmic',
  'sCurve',
  'exponential',
] as const);

const ALL = new Set<unknown>(FADE_TYPES);

/** True when `value` is one of the `FadeType` strings. */
export function isFadeType(value: unknown): value is FadeType {
  return ALL.has(value);
}
