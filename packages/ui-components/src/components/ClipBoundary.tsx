import React, { FunctionComponent } from 'react';
import styled from 'styled-components';

export const CLIP_BOUNDARY_WIDTH = 8; // Width of the draggable boundary in pixels
export const CLIP_BOUNDARY_WIDTH_TOUCH = 24; // Larger touch target for mobile (minimum 44px recommended, but 24px works well for trim handles)

type BoundaryEdge = 'left' | 'right';

interface BoundaryContainerProps {
  readonly $edge: BoundaryEdge;
  readonly $isDragging?: boolean;
  readonly $touchOptimized?: boolean;
}

const BoundaryContainer = styled.div<BoundaryContainerProps>`
  position: absolute;
  ${(props) => (props.$edge === 'left' ? 'left: 0;' : 'right: 0;')}
  top: 0;
  bottom: 0;
  width: ${(props) => (props.$touchOptimized ? CLIP_BOUNDARY_WIDTH_TOUCH : CLIP_BOUNDARY_WIDTH)}px;
  cursor: col-resize;
  user-select: none;
  z-index: 105; /* Above waveform, below header */
  pointer-events: auto; /* Re-enable pointer events (parent ClipContainer has pointer-events: none) */
  touch-action: none; /* Prevent browser scroll during drag on touch devices */

  /* Invisible by default; the :hover and :active rules below make it visible */
  background: ${(props) => (props.$isDragging ? 'rgba(255, 255, 255, 0.4)' : 'transparent')};

  ${(props) =>
    props.$edge === 'left'
      ? `border-left: 2px solid ${props.$isDragging ? 'rgba(255, 255, 255, 0.8)' : 'transparent'};`
      : `border-right: 2px solid ${props.$isDragging ? 'rgba(255, 255, 255, 0.8)' : 'transparent'};`}

  transition: background 0.15s ease, border-color 0.15s ease;

  &:hover {
    background: rgba(255, 255, 255, 0.2);
    ${(props) =>
      props.$edge === 'left'
        ? 'border-left: 2px solid rgba(255, 255, 255, 0.5);'
        : 'border-right: 2px solid rgba(255, 255, 255, 0.5);'}
  }

  &:active {
    background: rgba(255, 255, 255, 0.4);
    ${(props) =>
      props.$edge === 'left'
        ? 'border-left: 2px solid rgba(255, 255, 255, 0.8);'
        : 'border-right: 2px solid rgba(255, 255, 255, 0.8);'}
  }
`;

/**
 * A trim handle is for the pointer only until trimming has a keyboard way
 * (#1113): out of the Tab order and out of the accessibility tree (#1112).
 * Written before dnd-kit reads the element: its Accessibility plugin adds a
 * button role, a Tab stop, a role description and keyboard instructions
 * only where the attribute is missing, and it is on under a drag provider
 * that keeps dnd-kit's default plugins (an app's own, or none at all).
 */
const POINTER_ONLY = {
  tabIndex: -1,
  role: 'none',
  'aria-hidden': true,
  'aria-roledescription': '',
  'aria-describedby': '',
} as const;

/**
 * A press leaves focus where it was, as on `<daw-editor>`'s handles: the
 * handle is out of the accessibility tree, and focus on it would be lost to
 * a screen reader. dnd-kit starts its drag from `pointerdown`, which this
 * does not touch.
 */
const keepFocus = (e: React.MouseEvent<HTMLDivElement>) => e.preventDefault();

interface BoundaryDragHandleProps {
  ref: (element: Element | null) => void;
  isDragging?: boolean;
}

export interface ClipBoundaryProps {
  clipId: string;
  edge: BoundaryEdge;
  dragHandleProps?: BoundaryDragHandleProps;
  /**
   * Enable larger touch targets for mobile devices.
   * When true, boundary width increases from 8px to 24px for easier touch targeting.
   */
  touchOptimized?: boolean;
}

/**
 * ClipBoundary component - Draggable edge for trimming clips
 *
 * Renders at the left or right edge of a clip.
 * Drag to trim the clip (adjust offset and duration).
 * Supports bidirectional trimming (trim in and out).
 *
 * On mobile (touchOptimized=true), boundaries are wider for easier targeting.
 */
export const ClipBoundary: FunctionComponent<ClipBoundaryProps> = ({
  clipId,
  edge,
  dragHandleProps,
  touchOptimized = false,
}) => {
  if (!dragHandleProps) {
    // No drag handle props: nothing to drag, so no boundary is rendered
    return null;
  }

  const { ref: boundaryRef, isDragging } = dragHandleProps;

  return (
    <BoundaryContainer
      ref={boundaryRef}
      {...POINTER_ONLY}
      onMouseDown={keepFocus}
      data-clip-id={clipId}
      data-boundary-edge={edge}
      $edge={edge}
      $isDragging={isDragging}
      $touchOptimized={touchOptimized}
    />
  );
};
