/**
 * A clip's fades as the arrangement holds them (#489): one core `Fade` for
 * the fade-in and one for the fade-out, each with its own curve type.
 *
 * - A request changes only the fades it names: a fade it does not name stays
 *   the same object.
 * - A length of 0 is no fade. A type needs a fade: a type asked for where
 *   that fade has no length is refused with a warning, and nothing keeps it
 *   for a fade added later.
 * - A type is one of core's `FADE_TYPES`; anything else is refused with a
 *   warning and the previous value is kept, as the number rules do. `null`
 *   takes the type off (the curve is linear).
 */
import { isFadeType, shownValue } from '@waveform-playlist/core';
import type { Fade, FadeType } from '@waveform-playlist/core';

/** Which fade of a clip. */
export type FadeSide = 'fadeIn' | 'fadeOut';

/**
 * The fade a request asks for. `duration` and `type` are what the request
 * names (`undefined`: not named); a request that names neither gives back
 * `old` itself, and so does one that asks for what `old` already is. `clip`
 * names the clip in the warning.
 */
export function requestedFade(
  old: Fade | undefined,
  duration: number | undefined,
  type: FadeType | null | undefined,
  side: FadeSide,
  clip: string
): Fade | undefined {
  if (duration === undefined && type === undefined) return old;
  const length = duration ?? old?.duration ?? 0;
  if (!(length > 0)) {
    if (type != null) {
      try {
        if (process.env.NODE_ENV !== 'production') {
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
      } catch {
        // No `process` (no bundler): a production page.
      }
    }
    return undefined;
  }
  const nextType = type === undefined ? old?.type : (type ?? undefined);
  if (old && old.duration === length && old.type === nextType) return old;
  return nextType ? { duration: length, type: nextType } : { duration: length };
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
 * A clip's fades as `<daw-clip>`'s properties and `editor.tracks` show them,
 * read from the arrangement's clip: each length (0 for no fade) and each
 * type (`null` for none).
 */
export function fadeValues(clip: { readonly fadeIn?: Fade; readonly fadeOut?: Fade }): {
  fadeIn: number;
  fadeOut: number;
  fadeInType: FadeType | null;
  fadeOutType: FadeType | null;
} {
  return {
    fadeIn: clip.fadeIn?.duration ?? 0,
    fadeOut: clip.fadeOut?.duration ?? 0,
    fadeInType: clip.fadeIn?.type ?? null,
    fadeOutType: clip.fadeOut?.type ?? null,
  };
}
