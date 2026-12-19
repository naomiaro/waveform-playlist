import styled from 'styled-components';
import {
  FORCED_COLORS_QUERY,
  FORCED_SELECTED_TRACK_BAR_WIDTH,
  FORCED_SYSTEM_COLORS,
  SELECTED_TRACK_BAR_WIDTH,
  SELECTED_TRACK_LINE_WIDTH,
} from '@waveform-playlist/core';
import type { RecordingProgressSource } from '@waveform-playlist/core';
import { defaultTheme } from '@waveform-playlist/ui-components';
import type { ClipPeaks } from '../WebAudioProvider';

/** Live recording state for the real-time waveform preview. */
export interface WaveformRecordingState {
  isRecording: boolean;
  /** Which track is being recorded into. */
  trackId: string;
  /** Where on the timeline the take started, in samples at the provider's rate (`useAudioSettings().sampleRate`). */
  startSample: number;
  /**
   * The take's elapsed time and per-channel preview peaks, from
   * `useRecording` / `useIntegratedRecording`. A source, not values: only the
   * preview clip follows it frame by frame, so the component that renders
   * `<Waveform>` does not re-render while recording.
   */
  progress: RecordingProgressSource;
  /** Bit depth of the peak values. */
  bits: 8 | 16;
  /**
   * Latency offset (seconds) to skip in the live preview. Absolute replacement
   * for the auto-computed outputLatency + lookAhead value. Pass the same value
   * given to useIntegratedRecording so preview and finalized clip match.
   */
  latencyOffset?: number;
  /**
   * The take's name, drawn in the preview's header: `useIntegratedRecording`'s
   * `recordingClipName`, the take's name, which the clip is saved with. Trimmed; with no
   * name (none, `null`, or empty or only whitespace) the header reads
   * `Recording…` (core's `recordingPreviewName`, as in `<daw-editor>`).
   */
  clipName?: string | null;
}

interface PositionedRowProps {
  readonly $top: number;
  readonly $animate: boolean;
}

/**
 * Shared relative container for absolutely-positioned track rows. Explicit
 * height because absolute children don't size their parent.
 */
export const TracksLayout = styled.div.attrs<{ $height: number }>((props) => ({
  style: { height: `${props.$height}px` },
}))<{ $height: number }>`
  position: relative;
`;

/**
 * The stacking of the selected track's mark: above the clips (10), below the
 * selection (60) and the playhead (100). What can have focus at the edge of a
 * slot or a row goes above it, or the mark covers its focus ring.
 */
export const SELECTED_TRACK_MARK_Z_INDEX = 20;

/**
 * Positions one waveform track row from the shared layout map. Positioned
 * via `top`, NOT `translateY` — a transform (even translateY(0)) creates a
 * stacking context on every row, which flattens the clips' z-index: 105
 * beneath the ClickOverlay (z-index: 1) and blocks all clip interactions
 * (header drag, boundary trim, split). `top` moves the row without a
 * stacking context, so clip z-indexes keep competing globally as before.
 * Transition only while a track drag is active (+trailing window) so
 * unrelated layout changes stay instant.
 *
 * A clip is a stacking context, so a ring in it cannot rise over the row's
 * mark by itself: the clip whose header shows a focus is raised. The ring is at
 * the top, so the raised clip is cut above the mark's bottom line, which stays
 * whole (the negative insets leave the ring its room outside the clip).
 */
export const TrackRowPositioner = styled.div.attrs<PositionedRowProps>((props) => ({
  style: { top: `${props.$top}px` },
}))<PositionedRowProps>`
  position: absolute;
  left: 0;
  right: 0;
  ${(props) => props.$animate && 'transition: top 150ms ease;'}
  @media (prefers-reduced-motion: reduce) {
    transition: none;
  }

  [data-clip-container]:has(:focus-visible) {
    z-index: ${SELECTED_TRACK_MARK_Z_INDEX + 1};
  }
  &:has(> [data-selected-track-mark]) [data-clip-container]:has(:focus-visible) {
    clip-path: inset(-6px -6px ${SELECTED_TRACK_LINE_WIDTH}px);
  }
`;

