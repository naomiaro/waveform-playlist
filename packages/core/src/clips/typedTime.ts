import { formatAnnotationTime } from '../annotations/formatTime';
import { parseClockTime } from '../utils/parseClockTime';

/** What a time field of the clip panel does with its text. */
export type TypedTime =
  /** The text it had, or the time it has: nothing is to be done. */
  | { readonly kind: 'same' }
  /** Not a time: the text stays, with a word about it (WCAG 3.3.1). */
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'time'; readonly seconds: number };

const SAME: TypedTime = { kind: 'same' };
const UNREADABLE: TypedTime = { kind: 'unreadable' };

/**
 * What the text of a field that shows `current` seconds asks for. The text it
 * shows asks for nothing: its milliseconds would round the clip's time. Another
 * text is the time that was typed, exactly: `4` over a `0:04.000` that stands
 * for 4.0004 is 4.
 */
export function readTypedTime(text: string, current: number): TypedTime {
  if (text === formatAnnotationTime(current)) return SAME;
  const seconds = parseClockTime(text);
  if (seconds === null) return UNREADABLE;
  return seconds === current ? SAME : { kind: 'time', seconds };
}
