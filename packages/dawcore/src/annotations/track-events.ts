/** Listener sets and the outbound events of `TrackAnnotations`. Internal. */
import type { AnnotationData } from '@waveform-playlist/core';
import { changedIds } from './changed-ids';

/** A set of listeners; a throwing listener is reported and the others still run. */
export class Listeners<T> {
  private listeners = new Set<{ fn: (value: T) => void }>();

  add(fn: (value: T) => void): () => void {
    const entry = { fn };
    this.listeners = new Set([...this.listeners, entry]);
    return () => {
      this.listeners = new Set([...this.listeners].filter((e) => e !== entry));
    };
  }

  emit(value: T): void {
    for (const entry of this.listeners) {
      try {
        entry.fn(value);
      } catch (error) {
        console.warn('[dawcore] Error in an annotation track listener:', error);
      }
    }
  }
}

/**
 * `daw-annotation-update`: in a microtask after a store change, compare the list with the one at
 * the last dispatch (by id, by value) and fire `daw-annotation-update` once per changed
 * id on the element now linked to it. An id new to the list is an entry, not a change.
 */
export class UpdateDispatcher {
  private lastDispatched: readonly AnnotationData[] = [];
  private queued = false;

  constructor(
    private readonly read: () => readonly AnnotationData[],
    private readonly elementFor: (id: string) => Element | undefined
  ) {}

  /** Called on every store notification. */
  schedule(): void {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(() => {
      this.queued = false;
      this.dispatch();
    });
  }

  private dispatch(): void {
    const current = this.read();
    const ids = changedIds(this.lastDispatched, current);
    this.lastDispatched = current;
    for (const id of ids) {
      this.elementFor(id)?.dispatchEvent(
        new CustomEvent('daw-annotation-update', {
          bubbles: true,
          composed: true,
          detail: { annotationId: id },
        })
      );
    }
  }
}

/** `daw-annotation-select` on the track's host; `annotation` is a fresh copy or null. */
export function dispatchSelect(host: Element, annotation: AnnotationData | null): void {
  host.dispatchEvent(
    new CustomEvent('daw-annotation-select', {
      bubbles: true,
      composed: true,
      detail: { annotation },
    })
  );
}
