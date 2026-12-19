import { css } from 'styled-components';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';

/**
 * The focus ring, in forced colours, of a button at the edge of a track's
 * controls. The browser's ring and the selected track's mark beside it are
 * both the highlight colour there and run into each other, so this one is
 * `CanvasText`. It is drawn inside the button, where the edge of the controls
 * does not cut it.
 */
export const forcedInsetFocusRing = css`
  @media ${FORCED_COLORS_QUERY} {
    &:focus-visible {
      outline: 2px solid CanvasText;
      outline-offset: -2px;
    }
  }
`;
