/** Module-wide links between hosts, elements and their owners, and the removal stash. Internal. */
import type { Carried } from './reconcile';
import type { TrackAnnotations } from './track-annotations';

/** host element → its owner (one per `<daw-annotation-track>`, for its life). */
export const hostOwners = new WeakMap<Element, TrackAnnotations>();

/** element → the owner whose store holds its annotation (set and cleared by owners only). */
export const linkOwners = new WeakMap<Element, TrackAnnotations>();

/**
 * Spec "Entry", the removal stash: the values of an element whose removal a read's flush
 * applied, kept for the owner it left until that owner's judgement.
 */
interface StashEntry {
  owner: TrackAnnotations;
  carried: Carried;
}
const stashes = new WeakMap<Element, StashEntry>();
const stashedBy = new WeakMap<TrackAnnotations, Set<Element>>();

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

/** A stash an element reads while it waits as a child of a track (spec "The element states"). */
export function waitingStash(el: Element): StashEntry | undefined {
  const entry = stashes.get(el);
  return entry && hostOwnerOfChild(el) ? entry : undefined;
}

export function keepStash(owner: TrackAnnotations, el: Element, carried: Carried): void {
  stashes.set(el, { owner, carried });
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

/** At the owner's judgement: its stash is dropped. */
export function dropStashes(owner: TrackAnnotations): void {
  for (const el of stashedElements(owner)) {
    if (stashes.get(el)?.owner === owner) stashes.delete(el);
  }
  stashedBy.delete(owner);
}

/**
 * The owner that holds an element's live values: the one it is linked to, or, while it
 * waits in a track after a read removed it elsewhere, the one whose stash it reads.
 * Null for a pending or detached element.
 */
export function ownerOf(el: Element): TrackAnnotations | null {
  return linkOwners.get(el) ?? waitingStash(el)?.owner ?? null;
}
