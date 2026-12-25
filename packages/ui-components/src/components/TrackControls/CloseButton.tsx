import React from 'react';
import styled from 'styled-components';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';
import {
  FORCED_COLORS_QUERY,
  ignoreHeldEnter,
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { defaultTheme } from '../../wfpl-theme';
import { stopUnavailableClicks } from '../../utils/stopUnavailableClicks';
import { forcedInsetFocusRing } from '../../styled/forcedInsetFocusRing';

/**
 * The glyph is a solid muted colour at rest, not a faded one (an opacity
 * would fade the focus ring with it), and the theme's
 * `removeButtonHoverColor` under the pointer: as `<daw-editor>`'s
 * `<daw-remove-track-button>` (#818).
 */
const StyledCloseButton = styled.button`
  position: absolute;
  left: 0;
  top: 0;
  border: none;
  background: transparent;
  color: ${(props) => props.theme.textColorMuted || defaultTheme.textColorMuted};
  cursor: pointer;
  font-size: 16px;
  box-sizing: border-box;
  min-width: ${MIN_TARGET_SIZE}px;
  min-height: ${MIN_TARGET_SIZE}px;
  padding: 2px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: color 0.15s;

  /* Inside: the button sits in the panel's corner, which clips. */
  &:focus-visible {
    outline-offset: ${INSET_FOCUS_RING_OFFSET}px;
  }

  /* Unavailable for now: the glyph is dimmed, the focus ring is not. */
  &[aria-disabled='true'] {
    color: ${(props) =>
      `color-mix(in srgb, ${props.theme.textColorMuted || defaultTheme.textColorMuted} ${UNAVAILABLE_TRACK_BUTTON_SHARE}%, transparent)`};
    cursor: not-allowed;
  }

  @media ${FORCED_COLORS_QUERY} {
    &[aria-disabled='true'] {
      color: GrayText;
    }
  }

  &:hover:not([aria-disabled='true']) {
    color: ${(props) => props.theme.removeButtonHoverColor || defaultTheme.removeButtonHoverColor};
  }

  ${forcedInsetFocusRing}
`;

export interface CloseButtonProps {
  onClick: (e: React.MouseEvent) => void;
  /**
   * The button's name. Default: `title` when it is given, else
   * `Remove track`; browser's `TrackRemoveButton` adds the track.
   */
  'aria-label'?: string;
  /** The tooltip. Default: the name. */
  title?: string;
  /**
   * The button is unavailable for now: it is dimmed and keeps the focus, and a
   * press does nothing and reaches no handler above it. Default `false`.
   */
  'aria-disabled'?: boolean;
}

/** An icon button with an ×; the icon is hidden from assistive technology, the name says it.
 * One press of Enter is one click, however long it is held. */
export const CloseButton: React.FC<CloseButtonProps> = ({
  onClick,
  title,
  'aria-label': ariaLabel = title ?? 'Remove track',
  'aria-disabled': unavailable = false,
}) => (
  <StyledCloseButton
    type="button"
    onClick={onClick}
    onKeyDown={ignoreHeldEnter}
    aria-label={ariaLabel}
    title={title ?? ariaLabel}
    aria-disabled={unavailable || undefined}
    ref={stopUnavailableClicks}
  >
    <XIcon size={12} weight="bold" aria-hidden="true" />
  </StyledCloseButton>
);
