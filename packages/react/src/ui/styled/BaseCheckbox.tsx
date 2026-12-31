import React, { useLayoutEffect, useRef } from 'react';
import styled from 'styled-components';
import { focusRing } from './focusRing';

/**
 * An `<input>` whose tick is its `checked` also after a click that something above
 * it prevented, as @dnd-kit does with every click during a drag: React has taken
 * the change by then, and the browser puts the tick back after it.
 */
const TickFromState: React.FC<React.ComponentProps<'input'>> = ({ checked, onClick, ...rest }) => {
  const checkedRef = useRef(checked);
  useLayoutEffect(() => {
    checkedRef.current = checked;
  }, [checked]);
  const handleClick = (event: React.MouseEvent<HTMLInputElement>) => {
    onClick?.(event);
    const input = event.currentTarget;
    // The browser is done with the click then.
    setTimeout(() => {
      if (checkedRef.current !== undefined) input.checked = checkedRef.current;
    });
  };
  return <input {...rest} checked={checked} onClick={handleClick} />;
};

/**
 * BaseCheckboxWrapper - Container for checkbox + label
 */
export const BaseCheckboxWrapper = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 0.5rem;
`;

/**
 * BaseCheckbox - A styled checkbox input
 */
export const BaseCheckbox = styled(TickFromState)`
  cursor: pointer;
  accent-color: ${(props) => props.theme.inputFocusBorder};

  ${focusRing()}

  &:disabled {
    cursor: not-allowed;
  }
`;

/**
 * BaseCheckboxLabel - Label for checkboxes
 */
export const BaseCheckboxLabel = styled.label`
  margin: 0;
  cursor: pointer;
  user-select: none;
  font-family: ${(props) => props.theme.fontFamily};
  font-size: ${(props) => props.theme.fontSize};
  color: ${(props) => props.theme.textColor};
`;
