/**
 * What the two roots of the view share (#685): `WaveformRoot` (multitrack) and
 * `MediaElementWaveformRoot`. Internal: not exported from the package.
 *
 * A hook and not a component, so that it adds no component to either tree: a
 * root calls `useWaveformParts` on its children, works out what only its
 * provider knows (how long the timeline is, which rows there are and how tall),
 * and hands that to `useWaveformFrame`, which returns the scrolling frame with
 * the parts in their places.
 *
 * The frame reads shared hooks only (the view settings, the zoom, the playback
 * controls), so it runs under either provider.
 */
import React, {
  createElement,
  Fragment,
  useCallback,
  useMemo,
  useRef,
  type ReactElement,
  type ReactNode,
} from 'react';
import {
  WaveformFrame,
  WaveformViewInfoContext,
  useTheme,
  waveformColorToCss,
  type WaveformViewInfo,
  type WaveformTheme,
} from '@waveform-playlist/ui-components';
import { usePlaybackControls, useAudioSettings, useZoom } from '../contexts/providerContexts';
import {
  useSelectionDrag,
  AutomaticScrollFlag,
  SelectionPreviewContext,
  type UseSelectionDragOptions,
} from '../hooks/useSelectionDrag';
import {
  WaveformExtentContext,
  EmptyTracksHeightContext,
  RootSeesRecordingPreviewContext,
  UntitledTrackContext,
  WaveformPartPlaceContext,
  WaveformRowsContext,
  WaveformViewIdentityContext,
  type WaveformExtentValue,
  type WaveformRowsValue,
  type WaveformViewIdentity,
} from './waveformLayoutContext';
import { sortWaveformParts, WaveformTimescale } from './waveformParts';

/**
 * The parts of the timescale strip, each under a key made of its kind and
 * its number among that kind, so that one coming or going
 * (`{flag && <WaveformTimescale />}`) does not remount the others. The part
 * elements themselves are passed on untouched.
 */
function keyedByKind(parts: ReactNode[]): ReactElement[] {
  const seen = { timescale: 0, loop: 0 };
  return parts.map((part) => {
    const kind =
      React.isValidElement(part) && part.type === WaveformTimescale ? 'timescale' : 'loop';
    return createElement(Fragment, { key: `${kind}-${seen[kind]++}` }, part);
  });
}
import type { TracksMarkers } from './TrackRows';
import type { ResolvedViewOptions } from './WaveformViewOptions';

/** A press on the ruler is the tracks' press, with the pointer they show. */
const RULER_STYLE: React.CSSProperties = { cursor: 'crosshair' };

export interface WaveformPartsByPlace {
  /** The parts of the timescale strip in one element, or null when there is none. */
  timescale: ReactElement | null;
  /** The parts of the controls column, or undefined when there is none. */
  controls: ReactNode[] | undefined;
  /** Everything drawn in the scrolling tracks area, in order. */
  content: ReactElement;
  /** The per-clip parts the tracks part was given (all off without one). */
  tracksOptions: TracksMarkers;
  /** Width of the controls column the controls part asks for; 0 without one. */
  controlsWidth: number;
  /** Height of the timescale strip the timescale part asks for; 0 without a strip. */
  timescaleHeight: number;
}

/**
 * The root's children by place. The part elements are passed on as they were
 * given, never cloned: that is what lets React skip every part when the root
 * renders alone (same element, nothing to do). The memo only saves sorting
 * them again.
 */
