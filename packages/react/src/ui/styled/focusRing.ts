import { css } from 'styled-components';
import {
  FOCUS_RING_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  INSET_FOCUS_RING_OFFSET,
  TOGGLE_FOCUS_RING_OFFSET,
} from '@waveform-playlist/core';
import { defaultTheme } from '../wfpl-theme';

const ring = (offset: number, forcedColour: string) => css`
  &:focus-visible {
    outline: ${FOCUS_RING_WIDTH}px solid
      ${(props) => props.theme.textColor || defaultTheme.textColor};
    outline-offset: ${offset}px;
  }
  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline-color: ${forcedColour} !important;
    }
  }
`;

/**
 * The focus ring of a control: core's width, in the theme's text colour. It is
 * drawn outside the control, off its fill, which can be the ring's own colour.
 */
export const focusRing = (offset: number = TOGGLE_FOCUS_RING_OFFSET) =>
  ring(offset, FORCED_SYSTEM_COLORS.focusRing);

/**
 * The ring of a button at the edge of a track's controls: inside the button,
 * where that edge does not cut it. In forced colours the highlight colour is
 * also that of the selected track's mark beside it, and the two would run into
 * each other, so it is `CanvasText` there.
 */
export const insetFocusRing = ring(INSET_FOCUS_RING_OFFSET, 'CanvasText');
