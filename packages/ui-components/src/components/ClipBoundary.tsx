import React, { FunctionComponent } from 'react';
import styled from 'styled-components';
import {
  CLIP_BOUNDARY_DRAG_LINE_WIDTH,
  CLIP_BOUNDARY_LINE_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

export const CLIP_BOUNDARY_WIDTH = 8; // Width of the draggable boundary in pixels
export const CLIP_BOUNDARY_WIDTH_TOUCH = 24; // Larger touch target for mobile (minimum 44px recommended, but 24px works well for trim handles)

type BoundaryEdge = 'left' | 'right';

interface BoundaryContainerProps {
  readonly $edge: BoundaryEdge;
  readonly $isDragging?: boolean;
  readonly $touchOptimized?: boolean;
}

/** The handle's line colour: the theme's, else (missing or empty) `defaultTheme`'s. */
const lineOf = (theme: Partial<WaveformTheme> | undefined): string =>
  theme?.clipBoundaryColor || defaultTheme.clipBoundaryColor!;

/** The line on the clip's edge, `width` px of `colour`. */
const line = (edge: BoundaryEdge, colour: string, width: number) =>
  `border-${edge}: ${width}px solid ${colour};`;

/** The line's width: core's drag width while dragged, else its hover width. */
const widthOf = (isDragging: boolean | undefined) =>
  isDragging ? CLIP_BOUNDARY_DRAG_LINE_WIDTH : CLIP_BOUNDARY_LINE_WIDTH;

/**
 * Under the pointer, as `<daw-editor>`'s handles: a line of the theme's
 * `clipBoundaryColor` on the clip's edge, core's `CLIP_BOUNDARY_LINE_WIDTH`
 * wide; while dragged (or pressed) the same line at
 * `CLIP_BOUNDARY_DRAG_LINE_WIDTH`. Nothing is drawn over the clip beside it,
 * so the line borders the clip's own colours on both sides. Above the clip
 * header (z-index 110), as `<daw-editor>`'s handles are above its header.
 */
const BoundaryContainer = styled.div<BoundaryContainerProps>`
  position: absolute;
  ${(props) => (props.$edge === 'left' ? 'left: 0;' : 'right: 0;')}
  top: 0;
  bottom: 0;
  width: ${(props) => (props.$touchOptimized ? CLIP_BOUNDARY_WIDTH_TOUCH : CLIP_BOUNDARY_WIDTH)}px;
  box-sizing: border-box;
  cursor: col-resize;
  user-select: none;
  z-index: 111; /* Above the waveform and the clip header */
  pointer-events: auto; /* Re-enable pointer events (parent ClipContainer has pointer-events: none) */
  touch-action: none; /* Prevent browser scroll during drag on touch devices */

  /* Nothing at rest; the :hover and :active rules below draw the line */
  background: transparent;
  ${(props) => line(props.$edge, 'transparent', CLIP_BOUNDARY_LINE_WIDTH)}

  transition: border-color 0.15s ease;

  /* A dragged handle under the pointer keeps the drag width. */
  &:hover {
    ${(props) => line(props.$edge, lineOf(props.theme), widthOf(props.$isDragging))}
  }

  &:active {
    ${(props) => line(props.$edge, lineOf(props.theme), CLIP_BOUNDARY_DRAG_LINE_WIDTH)}
  }

  ${(props) =>
    props.$isDragging ? line(props.$edge, lineOf(props.theme), CLIP_BOUNDARY_DRAG_LINE_WIDTH) : ''}

  /* Forced colours would paint the line in the text colour: core's system
     colour instead (#818). */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    &:hover {
      ${(props) => line(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, widthOf(props.$isDragging))}
    }
    &:active {
      ${(props) =>
        line(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_DRAG_LINE_WIDTH)}
    }
    ${(props) =>
      props.$isDragging
        ? line(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_DRAG_LINE_WIDTH)
        : ''}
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
