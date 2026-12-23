import React, { FunctionComponent } from 'react';
import styled, { type DefaultTheme } from 'styled-components';
import { isContextMenuClick, TOUCH_HOLD_ACTION } from '@waveform-playlist/core';
import { defaultTheme } from '@waveform-playlist/ui-components';
import { useDraggable } from '@dnd-kit/react';
import { Feedback } from '@dnd-kit/dom';

// Per-entity Feedback plugin config (@dnd-kit 0.5+), hoisted for a stable
// reference. 'none' disables the Feedback plugin for the edge handles — resize
// visual feedback comes from React state repositioning the annotation, not CSS
// translate. Declared on the entity so it works inside ANY DragDropProvider.
const EDGE_HANDLE_PLUGINS = [Feedback.configure({ feedback: 'none' })];

interface WrapperProps {
  readonly $left: number;
  readonly $width: number;
}

// Wrapper positions the annotation and contains both Box and ResizeHandles as siblings
const Wrapper = styled.div.attrs<WrapperProps>((props) => ({
  style: {
    left: `${props.$left}px`,
    width: `${props.$width}px`,
  },
}))<WrapperProps>`
  position: absolute;
  top: 0;
  height: 100%;
  pointer-events: none; /* Let events pass through to children */
`;

interface BoxProps {
  readonly $color: string;
  readonly $isActive?: boolean;
  readonly $isPlaying?: boolean;
}

// Three looks: the selected box (the active colours and a thicker border),
// the box the playhead is in while playing (a tint of the box colour, same
// border), and any other box. A box that is both shows the selected look.
const restingBackground = (props: BoxProps & { theme?: DefaultTheme }) =>
  props.theme?.annotationBoxBackground || defaultTheme.annotationBoxBackground;
const playingBackground = (props: BoxProps & { theme?: DefaultTheme }) =>
  props.theme?.annotationBoxPlayingBackground ||
  `color-mix(in srgb, ${props.$color} 30%, ${restingBackground(props)})`;

const Box = styled.div<BoxProps>`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 100%;
  background: ${(props) =>
    props.$isActive
      ? props.theme?.annotationBoxActiveBackground || defaultTheme.annotationBoxActiveBackground
      : props.$isPlaying
        ? playingBackground(props)
        : restingBackground(props)};
  border: ${(props) => (props.$isActive ? '3px' : '2px')} solid
    ${(props) =>
      props.$isActive
        ? props.theme?.annotationBoxActiveBorder || defaultTheme.annotationBoxActiveBorder
        : props.$color};
  border-radius: 4px;
  cursor: pointer;
  pointer-events: auto;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  transition: all 0.2s ease;
  box-shadow: ${(props) =>
    props.$isActive
      ? // The glow of the active box is the box colour (the theme's
        // `annotationBoxBorder`, through the `color` prop) at 40% and 20%.
        `0 2px 8px color-mix(in srgb, ${props.$color} 40%, transparent), inset 0 0 0 1px color-mix(in srgb, ${props.$color} 20%, transparent)`
      : '0 1px 3px rgba(0, 0, 0, 0.1)'};

  &:hover {
    background: ${(props) =>
      props.theme?.annotationBoxHoverBackground || defaultTheme.annotationBoxHoverBackground};
    border-color: ${(props) =>
      props.theme?.annotationBoxActiveBorder || defaultTheme.annotationBoxActiveBorder};
    border-width: 3px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.15);
  }

  /* The lane's focused option (#723) shows the browser's own ring (#1108),
     inside the border: the box fills the lane's height, which would clip a
     ring outside it, and a ring in one theme colour fell under 3:1 against
     the lane, whose colour the theme does not tie to it. */
  &:focus-visible {
    outline-offset: -5px;
  }
`;

const Label = styled.span`
  font-size: 12px;
  font-weight: 600;
  color: ${(props) => props.theme?.annotationLabelColor || defaultTheme.annotationLabelColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  padding: 0 6px;
  letter-spacing: 0.3px;
  user-select: none;
`;

interface ResizeHandleStyledProps {
  $position: 'left' | 'right';
  $isDragging?: boolean;
  $touchOptimized: boolean;
}

// ResizeHandles sit inside their annotation's bounds so adjacent annotations'
// handles never overlap — each handle is independently grabbable.
const ResizeHandle = styled.div<ResizeHandleStyledProps>`
  position: absolute;
  top: 0;
  ${(props) => (props.$position === 'left' ? 'left: 0' : 'right: 0')};
  width: 8px;
  height: 100%;
  cursor: ew-resize;
  z-index: 120;
  background: ${(props) =>
    props.$isDragging
      ? props.theme?.annotationResizeHandleColor || defaultTheme.annotationResizeHandleColor
      : 'transparent'};
  border-radius: 4px;
  /* A finger drags it at once, or after a hold until which it may scroll. */
  touch-action: ${(props) => (props.$touchOptimized ? TOUCH_HOLD_ACTION : 'none')};
  pointer-events: auto;

  &::before {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    transform: translate(-50%, -50%);
    width: 4px;
    height: 60%;
    background: ${(props) =>
      props.$isDragging
        ? props.theme?.annotationResizeHandleActiveColor ||
          defaultTheme.annotationResizeHandleActiveColor
        : props.theme?.annotationResizeHandleColor || defaultTheme.annotationResizeHandleColor};
    border-radius: 2px;
    opacity: ${(props) => (props.$isDragging ? 1 : 0.6)};
    transition:
      opacity 0.2s,
      background 0.2s;
  }

  &:hover {
    background: ${(props) =>
      props.theme?.annotationResizeHandleColor || defaultTheme.annotationResizeHandleColor};
  }

  &:hover::before {
    opacity: 1;
    background: ${(props) =>
      props.theme?.annotationResizeHandleActiveColor ||
      defaultTheme.annotationResizeHandleActiveColor};
  }
`;

