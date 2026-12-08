/** The most parts of an array a message lists. */
const MAX_SHOWN_PARTS = 10;

/** A value that is not looked into: what `shownValue` names a part with. */
function shownPart(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `the string ${JSON.stringify(value)}`;
  if (value === null || value === undefined) return String(value);
  return `a value of type ${typeof value}`;
}

/**
 * How an error message or a warning names a value it refuses, in every
 * package: a number as itself (`0`, `NaN`), a string as a string (`the string
 * "0"`), `null` and `undefined` as themselves, an array by its parts (`[4, the
 * string "6"]`: the first 10, then `… N more`; a nested array, or one that
 * cannot be read, by its type), and anything else by its type (`a value of
 * type object`), never by its contents. A string that holds a number
 * (`input.value`, `dataset`) is then not read as that number, and the call
 * never throws (an object without a prototype has no `toString`; an array
 * can have a throwing getter or be a revoked Proxy).
 */
export function shownValue(value: unknown): string {
  // An array is read by index, not with slice or map (an own `slice`, a
  // throwing `Symbol.species`), and one that throws while it is read (a
  // getter, a Proxy, a revoked Proxy) is named by its type.
  try {
    if (!Array.isArray(value)) return shownPart(value);
    const length: unknown = value.length;
    // A Proxy can report any length: one that is not a whole number of 0 or
    // more is an array that cannot be read.
    if (typeof length !== 'number' || !Number.isSafeInteger(length) || length < 0) {
      return 'a value of type object';
    }
    const shown = Math.min(length, MAX_SHOWN_PARTS);
    const parts: string[] = [];
    for (let i = 0; i < shown; i++) parts.push(shownPart(value[i]));
    const more = length - shown;
    return '[' + parts.join(', ') + (more > 0 ? `, … ${more} more` : '') + ']';
  } catch {
    return 'a value of type object';
  }
}
