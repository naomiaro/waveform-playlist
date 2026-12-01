/**
 * `reconcile` until no carried entry asks for another id (R1), as one result, so the
 * flush still commits once (spec "The flush": one flush is ONE `store.update`). Internal.
 */
import { reconcile } from './reconcile';
import type { ReconcileInput, ReconcileResult } from './reconcile';

/** A carried element enters under its carried id; three passes cover a chain of them. */
const PASS_LIMIT = 3;

export function reconcileStable<E>(input: ReconcileInput<E>): ReconcileResult<E> {
  let result = reconcile(input);
  for (let pass = 1; pass < PASS_LIMIT && asksAgain(input, result); pass++) {
    const second = reconcile({
      ...input,
      current: result.next,
      links: result.links,
      // Refused entries stay refused: a later pass does not undo a judgement.
      detached: new Set([...input.detached, ...result.refused.map((r) => r.element)]),
    });
    result = merge(input, result, second);
  }
  return result;
}

/** An element that entered under an id other than the one it asks for. */
function asksAgain<E>(input: ReconcileInput<E>, result: ReconcileResult<E>): boolean {
  return input.children.some(
    (child) =>
      !input.links.has(child.element) &&
      result.links.has(child.element) &&
      result.links.get(child.element) !== child.requestedId
  );
}

function merge<E>(
  input: ReconcileInput<E>,
  first: ReconcileResult<E>,
  second: ReconcileResult<E>
): ReconcileResult<E> {
  const before = new Set(input.current.map((a) => a.id));
  const nextIds = new Set(second.next.map((a) => a.id));
  // Renames of ids this store held before the flush, composed over both passes; an id a
  // carried entry brought in and gave up again is no rename here.
  const renamed = new Map<string, string>();
  for (const [from, to] of first.renamed) renamed.set(from, second.renamed.get(to) ?? to);
  for (const [from, to] of second.renamed) {
    if (
      before.has(from) &&
      !first.renamed.has(from) &&
      ![...first.renamed.values()].includes(from)
    ) {
      renamed.set(from, to);
    }
  }
  const removed = new Set(
    [...first.removed, ...second.removed].filter((id) => before.has(id) && !nextIds.has(id))
  );
  return {
    next: second.next,
    links: second.links,
    renamed,
    removed,
    waiting: second.waiting,
    refused: [...first.refused, ...second.refused],
    refusedRekeys: second.refusedRekeys,
    selectedCarriedIds: [...first.selectedCarriedIds, ...second.selectedCarriedIds].map(
      (id) => second.renamed.get(id) ?? id
    ),
  };
}
