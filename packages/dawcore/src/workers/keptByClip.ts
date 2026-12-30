import { sameValues } from './segments';

/**
 * The last value made for each clip, until the clip or what else it was made from
 * is another one. By the clip's id, never by its object alone: the undo history
 * holds every clip object there was, and with them all their values.
 */
export class KeptByClip<T> {
  private readonly _kept = new Map<string, { key: readonly unknown[]; value: T }>();

  get size(): number {
    return this._kept.size;
  }

  /** The kept value, else a new one. Without an `id` (the times of a drag) it is not kept. */
  get(clip: { readonly id?: string }, key: readonly unknown[], make: () => T): T {
    if (clip.id === undefined) return make();
    const whole = [clip, ...key];
    const kept = this._kept.get(clip.id);
    if (kept && sameValues(kept.key, whole)) return kept.value;
    const value = make();
    this._kept.set(clip.id, { key: whole, value });
    return value;
  }

  /** Drops the values of all other clips. */
  keepOnly(ids: ReadonlySet<string>): void {
    for (const id of this._kept.keys()) if (!ids.has(id)) this._kept.delete(id);
  }
}
