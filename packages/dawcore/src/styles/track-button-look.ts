import { unsafeCSS } from 'lit';
import { PRESSED_FOCUS_RING_OFFSET, UNAVAILABLE_TRACK_BUTTON_SHARE } from '@waveform-playlist/core';

/** Core's share of its colours an unavailable track button keeps, as a CSS percentage. */
export const UNAVAILABLE_PERCENT = unsafeCSS(`${UNAVAILABLE_TRACK_BUTTON_SHARE}%`);

/** The same share as an opacity, for content the page slots into the button. */
export const UNAVAILABLE_OPACITY = unsafeCSS(String(UNAVAILABLE_TRACK_BUTTON_SHARE / 100));

/** Core's offset of a pressed toggle's focus ring, outside its fill. */
export const PRESSED_RING_OFFSET = unsafeCSS(`${PRESSED_FOCUS_RING_OFFSET}px`);
