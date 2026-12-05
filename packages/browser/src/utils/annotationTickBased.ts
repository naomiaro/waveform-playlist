import { isTickBasedAnnotation, type AnnotationData } from '@waveform-playlist/core';

/**
 * The React editor edits annotations in seconds. A tick-based annotation's
 * seconds are a cache of its ticks (the store judges its list on them, #960),
 * so the drag and the boundary keys refuse to change its times, with this warning,
 * rather than leave its ticks and seconds disagreeing. Editing ticks in React
 * is #1099.
 */
export function warnTickBased(id: string): void {
  console.warn(
    '[waveform-playlist] annotation "' +
      id +
      '" is tick-based: the React editor edits seconds-based annotations only. ' +
      'The change is refused.'
  );
}

const TIME_FIELDS = ['start', 'end', 'startTick', 'endTick'] as const;

/**
 * The id of an annotation that is tick-based before or after the change and
 * whose times `next` changes, or null. Matched by id; an annotation added or
 * removed is not a change of times.
 */
export function changedTickBasedTimes(
  current: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string | null {
  if (next === current) return null;
  const before = new Map(current.map((a) => [a.id, a]));
  for (const a of next) {
    const was = before.get(a.id);
    if (!was || (!isTickBasedAnnotation(was) && !isTickBasedAnnotation(a))) continue;
    if (TIME_FIELDS.some((key) => was[key] !== a[key])) return a.id;
  }
  return null;
}
