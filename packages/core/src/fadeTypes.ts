import { shownValue } from './shownValue';
import type { FadeType } from './types';

/**
 * Every fade curve type a `Fade` can name. Frozen. A fade with any other
 * `type` is refused: by the arrangement (engine), by `<daw-audio-clip>`'s
 * `fade-in-type` / `fade-out-type` and `<daw-editor>`'s clip methods, and by
 * the media element player (`fadeProblem`).
 */
export const FADE_TYPES: readonly FadeType[] = Object.freeze([
  'linear',
  'logarithmic',
  'sCurve',
  'exponential',
] as const);

/**
 * The curve of a fade that names no type (`type` undefined or null):
 * logarithmic (maintainer, 2026-12-17). The one default, read by every
 * player and export (`scheduleClipFades`, `applyFadeIn` / `applyFadeOut`)
 * and by the views that draw a fade, so what is drawn is what is heard.
 */
export const DEFAULT_FADE_TYPE: FadeType = 'logarithmic';

const ALL = new Set<unknown>(FADE_TYPES);

/** True when `value` is one of the `FadeType` strings. */
export function isFadeType(value: unknown): value is FadeType {
  return ALL.has(value);
}

/**
 * What is wrong with a clip fade, or null: the one rule of a playable fade
 * (#489). A fade that is undefined or null is not given (no fade). A given
 * fade is an object whose `duration` is a finite number of 0 or more (0 is
 * no fade) and whose `type` is one of `FADE_TYPES`, or undefined or null
 * (`DEFAULT_FADE_TYPE`). `label` names the fade in the message (`fadeIn`,
 * `clip "a": fadeOut`). The arrangement throws with the message, a loading
 * clip gives it as the reason it cannot be made, and the media element
 * player warns with it and does not play the fade.
 */
export function fadeProblem(fade: unknown, label: string): string | null {
  if (fade == null) return null;
  if (typeof fade !== 'object') {
    return `${label} must be an object with a finite duration >= 0, got ${shownValue(fade)}`;
  }
  const duration = (fade as { duration?: unknown }).duration;
  // Number.isFinite does not convert: a string or undefined is refused too.
  if (!Number.isFinite(duration) || (duration as number) < 0) {
    return `${label}.duration must be a finite number >= 0, got ${shownValue(duration)}`;
  }
  const type = (fade as { type?: unknown }).type;
  if (type == null || isFadeType(type)) return null;
  return `${label}.type must be one of ${FADE_TYPES.join(', ')}, got ${shownValue(type)}`;
}
