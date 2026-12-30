import type { ClipId } from '@waveform-playlist/core';
import React, { FunctionComponent, use } from 'react';
import styled from 'styled-components';
import { DEFAULT_CLIP_HEADER_HEIGHT, TOUCH_HOLD_ACTION } from '@waveform-playlist/core';
import { ClipIsOptionContext } from '../contexts/ClipIsOptionContext';
import { CLIP_NAME_ATTRIBUTE } from '../utils/clipName';
import { TIMELINE_PART_ATTRIBUTE } from '../utils/timelinePart';
import { POINTER_ONLY, focusClipBox } from './pointerOnlyPart';

/** Height of the clip header in pixels, its line included: core's, as `<daw-editor>`'s default. */
export const CLIP_HEADER_HEIGHT = DEFAULT_CLIP_HEADER_HEIGHT;

interface HeaderContainerProps {
  readonly $interactive?: boolean; // Whether it's draggable or just presentational
  readonly $isSelected?: boolean; // Whether the track is selected
  readonly $touchOptimized?: boolean; // Whether a finger drags it only after a hold
}

const HeaderContainer = styled.div<HeaderContainerProps>`
  position: relative;
  box-sizing: border-box;
  height: ${CLIP_HEADER_HEIGHT}px;
  background: ${(props) =>
    props.$isSelected
      ? props.theme.selectedClipHeaderBackgroundColor
      : props.theme.clipHeaderBackgroundColor};
  border-bottom: 1px solid ${(props) => props.theme.clipHeaderBorderColor};
  display: flex;
  align-items: center;
  /* The clip's focus ring reaches 9 px into it, 10 in forced colours. */
  padding: 0 10px;
  cursor: ${(props) => (props.$interactive ? 'grab' : 'default')};
  user-select: none;
  z-index: 110;
  flex-shrink: 0;
  pointer-events: auto; /* Re-enable pointer events (parent ClipContainer has pointer-events: none) */
  /* A finger drags it at once, or after a hold until which it may scroll. */
  touch-action: ${(props) =>
    !props.$interactive ? 'auto' : props.$touchOptimized ? TOUCH_HOLD_ACTION : 'none'};

  ${(props) =>
    props.$interactive &&
    `
    &:hover {
      /* The header's colour at 87 %: color-mix, since a theme colour need not be hex (#818). */
      background: color-mix(in srgb, ${props.theme.clipHeaderBackgroundColor} 87%, transparent);
    }

    &:active {
      cursor: grabbing;
    }
  `}
`;

const HeaderName = styled.span`
  font-size: 11px;
  font-weight: 600;
  font-family: ${(props) => props.theme.clipHeaderFontFamily};
  color: ${(props) => props.theme.clipHeaderTextColor};
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const CLIP_NAME = { [CLIP_NAME_ATTRIBUTE]: '' };
const TIMELINE_PART = { [TIMELINE_PART_ATTRIBUTE]: '' };

// Presentational-only header (no drag behavior)
export interface ClipHeaderPresentationalProps {
  /** The name shown, also as its tooltip (it is cut with an ellipsis when it does not fit). */
  name: string;
  isSelected?: boolean; // Whether the track is selected
}

/**
 * The header of a clip that does not drag (clip interaction off, a clip
 * still loading, or the take being recorded). It is part of the timeline, as on `<daw-editor>` in those
 * cases: it carries `data-timeline-part`, and `WaveformFrame` hands a press
 * or click on it to the timeline's own (`onTracksMouseDown`,
 * `onTracksClick`: seek, the track under the pointer, a selection drag).
 * Nothing prevents the press's default, so focus goes to the scroll area as
 * for a press on the clip body.
 */
export const ClipHeaderPresentational: FunctionComponent<ClipHeaderPresentationalProps> = ({
  name,
  isSelected = false,
}) => {
  return (
    <HeaderContainer $interactive={false} $isSelected={isSelected} {...TIMELINE_PART}>
      <HeaderName {...CLIP_NAME} title={name}>
        {name}
      </HeaderName>
    </HeaderContainer>
  );
};

export interface DragHandleProps {
  handleRef: (element: Element | null) => void;
}

export interface ClipHeaderProps {
  clipId: ClipId;
  /** The name shown, also as its tooltip. */
  name: string;
  isSelected?: boolean; // Whether the track is selected
  disableDrag?: boolean; // Disable drag behavior (for presentation-only rendering in overlays)
  dragHandleProps?: DragHandleProps; // Props for drag handle functionality
  /**
   * A finger drags the header only after a hold (`useDragSensors({ touchOptimized: true })`
   * in the browser package), so a swipe that starts on it scrolls. Default false.
   */
  touchOptimized?: boolean;
}

/**
 * ClipHeader component - Draggable title bar for audio clips
 *
 * Renders at the top of each clip (above all channels).
 * Drag the header to move the clip along the timeline. It is for the pointer
 * only: no role and no Tab stop of its own; a press focuses the clip's box when
 * that is an option.
 * Shows the name it is given (the browser package passes the clip's name,
 * else its track's, else the untitled word).
 *
 * Theme colors (from useTheme):
 * - clipHeaderBackgroundColor / selectedClipHeaderBackgroundColor
 * - clipHeaderBorderColor
 * - clipHeaderTextColor
 */
export const ClipHeader: FunctionComponent<ClipHeaderProps> = ({
  clipId,
  name,
  isSelected = false,
  disableDrag = false,
  dragHandleProps,
  touchOptimized = false,
}) => {
  const isInOption = use(ClipIsOptionContext);
  // Use purely presentational version when drag is disabled or no drag handle props
  if (disableDrag || !dragHandleProps) {
    return <ClipHeaderPresentational name={name} isSelected={isSelected} />;
  }

  const { handleRef } = dragHandleProps;

  return (
    <HeaderContainer
      ref={handleRef}
      {...POINTER_ONLY}
      aria-hidden={isInOption || undefined}
      onMouseDown={focusClipBox}
      data-clip-id={clipId}
      $interactive={true}
      $touchOptimized={touchOptimized}
      $isSelected={isSelected}
    >
      <HeaderName {...CLIP_NAME} title={name}>
        {name}
      </HeaderName>
    </HeaderContainer>
  );
};
