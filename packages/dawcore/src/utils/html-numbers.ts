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
  BAR_GAP_RULE,
  BAR_WIDTH_RULE,
  DEFAULT_BAR_GAP,
  DEFAULT_BAR_WIDTH,
  DEFAULT_WAVE_HEIGHT,
  WHOLE_PIXELS_RULE,
  numberUnder,
  shownValue,
  type NumberRule,
} from '@waveform-playlist/core';

// The HTML parsers, `numberUnder` and the drawn sizes' rules are core's, so
// React's size options read a string as these attributes do (#1183).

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

function warnInvalid(subject: string, given: unknown, outcome: string): void {
  console.warn('[dawcore] ' + subject + ' ' + shownValue(given) + ' is invalid — ' + outcome);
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
      rule: WHOLE_PIXELS_RULE,
    },
    barWidth: {
      element,
      attribute: 'bar-width',
      fallback: DEFAULT_BAR_WIDTH,
      rule: BAR_WIDTH_RULE,
    },
    barGap: { element, attribute: 'bar-gap', fallback: DEFAULT_BAR_GAP, rule: BAR_GAP_RULE },
  };
}
