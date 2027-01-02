import type { ClipId, TrackId } from '@waveform-playlist/core';
import React, { FunctionComponent, ReactNode, useCallback, useMemo, useRef } from 'react';
import styled, { css } from 'styled-components';
import { useDraggable } from '@dnd-kit/react';
import { Feedback } from '@dnd-kit/dom';
import { ClipHeader } from './ClipHeader';
import { ClipBoundary } from './ClipBoundary';
import { FadeOverlay } from './FadeOverlay';
import {
  FORCED_COLORS_QUERY,
  edgedFocusRingCss,
  FOCUSED_CLIP_NAME_SHIFT,
  FORCED_SYSTEM_COLORS,
  SELECTED_TRACK_LINE_WIDTH,
  drawnClipFades,
  type Fade,
  type TimelineAxis,
} from '@waveform-playlist/core';
import { ClipIsOptionContext } from '../contexts/ClipIsOptionContext';
import { ClipViewportOriginProvider } from '../contexts/ClipViewportOrigin';
import { useProviderGatedDragRefs } from '../hooks/useProviderGatedDragRefs';
import { useDrawnLeft } from '../hooks/useDrawnLeft';
import { useFocusKeptThroughDrag } from '../hooks/useFocusKeptThroughDrag';
import { CLIP_NAME_ATTRIBUTE } from '../utils/clipName';
import { isDrawnToSize } from '../utils/dragOnTimeline';
import { defaultTheme, type WaveformTheme } from '../wfpl-theme';

/** The opacity of a placeholder clip when the theme sets no `placeholderClipOpacity`. */
const DEFAULT_PLACEHOLDER_CLIP_OPACITY = 0.5;

/** The theme's value when it is a number from 0 to 1, else the default (never throws). */
function placeholderOpacity(theme: Partial<WaveformTheme> | undefined): number {
  const value = theme?.placeholderClipOpacity;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1
    ? value
    : DEFAULT_PLACEHOLDER_CLIP_OPACITY;
}

// Per-entity Feedback plugin config (@dnd-kit 0.5+). Hoisted so the hooks
// receive a stable reference across renders.
//
// Clip move: dropAnimation null — without it the Feedback plugin animates the
// dragged clip back to its origin on drop, a visible snap-back before React
// re-renders it at the new position. Declared on the entity (not the provider)
// so it works inside ANY DragDropProvider, and because in 0.5 an entity that
// carries its own Feedback config resets the provider-level Feedback options.
//
// dnd-kit lifts the clip into the top layer, out of a `scale` around the editor, and
// counts the place of it in pixels of the screen, which a `zoom` multiplies again. So in
// an editor that the page draws larger or smaller it lifts nothing (`useDrawnLeft`).
const liftsClip = (source: Parameters<typeof isDrawnToSize>[0]) =>
  isDrawnToSize(source) ? 'default' : 'none';
const CLIP_MOVE_PLUGINS = [Feedback.configure({ dropAnimation: null, feedback: liftsClip })];
// 'none' disables the Feedback plugin: a trim handle, and a clip that draws its
// own move, are shown where they go by React resizing or placing the clip, not
// by a CSS translate.
const NO_FEEDBACK_PLUGINS = [Feedback.configure({ feedback: 'none' })];

interface ClipDraggableIds {
  move: string;
  left: string;
  right: string;
}

/**
 * The ids of a clip's three draggables. With a `trackId` they are built from
 * the track id and the clip id (each URI-encoded, so `/` cannot join two ids
 * into the same string), and stay with the clip when its position in the row
 * or the track's row changes: a clip arriving earlier in the row mid-drag
 * would otherwise hand the dragged clip's id to another clip, whose data the
 * drop then reads (#812). Without a `trackId` (a `Clip` drawn on its own) they
 * are built from the row positions, as before.
 */
function clipDraggableIds(
  trackId: TrackId | undefined,
  clipId: ClipId,
  trackIndex: number,
  clipIndex: number
): ClipDraggableIds {
  if (trackId === undefined) {
    const at = `${trackIndex}-${clipIndex}`;
    return {
      move: `clip-${at}`,
      left: `clip-boundary-left-${at}`,
      right: `clip-boundary-right-${at}`,
    };
  }
  const key = `${encodeURIComponent(trackId)}/${encodeURIComponent(clipId)}`;
  return {
    move: `clip/${key}`,
    left: `clip-boundary-left/${key}`,
    right: `clip-boundary-right/${key}`,
  };
}

interface ClipContainerProps {
  readonly $left: number; // Horizontal position in pixels
  readonly $width: number; // Width in pixels
  readonly $backgroundColor?: string;
}