export function useWaveformParts(children: ReactNode): WaveformPartsByPlace {
  return useMemo(() => {
    const sorted = sortWaveformParts(children);
    return {
      // One element per place. The tracks-area and controls parts are its
      // positional children (they carry no keys); the strip's parts are keyed
      // by kind (`keyedByKind`).
      timescale:
        sorted.timescale.length > 0 ? (
          <WaveformPartPlaceContext value="timescale">
            {keyedByKind(sorted.timescale)}
          </WaveformPartPlaceContext>
        ) : null,
      controls:
        sorted.controls.length > 0
          ? [
              <WaveformPartPlaceContext key="controls" value="controls">
                {createElement(Fragment, null, ...sorted.controls)}
              </WaveformPartPlaceContext>,
            ]
          : undefined,
      content: createElement(Fragment, null, ...sorted.content),
      tracksOptions: sorted.tracksOptions,
      controlsWidth: sorted.controlsWidth,
      timescaleHeight: sorted.timescaleHeight,
    };
  }, [children]);
}

export interface WaveformFrameOptions {
  className: string | undefined;
  /** The spoken name of the view as a `role="group"`; none without one (#481). */
  ariaLabel?: string;
  /** The id of the element that names it, which wins over `ariaLabel`. */
  ariaLabelledby?: string;
  /** From `useResolvedViewOptions()`; published here, memoized on its values, for everything drawn. */
  viewOptions: ResolvedViewOptions;
  parts: WaveformPartsByPlace;
  /** Length of the drawn timeline in seconds. */
  displayDuration: number;
  /** See `WaveformExtentValue.annotationEdgeEnd`. */
  annotationEdgeEnd: number;
  /** Memoized by the root: the tracks part and the controls part follow it. */
  rows: WaveformRowsValue;
  waveformState: 'ready' | 'loading';
  /** Width of the controls column in pixels; 0 draws none. */
  controlsWidth: number;
  /**
   * Also told the scroll container (the frame registers it with the provider
   * itself), when it attaches; never told null, as the frame keeps one scroll
   * element for its life. Keep it stable: a new function re-attaches the
   * element.
   */
  onScrollContainer?: (element: HTMLDivElement) => void;
  /** See `useSelectionDrag`. */
  onRelease?: UseSelectionDragOptions['onRelease'];
}

/**
 * The scrolling frame with the parts in their places, the two layout values
 * and the selection drag. Returns two sibling elements in a fragment. The
 * device pixel ratio comes from the provider's `DevicePixelRatioProvider`.
 *
 * It makes the calling root render on its own state (a drag in progress) and
 * on play and stop (the drag reads `isPlaying`), on a zoom and on a change of
 * the view settings or the theme. None of that renders a part by itself: both
 * layout values are memoized, and the part elements are the root's children.
 */
