import type { DawClipElement } from '../elements/daw-clip';

/**
 * How a clip element is found and recognised: the one list of its tags. A
 * query or a tag check written anywhere else can miss one of them, and a clip
 * of that kind would then outlive its element or never enter.
 */
const CLIP_TAGS: readonly string[] = ['daw-clip'];

/** Matches every clip element. */
export const CLIP_ELEMENT_SELECTOR = CLIP_TAGS.join(', ');

/** Whether an element is a clip element, by its tag: one not defined yet too (`isUpgradedClip`). */
export function isClipElement(el: Element): el is DawClipElement {
  return CLIP_TAGS.includes(el.localName);
}

/** The clip elements anywhere inside `root`, in document order, not defined ones too. */
export function clipElementsIn(root: ParentNode): DawClipElement[] {
  return [...root.querySelectorAll<DawClipElement>(CLIP_ELEMENT_SELECTOR)];
}
