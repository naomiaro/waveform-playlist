/**
 * A clip's fades as the arrangement holds them (#489): one core `Fade` for
 * the fade-in and one for the fade-out, each with its own curve type.
 *
 * - A request changes only the fades it names: a fade it does not name stays
 *   the same object.
 * - A length of 0 is no fade. A type read back is core's `DEFAULT_FADE_TYPE`
 *   (logarithmic, the curve an untyped fade plays) when the fade has none or
 *   there is no fade, as a missing enumerated attribute reads its default;
 *   asking from code for the type a fade already reads changes nothing.
 *   Any other type is stored as asked; `null` takes the type off
 *   (maintainer, 2026-12-17).
 * - A type needs a fade: one set from code where that fade has no length is
 *   refused with a warning and kept nowhere. A `fade-in-type` attribute
 *   waits: the element keeps it as its declaration, and it applies when the
 *   fade gets a length (maintainer's rulings, 2026-12-17).
 * - A type is one of core's `FADE_TYPES`; anything else is refused with a
 *   warning and the previous value is kept, as the number rules do.
 */
import { DEFAULT_FADE_TYPE, isFadeType, shownValue } from '@waveform-playlist/core';
import type { Fade, FadeType } from '@waveform-playlist/core';

/** Which fade of a clip. */
export type FadeSide = 'fadeIn' | 'fadeOut';

const ATTRIBUTE: Record<FadeSide, string> = { fadeIn: 'fade-in', fadeOut: 'fade-out' };

/** The type a fade reads back as: its own, else core's `DEFAULT_FADE_TYPE`. */
export function typeOf(fade: Fade | undefined): FadeType {
  return fade?.type ?? DEFAULT_FADE_TYPE;
}

/** The warning for a type set from code where that fade has no length. */
export function warnTypeWithoutFade(side: FadeSide, type: FadeType, clip: string): void {
  console.warn(
    '[dawcore] clip "' +
      clip +
      '": ' +
      side +
      'Type "' +
      type +
      '" is ignored — a fade type needs a ' +
      side +
      ' longer than 0'
  );
}

/** The warning for a type attribute that waits for its fade's length. */
export function warnTypeWaits(side: FadeSide, type: FadeType, clip: string): void {
  const attribute = ATTRIBUTE[side];
  console.warn(
    '[dawcore] clip "' +
      clip +
      '": ' +
      attribute +
      '-type "' +
      type +
      '" waits for a ' +
      attribute +
      ' longer than 0; the clip has no ' +
      attribute +
      ' until then'
  );
}

/**
 * The fade a request asks for. `duration` and `type` are what the request
 * names (`undefined`: not named); a request that names neither gives back
 * `old` itself, and so does one that asks for what `old` already is. A type
 * named where the fade has no length is refused with a warning (`clip`
 * names the clip), unless it is the default type such a fade already reads.
 * `typeAsWritten` (an attribute set): a type equal to what the fade reads
 * but not to what it stores is written (`sameType`).
 */
export function requestedFade(
  old: Fade | undefined,
  duration: number | undefined,
  type: FadeType | null | undefined,
  side: FadeSide,
  clip: string,
  typeAsWritten = false
): Fade | undefined {
  if (duration === undefined && type === undefined) return old;
  const length = duration ?? old?.duration ?? 0;
  if (!(length > 0)) {
    if (type != null && type !== DEFAULT_FADE_TYPE) warnTypeWithoutFade(side, type, clip);
    return undefined;
  }
  if (old && old.duration === length && sameType(old, type, typeAsWritten)) return old;
  const stored = type === undefined ? old?.type : (type ?? undefined);
  return stored ? { duration: length, type: stored } : { duration: length };
}

/**
 * Whether asking `type` of a fade changes nothing: not named, `null` on a
 * fade with no type, or the type the fade already reads (the default on an
 * untyped fade included). `asWritten` (an attribute set): only the type the
 * fade stores, so the default type on an untyped fade is written.
 */
function sameType(old: Fade, type: FadeType | null | undefined, asWritten: boolean): boolean {
  if (type === undefined) return true;
  if (type === null) return old.type === undefined;
  return asWritten ? old.type === type : typeOf(old) === type;
}

/** The clip with these fades: a fade that is undefined leaves no key behind. */
export function withFades<T extends { readonly fadeIn?: Fade; readonly fadeOut?: Fade }>(
  clip: T,
  fadeIn: Fade | undefined,
  fadeOut: Fade | undefined
): T {
  const { fadeIn: _fadeIn, fadeOut: _fadeOut, ...rest } = clip;
  return { ...rest, ...(fadeIn && { fadeIn }), ...(fadeOut && { fadeOut }) } as T;
}

/**
 * The type a set asks for: the value when it is a fade type, `null` for
 * `null` (the attribute removed), `undefined` (with a warning naming
 * `subject`) for anything else, `undefined` itself included: the caller
 * changes nothing.
 */
export function requestedFadeType(given: unknown, subject: string): FadeType | null | undefined {
  if (given === null || isFadeType(given)) return given;
  console.warn('[dawcore] ' + subject + ' ' + shownValue(given) + ' is invalid — ignored');
  return undefined;
}

const FADE_TYPE_FIELDS = ['fadeInType', 'fadeOutType'] as const;

/**
 * The config or partial with each fade type the rule refuses left out, with
 * a warning that names the call, as `withValidNumbers` does for the numbers;
 * a field that is `undefined` is not given.
 */
export function withValidFadeTypes<T extends object>(values: T, call: string): T {
  let checked: Record<string, unknown> | null = null;
  for (const key of FADE_TYPE_FIELDS) {
    const given = (values as Record<string, unknown>)[key];
    if (given === undefined) continue;
    if (requestedFadeType(given, call + ' ' + key) !== undefined) continue;
    const { [key]: _refused, ...rest } = (checked ?? values) as Record<string, unknown>;
    checked = rest;
  }
  return (checked ?? values) as T;
}

/**
 * A clip's fades as `<daw-audio-clip>`'s properties and `editor.tracks` show them,
 * read from the arrangement's clip: each length (0 for no fade) and each
 * type (`DEFAULT_FADE_TYPE` for none, or no fade).
 */
export function fadeValues(clip: { readonly fadeIn?: Fade; readonly fadeOut?: Fade }): {
  fadeIn: number;
  fadeOut: number;
  fadeInType: FadeType;
  fadeOutType: FadeType;
} {
  return {
    fadeIn: clip.fadeIn?.duration ?? 0,
    fadeOut: clip.fadeOut?.duration ?? 0,
    fadeInType: typeOf(clip.fadeIn),
    fadeOutType: typeOf(clip.fadeOut),
  };
}
