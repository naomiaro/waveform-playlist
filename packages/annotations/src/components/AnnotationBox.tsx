import React, { FunctionComponent, useEffect, useRef } from 'react';
import styled, { type DefaultTheme } from 'styled-components';
import {
  ANNOTATION_HANDLE_STRIP_WIDTH,
  annotationHandleWidth,
  edgedFocusRingCss,
  isContextMenuClick,
  TOUCH_HOLD_ACTION,
} from '@waveform-playlist/core';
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

  /* FocusRing, below. */
  &:focus-visible {
    outline: none;
  }
`;

/**
 * The ring of the lane's focused option (#723): inside the box's border (3 px
 * when selected), since the box fills the lane's height, which clips, and over
 * the label and the edge handles. Beside the box, which would clip the ring of
 * a box too narrow for it.
 */
const FocusRing = styled.div`
  display: none;
  z-index: 121;
  ${(props) => edgedFocusRingCss(props.theme?.textColor || defaultTheme.textColor, 3)}

  ${Box}:focus-visible + & {
    display: block;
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
// handles never overlap — each handle is independently grabbable. The element
// is the pointer target, core's width (WCAG 2.5.8, #1111); what shows is the
// strip at the box's edge (::before) and the grip in it (::after).
const ResizeHandle = styled.div<ResizeHandleStyledProps>`
  position: absolute;
  top: 0;
  ${(props) => (props.$position === 'left' ? 'left: 0' : 'right: 0')};
  width: ${annotationHandleWidth()};
  height: 100%;
  cursor: ew-resize;
  z-index: 120;
  /* A finger drags it at once, or after a hold until which it may scroll. */
  touch-action: ${(props) => (props.$touchOptimized ? TOUCH_HOLD_ACTION : 'none')};
  pointer-events: auto;

  &::before {
    content: '';
    position: absolute;
    top: 0;
    ${(props) => (props.$position === 'left' ? 'left: 0' : 'right: 0')};
    width: min(${ANNOTATION_HANDLE_STRIP_WIDTH}px, 100%);
    height: 100%;
    background: ${(props) =>
      props.$isDragging
        ? props.theme?.annotationResizeHandleColor || defaultTheme.annotationResizeHandleColor
        : 'transparent'};
    border-radius: 4px;
  }

  &::after {
    content: '';
    position: absolute;
    top: 50%;
    ${(props) => (props.$position === 'left' ? 'left' : 'right')}: calc(
      min(${ANNOTATION_HANDLE_STRIP_WIDTH}px, 100%) / 2 - 2px
    );
    transform: translateY(-50%);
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

  &:hover::before {
    background: ${(props) =>
      props.theme?.annotationResizeHandleColor || defaultTheme.annotationResizeHandleColor};
  }

  &:hover::after {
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
    data: { annotationId, edge: 'start' as const },
    disabled: !editable,
    plugins: EDGE_HANDLE_PLUGINS,
  });

  // Right (end) boundary draggable
  const rightBoundaryId = `annotation-boundary-end-${annotationIndex}`;
  const { ref: rightRef, isDragSource: isRightDragging } = useDraggable({
    id: rightBoundaryId,
    data: { annotationId, edge: 'end' as const },
    disabled: !editable,
    plugins: EDGE_HANDLE_PLUGINS,
  });

  // Whether the last press became a drag of a handle: the click its release may
  // give is then none on the box, wherever the pointer is by then.
  const pressDraggedRef = useRef(false);
  const isDragging = isLeftDragging || isRightDragging;
  useEffect(() => {
    if (isDragging) pressDraggedRef.current = true;
  }, [isDragging]);
  const startPress = () => {
    // A second finger during a drag does not begin the press anew.
    pressDraggedRef.current = isDragging;
  };

  if (width <= 0) {
    return null;
  }

  // The handles lie over the box: a press and a release on one is a click on
  // the box (#1111), as in <daw-editor>. Pressed on one and released on the
  // other, the click goes to the wrapper. A click on a handle does not bubble.
  const handleClick = (e: React.MouseEvent) => {
    if ((e.target as Element).closest('[data-edge]')) e.stopPropagation();
    // A click with no pointer (assistive technology, `click()`) ends no drag.
    if (pressDraggedRef.current && (e.nativeEvent as PointerEvent).pointerType !== '') return;
    if (!isContextMenuClick(e)) onClick?.();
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
    <Wrapper $left={startPosition} $width={width} onPointerDown={startPress} onClick={handleClick}>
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
      >
        {label && <Label>{label}</Label>}
      </Box>
      <FocusRing data-focus-ring="" />
      {editable && (
        <ResizeHandle
          ref={leftRef}
          {...HANDLE_OUT_OF_THE_WIDGET}
          data-edge="start"
          onMouseDown={focusBoxOnPress}
          $position="left"
          $isDragging={isLeftDragging}
          $touchOptimized={touchOptimized}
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
        />
      )}
    </Wrapper>
  );
};
