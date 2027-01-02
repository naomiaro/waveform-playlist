/** A track, its clips, a clip, its notes, a note. Nothing of a track is deeper, and a circle ends. */
const MAX_DEPTH = 5;

const isPlain = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' &&
  value !== null &&
  (Array.isArray(value) || [Object.prototype, null].includes(Object.getPrototypeOf(value)));

/**
 * Whether two values say the same: one object, or copies with the same fields (a
 * field that is `undefined` counts as left out). Audio, a file or peaks are
 * never read: two of them differ. Nor is what lies deeper than a track goes.
 */
export function isSameValue(a: unknown, b: unknown, depth = MAX_DEPTH): boolean {
  if (Object.is(a, b)) return true;
  if (depth === 0 || !isPlain(a) || !isPlain(b)) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    isSameValue(a[key], b[key], depth - 1)
  );
}
