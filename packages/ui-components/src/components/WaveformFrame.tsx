import styled from 'styled-components';
import React, {
  FunctionComponent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import {
  SCROLL_CONTENT_ATTRIBUTE,
  edgedFocusRingCss,
  timelineLabel as shownTimelineLabel,
  timelineTabIndex,
} from '@waveform-playlist/core';
import { ScrollViewportProvider } from '../contexts/ScrollViewport';
import { startsOnTimelinePart } from '../utils/timelinePart';
import { defaultTheme } from '../wfpl-theme';

/**
 * Outer wrapper: flex layout separating controls column from scroll area.
 * overflow-y: hidden prevents vertical scrollbar on the wrapper itself.
 */
const Wrapper = styled.div`
  display: flex;
  overflow-y: hidden;
  position: relative;
`;

interface ControlsColumnProps {
  readonly $width: number;
}

const ControlsColumn = styled.div.attrs<ControlsColumnProps>((props) => ({
  style: { width: `${props.$width}px` },
}))<ControlsColumnProps>`
  flex-shrink: 0;
  overflow: hidden;
`;

interface TimescaleGapProps {
  readonly $height: number;
}

const TimescaleGap = styled.div.attrs<TimescaleGapProps>((props) => ({
  style: { height: `${props.$height}px` },
}))<TimescaleGapProps>``;

/** Holds the scroll area and, over it, its focus ring, which does not scroll. */
const ScrollFrame = styled.div`
  display: flex;
  flex: 1;
  min-width: 0;
  position: relative;
`;

const ScrollArea = styled.div`
  overflow-x: auto;
  overflow-y: hidden;
  overflow-anchor: none;
  flex: 1;
  min-width: 0;
  position: relative;

  /* FocusRing, below: the tracks cover an outline of this element. */
  &:focus-visible {
    outline: none;
  }
`;

const FocusRing = styled.div`
  display: none;
  z-index: 113;
  ${(props) => edgedFocusRingCss(props.theme.textColor || defaultTheme.textColor)}

  ${ScrollArea}:focus-visible + & {
    display: block;
  }
`;

interface ScrollContainerInnerProps {
  readonly $backgroundColor?: string;
  readonly $width?: number;
}

// Use .attrs() for width to avoid generating new CSS classes on every render
const ScrollContainerInner = styled.div.attrs<ScrollContainerInnerProps>((props) => ({
  style: props.$width !== undefined ? { width: `${props.$width}px` } : {},
}))<ScrollContainerInnerProps>`
  position: relative;
  background: ${(props) => props.$backgroundColor || 'transparent'};
`;

interface TimescaleWrapperProps {
  readonly $width?: number;
  readonly $backgroundColor?: string;
}

// Use .attrs() for width to avoid generating new CSS classes on every render
const TimescaleWrapper = styled.div.attrs<TimescaleWrapperProps>((props) => ({
  style: props.$width ? { minWidth: `${props.$width}px` } : {},
}))<TimescaleWrapperProps>`
  background: ${(props) => props.$backgroundColor || 'white'};
  width: 100%;
  position: relative;
  overflow: hidden; /* Constrain loop region to timescale area */
`;

interface TracksContainerProps {
  readonly $width?: number;
  readonly $backgroundColor?: string;
}

// Use .attrs() for width to avoid generating new CSS classes on every render
const TracksContainer = styled.div.attrs<TracksContainerProps>((props) => ({
  style: props.$width !== undefined ? { minWidth: `${props.$width}px` } : {},
}))<TracksContainerProps>`
  position: relative;
  background: ${(props) => props.$backgroundColor || 'transparent'};
  width: 100%;
`;

interface ClickOverlayProps {
  readonly $isSelecting?: boolean;
}

const ClickOverlay = styled.div<ClickOverlayProps>`
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  cursor: crosshair;
  /* When selecting, raise z-index above clip boundaries (z-index: 105) to prevent interference */
  z-index: ${(props) => (props.$isSelecting ? 110 : 1)};
`;

export interface WaveformFrameProps {
  readonly children?: React.ReactNode;
  readonly backgroundColor?: string;
  readonly timescaleBackgroundColor?: string;
  readonly timescale?: React.ReactElement;
  readonly timescaleWidth?: number;
  readonly tracksWidth?: number;
  readonly controlsWidth?: number;
  /**
   * A click and a press on the timeline: on the click overlay over the
   * tracks, and on a part of the timeline drawn above it (a clip header that
   * does not drag, `ClipHeaderPresentational`), whose press is the timeline's
   * as on `<daw-editor>`. `currentTarget` is the overlay, or the tracks area
   * (the overlay's box) for such a part. A press on a drag part (a draggable
   * header, a trim handle) does not reach them.
   */
  readonly onTracksClick?: (e: React.MouseEvent<HTMLDivElement>) => void;
  /** See `onTracksClick`. */
  readonly onTracksMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void;
  readonly onTracksMouseMove?: (e: React.MouseEvent<HTMLDivElement>) => void;
  readonly onTracksMouseUp?: (e: React.MouseEvent<HTMLDivElement>) => void;
  /**
   * Called with the scrolling element when it attaches. It may return a
   * cleanup, as a React 19 ref callback does: the frame passes it through, so
   * React calls the cleanup on detach instead of calling this with null
   * (`usePlaybackControls().registerScrollContainer` returns one). A new
   * function each render detaches and attaches the element again.
   */
  readonly scrollContainerRef?: (el: HTMLDivElement | null) => void | (() => void);
  /** When true, selection is in progress - raises z-index to prevent clip boundary interference */
  readonly isSelecting?: boolean;
  /** Data attribute indicating playlist loading state ('loading' | 'ready') */
  readonly 'data-waveform-state'?: 'loading' | 'ready';
  /** Track control slots rendered in the controls column, one per track */
  readonly trackControlsSlots?: React.ReactNode[];
  /**
   * Height of the spacer above the control slots: the timescale's own height,
   * so each slot is level with its row (`TimeScale`'s border is inside its height).
   */
  readonly timescaleGapHeight?: number;
  /** Class name for the outermost element. */
  readonly className?: string;
  /**
   * The spoken name of the whole view, which makes its outermost element a
   * `role="group"` around the track controls and the timeline (#481). With
   * neither this nor `aria-labelledby` it is no group.
   */
  readonly 'aria-label'?: string;
  /** The id of the element that names the view; it wins over `aria-label`. */
  readonly 'aria-labelledby'?: string;
  /**
   * The spoken name of the scroll area, a `role="region"` (#1122). Default:
   * `Timeline` (core's `DEFAULT_TIMELINE_LABEL`); an empty or blank text
   * keeps it. Give each view on a page its own name.
   */
  readonly timelineLabel?: string;
}

/** Lets automatic scroll move the content by less than a pixel (core's `centrePlayhead`). */
const SCROLL_CONTENT = { [SCROLL_CONTENT_ATTRIBUTE]: '' };

type TracksMouseHandler = (e: React.MouseEvent<HTMLDivElement>) => void;

/** `handler`, for the presses that start on a timeline part only. */
const forTimelineParts =
  (handler: TracksMouseHandler): TracksMouseHandler =>
  (e) => {
    if (startsOnTimelinePart(e.target)) handler(e);
  };

/**
 * The scroll area's `tabindex` by core's rule (#1122): 0 while its content
 * overflows it, else -1. Measured in the commit (so the first paint has it)
 * and again when the area or its content is resized (a narrower window, a
 * zoom). The area's overflow-y is hidden (the page scrolls vertically), so
 * content taller than the area gives the keyboard nothing to scroll: only the
 * width goes to the rule.
 */
function useTimelineTabIndex(
  areaRef: RefObject<HTMLDivElement | null>,
  tracksWidth: number | undefined
): 0 | -1 {
  const [tabIndex, setTabIndex] = useState<0 | -1>(-1);
  const measure = useCallback(() => {
    const area = areaRef.current;
    if (!area) return;
    const { scrollWidth, clientWidth } = area;
    setTabIndex(timelineTabIndex({ scrollWidth, clientWidth, scrollHeight: 0, clientHeight: 0 }));
  }, [areaRef]);

  useLayoutEffect(() => {
    measure();
  }, [measure, tracksWidth]);

  useEffect(() => {
    const area = areaRef.current;
    if (!area || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(area);
    if (area.firstElementChild) observer.observe(area.firstElementChild);
    return () => observer.disconnect();
  }, [areaRef, measure]);

  return tabIndex;
}
export const WaveformFrame: FunctionComponent<WaveformFrameProps> = ({
  children,
  backgroundColor,
  timescaleBackgroundColor,
  timescale,
  timescaleWidth,
  tracksWidth,
  controlsWidth,
  onTracksClick,
  onTracksMouseDown,
  onTracksMouseMove,
  onTracksMouseUp,
  scrollContainerRef,
  isSelecting,
  'data-waveform-state': waveformState,
  trackControlsSlots,
  timescaleGapHeight = 0,
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  timelineLabel,
}) => {
  const scrollAreaRef = useRef<HTMLDivElement | null>(null);
  const tabIndex = useTimelineTabIndex(scrollAreaRef, tracksWidth);

  const handleRef = useCallback(
    (el: HTMLDivElement | null) => {
      scrollAreaRef.current = el;
      const cleanup = scrollContainerRef?.(el);
      // Without a cleanup React calls this again with null on detach.
      if (typeof cleanup !== 'function') return;
      // With one it does not: the frame's own ref is cleared here, so it is
      // null after a detach either way.
      return () => {
        scrollAreaRef.current = null;
        cleanup();
      };
    },
    [scrollContainerRef]
  );

  const showControls = controlsWidth !== undefined && controlsWidth > 0;

  return (
    <Wrapper
      className={className}
      role={ariaLabel === undefined && !ariaLabelledby ? undefined : 'group'}
      aria-label={ariaLabel}
      aria-labelledby={ariaLabelledby}
      data-waveform-state={waveformState}
    >
      {showControls && (
        <ControlsColumn $width={controlsWidth}>
          {timescaleGapHeight > 0 && <TimescaleGap $height={timescaleGapHeight} />}
          {trackControlsSlots}
        </ControlsColumn>
      )}
      {/* The provider wraps the scroll area, not the other way round: it reads
          the area's ref in a layout effect, and React attaches a child's ref
          before its parent's layout effects run. */}
      <ScrollViewportProvider containerRef={scrollAreaRef}>
        <ScrollFrame>
          <ScrollArea
            data-scroll-container="true"
            ref={handleRef}
            role="region"
            aria-label={shownTimelineLabel(timelineLabel)}
            tabIndex={tabIndex}
          >
            <ScrollContainerInner
              {...SCROLL_CONTENT}
              $backgroundColor={backgroundColor}
              $width={tracksWidth}
            >
              {timescale && (
                <TimescaleWrapper
                  $width={timescaleWidth}
                  $backgroundColor={timescaleBackgroundColor}
                >
                  {timescale}
                </TimescaleWrapper>
              )}
              <TracksContainer
                $width={tracksWidth}
                $backgroundColor={backgroundColor}
                // A press on a part of the timeline drawn over the overlay (a
                // clip header that does not drag) is the overlay's press; the
                // container has the overlay's box, so the position reads the same.
                onMouseDown={onTracksMouseDown && forTimelineParts(onTracksMouseDown)}
                onClick={onTracksClick && forTimelineParts(onTracksClick)}
              >
                {children}
                {(onTracksClick || onTracksMouseDown) && (
                  <ClickOverlay
                    $isSelecting={isSelecting}
                    onClick={onTracksClick}
                    onMouseDown={onTracksMouseDown}
                    onMouseMove={onTracksMouseMove}
                    onMouseUp={onTracksMouseUp}
                  />
                )}
              </TracksContainer>
            </ScrollContainerInner>
          </ScrollArea>
          <FocusRing data-focus-ring="" />
        </ScrollFrame>
      </ScrollViewportProvider>
    </Wrapper>
  );
};
