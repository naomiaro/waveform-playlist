import React, { use, useLayoutEffect, useState, useMemo, type ReactNode, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { CLIP_HEADER_HEIGHT } from '@waveform-playlist/ui-components';
import { useClipInteractionEnabled } from '../contexts/ClipInteractionContext';
import {
  useArrangement,
  useAudioSettings,
  useTimelineAxis,
  useTimeline,
  useTrackReorderPreview,
  useEditorControls,
  useAnnotationEdgeEnd,
} from '../contexts/providerContexts';
import {
  applyTrackOrderPreview,
  computeTrackLayout,
  trackIdAtOffset,
} from '../utils/trackOrderPreview';
import { useTrailingActive } from '../hooks/useTrailingActive';
import { useRecordingLayout } from '../hooks/useRecordingLayout';
import { useTrimPreviewExtent } from '../hooks/useTrimPreviewView';
import {
  DEFAULT_EDITOR_LABEL,
  trackKind,
  trackSpectrogramConfig,
  ownSpectrogramConfig,
  type SpectrogramConfig,
  type RenderMode,
} from '@waveform-playlist/core';
import { clipRows, takeSkip } from '@waveform-playlist/engine';
import { SpectrogramIntegrationContext } from '../SpectrogramIntegrationContext';
import { trackRenderMode } from '../utils/trackRenderMode';
import { placeholdersEnd } from '../utils/placeholderPeaks';
import type { SpectrogramTrackHelpers } from './TrackRows';
import { getTrackChannelCount } from './visualizationLayout';
import type { WaveformRow, WaveformRowsValue } from './waveformLayoutContext';
import { useWaveformFrame, useWaveformParts } from './waveformFrame';
import { useResolvedViewOptions } from './WaveformViewOptions';
import { EndlessTimelineTracker, useEndlessTimeline } from './endlessTimeline';

// Default duration in seconds for empty tracks (used for recording workflow)
const DEFAULT_EMPTY_TRACK_DURATION = 60;

export interface WaveformRootProps {
  className?: string;
  /**
   * The spoken name of the view, a `role="group"` around the track controls and
   * the timeline (#481). Default: `Audio editor` (core's
   * `DEFAULT_EDITOR_LABEL`).
   */
  'aria-label'?: string;
  /**
   * The id of the element that names the view (several, separated by spaces).
   * It wins over `aria-label`, which names the view while the page has no such
   * element.
   */
  'aria-labelledby'?: string;
  /** The parts (see waveformParts.tsx), and anything else to draw over the tracks. */
  children?: ReactNode;
}

const isSameConfig = (a: SpectrogramConfig, b: SpectrogramConfig): boolean =>
  Object.keys(a).length === Object.keys(b).length &&
  (Object.keys(a) as (keyof SpectrogramConfig)[]).every((key) => a[key] === b[key]);

/**
 * The root of the multitrack view (#685), exported from the package.
 *
 * It owns what the parts share and nothing they draw: the size of the
 * timeline, the vertical layout of the rows (one layout for the tracks and
 * the controls column, so they cannot disagree), what a press on the tracks
 * does beyond the selection drag, and the spectrogram settings modal. The
 * scrolling frame (`WaveformFrame`), the selection drag and the context for the
 * drawing primitives are shared with the MediaElement root: `useWaveformFrame`.
 *
 * It renders on its own state (a drag in progress, the settings modal, the
 * measured container width), on play and stop (its selection drag reads
 * `isPlaying`), on every change of the timeline, the zoom, the view settings,
 * the reorder preview, the spectrogram integration and the theme, on a
 * recording layout step, on a 10-second step of a trim dragged past the end
 * of the timeline, when the endless timeline's end moves a step (one
 * container width, when the visible right edge or the playhead crosses a
 * step, #851) or the furthest annotation end moves, and whenever the
 * component that composes it renders.
 * None of that renders a part by itself: the
 * parts are `children`, whose elements are the same as on the previous render
 * unless the component that composed them rendered too, and each part follows
 * the two layout values below and the provider contexts it reads. Keep it so:
 * both values are memoized, and everything in them must keep its identity
 * across a render that did not change it.
 */
export const WaveformRoot: React.FC<WaveformRootProps> = ({
  className,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledby,
  children,
}) => {
  const { setSelectedTrackId, setSelectedClipId } = useEditorControls();
  const arrangement = useArrangement();
  const isClipSelectable = useClipInteractionEnabled();
  const { sampleRate, mono } = useAudioSettings();
  const viewOptions = useResolvedViewOptions();
  const { waveHeight } = viewOptions;
  const axis = useTimelineAxis();
  const { peaksDataArray, tracks, duration, isReady } = useTimeline();
  const { trackDragPreview } = useTrackReorderPreview();

  // Optional spectrogram integration (only available when SpectrogramProvider is present)
  const spectrogram = use(SpectrogramIntegrationContext);

  // The parts by place, and what the tracks part was given.
  const parts = useWaveformParts(children);
  const { showClipHeaders, recordingState } = parts.tracksOptions;

  // Per-track spectrogram rendering helpers (memoized) — only computed when spectrogram is available
  const spectrogramHelpersById = useMemo(() => {
    const helpers = new Map<string, SpectrogramTrackHelpers>();
    if (!spectrogram) return helpers;
    tracks.forEach((track) => {
      if (trackRenderMode(track) === 'waveform') return;
      const cm = track.spectrogramColorMap ?? spectrogram.spectrogramColorMap ?? 'viridis';
      const cfg = trackSpectrogramConfig(spectrogram.spectrogramConfig, track.spectrogramConfig);
      helpers.set(track.id, {
        colorLUT: spectrogram.getColorMap(cm),
        frequencyScaleFn: spectrogram.getFrequencyScale(cfg.frequencyScale ?? 'mel'),
        config: cfg,
      });
    });
    return helpers;
  }, [tracks, spectrogram]);

  // Render mode per track (see trackRenderMode): an audio track's own mode,
  // else a waveform. A MIDI track is drawn as a piano roll from its kind and
  // has no render mode.
  const renderModeById = useMemo(() => {
    const modes = new Map<string, RenderMode>();
    tracks.forEach((track) => {
      modes.set(track.id, trackRenderMode(track));
    });
    return modes;
  }, [tracks]);

  // The recording, reduced to what the layout depends on: numbers that change
  // rarely, read through selectors. `recordingState` itself is usually a new
  // object literal on every render of the consumer.
  const recordingProgress = recordingState?.isRecording ? recordingState.progress : undefined;
  const recordingTrackId = recordingState?.isRecording ? recordingState.trackId : null;
  const skippedSeconds = useCallback(
    () => (recordingTrackId === null ? 0 : takeSkip(arrangement, recordingTrackId)),
    [arrangement, recordingTrackId]
  );
  const recordingLayout = useRecordingLayout(
    recordingProgress,
    recordingState?.startSample ?? 0,
    sampleRate,
    skippedSeconds
  );
  // A trim dragged past the end of the audio: its end, in 10-second steps (#812).
  const trimPreviewEnd = useTrimPreviewExtent(duration);
  const recordingChannelCount = recordingProgress ? (mono ? 1 : recordingLayout.channelCount) : 0;

  // State for spectrogram settings modal
  const [settingsModalTrackId, setSettingsModalTrackId] = useState<string | null>(null);
  const closeSettingsModal = useCallback(() => setSettingsModalTrackId(null), []);

  // The frame hands over the scroll container (a state setter: stable).
  const [scrollContainerElement, setScrollContainerElement] = useState<HTMLDivElement | null>(null);

  // The container's width is state, measured in a layout effect (so the first
  // paint already fills it) and kept current by a ResizeObserver. Reading
  // clientWidth in the render body instead forced layout on every render while
  // recording, was 0 on the first render and never followed a container resize.
  const [scrollContainerWidth, setScrollContainerWidth] = useState(0);
  useLayoutEffect(() => {
    if (!scrollContainerElement) return;
    const measure = () => setScrollContainerWidth(scrollContainerElement.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(scrollContainerElement);
    return () => observer.disconnect();
  }, [scrollContainerElement]);

  // The timeline has no end (#851): it is drawn past the audio, one to two
  // container widths ahead of the visible right edge and of the playhead, and
  // to the end of the furthest annotation (`useEndlessTimeline`).
  const endless = useEndlessTimeline(scrollContainerElement, scrollContainerWidth, axis);

  // Calculate dimensions. `duration` is derived from `tracks` in the provider,
  // so it is already current in this render. It is the loaded audio; a clip
  // still loading is drawn as a placeholder, and the view is as wide as the
  // last one (#812).
  const placeholdersEndSeconds = useMemo(() => placeholdersEnd(peaksDataArray), [peaksDataArray]);
  let displayDuration = Math.max(
    duration > 0 ? duration : DEFAULT_EMPTY_TRACK_DURATION,
    placeholdersEndSeconds
  );

  displayDuration = Math.max(displayDuration, endless.endSeconds);

  if (recordingProgress) {
    // Grows in steps, not with every frame of the take (#695).
    displayDuration = Math.max(displayDuration, recordingLayout.displayEndSeconds);
  }

  displayDuration = Math.max(displayDuration, trimPreviewEnd);

  // Shared vertical layout for BOTH columns (waveform rows + control slots).
  // Heights use the existing slot formula; order applies the live drag
  // preview so both columns slide together. Worked out here, once, so the two
  // columns can never disagree.
  const trackHeightById = useMemo(() => {
    const m = new Map<string, number>();
    peaksDataArray.forEach((trackClipPeaks, trackIndex) => {
      const track = tracks[trackIndex];
      if (!track) return;
      const maxChannels = getTrackChannelCount(
        trackClipPeaks,
        track.id === recordingTrackId ? recordingChannelCount : 0
      );
      m.set(track.id, waveHeight * maxChannels + (showClipHeaders ? CLIP_HEADER_HEIGHT : 0));
    });
    return m;
  }, [
    peaksDataArray,
    tracks,
    recordingTrackId,
    recordingChannelCount,
    waveHeight,
    showClipHeaders,
  ]);

  const displayOrderIds = useMemo(
    () => applyTrackOrderPreview(tracks, trackDragPreview).map((t) => t.id),
    [tracks, trackDragPreview]
  );

  const trackLayout = useMemo(
    () => computeTrackLayout(displayOrderIds, trackHeightById),
    [displayOrderIds, trackHeightById]
  );

  const animateTrackLayout = useTrailingActive(trackDragPreview !== null, 200);

  // What the parts need to know of each track. Changes with `tracks`, as the
  // peaks beside it do.
  const rowList = useMemo<WaveformRow[]>(
    () => tracks.map((track) => ({ id: track.id, kind: trackKind(track) })),
    [tracks]
  );
  const dragSourceTrackId = trackDragPreview?.trackId ?? null;

  const rows = useMemo<WaveformRowsValue>(
    () => ({
      rows: rowList,
      peaksDataArray,
      showClipHeaders,
      trackHeightById,
      trackLayout,
      animateTrackLayout,
      renderModeById,
      spectrogramHelpersById,
      setSettingsModalTrackId,
      recordingChannelCount,
      dragSourceTrackId,
    }),
    [
      rowList,
      peaksDataArray,
      showClipHeaders,
      trackHeightById,
      trackLayout,
      animateTrackLayout,
      renderModeById,
      spectrogramHelpersById,
      recordingChannelCount,
      dragSourceTrackId,
    ]
  );

  // The frame, with the multitrack extras of the selection drag: its release
  // selects the row that was pressed.
  const annotationEdgeEnd = useAnnotationEdgeEnd();
  const frame = useWaveformFrame({
    className,
    ariaLabel: ariaLabel ?? DEFAULT_EDITOR_LABEL,
    ariaLabelledby,
    viewOptions,
    parts,
    displayDuration,
    annotationEdgeEnd,
    rows,
    waveformState: isReady ? 'ready' : 'loading',
    controlsWidth: parts.controlsWidth,
    onScrollContainer: setScrollContainerElement,
    onRelease: ({ offsetY, clickedTime }) => {
      // The pressed row, from the layout the rows are positioned with.
      const clickedTrackId = trackIdAtOffset(
        displayOrderIds,
        trackLayout,
        trackHeightById,
        offsetY
      );
      if (clickedTrackId !== null) {
        setSelectedTrackId(clickedTrackId);
      }
      if (clickedTime === null || !isClipSelectable) return;
      // A click on a clip's body selects it, one beside the clips none (#1113).
      const row = clipRows(arrangement.getTracks()).find(
        ({ trackId }) => trackId === clickedTrackId
      );
      const pressed = row?.clips.find(
        ({ start, end }) => start <= clickedTime && clickedTime < end
      );
      setSelectedClipId(pressed?.id ?? null);
    },
  });

  const settingsTrack =
    settingsModalTrackId !== null ? tracks.find((t) => t.id === settingsModalTrackId) : undefined;
  const [sharedConfig, ownConfig] = [
    spectrogram?.spectrogramConfig,
    settingsTrack?.spectrogramConfig,
  ];
  const settingsConfig = useMemo(
    () => trackSpectrogramConfig(sharedConfig, ownConfig),
    [sharedConfig, ownConfig]
  );
  const settingsColorMap =
    settingsTrack?.spectrogramColorMap ?? spectrogram?.spectrogramColorMap ?? 'viridis';

  return (
    <>
      {frame}
      <EndlessTimelineTracker store={endless.store} />
      {spectrogram?.SettingsModal &&
        typeof document !== 'undefined' &&
        createPortal(
          <spectrogram.SettingsModal
            open={settingsModalTrackId !== null}
            onClose={closeSettingsModal}
            config={settingsConfig}
            colorMap={settingsColorMap}
            sampleRate={sampleRate}
            onApply={(newConfig, newColorMap) => {
              if (!settingsTrack) return;
              // The track keeps what it says itself, and follows the provider for the rest.
              const own = ownSpectrogramConfig(sharedConfig, newConfig);
              const colorMap = newColorMap === settingsColorMap ? undefined : newColorMap;
              // A field emptied to the provider's value may change nothing: no undo step.
              const isSame = isSameConfig(own, ownSpectrogramConfig(sharedConfig, settingsConfig));
              if (isSame && colorMap === undefined) return;
              spectrogram.setTrackSpectrogramConfig(settingsTrack.id, own, colorMap);
            }}
          />,
          document.body
        )}
    </>
  );
};
