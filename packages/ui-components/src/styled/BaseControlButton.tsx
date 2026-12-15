import styled from 'styled-components';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import { defaultTheme } from '../wfpl-theme';

/**
 * A colour at `share` per cent: how an unavailable button dims its text, fill
 * and border. Not `opacity`, which would fade the focus ring with them: an
 * `aria-disabled` button keeps focus, and its ring stays at full strength.
 */
const dimmed = (colour: string, share = 60) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

/**
 * ControlButton - A colored action button for prominent actions like Play, Pause, Record.
 * For neutral buttons, use BaseButton from the styled primitives.
 *
 * Uses theme colors when available, with fallbacks for standalone use.
 */
export const BaseControlButton = styled.button`
  padding: 0.5rem 1rem;
  background: ${(props) => props.theme.buttonBackground || defaultTheme.buttonBackground};
  color: ${(props) => props.theme.buttonText || defaultTheme.buttonText};
  border: none;
  border-radius: ${(props) => props.theme.borderRadius};
  cursor: pointer;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
  font-weight: 500;
  transition: background-color 0.15s ease-in-out;

  &:hover:not(:disabled):not([aria-disabled='true']) {
    background: ${(props) =>
      props.theme.buttonHoverBackground || defaultTheme.buttonHoverBackground};
  }

  &:disabled,
  &[aria-disabled='true'] {
    background: ${dimmed('#6c757d')};
    color: ${(props) => dimmed(props.theme.buttonText || defaultTheme.buttonText)};
    cursor: not-allowed;
  }

  /* Forced colours replace the dimmed colours: GrayText, as a disabled
     native control is drawn. */
  @media ${FORCED_COLORS_QUERY} {
    &:disabled,
    &[aria-disabled='true'] {
      color: GrayText;
      border-color: GrayText;
    }
  }
`;
