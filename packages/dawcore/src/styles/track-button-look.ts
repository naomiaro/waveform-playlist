import { unsafeCSS } from 'lit';
import {
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
} from '@waveform-playlist/core';

/** Core's share of its colours an unavailable track button keeps, as a CSS percentage. */
export const UNAVAILABLE_PERCENT = unsafeCSS(`${UNAVAILABLE_TRACK_BUTTON_SHARE}%`);

/** The same share as an opacity, for content the page slots into the button. */
export const UNAVAILABLE_OPACITY = unsafeCSS(String(UNAVAILABLE_TRACK_BUTTON_SHARE / 100));

/** Core's share for an unavailable transport button, as a CSS percentage. */
export const UNAVAILABLE_TRANSPORT_PERCENT = unsafeCSS(`${UNAVAILABLE_TRANSPORT_BUTTON_SHARE}%`);

/** The same share as an opacity, for content the page slots into the button. */
export const UNAVAILABLE_TRANSPORT_OPACITY = unsafeCSS(
  String(UNAVAILABLE_TRANSPORT_BUTTON_SHARE / 100)
);

/** Core's offset of a pressed toggle's focus ring, outside its fill. */
export const TOGGLE_RING_OFFSET = unsafeCSS(`${TOGGLE_FOCUS_RING_OFFSET}px`);

/** Core's offset of the focus ring of a control the strip's edge can clip, inside its box. */
export const INSET_RING_OFFSET = unsafeCSS(`${INSET_FOCUS_RING_OFFSET}px`);

/** Core's smallest side of a pointer target (WCAG 2.5.8), as a CSS length. */
export const TARGET_SIZE = unsafeCSS(`${MIN_TARGET_SIZE}px`);
