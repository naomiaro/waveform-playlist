import type { DawAudioClipElement } from '../elements/daw-audio-clip';
import type { DawMidiClipElement } from '../elements/daw-midi-clip';

/** An element that declares a clip. Its tag is the clip's kind. */
export type ClipElement = DawAudioClipElement | DawMidiClipElement;

const MIDI_CLIP_TAG = 'daw-midi-clip';

/**
 * How a clip element is found and recognised: the one list of its tags. A
 * query or a tag check written anywhere else can miss one of them, and a clip
 * of that kind would then outlive its element or never enter.
 */
const CLIP_TAGS: readonly string[] = ['daw-audio-clip', MIDI_CLIP_TAG];

/** Matches every clip element. */
export const CLIP_ELEMENT_SELECTOR = CLIP_TAGS.join(', ');

/** Whether an element is a clip element, by its tag: one not defined yet too (`isUpgradedClip`). */
export function isClipElement(el: Element): el is ClipElement {
  return CLIP_TAGS.includes(el.localName);
}

/** Whether a clip element declares a MIDI clip. */
export function isMidiClipElement(el: ClipElement): el is DawMidiClipElement {
  return el.localName === MIDI_CLIP_TAG;
}

/** The clip elements anywhere inside `root`, in document order, not defined ones too. */
export function clipElementsIn(root: ParentNode): ClipElement[] {
  return [...root.querySelectorAll<ClipElement>(CLIP_ELEMENT_SELECTOR)];
}

/** A clip element's `peaks-src`, '' for none. */
export function peaksSrcOf(el: ClipElement): string {
  return isMidiClipElement(el) ? '' : el.peaksSrc || '';
}
