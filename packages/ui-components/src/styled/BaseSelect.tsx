import styled from 'styled-components';

/**
 * The select's arrow: a downward triangle 10 px wide and 5 px high, its right
 * edge 1 px left of the padding's 0.75rem, drawn as two half-squares in the
 * select's text colour. Gradients, not an SVG image: an image is a document of
 * its own, where a theme colour written as `var(--x)` or `currentColor` does
 * not resolve.
 */
const ARROW_SIZE = '5px 5px';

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
  outline: none;
  cursor: pointer;
  appearance: none;
  background-image:
    linear-gradient(45deg, transparent 50%, ${(props) => props.theme.inputText} 50%),
    linear-gradient(-45deg, transparent 50%, ${(props) => props.theme.inputText} 50%);
  background-repeat: no-repeat;
  background-size: ${ARROW_SIZE}, ${ARROW_SIZE};
  background-position:
    right calc(0.75rem + 6px) center,
    right calc(0.75rem + 1px) center;
  transition:
    border-color 0.15s ease-in-out,
    box-shadow 0.15s ease-in-out;

  &:focus {
    border-color: ${(props) => props.theme.inputFocusBorder};
    box-shadow: 0 0 0 2px ${(props) => props.theme.inputFocusBorder}33;
  }

  &:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  /* Style native option elements for dark mode support */
  option {
    color: ${(props) => props.theme.inputText};
    background-color: ${(props) => props.theme.inputBackground};
  }
`;

/**
 * BaseSelectSmall - A smaller variant for compact layouts
 */
export const BaseSelectSmall = styled(BaseSelect)`
  padding: 0.25rem 1.75rem 0.25rem 0.5rem;
  font-size: ${(props) => props.theme.fontSizeSmall};
`;
