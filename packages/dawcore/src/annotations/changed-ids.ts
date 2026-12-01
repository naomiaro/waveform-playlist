import type { AnnotationData } from '@waveform-playlist/core';

function sameLines(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((line, i) => line === b[i]);
}

function sameValues(a: AnnotationData, b: AnnotationData): boolean {
  return (
    a.start === b.start &&
    a.end === b.end &&
    a.startTick === b.startTick &&
    a.endTick === b.endTick &&
    sameLines(a.lines, b.lines)
  );
}

/**
 * Ids present in both lists whose values differ, in `next` order. Ids in only one list
 * are not "changed". Compared by value, not identity.
 */
export function changedIds(
  previous: readonly AnnotationData[],
  next: readonly AnnotationData[]
): string[] {
  const before = new Map(previous.map((a) => [a.id, a]));
  const ids: string[] = [];
  for (const after of next) {
    const was = before.get(after.id);
    if (was && !sameValues(was, after)) ids.push(after.id);
  }
  return ids;
}
