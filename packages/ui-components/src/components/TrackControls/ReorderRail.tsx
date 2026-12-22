import React from 'react';
import styled from 'styled-components';
import {
  INSET_FOCUS_RING_OFFSET,
  MIN_TARGET_SIZE,
  TOUCH_HOLD_ACTION,
  UNAVAILABLE_TRACK_BUTTON_SHARE,
} from '@waveform-playlist/core';
import { MoveUpIcon } from './MoveUpIcon';
import { GripIcon } from './GripIcon';
import { MoveDownIcon } from './MoveDownIcon';
import { stopUnavailableClicks } from '../../utils/stopUnavailableClicks';

/**
 * Vertical flex column of three touching targets, each 24 × 24 px (core's
 * `MIN_TARGET_SIZE`). Position-agnostic — the consumer places it via the
 * `style` prop (e.g. absolute positioning within a track control panel).
 */
const Rail = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  /* Quieter at rest through a solid colour, not an opacity (which would mix
     with whatever is behind it): textColorMuted, as dawcore's grip. */
  color: ${(props) => props.theme.textColorMuted};
`;

const RailButton = styled.button.attrs({ type: 'button' })`
  border: none;
  background: transparent;
  color: inherit;
  box-sizing: border-box;
  width: ${MIN_TARGET_SIZE}px;
  height: ${MIN_TARGET_SIZE}px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: ${(props) => props.theme.borderRadius};
  transition: color 0.15s ease-in-out;

  /* The glyph, not a fill, as dawcore's: the focus ring is inside the button
     and would lie on the fill. */
  &:hover:not(:disabled):not([aria-disabled='true']),
  &:focus-visible:not([aria-disabled='true']) {
    color: ${(props) => props.theme.textColor};
  }

  /* Inside: the rail sits at the panel's edge, which clips, and the three
     buttons touch. */
  &:focus-visible {
    outline-offset: ${INSET_FOCUS_RING_OFFSET}px;
  }
`;

const ChevronButton = styled(RailButton)`
  cursor: pointer;

  /* The icon is dimmed, not the button: an opacity on the button would fade
     the focus ring of an aria-disabled button, which keeps focus. */
  &:disabled,
  &[aria-disabled='true'] {
    cursor: default;
  }

  &:disabled > *,
  &[aria-disabled='true'] > * {
    opacity: ${UNAVAILABLE_TRACK_BUTTON_SHARE / 100};
  }
`;

const GripButton = styled(RailButton)<{ readonly $touchOptimized: boolean }>`
  cursor: grab;
  /* A finger drags it at once, or after a hold until which it may scroll. */
  touch-action: ${(props) => (props.$touchOptimized ? TOUCH_HOLD_ACTION : 'none')};

  &:active {
    cursor: grabbing;
  }
`;

export interface ReorderRailProps {
  onMoveUp: (e: React.MouseEvent) => void;
  onMoveDown: (e: React.MouseEvent) => void;
  /**
   * The move-up button is unavailable: it gets `aria-disabled="true"` and keeps
   * focus, and a press neither calls `onMoveUp` nor reaches the parents.
   */
  upDisabled?: boolean;
  /** The move-down button is unavailable, as `upDisabled`. */
  downDisabled?: boolean;
  /** Attach to the grip element (drag activation surface). */
  gripRef?: React.Ref<HTMLButtonElement>;
  onGripClick?: (e: React.MouseEvent) => void;
  /** A finger drags the grip only after a hold, so a swipe that starts on it scrolls. Default false. */
  touchOptimized?: boolean;
  /** Positioning within the parent panel is the consumer's responsibility. */
  style?: React.CSSProperties;
  /** The move-up button's name. Default `Move track up`; browser's `TrackReorderGrip` adds the track. */
  moveUpLabel?: string;
  /** The move-down button's name. Default `Move track down`. */
  moveDownLabel?: string;
  /** The grip's name and tooltip. Default `Drag to reorder track`. */
  gripLabel?: string;
}

/**
 * Channel-strip reorder rail: chevron-up / drag-grip / chevron-down stacked
 * vertically. textColorMuted at rest, textColor on hover/focus.
 */
export const ReorderRail: React.FC<ReorderRailProps> = ({
  onMoveUp,
  onMoveDown,
  upDisabled = false,
  downDisabled = false,
  gripRef,
  onGripClick,
  touchOptimized = false,
  style,
  moveUpLabel = 'Move track up',
  moveDownLabel = 'Move track down',
  gripLabel = 'Drag to reorder track',
}) => (
  <Rail style={style}>
    <ChevronButton
      aria-label={moveUpLabel}
      aria-disabled={upDisabled || undefined}
      ref={stopUnavailableClicks}
      onClick={onMoveUp}
    >
      <MoveUpIcon size={12} aria-hidden="true" />
    </ChevronButton>
    <GripButton
      ref={gripRef}
      aria-label={gripLabel}
      title={gripLabel}
      onClick={onGripClick}
      $touchOptimized={touchOptimized}
    >
      <GripIcon size={14} aria-hidden="true" />
    </GripButton>
    <ChevronButton
      aria-label={moveDownLabel}
      aria-disabled={downDisabled || undefined}
      ref={stopUnavailableClicks}
      onClick={onMoveDown}
    >
      <MoveDownIcon size={12} aria-hidden="true" />
    </ChevronButton>
  </Rail>
);
