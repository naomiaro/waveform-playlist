/** A track's element → annotation-id links, with the text each element last showed (R3). Internal. */
import type { AnnotationData } from '@waveform-playlist/core';
import type { AnnotationChild } from './track-records';
import { replaceById } from './track-patch';

export class TrackLinks {
  private byElement = new Map<AnnotationChild, string>();
  /** R3: the text last seen for each linked element (a copy of the declaration, not live state). */
  private readonly lastText = new Map<Element, string>();
  private textChanged = new Set<AnnotationChild>();

  /** The links, for `reconcile`. */
  get map(): ReadonlyMap<AnnotationChild, string> {
    return this.byElement;
  }

  idOf(el: Element): string | undefined {
    return this.byElement.get(el as AnnotationChild);
  }

  elementFor(id: string): AnnotationChild | undefined {
    for (const [el, linkedId] of this.byElement) if (linkedId === id) return el;
    return undefined;
  }

  /** Replace the links after a flush; `entered` elements start from their current text. */
  replace(next: ReadonlyMap<AnnotationChild, string>, entered: readonly AnnotationChild[]): void {
    this.byElement = new Map(next);
    for (const el of entered) this.lastText.set(el, el.textContent ?? '');
  }

  unlink(el: AnnotationChild): void {
    this.byElement.delete(el);
    this.lastText.delete(el);
    this.textChanged.delete(el);
  }

  /** A record says the element's text may have changed. */
  noteText(el: AnnotationChild): void {
    this.textChanged.add(el);
  }

  /** The element's lines when its text differs from the text last seen, else null. */
  changedLines(el: AnnotationChild): string[] | null {
    return (el.textContent ?? '') === this.lastText.get(el) ? null : el.declaredData().lines;
  }

  /**
   * R3: a text record is a request only when the element's text differs from the text
   * last seen for it, so setting the same text never undoes a library edit.
   */
  applyTextChanges(list: readonly AnnotationData[]): readonly AnnotationData[] {
    let next = list;
    for (const el of this.textChanged) {
      const id = this.byElement.get(el);
      const lines = id === undefined ? null : this.changedLines(el);
      if (id === undefined || lines === null) continue;
      this.lastText.set(el, el.textContent ?? '');
      next = replaceById(next, id, (a) => ({ ...a, lines }));
    }
    this.textChanged = new Set();
    return next;
  }
}