export function useWaveformFrame({
  className,
  ariaLabel,
  ariaLabelledby,
  viewOptions,
  parts,
  displayDuration,
  annotationEdgeEnd,
  rows,
  waveformState,
  controlsWidth,
  onScrollContainer,
  onRelease,
}: WaveformFrameOptions): ReactElement {
  const theme = useTheme() as WaveformTheme;
  const { registerScrollContainer, getViewNumber } = usePlaybackControls();
  const { sampleRate } = useAudioSettings();
  const { waveHeight, barWidth, barGap, roundedBars, progressBarWidth } = viewOptions;
  // The strip exists when a part is drawn in it: rendering the timescale (or
  // the loop region) is the one switch, and the timescale part says how tall.
  const timeScaleHeight = parts.timescaleHeight;
  const { samplesPerPixel } = useZoom();

  // Stable while its inputs are (both are), so React does not detach and
  // attach the element on each render. The registration's removal is the
  // cleanup, which reaches React through the frame. The element stays in the
  // ref after a detach: a frame keeps its one scroll element for its life, and
  // a hidden view (<Activity>) has unregistered its canvases, the only
  // readers of the getters below.
  const scrollElementRef = useRef<HTMLDivElement | null>(null);
  // Returns the registration's removal, so React calls that on detach and
  // never calls this with null (the test is for the types).
  const handleScrollContainerRef = useCallback(
    (element: HTMLDivElement | null) => {
      scrollElementRef.current = element;
      if (element) onScrollContainer?.(element);
      return registerScrollContainer(element);
    },
    [onScrollContainer, registerScrollContainer]
  );

  // Getters, not values: a canvas registers in a passive effect of the commit
  // that mounts the view, before a value set from the ref could reach it.
  const viewIdentity = useMemo<WaveformViewIdentity>(
    () => ({
      getViewNumber: () => getViewNumber(scrollElementRef.current),
      getScrollContainer: () => scrollElementRef.current,
    }),
    [getViewNumber]
  );

  const tracksFullWidth = Math.floor((displayDuration * sampleRate) / samplesPerPixel);

  const {
    isSelecting,
    handleMouseDown,
    handleRulerMouseDown,
    preview: selectionPreview,
    automaticScrollRef,
  } = useSelectionDrag({ samplesPerPixel, sampleRate, onRelease });

  // The one publication of what a view draws with (#689): the options of
  // `<WaveformViewOptions>`, resolved by the root, with the zoom, the sample
  // rate and the strip height. Memoized so that its readers (every channel,
  // the timescale, the playhead) are not re-rendered by a render of the root
  // that changed none of it.
  const viewInfo = useMemo<WaveformViewInfo>(
    () => ({
      samplesPerPixel,
      sampleRate,
      waveHeight,
      timeScaleHeight,
      barWidth,
      barGap,
      roundedBars,
      progressBarWidth,
    }),
    [
      samplesPerPixel,
      sampleRate,
      waveHeight,
      timeScaleHeight,
      barWidth,
      barGap,
      roundedBars,
      progressBarWidth,
    ]
  );

  const extent = useMemo<WaveformExtentValue>(
    () => ({ displayDuration, tracksFullWidth, annotationEdgeEnd }),
    [displayDuration, tracksFullWidth, annotationEdgeEnd]
  );

  return (
    <>
      <AutomaticScrollFlag flagRef={automaticScrollRef} />
      <WaveformViewIdentityContext value={viewIdentity}>
        <WaveformViewInfoContext value={viewInfo}>
          <WaveformExtentContext value={extent}>
            <WaveformRowsContext value={rows}>
              <UntitledTrackContext value={viewOptions.untitledTrack}>
                <EmptyTracksHeightContext value={viewOptions.emptyTracksHeight}>
                  <RootSeesRecordingPreviewContext
                    value={parts.tracksOptions.recordingState !== undefined}
                  >
                    <SelectionPreviewContext value={selectionPreview}>
                      <WaveformFrame
                        className={className}
                        aria-label={ariaLabel}
                        aria-labelledby={ariaLabelledby}
                        backgroundColor={
                          theme.tracksBackgroundColor || waveformColorToCss(theme.waveOutlineColor)
                        }
                        timescaleBackgroundColor={theme.timescaleBackgroundColor}
                        timescaleWidth={tracksFullWidth}
                        tracksWidth={tracksFullWidth}
                        controlsWidth={controlsWidth}
                        onTracksMouseDown={handleMouseDown}
                        scrollContainerRef={handleScrollContainerRef}
                        isSelecting={isSelecting}
                        data-waveform-state={waveformState}
                        trackControlsSlots={parts.controls}
                        timescaleGapHeight={timeScaleHeight}
                        timescale={
                          parts.timescale === null ? undefined : (
                            // The strip is as wide as the tracks, so a press on it is at
                            // the same time as one below it.
                            <div
                              data-ruler=""
                              style={RULER_STYLE}
                              onMouseDown={handleRulerMouseDown}
                            >
                              {parts.timescale}
                            </div>
                          )
                        }
                        timelineLabel={viewOptions.timelineLabel}
                      >
                        {parts.content}
                      </WaveformFrame>
                    </SelectionPreviewContext>
                  </RootSeesRecordingPreviewContext>
                </EmptyTracksHeightContext>
              </UntitledTrackContext>
            </WaveformRowsContext>
          </WaveformExtentContext>
        </WaveformViewInfoContext>
      </WaveformViewIdentityContext>
    </>
  );
}
