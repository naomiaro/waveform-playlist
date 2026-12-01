/** A track's element → annotation-id links, with the text each element last showed (R3). Internal. */
import type { AnnotationData } from '@waveform-playlist/core';
import type { AnnotationChild } from './track-records';
import { replaceById } from './track-patch';

/** A text request found at a flush: the element's new text and lines. */
export interface TextPatch {
  el: AnnotationChild;
  id: string;
  text: string;
  lines: string[];
}

/** The text requests of one flush, and every element whose record it consumed. */
export interface TextPatches {
  patches: TextPatch[];
  consumed: AnnotationChild[];
}

/** `list` with each patch's lines applied. */
export function applyTextPatches(
  list: readonly AnnotationData[],
  patches: readonly TextPatch[]
): readonly AnnotationData[] {
  return patches.reduce(
    (next, { id, lines }) => replaceById(next, id, (a) => ({ ...a, lines })),
    list
  );
}

export class TrackLinks {
  private byElement = new Map<AnnotationChild, string>();
  /** R3: the text last seen for each linked element (a copy of the declaration, not live state). */
  private lastText = new Map<Element, string>();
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

  lastSeen(el: Element): string | undefined {
    return this.lastText.get(el);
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
   * last seen for it, so setting the same text never undoes a library edit. Pure: the
   * caller marks the patches seen once its commit succeeded.
   */
  textPatches(): TextPatches {
    const patches: TextPatch[] = [];
    for (const el of this.textChanged) {
      const id = this.byElement.get(el);
      const lines = id === undefined ? null : this.changedLines(el);
      if (id !== undefined && lines !== null) {
        patches.push({ el, id, text: el.textContent ?? '', lines });
      }
    }
    return { patches, consumed: [...this.textChanged] };
  }

  markSeen({ patches, consumed }: TextPatches): void {
    for (const { el, text } of patches) if (this.byElement.has(el)) this.lastText.set(el, text);
    for (const el of consumed) this.textChanged.delete(el);
  }

  /** A restore of the links as they are now (a failed commit puts them back). */
  snapshot(): () => void {
    const saved = {
      byElement: new Map(this.byElement),
      lastText: new Map(this.lastText),
      textChanged: new Set(this.textChanged),
    };
    return () => {
      this.byElement = saved.byElement;
      this.lastText = saved.lastText;
      this.textChanged = saved.textChanged;
    };
  }
}
