/** Pure list helpers of `TrackAnnotations`. Internal. */
import { annotationEntryProblem, updateAnnotationsIfValid } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationProblem } from '@waveform-playlist/core';

/** The rule of a list that `list` breaks, or null: core's check of a write, with no store. */
export function listProblem(list: readonly AnnotationData[]): AnnotationProblem | null {
  return updateAnnotationsIfValid({ update: (fn) => void fn([]) }, () => list);
}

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
 * `list` with the annotation of `id` replaced by `fn(it)`, in place; `list`
 * when unchanged. Not sorted: the store puts every list it takes in time order.
 */
export function replaceById(
  list: readonly AnnotationData[],
  id: string,
  fn: (a: AnnotationData) => AnnotationData
): readonly AnnotationData[] {
  const index = list.findIndex((a) => a.id === id);
  if (index < 0) return list;
  const replaced = fn(list[index]);
  if (replaced === list[index]) return list;
  return list.map((a, i) => (i === index ? replaced : a));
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

/** A page's requests on one live annotation, gathered over a task. */
export interface PendingRequest {
  id: string;
  change: AnnotationRequest;
}

/** Every request applied to `current` at once; `current` when none changes anything. */
export function applyRequests(
  current: readonly AnnotationData[],
  requests: readonly PendingRequest[]
): readonly AnnotationData[] {
  let next = current;
  for (const { id, change } of requests)
    next = replaceById(next, id, (a) => applyRequest(a, change));
  return next;
}

/**
 * The requests one at a time, in their order: each is judged against the list
 * as it stands (`current` with the accepted ones), and one whose annotation
 * would break a rule there waits. The waiting ones are judged again, in their
 * order, after a pass that accepted something (a set can fit once another has
 * moved out of its way); those still waiting when a pass accepts nothing are
 * refused, each with the rule it broke last. Each pass goes in document order, so
 * of two requests that conflict directly the earlier one lands; a request that
 * waits for a later one's move can lose its room to a request judged meanwhile. Every accepted step keeps a list that follows the
 * rules, so `next` does too.
 */
export function applyRequestsInTurn(
  current: readonly AnnotationData[],
  requests: readonly PendingRequest[]
): {
  next: readonly AnnotationData[];
  refused: Array<{ id: string; problem: AnnotationProblem }>;
} {
  let next = current;
  let waiting = requests;
  const problems = new Map<string, AnnotationProblem>();
  for (let accepted = true; accepted && waiting.length > 0; ) {
    accepted = false;
    const left: PendingRequest[] = [];
    for (const request of waiting) {
      const held = next.find((a) => a.id === request.id);
      if (!held) continue;
      const changed = applyRequest(held, request.change);
      if (changed === held) continue;
      const problem = annotationEntryProblem(
        next.filter((a) => a.id !== request.id),
        changed
      );
      if (problem) {
        problems.set(request.id, problem);
        left.push(request);
      } else {
        next = replaceById(next, request.id, () => changed);
        accepted = true;
      }
    }
    waiting = left;
  }
  const refused = waiting.map(({ id }) => ({ id, problem: problems.get(id) as AnnotationProblem }));
  return { next, refused };
}
