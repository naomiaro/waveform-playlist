/**
 * Whether a value is a finite number above 0: a rate, a frequency, a zoom, a
 * width. Anything that is not a number (a numeric string included) is not.
 */
export function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}
