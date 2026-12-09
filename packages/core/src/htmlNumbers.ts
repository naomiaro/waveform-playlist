/**
 * How a number given as text, or as a value that may be text, is read: by
 * HTML's rules, as native elements read their attributes. dawcore's number
 * attributes and properties and React's size options both read through
 * {@link numberUnder}, so a string means the same number in both editors.
 *
 * - The lenient rules (`parseHtmlInteger`, `parseHtmlFloat`) are for values
 *   that only change how something is drawn: `"40px"` is 40, as
 *   `<canvas height>` reads it.
 * - The strict rules (`parseStrictInteger`, `parseStrictFloat`) are for values
 *   that place or mix something: the text must be all a number, as
 *   `<input type=range value>` takes it, so `"12o"` is refused rather than
 *   read as 12.
 */

/**
 * HTML's rules for parsing integers, as `<canvas height>` reads its attribute:
 * leading ASCII whitespace, an optional sign, then the leading digits; the
 * rest is ignored ("40px" is 40, "12.5" is 12, "1e2" is 1). Null when no digit
 * follows.
 */
export function parseHtmlInteger(text: string): number | null {
  const match = /^[\t\n\f\r ]*([+-]?)(\d+)/.exec(text);
  if (match === null) return null;
  const value = Number(match[2]);
  return match[1] === '-' ? -value : value;
}

/**
 * HTML's rules for parsing floating-point number values, as `<meter value>`
 * reads its attribute: leading ASCII whitespace, an optional sign, digits with
 * an optional fraction (".5" too), an optional exponent; the rest is ignored
 * ("40px" is 40, "1e2" is 100, "1e" is 1, "1.e5" is 100000). Null when no number starts the
 * text, or when it is too large for a double.
 */
export function parseHtmlFloat(text: string): number | null {
  // `\d+\.?\d*`: a dot with no digit after it ends the number ("5." is 5),
  // and an exponent may follow it ("1.e5" is 100000): the spec's fraction step
  // goes on to the exponent.
  const match = /^[\t\n\f\r ]*([+-]?)(\d+\.?\d*|\.\d+)(?:[eE]([+-]?\d+))?/.exec(text);
  if (match === null) return null;
  const value = Number((match[1] === '-' ? '-' : '') + match[2] + (match[3] ? 'e' + match[3] : ''));
  return Number.isFinite(value) ? value : null;
}

/**
 * A valid floating-point number, as `<input type=range value>` takes it: an
 * optional `-`, digits with an optional fraction (".5" too), an optional
 * exponent, and nothing else ("12o", "2,5", " 5", "+5" and "5." are none).
 * Null for anything else, and for a number too large for a double. This is
 * the spec's rule; Chromium's number input also takes "1.e5", which the spec
 * does not.
 */
export function parseStrictFloat(text: string): number | null {
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return null;
  const value = Number(text);
  return Number.isFinite(value) ? value : null;
}

/** A valid integer: an optional `-` and digits, nothing else ("480.5" is none). */
export function parseStrictInteger(text: string): number | null {
  return /^-?\d+$/.test(text) ? Number(text) : null;
}

/** How a number is read and which numbers are taken. */
export interface NumberRule {
  /** `'integer'`: HTML's integer rules, and a number is cut to whole (as a
   *  native `unsigned long` property). `'float'`: HTML's float rules. */
  readonly kind: 'integer' | 'float';
  /** Strict: text must be all a number ({@link parseStrictFloat}, {@link
   *  parseStrictInteger}), and an `'integer'` number must be whole. For values
   *  that place or mix something, so a typo after the digits ("12o") is
   *  refused instead of read as 12. */
  readonly strict?: boolean;
  /** Whether a number read by the rule is taken. */
  readonly isValid: (value: number) => boolean;
}

function parseText(text: string, rule: NumberRule): number | null {
  if (rule.kind === 'integer')
    return rule.strict ? parseStrictInteger(text) : parseHtmlInteger(text);
  return rule.strict ? parseStrictFloat(text) : parseHtmlFloat(text);
}

/**
 * The number a given value means under the rule: text is read by the rule's
 * HTML parser, a finite number is taken as it is (cut to whole for
 * `'integer'`). Null for anything else and for a number the rule does not take.
 */
export function numberUnder(given: unknown, rule: NumberRule): number | null {
  let value: number | null = null;
  if (typeof given === 'string') {
    value = parseText(given, rule);
  } else if (typeof given === 'number' && Number.isFinite(given)) {
    if (rule.kind === 'float') value = given;
    else if (!rule.strict) value = Math.trunc(given);
    else if (Number.isInteger(given)) value = given;
  }
  if (value === null || !rule.isValid(value)) return null;
  return value === 0 ? 0 : value; // -0 ("-0", Math.trunc(-0.5)) is 0, as the spec's conversion gives
}
