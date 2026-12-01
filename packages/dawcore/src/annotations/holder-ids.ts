/**
 * The holder rule after a flush (#983, spec "Ids"), for a holder of ids outside the
 * track (the editor's drag), as `TrackSelection.settle` applies it to the selection.
 * Internal.
 */
import type { AnnotationData } from '@waveform-playlist/core';
import type { IdsChange } from './track-flush';

/**
 * The id a holder keeps after a flush: its own when the final list still holds it
 * (`held`; node reuse stays with the item), the new id of a true rename, else null
 * (gone).
 */
export function followHolder(
  id: string,
  change: IdsChange,
  held: ReadonlySet<string>
): string | null {
  if (held.has(id)) return id;
  return change.renamed.get(id) ?? null;
}

/**
 * A held list (a drag's snapshot) after a flush, each id by the holder rule. An
 * annotation whose id is gone leaves, and so does one that keeps an id a rename of a
 * gone id now gives to another annotation (its own annotation left in that flush).
 */
export function followIds(
  list: readonly AnnotationData[],
  change: IdsChange,
  held: ReadonlySet<string>
): readonly AnnotationData[] {
  const taken = new Set(
    [...change.renamed].filter(([from]) => !held.has(from)).map(([, to]) => to)
  );
  return list.flatMap((a) => {
    const id = followHolder(a.id, change, held);
    if (id === null) return [];
    if (id !== a.id) return [{ ...a, id }];
    return taken.has(id) ? [] : [a];
  });
}
