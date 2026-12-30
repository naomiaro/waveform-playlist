import { css, unsafeCSS } from 'lit';
import {
  FOCUS_RING_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { themeVar } from './theme';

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

/** The focus ring of a track control, as an `outline`: core's width, in the strip's text colour. */
export const CONTROL_RING = unsafeCSS(
  `${FOCUS_RING_WIDTH}px solid ${themeVar('--daw-controls-text')}`
);

/** Core's offset of a pressed toggle's focus ring, outside its fill. */
export const TOGGLE_RING_OFFSET = unsafeCSS(`${TOGGLE_FOCUS_RING_OFFSET}px`);

/** Core's offset of the focus ring of a control the strip's edge can clip, inside its box. */
export const INSET_RING_OFFSET = unsafeCSS(`${INSET_FOCUS_RING_OFFSET}px`);

/**
 * The focus ring of a button at the strip's edge, which clips: inside its box.
 * In forced colours the highlight colour is also that of the selected track's
 * mark, which it touches, so it is `CanvasText` there, as in React
 * (ui-components' `insetFocusRing`).
 */
export const INSET_BUTTON_RING = css`
  button:focus-visible {
    outline: ${CONTROL_RING};
    outline-offset: ${INSET_RING_OFFSET};
  }
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    button:focus-visible {
      outline-color: CanvasText !important;
    }
  }
`;

/** The 1 px border these controls have, and the ring inside it. */
const FILLED_RING_OFFSET = unsafeCSS(`${-(1 + FOCUS_RING_WIDTH)}px`);

/**
 * The focus ring of a control that is placed on the page with a fill of its own
 * (the transport buttons, `<daw-time-format>`, `<daw-clip-controls>`): inside
 * the control, in the colour of its word, which stands out from the fill. Not
 * outside: nothing ties `--daw-controls-text` to the page's background, and the
 * default would be 1.5:1 on a white page. An unavailable button's word is dimmed,
 * so its ring takes the undimmed colour.
 */
export const FILLED_CONTROL_RING = css`
  :is(button, input, select):focus-visible {
    outline: ${unsafeCSS(FOCUS_RING_WIDTH)}px solid currentColor;
    outline-offset: ${FILLED_RING_OFFSET};
  }
  button[aria-disabled='true']:not([aria-pressed='true']):focus-visible {
    outline-color: ${themeVar('--daw-controls-text')};
  }
  @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
    :is(button, input, select):focus-visible,
    button[aria-disabled='true']:not([aria-pressed='true']):focus-visible {
      outline-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)} !important;
    }
  }
`;

/** Core's smallest side of a pointer target (WCAG 2.5.8), as a CSS length. */
export const TARGET_SIZE = unsafeCSS(`${MIN_TARGET_SIZE}px`);
