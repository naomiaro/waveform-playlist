import styled from 'styled-components';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { focusRing } from './focusRing';

/**
 * The select's arrow: a downward triangle 10 px wide and 5 px high, its right
 * edge 1 px left of the padding's 0.75rem, drawn as two half-squares in
 * `color`. Gradients, not an SVG image: an image is a document of its own,
 * where a theme colour written as `var(--x)` or `currentColor` does not
 * resolve. The 1 px soft edge antialiases the diagonal at any position.
 */
function arrowImage(color: string): string {
  const edge = `transparent calc(50% - 0.5px), ${color} calc(50% + 0.5px)`;
  return `linear-gradient(45deg, ${edge}), linear-gradient(-45deg, ${edge})`;
}

/** Where the arrow is, one value for each of its two halves. */
const ARROW_SIZE = '5px 5px, 5px 5px';
const ARROW_POSITION = 'right calc(0.75rem + 6px) center, right calc(0.75rem + 1px) center';

/**
 * BaseSelect - A styled select component that uses theme values
 *
 * This provides consistent styling across all select elements in the waveform playlist.
 */
export const BaseSelect = styled.select`
  padding: 0.5rem 2rem 0.5rem 0.75rem;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
  color: ${(props) => props.theme.inputText};
  background-color: ${(props) => props.theme.inputBackground};
  border: 1px solid ${(props) => props.theme.inputBorder};
  border-radius: ${(props) => props.theme.borderRadius};
  cursor: pointer;
  appearance: none;
  /* currentColor (the select's text colour) when there is no theme */
  background-image: ${(props) => arrowImage(props.theme.inputText || 'currentColor')};
  background-repeat: no-repeat;
  background-size: ${ARROW_SIZE};
  background-position: ${ARROW_POSITION};
  transition: border-color 0.15s ease-in-out;

  &:focus {
    border-color: ${(props) => props.theme.inputFocusBorder};
  }

  ${focusRing()}

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Style native option elements for dark mode support */
  option {
    color: ${(props) => props.theme.inputText};
    background-color: ${(props) => props.theme.inputBackground};
  }

  /* Forced colours drop a background image that is not a url(), so the arrow
     would be gone: the select opts out and draws itself, its arrow and its
     options in system colours, an outline in core's focus-ring colour on
     keyboard focus (the opt-out would keep the browser's ring in its own
     colour), and GrayText when disabled, as a native control does. All
     !important: after the opt-out an app's own rule would show, and its
     'background' would take the arrow away. */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none !important;
    color: CanvasText !important;
    background-color: Canvas !important;
    border-color: CanvasText !important;
    background-image: ${arrowImage('CanvasText')} !important;
    background-repeat: no-repeat !important;
    background-size: ${ARROW_SIZE} !important;
    background-position: ${ARROW_POSITION} !important;

    &:focus-visible {
      outline: 2px solid ${FORCED_SYSTEM_COLORS.focusRing} !important;
      outline-offset: 1px !important;
    }

    &:disabled {
      color: GrayText !important;
      border-color: GrayText !important;
      background-image: ${arrowImage('GrayText')} !important;
      opacity: 1;
    }

    option {
      color: CanvasText !important;
      background: Canvas !important;
    }
  }
`;

/**
 * BaseSelectSmall - A smaller variant for compact layouts
 */
export const BaseSelectSmall = styled(BaseSelect)`
  padding: 0.25rem 1.75rem 0.25rem 0.5rem;
  font-size: ${(props) => props.theme.fontSizeSmall};
`;
