/**
 * How dawcore's number attributes read the page's text and what an invalid
 * value does (#975, #980). Two outcomes:
 *
 * - A value that only changes how something is DRAWN follows the native rule
 *   (`<canvas height="abc">` draws 150): the element uses the default and the
 *   property reports it ({@link drawnNumber}).
 * - A value that places or mixes something (a clip's start, a track's volume,
 *   the tempo) is refused with a warning and the previous value is kept, so a
 *   typo moves nothing ({@link requestedNumber}; the maintainer's choice, #980).
 *   Its text must be all a number, as `<input type=range value>` reads it
 *   (strict rules), so "12o" is refused rather than read as 12.
 *
 * In both, the attribute keeps the page's text: nothing writes it back.
 */

import {
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_WAVE_HEIGHT,
  MAX_PIXELS,
  isValidBarGap,
  isValidBarWidth,
} from '@waveform-playlist/core';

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
 * the spec's rule; Chromium's number input also takes "1.e5" (a reviewer's
 * run on #986), which the spec does not.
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

/** How a number attribute is read and which numbers the element can use. */
export interface NumberRule {
  /** `'integer'`: HTML's integer rules, and a number set from code is cut to
   *  whole (as a native `unsigned long` property). `'float'`: HTML's float rules. */
  readonly kind: 'integer' | 'float';
  /** Strict: text must be all a number (`<input type=range>`; {@link
   *  parseStrictFloat}, {@link parseStrictInteger}), and an `'integer'` number
   *  set from code must be whole. For data values, so a typo after the digits
   *  ("12o") is refused instead of read as 12 (#980). */
  readonly strict?: boolean;
  readonly isValid: (value: number) => boolean;
}

function parseText(text: string, rule: NumberRule): number | null {
  if (rule.kind === 'integer')
    return rule.strict ? parseStrictInteger(text) : parseHtmlInteger(text);
  return rule.strict ? parseStrictFloat(text) : parseHtmlFloat(text);
}

/**
 * The number a given value means under the rule: text is read by the rule's
 * HTML parser (a string set from code too, as the attribute is), a finite
 * number is taken as it is (cut to whole for `'integer'`). Null for anything
 * else and for a number the rule does not take.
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

interface NumberSpec {
  /** The element's tag name, for the warning. */
  readonly element: string;
  readonly attribute: string;
  readonly rule: NumberRule;
}

/** A number that only changes how something is drawn. */
export interface DrawnNumberSpec extends NumberSpec {
  /** The default: drawn when there is no value or an invalid one. */
  readonly fallback: number;
}

/** A number that places or mixes something. */
export interface DataNumberSpec extends NumberSpec {
  /** The default: what removing the attribute asks for (`null` when the value is optional). */
  readonly fallback: number | null;
}

/** The given value as a warning shows it: text in quotes, anything else as `String` gives it. */
function shown(given: unknown): string {
  return typeof given === 'string' ? '"' + given + '"' : String(given);
}

function warnInvalid(subject: string, given: unknown, outcome: string): void {
  console.warn('[dawcore] ' + subject + ' ' + shown(given) + ' is invalid — ' + outcome);
}

function subjectOf(spec: NumberSpec): string {
  return '<' + spec.element + '> ' + spec.attribute;
}

/**
 * The number the element draws for a given value (the native rule): the
 * value's number when the rule takes it, else the default. An invalid value
 * warns; none (`null`, `undefined`: the attribute removed) does not.
 */
export function drawnNumber(given: unknown, spec: DrawnNumberSpec): number {
  if (given == null) return spec.fallback;
  const value = numberUnder(given, spec.rule);
  if (value !== null) return value;
  warnInvalid(subjectOf(spec), given, String(spec.fallback) + ' is used');
  return spec.fallback;
}

/**
 * The number a set of a data value asks for: the value's number when the rule
 * takes it, the default for `null` (the attribute removed: Lit hands the
 * setter `null`). `undefined` when the value is invalid, `undefined` itself
 * included (a set from code such as `clip.start = cfg.strat` moves nothing;
 * the maintainer's choice, #980): the caller changes nothing, and a warning is
 * given. `subject` names what was set in the warning (by default
 * `<element> attribute`).
 */
export function requestedNumber(
  given: unknown,
  spec: DataNumberSpec,
  subject: string = subjectOf(spec)
): number | null | undefined {
  if (given === null) return spec.fallback;
  const value = numberUnder(given, spec.rule);
  if (value !== null) return value;
  warnInvalid(subject, given, 'ignored');
  return undefined;
}

/** A Lit converter that hands the setter the page's own text ("abc", not NaN). */
export const ATTRIBUTE_TEXT = {
  fromAttribute: (text: string | null): string | null => text,
  toAttribute: (value: unknown): string => String(value),
};

/** Whole pixels from 1 to core's `MAX_PIXELS`: core's `drawnPixels` for a value already cut to whole. */
export const POSITIVE_PIXELS: NumberRule = {
  kind: 'integer',
  isValid: (n) => n >= 1 && n <= MAX_PIXELS,
};

/** A finite number above 0, read by HTML's float rules. */
export const POSITIVE: NumberRule = { kind: 'float', isValid: (n) => n > 0 };

/** A bar width, read by HTML's float rules: core's `isValidBarWidth`, as React's `barWidth`. */
const BAR_WIDTH: NumberRule = { kind: 'float', isValid: isValidBarWidth };

/** A bar gap, read by HTML's float rules: core's `isValidBarGap`, as React's `barGap`. */
const BAR_GAP: NumberRule = { kind: 'float', isValid: isValidBarGap };

/** Data: text that is all a number of 0 or more. */
export const STRICT_NON_NEGATIVE: NumberRule = {
  kind: 'float',
  strict: true,
  isValid: (n) => n >= 0,
};

/** Data: a whole number from `min` to `max`, as text that is all digits. */
export function strictIntegerFrom(min: number, max = Number.MAX_SAFE_INTEGER): NumberRule {
  // At most MAX_SAFE_INTEGER, so the attribute a set writes reads back ("1e+21" would not).
  return { kind: 'integer', strict: true, isValid: (n) => n >= min && n <= max };
}

/** The waveform numbers `<daw-editor>` and `<daw-player>` both draw with: core's rules and defaults, as React's `<WaveformViewOptions>`. */
export function waveformNumbers(element: string): {
  readonly waveHeight: DrawnNumberSpec;
  readonly barWidth: DrawnNumberSpec;
  readonly barGap: DrawnNumberSpec;
} {
  return {
    waveHeight: {
      element,
      attribute: 'wave-height',
      fallback: DEFAULT_WAVE_HEIGHT,
      rule: POSITIVE_PIXELS,
    },
    barWidth: { element, attribute: 'bar-width', fallback: DEFAULT_BAR_WIDTH, rule: BAR_WIDTH },
    barGap: { element, attribute: 'bar-gap', fallback: DEFAULT_BAR_GAP, rule: BAR_GAP },
  };
}
