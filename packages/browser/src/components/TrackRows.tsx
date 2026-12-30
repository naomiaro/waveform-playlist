import type { ClipId, TrackId } from '@waveform-playlist/core';
import React, {
  createContext,
  useCallback,
  use,
  useId,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { warnMisplacedPart, warnOnce } from './partWarnings';
import {
  Track as TrackComponent,
  Clip,
  ClipPlaceholderBody,
  SmartGrid,
  SpectrogramLabels,
  defaultTheme,
  useTheme,
  useWaveformViewInfo,
  waveformColorToCss,
  type WaveformTheme,
} from '@waveform-playlist/ui-components';
import {
  mixPeaksToMono,
  recordingPreviewName,
  latencySamples,
  shownClipName,
  shownTrackName,
  type Peaks,
  type RenderMode,
  type TrackKind,
  takeSegments,
  type SpectrogramConfig,
  type TimelineAxis,
} from '@waveform-playlist/core';
import { takeSkip } from '@waveform-playlist/engine';
import { type ClipPeaks, type TrackClipPeaks } from '../WebAudioProvider';
import {
  useArrangement,
  useArrangementOptional,
  useAudioSettings,
  usePeaksOptionsOptional,
  useTimelineAxis,
  useSelectedRow,
  useUnderMediaElementProvider,
} from '../contexts/providerContexts';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
import {
  EmptyTracksHeightContext,
  RootSeesRecordingPreviewContext,
  UntitledTrackContext,
  WaveformViewIdentityContext,
  useWaveformExtent,
  useWaveformRows,
} from './waveformLayoutContext';
import { drawsOwnMove, takeZoom } from '../utils/axisSamples';
import { useClipInteraction } from '../contexts/ClipInteractionContext';
import { useClipDragsOfView } from '../providerInternals/useClipDragsOfView';
import { FocusAfterClipChange, FollowHeldClip, useClipList, useClipOptionLabel } from './clipList';
import { usePreviewedClipPeaks } from '../hooks/useTrimPreviewView';
import { ChannelWithProgress } from './ChannelWithProgress';
import {
  SelectedTrackMark,
  TrackRowPositioner,
  TracksLayout,
  getTrackChannelCount,
  type WaveformRecordingState,
} from './visualizationLayout';

type FrequencyScaleFn = (f: number, minF: number, maxF: number) => number;

/**
 * What every clip of the view is drawn with and no row uses: set once by the
 * tracks part, read by each clip (#685). A context and not props, so the
 * options do not travel through the row. The value changes only when one of
 * its fields does (a per-clip part comes or goes, the spectrogram integration
 * changes), and then every clip renders, as it must.
 */
interface ClipDisplayValue {
  gainScaledWaveforms: boolean;
  showFades: boolean;
  registerSpectrogramCanvas: SpectrogramIntegration['registerSpectrogramCanvas'] | undefined;
  unregisterSpectrogramCanvas: SpectrogramIntegration['unregisterSpectrogramCanvas'] | undefined;
}

const ClipDisplayContext = createContext<ClipDisplayValue | null>(null);

/** What a row uses itself and hands each of its clips. */
interface RowDisplayOptions {
  axis: TimelineAxis;
  showClipHeaders: boolean;
}

interface ClipViewProps extends RowDisplayOptions {
  clip: ClipPeaks;
  trackId: TrackId;
  trackIndex: number;
  clipIndex: number;
  isSelected: boolean;
  renderMode: RenderMode;
  /** The clip box's own background, set while the grid is drawn. */
  backgroundColor: string | undefined;
  /** The clips are a keyboard list (#1113), and this is an option of it. */
  isOption: boolean;
  /** This clip is the selected one; `isSelected` is about its track. */
  isSelectedClip: boolean;
  isTabStop: boolean;
}

/**
 * One clip with its channels.
 *
 * Memoized (#693): `clip` keeps its identity while nothing about the clip
 * changed (see utils/derivePeaks.ts) and everything else is a primitive or a
 * stable callback, so an edit to one clip re-renders that clip only. Each
 * `Clip` runs three `useDraggable` hooks, which is what made re-rendering all
 * of them per pointer move expensive. While a trim of this clip is dragged it
 * also follows the trim preview, and draws the previewed geometry (#812); a
 * move of that drag renders this clip's view and no other. Its spectrogram
 * canvases register with the range drawn, so the spectrogram follows too.
 */
const ClipView = React.memo(function ClipView({
  clip: committedClip,
  trackId,
  trackIndex,
  clipIndex,
  isSelected,
  renderMode,
  axis,
  showClipHeaders,
  backgroundColor,
  isOption,
  isSelectedClip,
  isTabStop,
}: ClipViewProps) {
  // Always present: a clip is only ever rendered by the tracks part.
  const { gainScaledWaveforms, showFades, registerSpectrogramCanvas, unregisterSpectrogramCanvas } =
    use(ClipDisplayContext) as ClipDisplayValue;
  // Never changes after the view mounts (#803): its canvases register with it.
  const viewIdentity = use(WaveformViewIdentityContext);
  // The header's name, as `<daw-editor>` draws it: the clip's, else its
  // track's, else this word (`<WaveformViewOptions untitledTrack>`).
  const untitledTrack = use(UntitledTrackContext);
  // The one source of both options (#690): set by `ClipInteractionProvider`
  // or `ClipInteractionOptions` above, never passed down as props.
  const { enabled: interactiveClips, touchOptimized } = useClipInteraction();
  const optionLabel = useClipOptionLabel(committedClip.clipId);
  const clip = usePreviewedClipPeaks(committedClip, trackId);
  const peaksData = clip.peaks;
  const width = peaksData.length;
  // A placeholder with no peaks (only its duration is known) has nothing
  // for its channels to draw: its body shows the clip's extent, also in a
  // view without clip headers. A placeholder drawn from peaks gets none.
  const drawsBody = clip.isPlaceholder && width === 0;
  const { startSample, durationSamples, sampleRate = axis.sampleRate } = clip;
  const sourceSamples = clip.sourceSamples ?? durationSamples;
  const spectrogramSegments = useMemo(
    () =>
      axis.clipSegments(
        { start: startSample / axis.sampleRate, duration: durationSamples / axis.sampleRate },
        (seconds) => seconds * sampleRate,
        sourceSamples
      ),
    [axis, startSample, durationSamples, sampleRate, sourceSamples]
  );

  return (
    <Clip
      clipId={clip.clipId}
      trackIndex={trackIndex}
      clipIndex={clipIndex}
      name={shownClipName(clip.clipName, clip.trackName, untitledTrack)}
      startSample={clip.startSample}
      durationSamples={clip.durationSamples}
      axis={axis}
      showHeader={showClipHeaders}
      disableHeaderDrag={!interactiveClips}
      // Over another tempo it has another length: `useClipDragHandlers` previews its move.
      drawsOwnMove={drawsOwnMove(clip.midiNotes != null, axis)}
      isPlaceholder={clip.isPlaceholder}
      isSelected={isSelected}
      trackId={trackId}
      fadeIn={clip.fadeIn}
      fadeOut={clip.fadeOut}
      // The gain the player plays the clip at: an exponential fade's shape
      // depends on it, so its fades are drawn at it (with or without gainScaled).
      gain={clip.gain}
      showFades={showFades}
      touchOptimized={touchOptimized}
      option={
        isOption
          ? { label: optionLabel, isSelected: isSelectedClip, tabIndex: isTabStop ? 0 : -1 }
          : undefined
      }
      backgroundColor={backgroundColor}
    >
      {drawsBody && <ClipPlaceholderBody isSelected={isSelected} />}
      {peaksData.data.map((channelPeaks: Peaks, channelIndex: number) => (
        <ChannelWithProgress
          key={`${clip.clipId}-${channelIndex}`}
          index={channelIndex}
          data={channelPeaks}
          bits={peaksData.bits}
          length={width}
          lineSamplesPerPixel={peaksData.lineSamplesPerPixel}
          segments={peaksData.segments}
          spectrogramSegments={spectrogramSegments}
          isSelected={isSelected}
          gain={gainScaledWaveforms ? (clip.gain ?? 1) : 1}
          clipStartSample={clip.startSample}
          clipDurationSamples={clip.durationSamples}
          renderMode={renderMode}
          midiNotes={clip.midiNotes}
          pixelAtBeat={clip.pixelAtBeat}
          spectrogramClipId={clip.clipId}
          spectrogramOnCanvasRegister={registerSpectrogramCanvas}
          spectrogramOnCanvasUnregister={unregisterSpectrogramCanvas}
          // The range this clip is drawn for (the preview's while a trim of
          // it is dragged): its spectrogram canvases register with it.
          spectrogramOffsetSamples={clip.offsetSamples}
          spectrogramDurationSamples={sourceSamples}
          spectrogramGetViewNumber={viewIdentity?.getViewNumber}
          spectrogramGetScrollContainer={viewIdentity?.getScrollContainer}
        />
      ))}
    </Clip>
  );
});

interface RecordingPreviewClipProps {
  recordingState: WaveformRecordingState;
  trackId: TrackId;
  trackIndex: number;
  clipIndex: number;
  isSelected: boolean;
  axis: TimelineAxis;
  showClipHeaders: boolean;
  mono: boolean;
  /** The clip box's own background, set while the grid is drawn. */
  backgroundColor: string | undefined;
}

/**
 * The live preview of the take being recorded into a track.
 *
 * Leaves out what the take skips at its start: what was captured before the
 * playback began (a count-in, during which it draws nothing), and the latency
 * of the playback, which the user heard that much later. Without this, the
 * playhead, which shows the audible time, would be behind the right edge of
 * the recorded waveform. The clip skips the same:
 * `useIntegratedRecording` and `<daw-editor>` read engine's `takeSkip` too.
 */
const RecordingPreviewClip: React.FC<RecordingPreviewClipProps> = ({
  recordingState,
  trackId,
  trackIndex,
  clipIndex,
  isSelected,
  axis,
  showClipHeaders,
  mono,
  backgroundColor,
}) => {
  const arrangement = useArrangement();
  const { sampleRate } = axis;
  // The zoom the take's peaks are made for (`useRunningTake`).
  const samplesPerPixel = takeZoom(axis, usePeaksOptionsOptional()?.zoom ?? axis.samplesPerPixel);
  // `Clip` registers its draggables under the clip id. A generated id is one
  // no clip of the track can have (a literal took over the draggables of a
  // real clip with the same id).
  const previewClipId = useId();
  // The one place that follows the take frame by frame (#695).
  // Called as methods (not destructured), so a source written as a class works.
  const source = recordingState.progress;
  const subscribe = useCallback((onChange: () => void) => source.subscribe(onChange), [source]);
  const getSnapshot = useCallback(() => source.getSnapshot(), [source]);
  const progress = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const durationSamples = Math.floor(progress.duration * sampleRate);

  const skipped = takeSkip(arrangement, trackId);
  const skippedSamples = latencySamples(skipped, sampleRate);
  // Pairs per pixel: one, or as many samples as a line has there.
  const { lineSamplesPerPixel } = progress;
  // A line's are the take's own samples, which the clip skips the same number of.
  const takeRate = Math.round((sampleRate * (lineSamplesPerPixel ?? 0)) / samplesPerPixel);
  const skippedPeaks = lineSamplesPerPixel
    ? latencySamples(skipped, takeRate)
    : Math.floor(skippedSamples / samplesPerPixel);
  const skipPeakElements = skippedPeaks * 2; // each is a min/max pair
  const previewDuration = Math.max(0, durationSamples - skippedSamples);
  // Under mono the mix of the take's channels, as it is drawn once it is a clip.
  const shownPeaks =
    mono && progress.peaks.length > 1
      ? [mixPeaksToMono(progress.peaks, recordingState.bits)]
      : progress.peaks;
  const previewChannels = shownPeaks.map((channelPeaks) => channelPeaks.subarray(skipPeakElements));

  // Nothing to draw until the first peaks arrive that are not skipped.
  if (!(previewChannels[0]?.length > 0)) return null;

  const start = recordingState.startSample / sampleRate;
  // Even bars: stretched to where the clip of the take will be.
  const isEvenBars = axis.timebase === 'beats';
  const segments = isEvenBars
    ? takeSegments(axis, {
        start,
        skippedPeaks,
        ...(lineSamplesPerPixel
          ? {
              samples: progress.duration * takeRate,
              lateSamples: skippedPeaks,
              rate: takeRate,
              scale: 1,
            }
          : {
              samples: durationSamples,
              lateSamples: skippedSamples,
              rate: sampleRate,
              scale: samplesPerPixel,
            }),
      })
    : undefined;
  const boxWidth = axis.clipBox({ start, duration: previewDuration / sampleRate }).width;

  return (
    <Clip
      clipId={previewClipId}
      trackIndex={trackIndex}
      clipIndex={clipIndex}
      name={recordingPreviewName(recordingState.clipName)}
      startSample={recordingState.startSample}
      durationSamples={previewDuration}
      axis={axis}
      showHeader={showClipHeaders}
      disableHeaderDrag={true}
      isSelected={isSelected}
      trackId={trackId}
      backgroundColor={backgroundColor}
    >
      {previewChannels.map((channelPeaks, chIdx) => (
        <ChannelWithProgress
          key={`${trackId}-recording-${chIdx}`}
          index={chIdx}
          data={channelPeaks}
          bits={recordingState.bits}
          length={
            isEvenBars
              ? boxWidth
              : Math.ceil(Math.floor(channelPeaks.length / 2) / (lineSamplesPerPixel ?? 1))
          }
          lineSamplesPerPixel={lineSamplesPerPixel}
          segments={segments}
          isSelected={isSelected}
          clipStartSample={recordingState.startSample}
          clipDurationSamples={previewDuration}
        />
      ))}
    </Clip>
  );
};

interface TrackRowProps extends RowDisplayOptions {
  trackId: TrackId;
  trackIndex: number;
  trackClipPeaks: TrackClipPeaks;
  top: number;
  animate: boolean;
  width: number;
  isSelected: boolean;
  /** Draws the mark of the selected track. Not in a view with one track that is always selected. */
  isMarked: boolean;
  isDragSource: boolean;
  /** Audio or MIDI: a MIDI track is drawn as a piano roll. */
  kind: TrackKind;
  renderMode: RenderMode;
  numChannels: number;
  waveHeight: number;
  mono: boolean;
  /** Set only on the track being recorded into. */
  recordingState: WaveformRecordingState | undefined;
  /** Set only for a spectrogram track whose config asks for labels. */
  spectrogramConfig: SpectrogramConfig | undefined;
  frequencyScaleFn: FrequencyScaleFn | undefined;
  /** The grid is drawn under the rows: the row is transparent so its lines show. */
  gridDrawn: boolean;
  /** The track's spoken name while its clips are options of the list; else undefined. */
  clipGroupLabel: string | undefined;
  /** The selected clip and the list's Tab stop, when they are on this track. */
  selectedClipId: ClipId | null;
  tabStopClipId: ClipId | null;
}

/**
 * One track row: its background, spectrogram labels, clips and (while
 * recording into it) the live preview.
 *
 * Memoized (#693): `trackClipPeaks` keeps its identity while no clip of the
 * track changed, and the rest are primitives and stable callbacks.
 */
const TrackRow = React.memo(function TrackRow({
  trackId,
  trackIndex,
  trackClipPeaks,
  top,
  animate,
  width,
  isSelected,
  isMarked,
  isDragSource,
  kind,
  renderMode,
  numChannels,
  waveHeight,
  mono,
  recordingState,
  spectrogramConfig,
  frequencyScaleFn,
  axis,
  showClipHeaders,
  gridDrawn,
  clipGroupLabel,
  selectedClipId,
  tabStopClipId,
}: TrackRowProps) {
  const isClipGroup = clipGroupLabel !== undefined;
  // A list is read in the order of the page, which is then the timeline's. The
  // index stays the clip's own: a drag names the clip by it.
  const clips = trackClipPeaks.map((clip, clipIndex) => ({ clip, clipIndex }));
  if (isClipGroup) clips.sort((a, b) => a.clip.startSample - b.clip.startSample);
  const theme = useTheme() as WaveformTheme;
  const rowColor =
    kind === 'midi'
      ? theme.pianoRollBackgroundColor || defaultTheme.pianoRollBackgroundColor
      : waveformColorToCss(theme.waveOutlineColor);
  // A MIDI track's row takes the selected piano roll's background, so the row
  // beside a clip looks like the clip.
  const selectedRowColor =
    kind === 'midi'
      ? theme.pianoRollSelectedBackgroundColor || defaultTheme.pianoRollSelectedBackgroundColor
      : undefined;
  // Over the grid a row has no background of its own, and the selected one a
  // tint the lines show through. Its clips stay solid: each clip box takes
  // what the row would show without the grid (`Track`'s own choice for a
  // selected row), so a clip looks the same with the grid as without it.
  const backgroundColor = gridDrawn ? 'transparent' : rowColor;
  const selectedBackgroundColor = gridDrawn
    ? (theme.gridSelectedTrackBackground ?? defaultTheme.gridSelectedTrackBackground)
    : selectedRowColor;
  const clipBackgroundColor = gridDrawn
    ? isSelected
      ? selectedRowColor || theme.selectedTrackBackground || rowColor
      : rowColor
    : undefined;

  return (
    <TrackRowPositioner
      $top={top}
      $animate={animate}
      data-track-row=""
      data-track-id={trackId}
      data-track-kind={kind}
      data-selected={isSelected ? 'true' : undefined}
      data-track-drag-source={isDragSource ? 'true' : undefined}
      role={isClipGroup ? 'group' : undefined}
      aria-label={clipGroupLabel}
    >
      <TrackComponent
        numChannels={numChannels}
        backgroundColor={backgroundColor}
        width={width}
        hasClipHeaders={showClipHeaders}
        trackId={trackId}
        isSelected={isSelected}
        selectedBackgroundColor={selectedBackgroundColor}
      >
        {renderMode !== 'waveform' && spectrogramConfig?.labels && frequencyScaleFn && (
          <SpectrogramLabels
            waveHeight={waveHeight}
            numChannels={numChannels}
            frequencyScaleFn={frequencyScaleFn}
            minFrequency={spectrogramConfig.minFrequency ?? 0}
            maxFrequency={spectrogramConfig.maxFrequency ?? axis.sampleRate / 2}
            labelsColor={spectrogramConfig.labelsColor}
            labelsBackground={spectrogramConfig.labelsBackground}
            renderMode={renderMode as 'spectrogram' | 'both'}
            hasClipHeaders={showClipHeaders}
          />
        )}
        {clips.map(({ clip, clipIndex }) => (
          <ClipView
            key={clip.clipId}
            clip={clip}
            trackId={trackId}
            trackIndex={trackIndex}
            clipIndex={clipIndex}
            isSelected={isSelected}
            renderMode={renderMode}
            axis={axis}
            showClipHeaders={showClipHeaders}
            backgroundColor={clipBackgroundColor}
            isOption={isClipGroup}
            isSelectedClip={clip.clipId === selectedClipId}
            isTabStop={clip.clipId === tabStopClipId}
          />
        ))}
        {recordingState?.isRecording && (
          <RecordingPreviewClip
            key={`${trackId}-recording`}
            recordingState={recordingState}
            trackId={trackId}
            trackIndex={trackIndex}
            clipIndex={trackClipPeaks.length}
            isSelected={isSelected}
            axis={axis}
            showClipHeaders={showClipHeaders}
            mono={mono}
            backgroundColor={clipBackgroundColor}
          />
        )}
      </TrackComponent>
      {isMarked && <SelectedTrackMark $place="row" />}
    </TrackRowPositioner>
  );
});

export interface SpectrogramTrackHelpers {
  colorLUT: Uint8Array;
  frequencyScaleFn: FrequencyScaleFn;
  config: SpectrogramConfig | undefined;
}

const MARKER_OUTSIDE_TRACKS = (name: string) =>
  `<${name}> does nothing here: it must be a child of <WaveformTracks> (a fragment is fine), ` +
  'not wrapped in another component and not a child of the root.';

/**
 * Marker: clips get a header. With clip interaction enabled the header is also
 * what a clip is dragged by, and the trim handles come with it. It adds to the
 * height of every row, which is why the root must know of it before anything
 * is drawn: it renders nothing itself.
 */
export const WaveformClipHeaders: React.FC = () => {
  // A marker is read from the children of the tracks part and never rendered
  // there: when this runs, it was put somewhere else.
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnMisplacedPart(MARKER_OUTSIDE_TRACKS('WaveformClipHeaders'));
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return null;
};

/** Marker: clips show their fade-in and fade-out curves. Renders nothing itself. */
export const WaveformFades: React.FC = () => {
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnMisplacedPart(MARKER_OUTSIDE_TRACKS('WaveformFades'));
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return null;
};

/**
 * Marker: the timeline grid is drawn under the rows, at the ruler's ticks (the
 * beats in beats mode). The rows are transparent over
 * it. Nothing under `MediaElementProvider`, whose one clip fills the row.
 * Renders nothing itself.
 */
export const WaveformGrid: React.FC = () => {
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnMisplacedPart(MARKER_OUTSIDE_TRACKS('WaveformGrid'));
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return null;
};

export interface WaveformRecordingPreviewProps {
  recordingState: WaveformRecordingState;
}

/**
 * Marker: the take being recorded is drawn into its track as it grows. The
 * preview clip is drawn by that track's row; this renders nothing itself.
 */
export const WaveformRecordingPreview: React.FC<WaveformRecordingPreviewProps> = () => {
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnMisplacedPart(MARKER_OUTSIDE_TRACKS('WaveformRecordingPreview'));
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return null;
};

export interface TracksMarkers {
  showClipHeaders: boolean;
  showFades: boolean;
  showGrid: boolean;
  recordingState: WaveformRecordingState | undefined;
}

/**
 * Which per-clip parts are among the children of the tracks part. Looks
 * through fragments; a part wrapped in another component is not seen.
 */
export function scanTracksParts(children: ReactNode): TracksMarkers {
  const found: TracksMarkers = {
    showClipHeaders: false,
    showFades: false,
    showGrid: false,
    recordingState: undefined,
  };
  const visit = (node: ReactNode) => {
    React.Children.forEach(node, (child) => {
      if (!React.isValidElement(child)) return;
      if (child.type === WaveformClipHeaders) found.showClipHeaders = true;
      else if (child.type === WaveformFades) found.showFades = true;
      else if (child.type === WaveformGrid) found.showGrid = true;
      else if (child.type === WaveformRecordingPreview) {
        found.recordingState = (child.props as WaveformRecordingPreviewProps).recordingState;
      } else if (child.type === React.Fragment) {
        visit((child.props as { children?: ReactNode }).children);
      } else {
        try {
          if (process.env.NODE_ENV !== 'production') {
            warnMisplacedPart(
              '<WaveformTracks> ignores a child that is not <WaveformClipHeaders>, <WaveformFades>, ' +
                '<WaveformGrid> or <WaveformRecordingPreview>. A marker wrapped in another component is not seen: ' +
                'render it directly (a fragment is fine).'
            );
          }
        } catch {
          // No `process` (no bundler): a production page.
        }
      }
    });
  };
  visit(children);
  return found;
}

export interface WaveformTracksProps {
  /** Draw each clip's waveform scaled by its gain. */
  gainScaled?: boolean;
  /**
   * The spoken name of the list of clips (#1113), which is there while clips can
   * be dragged. Default: `Clips` (core's `DEFAULT_CLIP_LIST_LABEL`); an empty or
   * blank text keeps it.
   */
  clipLabel?: string;
  /**
   * `WaveformClipHeaders`, `WaveformFades`, `WaveformRecordingPreview`: markers that
   * switch a per-clip part on; `WaveformGrid`: the timeline grid under the rows.
   * Nothing else is rendered from here.
   */
  children?: ReactNode;
}

/**
 * All track rows: the tracks part of the view (#685).
 *
 * It takes the rows, their peaks and the layout from the root's rows value
 * (not from a provider's track value, see waveformLayoutContext.ts) and the
 * selected row from a context both providers serve (`useSelectedRow`), so it
 * draws under either provider. It is
 * deliberately free of the time selection, the cursor and the annotation
 * state: those change on every pointer move of a selection drag and
 * throughout playback, and nothing in a track row depends on them. Read one
 * of them here and every row is back on that path (#693).
 *
 * It is not memoized: its children are new elements whenever the component
 * that composes the view renders. That costs this component's own render; the
 * rows below are memoized and get primitives, stable callbacks and the
 * identity-stable pieces of the peaks.
 */
export const WaveformTracks: React.FC<WaveformTracksProps> = ({
  gainScaled = false,
  clipLabel,
  children,
}) => {
  const rows = useWaveformRows('The tracks');
  const { tracksFullWidth: width, displayDuration } = useWaveformExtent('The tracks');
  const { selectedTrackId } = useSelectedRow();
  const { mono } = useAudioSettings();
  // Published by the root from `<WaveformViewOptions>` (#689).
  const { waveHeight } = useWaveformViewInfo();
  const axis = useTimelineAxis();
  const spectrogram = use(SpectrogramIntegrationContext);
  const rootSeesRecordingPreview = use(RootSeesRecordingPreviewContext);
  const emptyTracksHeight = use(EmptyTracksHeightContext);
  const underMediaElement = useUnderMediaElementProvider();
  const scanned = scanTracksParts(children);
  const { showFades, recordingState } = scanned;
  const {
    rows: rowList,
    peaksDataArray,
    dragSourceTrackId,
    trackLayout,
    renderModeById,
    spectrogramHelpersById,
    recordingChannelCount,
  } = rows;

  if (scanned.showClipHeaders !== rows.showClipHeaders) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          '<WaveformTracks> and its root disagree about <WaveformClipHeaders>, so the rows have the ' +
            'wrong height: the root reads the per-clip parts from a <WaveformTracks> that is its ' +
            'own child (a fragment is fine), not one wrapped in another component, and from the ' +
            'last one when there are several.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  if ((recordingState !== undefined) !== rootSeesRecordingPreview) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnMisplacedPart(
          '<WaveformTracks> and its root disagree about <WaveformRecordingPreview>, so the timeline ' +
            'does not grow with the take: the root reads the per-clip parts from a <WaveformTracks> ' +
            'that is its own child (a fragment is fine), not one wrapped in another component, and ' +
            'from the last one when there are several.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  if (scanned.showGrid && underMediaElement) {
    try {
      if (process.env.NODE_ENV !== 'production') {
        warnOnce(
          '<WaveformGrid> draws nothing under MediaElementProvider: its one clip fills the row.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  }
  const clipList = useClipList(peaksDataArray, clipLabel);
  const listRef = useRef<HTMLDivElement | null>(null);
  useClipDragsOfView(listRef, useClipInteraction().enabled);
  const untitledTrack = use(UntitledTrackContext);
  const listedTracks = useArrangementOptional()?.getTracks();

  const gridDrawn = scanned.showGrid && !underMediaElement;
  // The empty tracks area has a height of its own, grid or not.
  const layoutHeight = rowList.length > 0 ? trackLayout.totalHeight : emptyTracksHeight;
  const registerSpectrogramCanvas = spectrogram?.registerSpectrogramCanvas;
  const unregisterSpectrogramCanvas = spectrogram?.unregisterSpectrogramCanvas;
  const clipDisplay = useMemo<ClipDisplayValue>(
    () => ({
      gainScaledWaveforms: gainScaled,
      showFades,
      registerSpectrogramCanvas,
      unregisterSpectrogramCanvas,
    }),
    [gainScaled, showFades, registerSpectrogramCanvas, unregisterSpectrogramCanvas]
  );

  return (
    <ClipDisplayContext value={clipDisplay}>
      <TracksLayout
        ref={listRef}
        $height={layoutHeight}
        data-waveform-tracks=""
        {...clipList.props}
      >
        <FocusAfterClipChange rows={clipList.rows} listRef={listRef} />
        <FollowHeldClip listRef={listRef} />
        {gridDrawn && (
          <SmartGrid durationMs={displayDuration * 1000} width={width} height={layoutHeight} />
        )}
        {peaksDataArray.map((trackClipPeaks, trackIndex) => {
          const track = rowList[trackIndex];
          if (!track) return null;

          const isRecordingTrack =
            recordingState?.isRecording === true && recordingState.trackId === track.id;
          const recordingChannels = isRecordingTrack ? recordingChannelCount : 0;
          const helpers = spectrogramHelpersById.get(track.id);
          const listed = clipList.rows.find((row) => row.trackId === track.id)?.clips ?? [];
          // A track with no clip in the list has nothing to group.
          const clipGroupLabel =
            listed.length > 0
              ? shownTrackName(listedTracks?.find(({ id }) => id === track.id)?.name, untitledTrack)
              : undefined;
          const ifListed = (clipId: ClipId | null) =>
            listed.some(({ id }) => id === clipId) ? clipId : null;

          return (
            <TrackRow
              key={track.id}
              trackId={track.id}
              trackIndex={trackIndex}
              trackClipPeaks={trackClipPeaks}
              top={trackLayout.topById.get(track.id) ?? 0}
              animate={rows.animateTrackLayout}
              width={width}
              isSelected={track.id === selectedTrackId}
              isMarked={track.id === selectedTrackId && !underMediaElement}
              isDragSource={track.id === dragSourceTrackId}
              kind={track.kind}
              renderMode={renderModeById.get(track.id) ?? 'waveform'}
              numChannels={getTrackChannelCount(trackClipPeaks, recordingChannels)}
              waveHeight={waveHeight}
              mono={mono}
              recordingState={isRecordingTrack ? recordingState : undefined}
              spectrogramConfig={helpers?.config}
              frequencyScaleFn={helpers?.frequencyScaleFn}
              axis={axis}
              showClipHeaders={rows.showClipHeaders}
              gridDrawn={gridDrawn}
              clipGroupLabel={clipGroupLabel}
              selectedClipId={ifListed(clipList.selectedClipId)}
              tabStopClipId={ifListed(clipList.tabStopClipId)}
            />
          );
        })}
      </TracksLayout>
    </ClipDisplayContext>
  );
};
