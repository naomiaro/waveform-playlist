import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  isMainButtonPress,
  isPastDragThreshold,
} from '@waveform-playlist/core';

type FollowMouse = (startX: number, onMove: (clientX: number) => void, onEnd?: () => void) => void;

// A page has one mouse: a press on any loop region ends the drag before it,
// whose release was lost.
let endRunningDrag: (() => void) | null = null;

/**
 * Follows the mouse from a press at `startX` to the main button's release,
 * which is one last move: the drag ends where the mouse is let go, also when no
 * `mousemove` told of that place. A release with no move before it, up to the
 * drag threshold from the press, is a click and moves nothing.
 *
 * The drag ends where it is, with no last move, when its release was lost (the
 * window lost the focus, the browser took the pointer, or the mouse moves with
 * the button up), at the next press on a loop region, and when the component goes away.
 */
function useFollowMouse(): FollowMouse {
  const endRef = useRef<(() => void) | null>(null);
  useEffect(() => () => endRef.current?.(), []);

  return useCallback((startX, onMove, onEnd) => {
    endRunningDrag?.();
    const listeners = new AbortController();
    let toldX: number | null = null;
    const end = () => {
      endRef.current = null;
      endRunningDrag = null;
      listeners.abort();
      onEnd?.();
    };
    const handleMouseMove = ({ buttons, clientX }: MouseEvent) => {
      if ((buttons & 1) === 0) {
        end();
        return;
      }
      toldX = clientX;
      onMove(clientX);
    };
    const handleMouseUp = ({ button, clientX }: MouseEvent) => {
      if (button !== 0) return;
      end();
      const isLastMove = toldX === null ? isPastDragThreshold(clientX - startX) : clientX !== toldX;
      if (isLastMove) onMove(clientX);
    };
    const handlePointerCancel = ({ pointerType }: PointerEvent) => {
      // A finger's is not this drag's: a touch presses with its tap only.
      if (pointerType !== 'touch') end();
    };
    endRef.current = end;
    endRunningDrag = end;
    const { signal } = listeners;
    window.addEventListener('mousemove', handleMouseMove, { capture: true, signal });
    window.addEventListener('mouseup', handleMouseUp, { capture: true, signal });
    window.addEventListener('pointercancel', handlePointerCancel, { capture: true, signal });
    window.addEventListener('blur', end, { signal });
  }, []);
}

// Draggable marker handle for timescale area
interface DraggableMarkerHandleProps {
  readonly $left: number;
  readonly $color: string;
  readonly $isStart: boolean;
  readonly $isDragging?: boolean;
}

const DraggableMarkerHandle = styled.div.attrs<DraggableMarkerHandleProps>((props) => ({
  style: {
    left: `${props.$left}px`,
  },
}))<DraggableMarkerHandleProps>`
  position: absolute;
  top: 0;
  width: 12px;
  height: 100%;
  cursor: ew-resize;
  z-index: 100;
  /* Center the handle on the marker position */
  transform: translateX(-5px);

  /* Visual marker line */
  &::before {
    content: '';
    position: absolute;
    top: 0;
    left: 5px;
    width: 2px;
    height: 100%;
    background: ${(props) => props.$color};
    opacity: ${(props) => (props.$isDragging ? 1 : 0.8)};
  }

  /* Triangle marker at top */
  &::after {
    content: '';
    position: absolute;
    top: 0;
    ${(props) => (props.$isStart ? 'left: 5px' : 'left: -1px')};
    width: 0;
    height: 0;
    border-top: 10px solid ${(props) => props.$color};
    ${(props) =>
      props.$isStart
        ? 'border-right: 10px solid transparent;'
        : 'border-left: 10px solid transparent;'}
  }

  &:hover::before {
    opacity: 1;
  }

  /* Forced colours force a background to the page colour, which hid the
     lines: there they are dashed, which tells the loop from the selection's
     solid edges by shape (#1140). */
  @media ${FORCED_COLORS_QUERY} {
    &::before {
      forced-color-adjust: none;
      opacity: 1;
      box-sizing: border-box;
      background: none;
      border-inline-start: 2px dashed ${FORCED_SYSTEM_COLORS.loopRegion};
    }

    &::after {
      forced-color-adjust: none;
      border-top-color: ${FORCED_SYSTEM_COLORS.loopRegion};
    }
  }
`;

// Background shading in timescale - draggable to move entire region
interface TimescaleLoopShadeProps {
  readonly $left: number;
  readonly $width: number;
  readonly $color: string;
}