/** The width of the selected clip's line in forced colours, where a thin one is lost. */
const FORCED_MARK_WIDTH = SELECTED_TRACK_LINE_WIDTH * 2;
/**
 * Where the focus ring of a clip in its list is drawn: inside its mark
 * (`SelectedClipMark`), where neither the row's edge nor the selected track's
 * lines cut or cover it.
 */
const ringInset = (markWidth: number) => SELECTED_TRACK_LINE_WIDTH + markWidth;

const ClipContainer = styled.div.attrs<ClipContainerProps>((props) => ({
  style: {
    left: `${props.$left}px`,
    width: `${props.$width}px`,
  },
}))<ClipContainerProps>`
  position: absolute;
  top: 0;
  height: 100%;
  display: flex;
  flex-direction: column;
  z-index: 10; /* Above progress overlay (z-index: 2) but below controls/playhead */
  pointer-events: none; /* Let clicks pass through to ClickOverlay for playhead positioning */
  ${(props) =>
    props.$backgroundColor
      ? css`
          background: ${props.$backgroundColor};
        `
      : ''}

  /* Over the header, the channels and the trim handles. */
  &:focus-visible {
    outline: none;

    &::after {
      content: '';
      z-index: 113;
      ${(props) =>
        edgedFocusRingCss(
          props.theme.textColor || defaultTheme.textColor,
          ringInset(SELECTED_TRACK_LINE_WIDTH),
          ringInset(FORCED_MARK_WIDTH + 1)
        )}
    }

    /* Off the ring, which would cover the top of its letters. */
    & [${CLIP_NAME_ATTRIBUTE}] {
      transform: translateY(${FOCUSED_CLIP_NAME_SHIFT}px);
    }
  }
`;

/** The mark's colour: its own key, else the selected track's mark. */
const markColour = (theme: Partial<WaveformTheme> | undefined): string | undefined =>
  theme?.selectedClipIndicatorColor ||
  theme?.selectedTrackIndicatorColor ||
  defaultTheme.selectedTrackIndicatorColor;

/**
 * The mark of the selected clip: a line around it, inside its box and inside the
 * selected track's lines, which the box touches at the top and the bottom. Over
 * the header (z-index 110) and the trim handles (111).
 */
const SelectedClipMark = styled.div.attrs({
  'aria-hidden': true,
  'data-selected-clip-mark': '',
})`
  position: absolute;
  inset: ${SELECTED_TRACK_LINE_WIDTH}px 0;
  z-index: 112;
  box-sizing: border-box;
  pointer-events: none;
  border: ${SELECTED_TRACK_LINE_WIDTH}px solid ${(props) => markColour(props.theme)};

  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    border: ${FORCED_MARK_WIDTH}px solid ${FORCED_SYSTEM_COLORS.selectedTrack};
  }
`;

/**
 * The channels (the body). A placeholder dims only this part: the header is
 * text, and dimmed with the body it falls under 4.5:1 (#1110).
 */
const ChannelsWrapper = styled.div<{ readonly $isPlaceholder: boolean }>`
  flex: 1;
  position: relative;
  overflow: hidden;
  ${(props) =>
    props.$isPlaceholder
      ? css`
          opacity: ${placeholderOpacity(props.theme)};
        `
      : ''}
`;

