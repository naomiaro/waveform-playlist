/**
 * Development-only warnings, written once per message for the life of the
 * page: for a part of the view that is rendered where it cannot work (#685;
 * it does not throw: it draws nothing, or draws in the wrong place), and for a
 * call with an argument of an older signature (#687).
 *
 * Call them inside `try { if (process.env.NODE_ENV !== 'production') { … } }
 * catch {}`, written out at the call: bundlers replace `process.env.NODE_ENV`
 * and drop the branch with its message, which they do not do for a helper
 * function. Where there is no `process`, or one with no `env` (a page that
 * loads the module without a bundler), reading it throws, and the `catch`
 * makes that a production page. Not `typeof process !== 'undefined'`: a
 * bundler that replaces `process.env.NODE_ENV` may define no global `process`
 * (rspack in the docs site's development build), and the test is then false.
 */
const warned = new Set<string>();

/**
 * `key` names what is warned about when the message carries a detail that
 * changes from call to call (the error a function threw): one warning per key.
 */
export function warnOnce(message: string, key: string = message): void {
  // Each caller tests this too, so a bundler drops its message; this one keeps a
  // caller that does not out of production builds.
  try {
    if (process.env.NODE_ENV === 'production') return;
  } catch {
    // No `process` (no bundler): a production page.
    return;
  }
  if (warned.has(key)) return;
  warned.add(key);
  console.warn('[waveform-playlist] ' + message);
}

/** A part of the view that is not where it can work. */
export const warnMisplacedPart = warnOnce;

/** For tests: forget what has been warned, so each test sees its own warning. */
export function resetPartWarnings(): void {
  warned.clear();
}
