/**
 * A thrown value as an `Error`, for a callback that takes one: the value
 * itself when it is an `Error`, else an `Error` whose message is the value as
 * text, or `fallback` for a value that has no text (`Object.create(null)`, a
 * throwing `toString`). Never throws.
 */
export function thrownToError(value: unknown, fallback: string): Error {
  if (value instanceof Error) return value;
  try {
    return new Error(String(value));
  } catch {
    return new Error(fallback);
  }
}
