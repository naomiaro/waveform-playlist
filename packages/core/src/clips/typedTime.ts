import { formatAnnotationTime } from '../annotations/formatTime';
import { parseClockTime } from '../utils/parseClockTime';

/** What a time field of the clip panel does with its text. */
export type TypedTime =
  /** The text it had, or one that reads the same: nothing is to be done. */
  | { readonly kind: 'same' }
  /** Not a time: the text stays, with a word about it (WCAG 3.3.1). */
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'time'; readonly seconds: number };

const SAME: TypedTime = { kind: 'same' };
const UNREADABLE: TypedTime = { kind: 'unreadable' };

/**
 * What the text of a field that shows `current` seconds asks for. A field that
 * is only passed through asks for nothing: the milliseconds it shows would
 * round the clip's time.
 */
export function readTypedTime(text: string, current: number): TypedTime {
  const seconds = parseClockTime(text);
  if (seconds === null) return UNREADABLE;
  return formatAnnotationTime(seconds) === formatAnnotationTime(current)
    ? SAME
    : { kind: 'time', seconds };
}
