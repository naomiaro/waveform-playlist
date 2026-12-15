import React from 'react';
import styled from 'styled-components';
import { XIcon } from '@phosphor-icons/react/dist/csr/X';

const StyledCloseButton = styled.button`
  position: absolute;
  left: 0;
  top: 0;
  border: none;
  background: transparent;
  color: inherit;
  cursor: pointer;
  font-size: 16px;
  padding: 2px 4px;
  display: flex;
  align-items: center;
  justify-content: center;
  opacity: 0.7;
  transition:
    opacity 0.15s,
    color 0.15s;

  &:hover {
    opacity: 1;
    color: #dc3545;
  }

  /* Full strength on focus, or the opacity would fade the focus ring. */
  &:focus-visible {
    opacity: 1;
  }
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
}

/** An icon button with an ×; the icon is hidden from assistive technology, the name says it. */
export const CloseButton: React.FC<CloseButtonProps> = ({
  onClick,
  title,
  'aria-label': ariaLabel = title ?? 'Remove track',
}) => (
  <StyledCloseButton
    type="button"
    onClick={onClick}
    aria-label={ariaLabel}
    title={title ?? ariaLabel}
  >
    <XIcon size={12} weight="bold" aria-hidden="true" />
  </StyledCloseButton>
);
