/** Module-wide links between hosts, elements and their owners, and the removal stash. Internal. */
import type { AnnotationData } from '@waveform-playlist/core';
import type { Carried } from './reconcile';
import type { AnnotationChild } from './track-records';
import type { TrackAnnotations } from './track-annotations';

/** host element → its owner (one per `<daw-annotation-track>`, for its life). */
export const hostOwners = new WeakMap<Element, TrackAnnotations>();

/** element → the owner whose store holds its annotation (set and cleared by owners only). */
export const linkOwners = new WeakMap<Element, TrackAnnotations>();

/** element → the owner that refused it (its `detached` set holds the element). */
export const detachedBy = new WeakMap<Element, TrackAnnotations>();

/**
 * The removal stash: the values of an element whose annotation left a
 * store before the element entered elsewhere (a removal a read's flush applied, or a
 * move handed off at the judgement), kept until the judgement. `text` is the element's
 * text the values were taken at: a later text change is applied when they are read.
 */
interface StashEntry {
  owner: TrackAnnotations;
  carried: Carried;
  text: string;
}
const stashes = new WeakMap<Element, StashEntry>();
const stashedBy = new WeakMap<TrackAnnotations, Set<Element>>();

let changes = 0;

/** Counts store commits of every owner (the judgement repeats until a round changes nothing). */
export function noteChange(): void {
  changes += 1;
}

export function changeCount(): number {
  return changes;
}

/** The owner of `host`, when it has one. */
export function ownerForHost(host: Element): TrackAnnotations | undefined {
  return hostOwners.get(host);
}

/** The owner of the host `el` is a direct child of. */
export function hostOwnerOfChild(el: Element): TrackAnnotations | undefined {
  const parent = el.parentElement;
  return parent ? hostOwners.get(parent) : undefined;
}

/**
 * Linked elements that are no longer children of `owner`'s host: a move when the element
 * is now a direct child of another track (that track decides), else a removal.
 */
export function splitLeavers<E extends Element>(
  owner: TrackAnnotations,
  linked: Iterable<E>,
  children: ReadonlySet<E>
) {
  const moveOuts: E[] = [];
  const removals: E[] = [];
  for (const el of linked) {
    if (children.has(el)) continue;
    const other = hostOwnerOfChild(el);
    (other && other !== owner ? moveOuts : removals).push(el);
  }
  return { moveOuts, removals };
}

export function stashOf(el: Element): StashEntry | undefined {
  return stashes.get(el);
}

/** A stash an element reads while it waits as a child of a track (it is live then). */
export function waitingStash(el: Element): StashEntry | undefined {
  const entry = stashes.get(el);
  return entry && hostOwnerOfChild(el) ? entry : undefined;
}

/** The stash with the element's text applied when it changed since the values were kept. */
function withText(el: Element, { carried, text }: StashEntry): Carried {
  if ((el.textContent ?? '') === text) return carried;
  const { lines } = (el as AnnotationChild).declaredData();
  return changed(carried, (data) => ({ ...data, lines }));
}

function changed(carried: Carried, change: (data: AnnotationData) => AnnotationData): Carried {
  const { data, elsewhere } = carried;
  return { ...carried, data: change(data), elsewhere: elsewhere && change(elsewhere) };
}

/** The stash's values: those for another track when the element is in one now. */
export function stashValues(el: Element, entry: StashEntry): Carried {
  const carried = withText(el, entry);
  const host = hostOwnerOfChild(el);
  const isElsewhere = host !== undefined && host !== entry.owner;
  return isElsewhere ? { ...carried, data: carried.elsewhere ?? carried.data } : carried;
}

/** A page set on an element that waits with a stash. */
export function changeStash(
  el: Element,
  entry: StashEntry,
  change: (data: AnnotationData) => AnnotationData
): void {
  keepStash(entry.owner, el, changed(withText(el, entry), change), el.textContent ?? '');
}

export function keepStash(owner: TrackAnnotations, el: Element, carried: Carried, text: string) {
  stashes.set(el, { owner, carried, text });
  stashedBy.set(owner, new Set([...(stashedBy.get(owner) ?? []), el]));
}

/** The element's stash was taken (it entered a track) or refused with it. */
export function forgetStash(el: Element): void {
  const entry = stashes.get(el);
  if (!entry) return;
  stashes.delete(el);
  const kept = [...(stashedBy.get(entry.owner) ?? [])].filter((e) => e !== el);
  stashedBy.set(entry.owner, new Set(kept));
}

/** The elements whose stash `owner` keeps. */
export function stashedElements(owner: TrackAnnotations): readonly Element[] {
  return [...(stashedBy.get(owner) ?? [])];
}

/** At the judgement: `owner`'s stash is dropped, except entries `keep` names. */
export function dropStashes(owner: TrackAnnotations, keep: (el: Element) => boolean): void {
  for (const el of stashedElements(owner)) {
    if (!keep(el) && stashes.get(el)?.owner === owner) forgetStash(el);
  }
}

/** A restore of the element → owner links and stash entries of `els` as they are now. */
export function captureElements(els: Iterable<Element>): () => void {
  const saved = [...els].map((el) => ({ el, owner: linkOwners.get(el), stash: stashes.get(el) }));
  return () => {
    for (const { el, owner, stash } of saved) {
      if (owner) linkOwners.set(el, owner);
      else linkOwners.delete(el);
      forgetStash(el);
      if (stash) keepStash(stash.owner, el, stash.carried, stash.text);
    }
  };
}

/**
 * The owner that holds an element's live values: the one it is linked to, or, while it
 * waits in a track after its annotation left elsewhere, the one whose stash it reads.
 * Null for a pending or detached element.
 */
export function ownerOf(el: Element): TrackAnnotations | null {
  return linkOwners.get(el) ?? waitingStash(el)?.owner ?? null;
}
