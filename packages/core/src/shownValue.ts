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
 * string "6"]`: the first 10, and a nested array by its type), and anything
 * else by its type (`a value of type object`), never by its contents. A
 * string that holds a number (`input.value`, `dataset`) is then not read as
 * that number, and an object neither prints `[object Object]` nor throws (one
 * without a prototype has no `toString`).
 */
export function shownValue(value: unknown): string {
  if (!Array.isArray(value)) return shownPart(value);
  // Array.from, not map: a hole is named `undefined`, not left out.
  const parts = Array.from(value.slice(0, MAX_SHOWN_PARTS), shownPart);
  const more = value.length - parts.length;
  return '[' + parts.join(', ') + (more > 0 ? `, … ${more} more` : '') + ']';
}
