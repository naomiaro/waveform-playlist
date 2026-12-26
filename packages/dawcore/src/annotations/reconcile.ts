import { annotationEntryProblem, compareAnnotationOrder } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationProblem } from '@waveform-playlist/core';
import { finalId, resolveRekeys } from './rekeys';
import type { Slot } from './rekeys';

/** A direct <daw-annotation> child as the track sees it at the flush, in DOM order. */
export interface ChildView<E> {
  element: E;
  /** The id it asks for: its `id` attribute, else its generated id. */
  requestedId: string;
  /** Its declaration, used when it enters from its declaration (`declared.id` is `requestedId`). */
  declared: AnnotationData;
  /** True when the parsing test says it may still be filling. */
  mayBeParsing: boolean;
}

/** Values an element carries in from elsewhere (a move, or the stash). */
export interface Carried {
  data: AnnotationData;
  /** In a stash: the values for another track, without the moves of a drag in progress. */
  elsewhere?: AnnotationData;
  wasSelected: boolean;
}

export interface ReconcileInput<E> {
  current: readonly AnnotationData[];
  /** element → id of the annotation it is linked to, for this track. */
  links: ReadonlyMap<E, string>;
  children: readonly ChildView<E>[];
  /** Elements entering with values from elsewhere (move take-over, stash). */
  carried: ReadonlyMap<E, Carried>;
  /** Elements refused earlier (detached): they never enter by themselves. */
  detached: ReadonlySet<E>;
  /** 'read': refuse nothing, leave conflicts waiting. 'judge': refuse them. */
  mode: 'read' | 'judge';
}

export interface ReconcileResult<E> {
  /** In time order (core's `compareAnnotationOrder`, stable), a new array; `current` itself when nothing changed. */
  next: readonly AnnotationData[];
  links: Map<E, string>;
  /** Old id → new id, for the re-keys that were applied. */
  renamed: Map<string, string>;
  /**
   * Ids that left this store: the annotations of linked elements that are no longer
   * children, when no annotation of `next` has the id. An id that left and was taken
   * again in the same flush, by an entry (replace-then-remove) or a re-key (node
   * reuse), is still listed, so it is not here: holders keep it.
   */
  removed: Set<string>;
  /** Left for a later flush (conflicts in 'read', children that may be parsing), DOM order. */
  waiting: E[];
  /**
   * 'judge' only: entries refused because their id is held or they break a rule of
   * the list; the caller detaches them. In 'read' they wait.
   */
  refused: Array<{ element: E; id: string; reason: EntryRefusal<E> }>;
  /** Re-keys refused; the element stays linked under its old id (in both modes). */
  refusedRekeys: Array<{ element: E; wanted: string; heldBy: E }>;
  /** Ids of carried annotations that entered and were selected where they came from. */
  selectedCarriedIds: string[];
}

/**
 * Why an entry was refused: another element holds its id, or it breaks a rule of
 * the list (a time out of range, #1141; #960: it ends before it starts, mixes
 * tick-based and seconds-based annotations, or overlaps one).
 */
export type EntryRefusal<E> = { heldBy: E } | { problem: AnnotationProblem };

/** Who holds an id after the re-keys: an element, or an annotation no link names. */
type Holder<E> = { element?: E };

/**
 * The rules of one flush of a `<daw-annotation-track>`'s store: removals, then
 * re-keys until stable, then entries and carried values in DOM order. Pure: the
 * caller commits `next` once.
 *
 * - An entry takes its id from `requestedId` and its other fields from `declared`.
 *   It enters only when the list stays valid (core's `annotationEntryProblem`
 *   against what is kept and what entered before it, in DOM order).
 *   A carried element enters under its carried id even when its `requestedId`
 *   differs; that re-key is a later flush's (it is linked by then).
 * - The re-keys follow the procedure literally: the DOM-order tie-break for a shared
 *   wanted id comes first, so a cycle a→b, b→a with an earlier element also asking
 *   for a can end with all three refused; each refused re-key asks again at later flushes.
 * - A link whose id is not in `current` is ignored: the element counts as unlinked.
 * - An annotation of `current` that no link names (a move out of this track that
 *   waits for the other track's decision) is kept as it is and holds its id. An entry
 *   or a re-key that asks for its id waits, in both modes: there is no element to name.
 */
export function reconcile<E>(input: ReconcileInput<E>): ReconcileResult<E> {
  const { slots, left } = applyRemovals(input);
  const accepted = resolveRekeys(slots);
  const holders = new Map<string, Holder<E>>();
  for (const slot of slots) holders.set(finalId(slot, accepted), { element: slot.element });
  const rekeyRefusals = refusedRekeys(slots, accepted, holders);

  const entered = enterChildren(input, slots, holders);
  const renamed = new Map<string, string>();
  for (const slot of accepted) renamed.set(slot.annotation.id, slot.wanted);

  const links = new Map<E, string>();
  for (const slot of slots) {
    if (slot.element !== undefined) links.set(slot.element, finalId(slot, accepted));
  }
  for (const [element, id] of entered.links) links.set(element, id);

  const unchanged = left.size === 0 && accepted.size === 0 && entered.data.length === 0;
  const next = unchanged ? input.current : buildNext(slots, accepted, entered.data);
  const nextIds = new Set(next.map((a) => a.id));

  return {
    next,
    links,
    renamed,
    removed: new Set([...left].filter((id) => !nextIds.has(id))),
    waiting: entered.waiting,
    refused: entered.refused,
    refusedRekeys: rekeyRefusals,
    selectedCarriedIds: entered.selectedCarriedIds,
  };
}

