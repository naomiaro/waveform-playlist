import React from 'react';
import styled from 'styled-components';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import { stopUnavailableClicks } from '@waveform-playlist/ui-components';

const Button = styled.button`
  padding: 8px 16px;
  background: var(--ifm-color-primary, #3578e5);
  color: var(--wfpl-on-primary, #0a0a0f);
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 0.2s;

  &:hover:not([aria-disabled='true']) {
    background: var(--ifm-color-primary-dark, #2d66c3);
  }

  &[aria-disabled='true'] {
    background: var(--ifm-color-emphasis-200, #e0e0e0);
    color: var(--ifm-color-emphasis-600, #868e96);
    cursor: not-allowed;
  }

  @media ${FORCED_COLORS_QUERY} {
    &[aria-disabled='true'] {
      color: GrayText;
      border-color: GrayText;
    }
  }
`;

interface AddEffectButtonProps {
  /** Nothing to add: the button keeps its focus and ignores a press. */
  unavailable: boolean;
  onAdd: () => void;
  children: React.ReactNode;
}

export const AddEffectButton: React.FC<AddEffectButtonProps> = ({
  unavailable,
  onAdd,
  children,
}) => (
  <Button
    type="button"
    ref={stopUnavailableClicks}
    aria-disabled={unavailable || undefined}
    onClick={onAdd}
  >
    {children}
  </Button>
);