const TimescaleLoopShade = styled.div.attrs<TimescaleLoopShadeProps>((props) => ({
  style: {
    left: `${props.$left}px`,
    width: `${props.$width}px`,
  },
}))<TimescaleLoopShadeProps>`
  position: absolute;
  top: 0;
  height: 100%;
  background: ${(props) => props.$color};
  z-index: 50;
  cursor: grab;

  &:active {
    cursor: grabbing;
  }

  /* See-through, as the selection is: the ruler shows through it. */
  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    background: color-mix(in srgb, ${FORCED_SYSTEM_COLORS.loopRegion} 30%, transparent);
  }
`;

export interface LoopRegionMarkersProps {
  startPosition: number; // Start position in pixels
  endPosition: number; // End position in pixels
  markerColor?: string;
  regionColor?: string;
  onLoopStartChange?: (newPositionPixels: number) => void;
  onLoopEndChange?: (newPositionPixels: number) => void;
  /** Called when the entire region is moved */
  onLoopRegionMove?: (newStartPixels: number, newEndPixels: number) => void;
  /** Minimum position in pixels, from the start of the timeline (default 0) */
  minPosition?: number;
  /** Maximum position in pixels */
  maxPosition?: number;
}

/**
 * Draggable loop region markers for the timescale area.
 * These are interactive and can be dragged to adjust loop boundaries, with the
 * main button only.
 * The shaded region between markers can be dragged to move the entire loop.
 */
export const LoopRegionMarkers: React.FC<LoopRegionMarkersProps> = ({
  startPosition,
  endPosition,
  markerColor = '#3b82f6',
  regionColor = 'rgba(59, 130, 246, 0.3)',
  onLoopStartChange,
  onLoopEndChange,
  onLoopRegionMove,
  minPosition = 0,
  maxPosition = Infinity,
}) => {
  const followMouse = useFollowMouse();
  const [draggingMarker, setDraggingMarker] = useState<'start' | 'end' | null>(null);
  const dragStartX = useRef<number>(0);
  const dragStartPosition = useRef<number>(0);
  const dragStartEnd = useRef<number>(0);

  const width = Math.max(0, endPosition - startPosition);

  // Handle dragging individual markers
  const handleMarkerMouseDown = useCallback(
    (e: React.MouseEvent, marker: 'start' | 'end') => {
      if (!isMainButtonPress(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragStartX.current = e.clientX;
      dragStartPosition.current = marker === 'start' ? startPosition : endPosition;

      const moveTo = (clientX: number) => {
        const delta = clientX - dragStartX.current;
        const newPosition = dragStartPosition.current + delta;

        if (marker === 'start') {
          // Start marker can't go past end marker or outside bounds
          const clampedPosition = Math.max(minPosition, Math.min(endPosition - 10, newPosition));
          onLoopStartChange?.(clampedPosition);
        } else {
          // End marker can't go before start marker or outside bounds
          const clampedPosition = Math.max(startPosition + 10, Math.min(maxPosition, newPosition));
          onLoopEndChange?.(clampedPosition);
        }
      };

      followMouse(e.clientX, moveTo, () => setDraggingMarker(null));
      // After it: it ends the drag before this one, which sets `null`.
      setDraggingMarker(marker);
    },
    [
      startPosition,
      endPosition,
      minPosition,
      maxPosition,
      onLoopStartChange,
      onLoopEndChange,
      followMouse,
    ]
  );

  // Handle dragging the entire region
  const handleRegionMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!isMainButtonPress(e)) return;
      e.preventDefault();
      e.stopPropagation();
      dragStartX.current = e.clientX;
      dragStartPosition.current = startPosition;
      dragStartEnd.current = endPosition;

      const regionWidth = endPosition - startPosition;

      const moveTo = (clientX: number) => {
        const delta = clientX - dragStartX.current;
        let newStart = dragStartPosition.current + delta;
        let newEnd = dragStartEnd.current + delta;

        // Clamp to bounds while maintaining region width
        if (newStart < minPosition) {
          newStart = minPosition;
          newEnd = minPosition + regionWidth;
        }
        if (newEnd > maxPosition) {
          newEnd = maxPosition;
          newStart = maxPosition - regionWidth;
        }

        onLoopRegionMove?.(newStart, newEnd);
      };

      followMouse(e.clientX, moveTo);
    },
    [startPosition, endPosition, minPosition, maxPosition, onLoopRegionMove, followMouse]
  );

  // Written so that a position that is `NaN` draws nothing either.
  if (!(width > 0)) {
    return null;
  }

  return (
    <>
      <TimescaleLoopShade
        $left={startPosition}
        $width={width}
        $color={regionColor}
        onMouseDown={handleRegionMouseDown}
        data-loop-region-timescale
      />
      <DraggableMarkerHandle
        $left={startPosition}
        $color={markerColor}
        $isStart={true}
        $isDragging={draggingMarker === 'start'}
        onMouseDown={(e) => handleMarkerMouseDown(e, 'start')}
        data-loop-marker-handle="start"
      />
      <DraggableMarkerHandle
        $left={endPosition}
        $color={markerColor}
        $isStart={false}
        $isDragging={draggingMarker === 'end'}
        onMouseDown={(e) => handleMarkerMouseDown(e, 'end')}
        data-loop-marker-handle="end"
      />
    </>
  );
};

