/** Step 2 of `reconcile`: which re-keys of one flush are applied. Internal. */
import type { AnnotationData } from '@waveform-playlist/core';

/** One annotation that survives the removals; `element` is absent when no link names it. */
export interface Slot<E> {
  annotation: AnnotationData;
  element?: E;
  /** The id its element asks for (its own id when unlinked). */
  wanted: string;
  /** Its element's DOM index among the children (Infinity when unlinked). */
  order: number;
}

export function finalId<E>(slot: Slot<E>, accepted: ReadonlySet<Slot<E>>): string {
  return accepted.has(slot) ? slot.wanted : slot.annotation.id;
}

/**
 * Step 2: every re-key starts accepted and is refused while another annotation's
 * final id is the one it wants: an annotation whose re-key is not applied keeps
 * its old id, and an earlier element in DOM order wins a shared wanted id.
 * Refusals only grow (a refused re-key keeps its old id, which can refuse the
 * re-keys that want it), so the worklist ends; a cycle a→b, b→a stands.
 */
export function resolveRekeys<E>(slots: readonly Slot<E>[]): Set<Slot<E>> {
  const accepted = new Set(slots.filter((s) => s.wanted !== s.annotation.id));
  const ownerOf = new Map(slots.map((s) => [s.annotation.id, s] as const));
  // Re-keys by wanted id, in DOM order (a local index, built once).
  const wanters = new Map<string, Slot<E>[]>();
  for (const slot of [...accepted].sort((a, b) => a.order - b.order)) {
    const list = wanters.get(slot.wanted);
    if (list) list.push(slot);
    else wanters.set(slot.wanted, [slot]);
  }
  const isBlocked = (slot: Slot<E>): boolean => {
    const owner = ownerOf.get(slot.wanted);
    if (owner !== undefined && !accepted.has(owner)) return true;
    for (const rival of wanters.get(slot.wanted) ?? []) {
      if (rival.order >= slot.order) return false;
      if (accepted.has(rival)) return true;
    }
    return false;
  };

  const queue = [...accepted];
  while (queue.length > 0) {
    const slot = queue.pop() as Slot<E>;
    if (!accepted.has(slot) || !isBlocked(slot)) continue;
    accepted.delete(slot);
    // Its old id is held again: re-check the re-keys that want it.
    queue.push(...(wanters.get(slot.annotation.id) ?? []));
  }
  return accepted;
}
