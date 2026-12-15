import styled from 'styled-components';
import { defaultTheme } from '../wfpl-theme';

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
    background: #6c757d;
    cursor: not-allowed;
    opacity: 0.6;
  }
`;