interface ControlSlotProps {
  readonly $height: number;
  readonly $top: number;
  readonly $animate: boolean;
  readonly $isSelected?: boolean;
  /** Lifted while a reorder drag moves it: opaque, with a shadow. */
  readonly $isDragSource?: boolean;
}

/** Drop-shadow for the floating (fully opaque) drag-source slot. */
const DRAG_SOURCE_SHADOW = '0 4px 12px rgba(0, 0, 0, 0.35)';

/**
 * Height-synced container for each track's controls in the ControlsColumn.
 * Uses the same height formula as Track: waveHeight * numChannels + clipHeaderHeight.
 *
 * It is also the element a track-reorder drag moves (#796): dnd-kit shows it
 * in the top layer while it is dragged, and its `overflow: hidden` would clip
 * a shadow drawn by anything inside it, so the slot draws the lifted look
 * itself.
 */
export const ControlSlot = styled.div.attrs<ControlSlotProps>((props) => ({
  style: {
    height: `${props.$height}px`,
    top: `${props.$top}px`,
  },
}))<ControlSlotProps>`
  position: absolute;
  left: 0;
  right: 0;
  overflow: hidden;
  pointer-events: auto;
  background: ${(props) => props.theme.surfaceColor};
  transition: background 0.15s ease-in-out;
  ${(props) => props.$animate && 'transition: top 150ms ease, background 0.15s ease-in-out;'}
  @media (prefers-reduced-motion: reduce) {
    transition: background 0.15s ease-in-out;
  }
  ${(props) => props.$isSelected && `background: ${props.theme.selectedTrackControlsBackground};`}
  ${(props) =>
    props.$isDragSource &&
    `background: ${props.theme.selectedTrackControlsBackground}; box-shadow: ${DRAG_SOURCE_SHADOW};`}
`;

interface SelectedTrackMarkProps {
  /** The controls have the bar; the timeline row has the lines alone. */
  readonly $place: 'controls' | 'row';
}

/**
 * The mark of the selected track (#1116), drawn over its controls slot and
 * over its timeline row: core's lines along the top and the bottom, and core's
 * bar at the start of the controls, as `<daw-editor>`'s `.selected-mark`. An
 * element over the content, not a border of it: it moves nothing, and an
 * app's panel with a background of its own does not hide it.
 */
export const SelectedTrackMark = styled.div.attrs({
  'aria-hidden': true,
  'data-selected-track-mark': '',
})<SelectedTrackMarkProps>`
  position: absolute;
  inset: 0;
  z-index: ${SELECTED_TRACK_MARK_Z_INDEX};
  box-sizing: border-box;
  pointer-events: none;
  border: 0 solid
    ${(props) =>
      props.theme.selectedTrackIndicatorColor || defaultTheme.selectedTrackIndicatorColor};
  border-top-width: ${SELECTED_TRACK_LINE_WIDTH}px;
  border-bottom-width: ${SELECTED_TRACK_LINE_WIDTH}px;
  ${(props) => props.$place === 'controls' && `border-left-width: ${SELECTED_TRACK_BAR_WIDTH}px;`}

  @media ${FORCED_COLORS_QUERY} {
    forced-color-adjust: none;
    border-color: ${FORCED_SYSTEM_COLORS.selectedTrack};
    ${(props) =>
      props.$place === 'controls' && `border-left-width: ${FORCED_SELECTED_TRACK_BAR_WIDTH}px;`}
  }
`;

/**
 * The maximum channel count for a track, considering both clip peaks and a
 * live recording. `recordingChannels` is the channel count of the recording
 * into THIS track, 0 when it is not being recorded into. It is a number, not
 * the recording state object, so that track heights do not change identity on
 * every recording frame.
 */
export function getTrackChannelCount(
  trackClipPeaks: ClipPeaks[],
  recordingChannels: number
): number {
  const clipChannels =
    trackClipPeaks.length > 0
      ? Math.max(1, ...trackClipPeaks.map((clip) => clip.peaks.data.length))
      : 1;
  return Math.max(clipChannels, recordingChannels);
}
