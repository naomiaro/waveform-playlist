/**
 * A non-negative decimal number with nothing around it: `5`, `1.5`, `1.`, `.5`.
 * Each string has one way to match (the point is not optional inside the
 * digits), so a long digit string that fails is refused in linear time.
 */
const DECIMAL = /^(\d+(\.\d*)?|\.\d+)$/;
/** A whole number of hours or minutes. */
const WHOLE = /^\d+$/;
const SECONDS_PER_UNIT = [3600, 60, 1];

/**
 * A time a user typed, in seconds: `s`, `m:s` or `h:m:s`, what
 * `formatAnnotationTime` prints and the shorter forms of it. Only the last
 * part (the seconds) may have decimals; the first part may be any size, and
 * each later part must be under 60. Spaces around the text are ignored. `null`
 * for text that is no such time.
 */
export function parseClockTime(text: string): number | null {
  const parts = text.trim().split(':');
  if (parts.length > 3) return null;
  const units = SECONDS_PER_UNIT.slice(3 - parts.length);
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const isLast = i === parts.length - 1;
    if (!(isLast ? DECIMAL : WHOLE).test(parts[i])) return null;
    const value = Number(parts[i]);
    if (i > 0 && value >= 60) return null;
    total += value * units[i];
  }
  return Number.isFinite(total) ? total : null;
}