export interface AnnotationBoxComponentProps {
  annotationId: string;
  annotationIndex: number;
  startPosition: number;
  endPosition: number;
  label?: string;
  color?: string;
  /** The box is the selected annotation's. */
  isActive?: boolean;
  /** The playhead is in the box's annotation while playing. */
  isPlaying?: boolean;
  onClick?: () => void;
  /** Whether the two edge handles are drawn. Default false. */
  editable?: boolean;
  /** A finger drags an edge only after a hold, so a swipe that starts on it scrolls. Default false. */
  touchOptimized?: boolean;
  /** `0` on the box that is the lane's Tab stop, `-1` on the others (#723). Default -1. */
  tabIndex?: 0 | -1;
  /** The accessible name of the box (its label and time range). */
  accessibleName?: string;
}

/**
 * An edge handle is for the pointer only: it is out of the Tab order and out
 * of the accessibility tree, so the lane's listbox holds only its options
 * (#723). Written before dnd-kit reads the element: dnd-kit adds its button
 * role, Tab stop and description only where the attribute is missing.
 */
const HANDLE_OUT_OF_THE_WIDGET = {
  tabIndex: -1,
  role: 'none',
  'aria-hidden': true,
  'aria-roledescription': '',
  'aria-describedby': '',
} as const;

export const AnnotationBox: FunctionComponent<AnnotationBoxComponentProps> = ({
  annotationId,
  annotationIndex,
  startPosition,
  endPosition,
  label,
  color = '#ff9800',
  isActive = false,
  isPlaying = false,
  onClick,
  editable = false,
  touchOptimized = false,
  tabIndex = -1,
  accessibleName,
}) => {
  const width = Math.max(0, endPosition - startPosition);

  // Left (start) boundary draggable
  const leftBoundaryId = `annotation-boundary-start-${annotationIndex}`;
  const { ref: leftRef, isDragSource: isLeftDragging } = useDraggable({
    id: leftBoundaryId,
    data: { annotationId, annotationIndex, edge: 'start' as const },
    disabled: !editable,
    plugins: EDGE_HANDLE_PLUGINS,
  });

  // Right (end) boundary draggable
  const rightBoundaryId = `annotation-boundary-end-${annotationIndex}`;
  const { ref: rightRef, isDragSource: isRightDragging } = useDraggable({
    id: rightBoundaryId,
    data: { annotationId, annotationIndex, edge: 'end' as const },
    disabled: !editable,
    plugins: EDGE_HANDLE_PLUGINS,
  });

  if (width <= 0) {
    return null;
  }

  const handleHandleClick = (e: React.MouseEvent) => {
    // Prevent clicks on resize handles from bubbling to annotation box
    e.stopPropagation();
  };

  // A press on a handle focuses the box, as in <daw-editor>: the handle is
  // out of the accessibility tree, and the keys act from the focused box.
  // Preventing the mousedown keeps the browser from focusing the handle;
  // dnd-kit starts its drag from pointerdown, which this does not touch.
  const focusBoxOnPress = (e: React.MouseEvent<HTMLElement>) => {
    e.preventDefault();
    e.currentTarget.parentElement
      ?.querySelector<HTMLElement>('[role="option"]')
      ?.focus({ preventScroll: true });
  };

  return (
    <Wrapper $left={startPosition} $width={width}>
      <Box
        $color={color}
        $isActive={isActive}
        $isPlaying={isPlaying}
        role="option"
        aria-selected={isActive}
        aria-label={accessibleName}
        aria-current={isPlaying ? 'true' : undefined}
        data-annotation-id={annotationId}
        tabIndex={tabIndex}
        onClick={(e) => {
          if (!isContextMenuClick(e)) onClick?.();
        }}
      >
        {label && <Label>{label}</Label>}
      </Box>
      {editable && (
        <ResizeHandle
          ref={leftRef}
          {...HANDLE_OUT_OF_THE_WIDGET}
          data-edge="start"
          onMouseDown={focusBoxOnPress}
          $position="left"
          $isDragging={isLeftDragging}
          $touchOptimized={touchOptimized}
          onClick={handleHandleClick}
        />
      )}
      {editable && (
        <ResizeHandle
          ref={rightRef}
          {...HANDLE_OUT_OF_THE_WIDGET}
          data-edge="end"
          onMouseDown={focusBoxOnPress}
          $position="right"
          $isDragging={isRightDragging}
          $touchOptimized={touchOptimized}
          onClick={handleHandleClick}
        />
      )}
    </Wrapper>
  );
};