/** Step 1: the annotation of a linked element that is no longer a child leaves. */
function applyRemovals<E>(input: ReconcileInput<E>): { slots: Slot<E>[]; left: Set<string> } {
  const childIndex = new Map<E, number>();
  input.children.forEach((child, index) => childIndex.set(child.element, index));
  const elementById = new Map<string, E>();
  for (const [element, id] of input.links) elementById.set(id, element);

  const slots: Slot<E>[] = [];
  const left = new Set<string>();
  for (const annotation of input.current) {
    if (!elementById.has(annotation.id)) {
      slots.push({ annotation, wanted: annotation.id, order: Infinity });
      continue;
    }
    const element = elementById.get(annotation.id) as E;
    const index = childIndex.get(element);
    if (index === undefined) {
      left.add(annotation.id);
      continue;
    }
    slots.push({ annotation, element, wanted: input.children[index].requestedId, order: index });
  }
  return { slots, left };
}

function refusedRekeys<E>(
  slots: readonly Slot<E>[],
  accepted: ReadonlySet<Slot<E>>,
  holders: ReadonlyMap<string, Holder<E>>
): ReconcileResult<E>['refusedRekeys'] {
  const result: ReconcileResult<E>['refusedRekeys'] = [];
  const refused = slots
    .filter((s) => s.wanted !== s.annotation.id && !accepted.has(s))
    .sort((a, b) => a.order - b.order);
  for (const slot of refused) {
    const heldBy = holders.get(slot.wanted)?.element;
    // No element holds it: an unlinked annotation (a waiting move). The re-key waits.
    if (heldBy !== undefined && slot.element !== undefined) {
      result.push({ element: slot.element, wanted: slot.wanted, heldBy });
    }
  }
  return result;
}

interface Entered<E> {
  data: AnnotationData[];
  links: Map<E, string>;
  waiting: E[];
  refused: ReconcileResult<E>['refused'];
  selectedCarriedIds: string[];
}

/** Step 3: unlinked children enter in DOM order, from their carried values or declaration. */
function enterChildren<E>(
  input: ReconcileInput<E>,
  slots: readonly Slot<E>[],
  slotHolders: ReadonlyMap<string, Holder<E>>
): Entered<E> {
  const holders = new Map(slotHolders);
  const linked = new Set(slots.map((s) => s.element));
  // What the list holds so far: the kept annotations, then each entry.
  const held: AnnotationData[] = slots.map((s) => s.annotation);
  const entered: Entered<E> = {
    data: [],
    links: new Map(),
    waiting: [],
    refused: [],
    selectedCarriedIds: [],
  };
  for (const child of input.children) {
    const { element } = child;
    if (linked.has(element) || input.detached.has(element)) continue;
    if (child.mayBeParsing) {
      entered.waiting.push(element);
      continue;
    }
    const carried = input.carried.get(element);
    const data = carried ? carried.data : declaredEntry(child);
    const holder = holders.get(data.id);
    if (holder) {
      if (input.mode === 'judge' && holder.element !== undefined) {
        entered.refused.push({ element, id: data.id, reason: { heldBy: holder.element } });
      } else {
        entered.waiting.push(element);
      }
      continue;
    }
    const problem = annotationEntryProblem(held, data);
    if (problem) {
      if (input.mode === 'judge') {
        entered.refused.push({ element, id: data.id, reason: { problem } });
      } else {
        entered.waiting.push(element);
      }
      continue;
    }
    holders.set(data.id, { element });
    held.push(data);
    entered.data.push(data);
    entered.links.set(element, data.id);
    if (carried?.wasSelected) entered.selectedCarriedIds.push(data.id);
  }
  return entered;
}

/** The declaration under the id the child asks for (the same object when they agree). */
function declaredEntry<E>(child: ChildView<E>): AnnotationData {
  const { declared, requestedId } = child;
  return declared.id === requestedId ? declared : { ...declared, id: requestedId };
}

/** Step 4: kept annotations (renamed ones as new objects), then entries; stable, in time order. */
function buildNext<E>(
  slots: readonly Slot<E>[],
  accepted: ReadonlySet<Slot<E>>,
  entries: readonly AnnotationData[]
): AnnotationData[] {
  const kept = slots.map((s) =>
    accepted.has(s) ? { ...s.annotation, id: s.wanted } : s.annotation
  );
  return [...kept, ...entries].sort(compareAnnotationOrder);
}
