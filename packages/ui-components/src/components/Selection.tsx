import React from 'react';
import styled from 'styled-components';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';

interface SelectionOverlayProps {
  readonly $left: number;
  readonly $width: number;
  readonly $color: string;
}

const SelectionOverlay = styled.div.attrs<SelectionOverlayProps>((props) => ({
  style: {
    left: `${props.$left}px`,
    width: `${props.$width}px`,
  },
}))<SelectionOverlayProps>`
  position: absolute;
  top: 0;
  background: ${(props) => props.$color};
  height: 100%;
  z-index: 60; /* Above clips (z-index: 10) and fades (z-index: 50), below playhead (z-index: 100) */
  pointer-events: none;
  opacity: 0.3;

  /* Forced colours force a background to the page colour, so the selection
     takes the system selection colour: a see-through fill over the waveform
     and solid edges at its start and end (#1140). */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    opacity: 1;
    box-sizing: border-box;
    background: color-mix(in srgb, ${FORCED_SYSTEM_COLORS.selection} 30%, transparent);
    border-inline: 2px solid ${FORCED_SYSTEM_COLORS.selection};
  }
`;

export interface SelectionProps {
  startPosition: number; // Start position in pixels
  endPosition: number; // End position in pixels
  color?: string;
}

export const Selection: React.FC<SelectionProps> = ({
  startPosition,
  endPosition,
  color = '#00ff00',
}) => {
  const width = Math.max(0, endPosition - startPosition);

  if (width <= 0) {
    return null;
  }

  return <SelectionOverlay $left={startPosition} $width={width} $color={color} data-selection />;
};
