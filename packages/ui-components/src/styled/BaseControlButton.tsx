import styled, { type DefaultTheme } from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRANSPORT_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { defaultTheme } from '../wfpl-theme';
import { toggleKeyDown } from './toggleKeyDown';

/**
 * A colour at `share` per cent: how an unavailable button dims its text, fill
 * and border. Not `opacity`, which would fade the focus ring with them: an
 * `aria-disabled` button keeps focus, and its ring stays at full strength.
 */
/** Core's share for an unavailable transport button, the same in dawcore. */
const DIM_SHARE = UNAVAILABLE_TRANSPORT_BUTTON_SHARE;
const dimmed = (colour: string, share = DIM_SHARE) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

type Themed = { theme: DefaultTheme };
const fill = ({ theme }: Themed) => theme.buttonBackground || defaultTheme.buttonBackground;
const word = ({ theme }: Themed) => theme.buttonText || defaultTheme.buttonText;
const hoverFill = ({ theme }: Themed) =>
  theme.buttonHoverBackground || defaultTheme.buttonHoverBackground;

/** The frame of a toggle that is off, in the colour of its word, an app's own too. */
const FRAME_WIDTH = 2;

/**
 * ControlButton - A colored action button for prominent actions like Play, Pause, Record.
 * For neutral buttons, use BaseButton from the styled primitives.
 *
 * With `aria-pressed` it is a toggle, drawn as Mute and Solo are: filled while
 * on, outlined while off (the button's two theme colours swapped, so the word
 * keeps the contrast the theme gives it, whatever page is behind). It flips
 * once however long Enter is held.
 *
 * Uses theme colors when available, with fallbacks for standalone use.
 */
export const BaseControlButton = styled.button.attrs(toggleKeyDown)`
  padding: 0.5rem 1rem;
  background: ${fill};
  color: ${word};
  border: none;
  border-radius: ${(props) => props.theme.borderRadius};
  cursor: pointer;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
  font-weight: 500;
  transition: background-color 0.15s ease-in-out;

  &:hover:not(:disabled):not([aria-disabled='true']) {
    background: ${hoverFill};
  }

  /* Off. :where() keeps each rule at the weight of the button's own (base,
     hover, unavailable), which it follows, so an app's class wins over it as
     over those. */
  &:where([aria-pressed='false']) {
    background: ${word};
    color: ${fill};
    box-shadow: inset 0 0 0 ${FRAME_WIDTH}px currentColor;
  }

  &:where([aria-pressed='false']):hover:not(:disabled):not([aria-disabled='true']) {
    background: ${word};
    color: ${hoverFill};
  }

  /* A toggle's ring outside its fill, as Mute's and Solo's. */
  &:where([aria-pressed]):focus-visible {
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
  }

  &:disabled,
  &[aria-disabled='true'] {
    background: ${dimmed('#6c757d')};
    color: ${(props) => dimmed(word(props))};
    cursor: not-allowed;
  }

  &:where([aria-pressed='false']):disabled,
  &:where([aria-pressed='false'])[aria-disabled='true'] {
    background: ${(props) => dimmed(word(props))};
    color: ${(props) => dimmed(fill(props))};
  }

  /* An app's content in an unavailable button (an icon, an image) is dimmed
     at the same share by an opacity of its own, which leaves the ring alone,
     in the full text colour so a child in currentColor is not dimmed twice;
     :where() gives the rule no specificity, so an app's own rule wins. */
  :where(&:disabled, &[aria-disabled='true']) > * {
    color: ${word};
    opacity: ${DIM_SHARE / 100};
  }

  :where(&[aria-pressed='false']:disabled, &[aria-pressed='false'][aria-disabled='true']) > * {
    color: ${fill};
  }

  /* Forced colours replace the dimmed colours: GrayText, as a disabled
     native control is drawn. */
  @media ${FORCED_COLORS_QUERY} {
    /* The fill and the frame are gone there: an edge, in the button's size. */
    border: 1px solid ButtonText;
    padding: calc(0.5rem - 1px) calc(1rem - 1px);

    /* A toggle that is on opts out, or it looks like one that is off (#493).
       The opt-out would let an app's own colours for that state through,
       from a selector of any weight: hence the !important, here and below. */
    &[aria-pressed='true'] {
      forced-color-adjust: none !important;
      color: ${FORCED_SYSTEM_COLORS.pressedText} !important;
      background: ${FORCED_SYSTEM_COLORS.pressedFill} !important;
      border-color: ${FORCED_SYSTEM_COLORS.pressedFill} !important;
    }
    &[aria-pressed='true']:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing} !important;
      outline-offset: 1px !important;
    }

    &:disabled,
    &[aria-disabled='true'] {
      color: GrayText !important;
      border-color: GrayText !important;
    }

    /* GrayText is the dimming here: the children's opacity is lifted. */
    :where(&:disabled, &[aria-disabled='true']) > * {
      color: GrayText;
      opacity: 1;
    }

    /* The one that opts out is a GrayText fill under the Canvas colour. */
    &[aria-pressed='true']:disabled,
    &[aria-pressed='true'][aria-disabled='true'] {
      color: Canvas !important;
      background: GrayText !important;
      border-color: GrayText !important;
    }
    :where(&[aria-pressed='true']:disabled, &[aria-pressed='true'][aria-disabled='true']) > * {
      color: Canvas;
      opacity: 1;
    }
  }
`;
