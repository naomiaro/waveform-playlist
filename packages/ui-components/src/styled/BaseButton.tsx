import styled from 'styled-components';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import { focusRing } from './focusRing';

/**
 * A colour at `share` per cent: how an unavailable button dims its text, fill
 * and border. Not `opacity`, which would fade the focus ring with them: an
 * `aria-disabled` button keeps focus, and its ring stays at full strength.
 */
const DIM_SHARE = 60;
const dimmed = (colour: string, share = DIM_SHARE) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

/**
 * BaseButton - A styled button component that uses theme values
 *
 * This provides consistent styling across all button elements in the waveform playlist.
 */
export const BaseButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.5rem 1rem;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
  font-weight: 500;
  color: ${(props) => props.theme.buttonText};
  background-color: ${(props) => props.theme.buttonBackground};
  border: 1px solid ${(props) => props.theme.buttonBorder};
  border-radius: ${(props) => props.theme.borderRadius};
  cursor: pointer;
  transition:
    background-color 0.15s ease-in-out,
    border-color 0.15s ease-in-out;

  &:hover:not(:disabled):not([aria-disabled='true']) {
    background-color: ${(props) => props.theme.buttonHoverBackground};
  }

  ${focusRing()}

  &:disabled,
  &[aria-disabled='true'] {
    color: ${(props) => dimmed(props.theme.buttonText)};
    background-color: ${(props) => dimmed(props.theme.buttonBackground)};
    border-color: ${(props) => dimmed(props.theme.buttonBorder)};
    cursor: not-allowed;
  }

  /* An app's content in an unavailable button (an icon, an image) is dimmed
     at the same share by an opacity of its own, which leaves the ring alone,
     in the full text colour so a child in currentColor is not dimmed twice;
     :where() gives the rule no specificity, so an app's own rule wins. */
  :where(&:disabled, &[aria-disabled='true']) > * {
    color: ${(props) => props.theme.buttonText};
    opacity: ${DIM_SHARE / 100};
  }

  /* Forced colours replace the dimmed colours: GrayText, as a disabled
     native control is drawn. !important: an app's own colour would be forced
     to that of an available button. */
  @media ${FORCED_COLORS_QUERY} {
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
  }
`;
