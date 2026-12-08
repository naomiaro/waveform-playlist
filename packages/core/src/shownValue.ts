/**
 * How an error message or a warning names a value it refuses, in every
 * package: a number as itself (`0`, `NaN`), a string as a string (`the string
 * "0"`), `null` and `undefined` as themselves, and anything else by its type
 * (`a value of type object`), never by its contents. A string that holds a
 * number (`input.value`, `dataset`) is then not read as that number, and an
 * object neither prints `[object Object]` nor throws (one without a prototype
 * has no `toString`).
 */
export function shownValue(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return `the string ${JSON.stringify(value)}`;
  if (value === null || value === undefined) return String(value);
  return `a value of type ${typeof value}`;
}
