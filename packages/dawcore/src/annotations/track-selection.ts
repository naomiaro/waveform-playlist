/** A track's selection, a holder of an id: it follows a rename and clears when its id goes. Internal. */
import type { AnnotationData } from '@waveform-playlist/core';
import { dispatchSelect } from './track-events';
import { copyAnnotation } from './track-patch';

export class TrackSelection {
  private selectedId: string | null = null;
  /** The last id that was selected: the widgets' Tab stop after a deselect (#723). */
  private lastId: string | null = null;

  private get id(): string | null {
    return this.selectedId;
  }

  private set id(value: string | null) {
    this.selectedId = value;
    if (value !== null) this.lastId = value;
  }

  constructor(
    private readonly host: Element,
    private readonly read: () => readonly AnnotationData[]
  ) {}

  get current(): string | null {
    return this.id;
  }

  /** The selected id, else the last one selected (it may have left the list since). */
  get lastSelected(): string | null {
    return this.selectedId ?? this.lastId;
  }

  /** The last id that was selected, or the one `rememberTabStop` set (the Tab stop memory). */
  get remembered(): string | null {
    return this.lastId;
  }

  /**
   * The widgets' Tab stop memory, with no change of selection: the annotation
   * focus moved to after the focused one was removed, or the memory put back
   * when a later change of the same batch undid that (#723). It is the Tab
   * stop while nothing is selected.
   */
  rememberTabStop(id: string | null): void {
    this.lastId = id;
  }

  /** The page's set, checked against `list` (already flushed by the caller). */
  select(value: string | null, list: readonly AnnotationData[]): void {
    if (value !== null && !list.some((a) => a.id === value)) {
      console.warn(
        '[dawcore] daw-annotation-track: unknown annotation id "' + value + '" — selection ignored'
      );
      return;
    }
    if (value === this.id) return;
    this.id = value;
    this.announce();
  }

  /**
   * The holder rule after a flush: keep an id the list still holds, follow a true
   * rename, else clear; a stashed annotation returning to this track selects again.
   * Set before the commit; returns true when the caller announces after it.
   */
  settle(
    next: readonly AnnotationData[],
    renamed: ReadonlyMap<string, string>,
    carriedSelected: readonly string[]
  ): boolean {
    // The Tab stop memory follows a rename wherever focus is (#723), by the
    // selection's rule below: only when its id has left the list.
    const last = this.lastId;
    if (last !== null && !next.some((a) => a.id === last)) this.lastId = renamed.get(last) ?? last;
    this.memoryBefore = last;
    let id = this.id;
    if (id !== null && !next.some((a) => a.id === id)) id = renamed.get(id) ?? null;
    if (id === null && carriedSelected.length > 0) id = carriedSelected[0];
    const changed = id !== this.id;
    this.id = id;
    return changed;
  }

  /** The memory before the last change: the last `settle`'s, or the memory after a change with no settle (`noSettle`). */
  private memoryBefore: string | null = null;

  /** The Tab stop memory before the change the track is reporting now (#723). */
  get rememberedBeforeChange(): string | null {
    return this.memoryBefore;
  }

  /** A change made without `settle` (a removal after a move): it renames nothing. */
  noSettle(): void {
    this.memoryBefore = this.lastId;
  }

  /** Put back after a failed commit (no event: nothing was announced). */
  restore(id: string | null): void {
    this.id = id;
  }

  /** Clears the selection when it is `id`; returns true when the caller announces. */
  clearIf(id: string): boolean {
    if (this.id !== id) return false;
    this.id = null;
    return true;
  }

  /** `daw-annotation-select` on the host, with a fresh copy of the selected annotation. */
  announce(): void {
    const id = this.id;
    const selected = id === null ? undefined : this.read().find((a) => a.id === id);
    dispatchSelect(this.host, selected ? copyAnnotation(selected) : null);
  }
}