export interface ClipProps {
  className?: string;
  children?: ReactNode;
  clipId: ClipId; // Unique clip ID
  trackIndex: number; // Track index (for drag operations)
  clipIndex: number; // Clip index within track (for drag operations)
  /**
   * The name shown in the header. The view parts pass the clip's
   * name, else its track's, else the untitled word (core's `shownClipName`).
   */
  name: string;
  /** Start on the timeline, in samples at the view's rate (`axis.sampleRate`). */
  startSample: number;
  /** Length on the timeline, in samples of the view. */
  durationSamples: number;
  /** Where times are drawn: what `useTimelineAxis()` returns, or core's `timeAxis.create(…)`. */
  axis: TimelineAxis;
  // Optional header (for multi-clip editing with drag-to-move)
  showHeader?: boolean;
  disableHeaderDrag?: boolean; // Disable drag on header (for presentation-only rendering)
  /**
   * While the clip is dragged, dnd-kit does not move its box: whoever renders the
   * clip draws it where it goes (`startSample`, `durationSamples`). For a clip
   * whose length changes on the way, as a MIDI clip's does over another tempo.
   */
  drawsOwnMove?: boolean;
  // Track selection
  isSelected?: boolean; // Whether the track is selected
  onMouseDown?: (e: React.MouseEvent<HTMLDivElement>) => void; // Called when clip is pressed (for track selection - fires before drag)
  /** The id of the clip's track. With it the clip's draggable ids are built
   *  from the track id and `clipId` (`clip/<trackId>/<clipId>`,
   *  `clip-boundary-left/…`, `clip-boundary-right/…`, each id URI-encoded)
   *  and stay with the clip when its row position changes; without it they
   *  are built from `trackIndex` and `clipIndex`. The id is also in the drag
   *  data of the three draggables (`trackId`), where the drag handlers
   *  find the track by it; without it they go by `trackIndex`. */
  trackId?: TrackId;
  // Fade configuration
  fadeIn?: Fade; // Fade in effect
  fadeOut?: Fade; // Fade out effect
  showFades?: boolean; // Show fade in/out overlays
  /** The clip's linear gain (default 1), for drawing its fades as they are
   *  played: an exponential fade's shape depends on it (`FadeOverlay`'s
   *  `gain`). The waveform is not scaled by it; that is the channels' own
   *  `gain`. */
  gain?: number;
  // Mobile optimization
  touchOptimized?: boolean; // Larger trim handles; a swipe on them or on the header scrolls
  /** The clip's audio or notes are not loaded yet. Its body (the channels) is drawn
   *  dimmed at `theme.placeholderClipOpacity` (0.5 when the theme does not
   *  set it); the header keeps full opacity, and a loaded clip sets no
   *  opacity. The container carries
   *  `data-clip-placeholder="true"`, the header is the presentational one (no
   *  drag handle) and there are no trim handles, whatever `disableHeaderDrag`
   *  says. Default false. */
  isPlaceholder?: boolean;
  /**
   * Makes the clip's box an option of the list of clips (#1113): what the
   * keyboard and a screen reader reach, with a mark while it is selected. The
   * row around it then has to be a `role="group"` in a `role="listbox"`, and
   * the list handles the keys: `<WaveformTracks>` does both, a view built from
   * `Clip`s by hand has to. The box carries `data-clip-option` (the clip's id).
   * Without it the clip has no role, no name and no Tab stop.
   */
  option?: {
    /** The spoken name: core's `clipBoxName`. */
    readonly label: string;
    /** The clip is the selected one (`isSelected` is about its track). */
    readonly isSelected: boolean;
    /** 0 on the list's one Tab stop (core's `clipTabStop`), else -1. */
    readonly tabIndex: 0 | -1;
  };
  /**
   * Background of the whole clip box, header and body. Without it the clip
   * has none and shows what is behind it (the track). The view parts
   * set it while the timeline grid is drawn, so a clip stays solid over the
   * grid's lines. A theme colour, not a per-render value.
   */
  backgroundColor?: string;
}

/**
 * Clip component for rendering individual audio clips within a track
 *
 * Each clip is positioned based on its startSample and has a width based on its durationSamples.
 * This allows multiple clips to be arranged on a single track with gaps or overlaps.
 *
 * Includes a draggable ClipHeader at the top for repositioning clips on the timeline.
 */
