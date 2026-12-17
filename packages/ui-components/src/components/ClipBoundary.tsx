import React, { FunctionComponent } from 'react';
import styled from 'styled-components';
import {
  CLIP_BOUNDARY_DRAG_SHARE,
  CLIP_BOUNDARY_HOVER_SHARE,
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

/** The handle's line colour: the theme's, else `defaultTheme`'s. */
const lineOf = (theme: Partial<WaveformTheme> | undefined): string =>
  theme?.clipBoundaryColor ?? defaultTheme.clipBoundaryColor!;

const mixed = (colour: string, share: number) =>
  `color-mix(in srgb, ${colour} ${share}%, transparent)`;

/** The line on the clip's edge, and the band over the handle, of `colour`. */
const drawn = (edge: BoundaryEdge, colour: string, share: number) => `
  background: ${mixed(colour, share)};
  border-${edge}: 2px solid ${colour};
`;

/**
 * Under the pointer and while dragged (or pressed), as `<daw-editor>`'s
 * handles: a solid line of the theme's `clipBoundaryColor` on the clip's
 * edge, and a band of it at core's hover or drag share. Above the clip
 * header (z-index 110), as `<daw-editor>`'s handles are above its header.
 */
const BoundaryContainer = styled.div<BoundaryContainerProps>`
  position: absolute;
  ${(props) => (props.$edge === 'left' ? 'left: 0;' : 'right: 0;')}
  top: 0;
  bottom: 0;
  width: ${(props) => (props.$touchOptimized ? CLIP_BOUNDARY_WIDTH_TOUCH : CLIP_BOUNDARY_WIDTH)}px;
  cursor: col-resize;
  user-select: none;
  z-index: 111; /* Above the waveform and the clip header */
  pointer-events: auto; /* Re-enable pointer events (parent ClipContainer has pointer-events: none) */
  touch-action: none; /* Prevent browser scroll during drag on touch devices */

  /* Invisible by default; the :hover and :active rules below make it visible */
  background: transparent;
  border-${(props) => props.$edge}: 2px solid transparent;
  ${(props) =>
    props.$isDragging ? drawn(props.$edge, lineOf(props.theme), CLIP_BOUNDARY_DRAG_SHARE) : ''}

  transition: background 0.15s ease, border-color 0.15s ease;

  &:hover {
    ${(props) =>
      props.$isDragging ? '' : drawn(props.$edge, lineOf(props.theme), CLIP_BOUNDARY_HOVER_SHARE)}
  }

  &:active {
    ${(props) => drawn(props.$edge, lineOf(props.theme), CLIP_BOUNDARY_DRAG_SHARE)}
  }

  /* Forced colours would paint the band in the page colour and the line in
     the text colour: core's system colour instead (#818). */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    &:hover {
      ${(props) =>
        props.$isDragging
          ? ''
          : drawn(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_HOVER_SHARE)}
    }
    &:active {
      ${(props) => drawn(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_DRAG_SHARE)}
    }
    ${(props) =>
      props.$isDragging
        ? drawn(props.$edge, FORCED_SYSTEM_COLORS.clipBoundary, CLIP_BOUNDARY_DRAG_SHARE)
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
