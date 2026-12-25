import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  ignoreHeldEnter,
  MIN_TARGET_SIZE,
  TOGGLE_FOCUS_RING_OFFSET,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { defaultTheme } from '../../wfpl-theme';

/**
 * A colour at `share` per cent: how an unavailable button dims its text, fill
 * and border. Not `opacity`, which would fade the focus ring with them: an
 * `aria-disabled` button keeps focus, and its ring stays at full strength.
 */
/** Core's share for an unavailable track button, the same in dawcore. */
const DIM_SHARE = UNAVAILABLE_TRACK_BUTTON_SHARE;
const dimmed = (colour: string, share = DIM_SHARE) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

/**
 * The content an app passes into an unavailable button (an icon, an image)
 * is dimmed at the same share by an opacity of its own, which leaves the
 * button's ring alone. It takes the button's full text colour, so a child in
 * currentColor is not dimmed twice, and `:where` gives the rule no
 * specificity, so an app's own rule for the child wins.
 */
const dimmedChildren = (colour: string, share: number) => `
  :where(&:disabled, &[aria-disabled='true']) > * {
    color: ${colour};
    opacity: ${share / 100};
  }
`;

/**
 * TrackControls Button - Small button for track controls (Mute, Solo, etc.)
 *
 * Supports variants: outline (default), danger (a pressed Mute: the theme's
 * `muteButtonColor`), info (a pressed Solo: `soloButtonColor`), both with
 * `pressedButtonTextColor`. Uses theme values for consistent styling.
 *
 * With `aria-pressed` it is a toggle, and flips once however long Enter is held.
 */
export const Button = styled.button.attrs((props) => ({
  type: 'button',
  // Capture: an attr named `onKeyDown` would replace the caller's own.
  ...(props['aria-pressed'] != null && { onKeyDownCapture: ignoreHeldEnter }),
}))<{ $variant?: 'outline' | 'danger' | 'info' }>`
  display: inline-block;
  font-family: ${(props) => props.theme.fontFamily};
  font-weight: 500;
  text-align: center;
  vertical-align: middle;
  user-select: none;
  box-sizing: border-box;
  min-width: ${MIN_TARGET_SIZE}px;
  min-height: ${MIN_TARGET_SIZE}px;
  padding: 0.25rem 0.4rem;
  font-size: ${(props) => props.theme.fontSizeSmall};
  line-height: 1;
  border-radius: ${(props) => props.theme.borderRadius};
  transition:
    color 0.15s ease-in-out,
    background-color 0.15s ease-in-out,
    border-color 0.15s ease-in-out;
  cursor: pointer;

  &:disabled,
  &[aria-disabled='true'] {
    cursor: not-allowed;
  }

  ${(props) => {
    if (props.$variant === 'danger' || props.$variant === 'info') {
      // Pressed Mute (danger) and Solo (info): a solid fill of the theme's
      // colour with the pressed text, kept under the pointer, as
      // <daw-editor>'s pressed toggles (#818).
      const fill =
        props.$variant === 'danger'
          ? props.theme.muteButtonColor || defaultTheme.muteButtonColor!
          : props.theme.soloButtonColor || defaultTheme.soloButtonColor!;
      const text = props.theme.pressedButtonTextColor || defaultTheme.pressedButtonTextColor!;
      return `
        color: ${text};
        background-color: ${fill};
        border: 1px solid ${fill};

        &:disabled,
        &[aria-disabled='true'] {
          color: ${dimmed(text)};
          background-color: ${dimmed(fill)};
          border-color: ${dimmed(fill)};
        }
        ${dimmedChildren(text, DIM_SHARE)}
      `;
    } else {
      // outline variant (default) - uses theme colors
      return `
        color: ${props.theme.textColor};
        background-color: transparent;
        border: 1px solid ${props.theme.borderColor};

        &:disabled,
        &[aria-disabled='true'] {
          color: ${dimmed(props.theme.textColor)};
          border-color: ${dimmed(props.theme.borderColor)};
        }
        ${dimmedChildren(props.theme.textColor, DIM_SHARE)}

        /* Inverted: the theme's text and background colours swap, so the
           text keeps the contrast the theme gives its text */
        &:hover:not([aria-disabled='true']) {
          color: ${props.theme.backgroundColor};
          background-color: ${props.theme.textColor};
          border-color: ${props.theme.textColor};
        }
      `;
    }
  }}

  /* A toggle's ring outside its fill, which the browser's ring does not
     reach 3:1 against: the pressed fill, and the outline variant's solid
     hover fill under the pointer (core's offset, as in dawcore). */
  &[aria-pressed]:focus-visible {
    outline-offset: ${TOGGLE_FOCUS_RING_OFFSET}px;
  }

  /* Forced colours would paint a pressed toggle (Mute, Solo) in the same
     button colours as an unpressed one: it takes core's pressed colours
     instead, also under the pointer (#493). All !important: after the opt-out
     an app's own rule would show, and an unavailable button in an app's colour
     would be forced to the look of an available one. */
  @media ${FORCED_COLORS_QUERY} {
    &[aria-pressed='true'] {
      forced-color-adjust: none !important;
      color: ${FORCED_SYSTEM_COLORS.pressedText} !important;
      background: ${FORCED_SYSTEM_COLORS.pressedFill} !important;
      border-color: ${FORCED_SYSTEM_COLORS.pressedFill} !important;
    }
    /* The opt-out keeps the browser's focus ring in its normal colour, on the
       button's edge over the fill: ring a keyboard focus outside it. */
    &[aria-pressed='true']:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing} !important;
      outline-offset: 1px !important;
    }

    /* Forced colours replace the dimmed colours: GrayText, as a disabled
       native control is drawn. A pressed one, which opts out of the forcing,
       is a GrayText fill under the Canvas colour. */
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