export const Clip: FunctionComponent<ClipProps> = ({
  children,
  className,
  clipId,
  trackIndex,
  clipIndex,
  name,
  startSample,
  durationSamples,
  axis,
  showHeader = false,
  disableHeaderDrag = false,
  drawsOwnMove = false,
  isSelected = false,
  onMouseDown,
  trackId,
  fadeIn,
  fadeOut,
  showFades = false,
  gain = 1,
  touchOptimized = false,
  isPlaceholder = false,
  option,
  backgroundColor,
}) => {
  const start = startSample / axis.sampleRate;
  const duration = durationSamples / axis.sampleRate;
  const { left, width } = axis.clipBox({ start, duration });
  // Kept while nothing changes: a fade is drawn again for another `xAt`.
  const fades = useMemo(
    () => (showFades ? drawnClipFades({ start, duration, fadeIn, fadeOut }, axis) : undefined),
    [showFades, start, duration, fadeIn, fadeOut, axis]
  );

  // Use draggable only if header is shown and drag is enabled
  const headerDragDisabled = disableHeaderDrag || isPlaceholder;
  const enableDrag = showHeader && !headerDragDisabled;

  const ids = clipDraggableIds(trackId, clipId, trackIndex, clipIndex);

  // The same object while nothing in it changes: dnd-kit runs a drag's modifiers again for a
  // new one, and a changed snap would count before the next move.
  const moveData = useMemo(
    () => ({ clipId, trackId, trackIndex, clipIndex, startSample, durationSamples }),
    [clipId, trackId, trackIndex, clipIndex, startSample, durationSamples]
  );
  // Main clip draggable (for moving entire clip)
  const {
    ref: clipRef,
    handleRef,
    isDragSource,
    draggable,
  } = useDraggable({
    id: ids.move,
    data: moveData,
    disabled: !enableDrag,
    plugins: drawsOwnMove ? NO_FEEDBACK_PLUGINS : CLIP_MOVE_PLUGINS,
  });

  // Left boundary draggable (for trimming start)
  const { ref: leftBoundaryRef, isDragSource: isLeftBoundaryDragging } = useDraggable({
    id: ids.left,
    data: {
      clipId,
      trackId,
      trackIndex,
      clipIndex,
      boundary: 'left',
      startSample,
      durationSamples,
    },
    disabled: !enableDrag,
    plugins: NO_FEEDBACK_PLUGINS,
  });

  // Right boundary draggable (for trimming end)
  const { ref: rightBoundaryRef, isDragSource: isRightBoundaryDragging } = useDraggable({
    id: ids.right,
    data: {
      clipId,
      trackId,
      trackIndex,
      clipIndex,
      boundary: 'right',
      startSample,
      durationSamples,
    },
    disabled: !enableDrag,
    plugins: NO_FEEDBACK_PLUGINS,
  });

  // The parts reach dnd-kit only under a DragDropProvider: without one they
  // would register with dnd-kit's default manager and get its keyboard
  // instructions (#1112).
  const gate = useProviderGatedDragRefs();

  // The container is registered only while the clip can be moved, when the
  // header is the handle. dnd-kit makes a draggable with no handle its own
  // activator: a clip whose header did not drag (clip interaction off),
  // without a header, or loading, was a nameless `role="button"` holding the
  // header and the trim handles, and kept those attributes after it loaded
  // (#1112).
  const dragRef = enableDrag ? gate(clipRef) : undefined;
  const containerRef = useRef<HTMLDivElement | null>(null);
  const setContainer = useCallback(
    (element: HTMLDivElement | null) => {
      containerRef.current = element;
      dragRef?.(element);
    },
    [dragRef]
  );
  // The press that moves a clip focuses its box; the drop leaves it there.
  useFocusKeptThroughDrag(containerRef, isDragSource);

  // A clip that draws its own move has its place in `left`.
  const drawn = useDrawnLeft(left, draggable, isDragSource && !drawsOwnMove);

  // Elevate z-index during drag (below controls z-index: 999, above other clips)
  const style = isDragSource ? { zIndex: 100 } : undefined;

  return (
    <ClipContainer
      ref={setContainer}
      style={style}
      className={className}
      $left={drawn.left}
      $width={width}
      $backgroundColor={backgroundColor}
      data-clip-container="true"
      data-clip-placeholder={isPlaceholder ? 'true' : undefined}
      data-track-id={trackId}
      {...(option && {
        role: 'option',
        'aria-label': option.label,
        'aria-selected': option.isSelected,
        tabIndex: option.tabIndex,
        'data-clip-option': clipId,
      })}
      onMouseDown={onMouseDown}
    >
      {showHeader && (
        <ClipIsOptionContext value={option !== undefined}>
          <ClipHeader
            clipId={clipId}
            name={name}
            isSelected={isSelected}
            disableDrag={headerDragDisabled}
            dragHandleProps={enableDrag ? { handleRef: gate(handleRef) } : undefined}
            touchOptimized={touchOptimized}
          />
        </ClipIsOptionContext>
      )}
      <ClipViewportOriginProvider originX={drawn.onTimeline}>
        <ChannelsWrapper $isPlaceholder={isPlaceholder}>
          {children}
          {/* Fade overlays, at the lengths the players play them (core's
              drawnClipFades: fades longer than the clip together are
              shortened), dimmed with the body while the clip loads */}
          {fades && fades.fadeIn.width > 0 && (
            <FadeOverlay
              {...fades.fadeIn}
              left={0}
              type="fadeIn"
              curveType={fadeIn?.type}
              gain={gain}
            />
          )}
          {fades && fades.fadeOut.width > 0 && (
            <FadeOverlay
              {...fades.fadeOut}
              left={width - fades.fadeOut.width}
              type="fadeOut"
              curveType={fadeOut?.type}
              gain={gain}
            />
          )}
        </ChannelsWrapper>
      </ClipViewportOriginProvider>
      {/* Clip boundaries - outside ChannelsWrapper to avoid overflow:hidden clipping */}
      {showHeader && !headerDragDisabled && (
        <>
          <ClipBoundary
            clipId={clipId}
            edge="left"
            touchOptimized={touchOptimized}
            dragHandleProps={{
              ref: gate(leftBoundaryRef),
              isDragging: isLeftBoundaryDragging,
            }}
          />
          <ClipBoundary
            clipId={clipId}
            edge="right"
            touchOptimized={touchOptimized}
            dragHandleProps={{
              ref: gate(rightBoundaryRef),
              isDragging: isRightBoundaryDragging,
            }}
          />
        </>
      )}
      {option?.isSelected && <SelectedClipMark />}
    </ClipContainer>
  );
};