// Click-to-create wrapper for timescale area
const TimescaleLoopCreator = styled.div`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 100%; /* Stay within timescale bounds, don't extend into tracks */
  cursor: crosshair;
  z-index: 40; /* Below markers and shading */
`;

export interface TimescaleLoopRegionProps {
  /** Current loop start position in pixels */
  startPosition: number;
  /** Current loop end position in pixels */
  endPosition: number;
  markerColor?: string;
  regionColor?: string;
  /** Called when loop region changes (start pixels, end pixels) */
  onLoopRegionChange?: (startPixels: number, endPixels: number) => void;
  /** Minimum position in pixels */
  minPosition?: number;
  /** Maximum position in pixels */
  maxPosition?: number;
}

/**
 * Complete timescale loop region component with:
 * - Click and drag (the main button) to create a new loop region. The press's
 *   default is prevented, so what the region is drawn over can leave it alone.
 * - Drag markers to resize existing loop region
 * - Drag the shaded region to move the entire loop
 */
export const TimescaleLoopRegion: React.FC<TimescaleLoopRegionProps> = ({
  startPosition,
  endPosition,
  markerColor = '#3b82f6',
  regionColor = 'rgba(59, 130, 246, 0.3)',
  onLoopRegionChange,
  minPosition = 0,
  maxPosition = Infinity,
}) => {
  const followMouse = useFollowMouse();
  const createStartX = useRef<number>(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Handle creating a new loop region by clicking and dragging
  const handleBackgroundMouseDown = useCallback(
    (e: React.MouseEvent) => {
      if (!isMainButtonPress(e)) return;
      // Only create new region if clicking on the background (not on markers or region)
      const target = e.target as HTMLElement;
      if (
        target.closest('[data-loop-marker-handle]') ||
        target.closest('[data-loop-region-timescale]')
      ) {
        return;
      }

      e.preventDefault();

      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return;

      const clickX = e.clientX - rect.left;
      const clampedX = Math.max(minPosition, Math.min(maxPosition, clickX));
      createStartX.current = clampedX;

      // Set initial position (will be a point until dragged)
      onLoopRegionChange?.(clampedX, clampedX);

      const moveTo = (clientX: number) => {
        const currentX = clientX - rect.left;
        const clampedCurrentX = Math.max(minPosition, Math.min(maxPosition, currentX));

        const newStart = Math.min(createStartX.current, clampedCurrentX);
        const newEnd = Math.max(createStartX.current, clampedCurrentX);

        onLoopRegionChange?.(newStart, newEnd);
      };

      followMouse(e.clientX, moveTo);
    },
    [minPosition, maxPosition, onLoopRegionChange, followMouse]
  );

  return (
    <TimescaleLoopCreator
      ref={containerRef}
      onMouseDown={handleBackgroundMouseDown}
      data-timescale-loop-creator
    >
      <LoopRegionMarkers
        startPosition={startPosition}
        endPosition={endPosition}
        markerColor={markerColor}
        regionColor={regionColor}
        minPosition={minPosition}
        maxPosition={maxPosition}
        onLoopStartChange={(newStart) => onLoopRegionChange?.(newStart, endPosition)}
        onLoopEndChange={(newEnd) => onLoopRegionChange?.(startPosition, newEnd)}
        onLoopRegionMove={(newStart, newEnd) => onLoopRegionChange?.(newStart, newEnd)}
      />
    </TimescaleLoopCreator>
  );
};
