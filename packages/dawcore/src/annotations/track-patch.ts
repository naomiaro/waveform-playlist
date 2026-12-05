/** Pure list helpers of `TrackAnnotations`. Internal. */
import { annotationOrderKey } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

/** An annotation's lines from its text: trimmed and split at newlines; `['']` for no text. */
export function textToLines(text: string): string[] {
  const trimmed = text.trim();
  return trimmed.length > 0 ? trimmed.split('\n') : [''];
}

/** A page request on a live element's annotation. `null` removes a tick. */
export interface AnnotationRequest {
  start?: number;
  end?: number;
  startTick?: number | null;
  endTick?: number | null;
}

type TickKey = 'startTick' | 'endTick';

function withoutKey(a: AnnotationData, key: TickKey): AnnotationData {
  const copy = { ...a };
  delete copy[key];
  return copy;
}

function patchTick(a: AnnotationData, key: TickKey, value: number | null | undefined) {
  if (value === undefined) return a;
  if (value === null) return key in a ? withoutKey(a, key) : a;
  return a[key] === value ? a : { ...a, [key]: value };
}

/** `a` with the request applied; `a` itself when nothing differs. */
export function applyRequest(a: AnnotationData, change: AnnotationRequest): AnnotationData {
  let next = a;
  if (change.start !== undefined && change.start !== next.start) {
    next = { ...next, start: change.start };
  }
  if (change.end !== undefined && change.end !== next.end) next = { ...next, end: change.end };
  next = patchTick(next, 'startTick', change.startTick);
  return patchTick(next, 'endTick', change.endTick);
}

/**
 * A new array in time order (stable), as the store keeps it: by start tick in a
 * tick-based list, by start otherwise (core's `annotationOrderKey`).
 */
export function sortByStart(list: readonly AnnotationData[]): AnnotationData[] {
  return [...list].sort((a, b) => annotationOrderKey(a) - annotationOrderKey(b));
}

/** `list` with the annotation of `id` replaced by `fn(it)`, sorted; `list` when unchanged. */
export function replaceById(
  list: readonly AnnotationData[],
  id: string,
  fn: (a: AnnotationData) => AnnotationData
): readonly AnnotationData[] {
  const index = list.findIndex((a) => a.id === id);
  if (index < 0) return list;
  const replaced = fn(list[index]);
  if (replaced === list[index]) return list;
  return sortByStart(list.map((a, i) => (i === index ? replaced : a)));
}

/** A fresh, mutable copy (`track.annotations`, the select event's detail). */
export function copyAnnotation(a: AnnotationData): AnnotationData {
  return { ...a, lines: [...a.lines] };
}

/** A frozen copy of the list and of each annotation and its lines (the page's view). */
export function frozenList(list: readonly AnnotationData[]): readonly AnnotationData[] {
  return Object.freeze(
    list.map((a) => Object.freeze({ ...a, lines: Object.freeze([...a.lines]) }) as AnnotationData)
  );
}
