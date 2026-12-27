import React, { use, useMemo } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import {
  DEFAULT_ANNOTATION_LANE_HEIGHT,
  DEFAULT_ANNOTATION_WIDGET_LABEL,
  MAX_PIXELS,
  drawnPixels,
  shownValue,
} from '@waveform-playlist/core';
import { useTheme, type WaveformTheme } from '@waveform-playlist/ui-components';
import {
  useActiveAnnotation,
  useAnnotationOptions,
  useAnnotations,
  usePlaybackControls,
  useAudioSettings,
  useZoom,
} from '../contexts/providerContexts';
import { AnnotationIntegrationContext } from '../AnnotationIntegrationContext';
import { AnnotationDragWatch } from '../providerInternals/useDragsOfView';
import { withoutAccessibilityPlugin } from '../utils/dragPlugins';
import { useClipInteraction } from '../contexts/ClipInteractionContext';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { useAnnotationsWithPreview } from '../hooks/useAnnotationsWithPreview';
import { useDragSensors } from '../hooks/useDragSensors';
import type { GetAnnotationBoxLabelFn } from '../types/annotations';
import { AnnotationBoxes } from './AnnotationBoxes';
import { warnOnce } from './partWarnings';
import { useWaveformExtent } from './waveformLayoutContext';

/** An edge moves along time only. */
const HORIZONTAL_ONLY = [RestrictToHorizontalAxis];

export interface WaveformAnnotationBoxesProps {
  /**
   * The label of a box, from the annotation and its index. Default: the
   * annotation's id. Pass a function that keeps its identity (defined outside
   * the component, or memoized): a new one renders every box.
   */
  getLabel?: GetAnnotationBoxLabelFn;
  /**
   * Height of the row in pixels. Default: 32 (core's
   * `DEFAULT_ANNOTATION_LANE_HEIGHT`, as `<daw-annotation-track height>`).
   * It is cut to whole pixels; a value that is then not from 1 to
   * `MAX_PIXELS` (or is not finite) is replaced by 32, with a development
   * warning (once per value).
   */
  height?: number;
  /**
   * The name of the lane, a listbox of the annotations (#723). Default:
   * `'Annotations'` (core's `DEFAULT_ANNOTATION_WIDGET_LABEL`).
   */
  'aria-label'?: string;
}

/**
 * The row of annotation boxes: a part of either root (`WaveformRoot`,
 * `MediaElementWaveformRoot`), as wide as the root's timeline. Needs the
 * annotation integration (`<AnnotationProvider>`); draws nothing without it
 * or without annotations.
 *
 * It is a listbox, one Tab stop (#723): the arrow keys, Home and End move
 * the selection and focus between the boxes, Enter plays the focused
 * annotation, Escape deselects, and `[ ] { }` move the selected annotation's
 * edges while `editable` is on. The keys act only while a box has focus;
 * the remap is the provider's `annotationList.shortcuts`.
 *
 * It wires the drag of a box's edges itself (#686): its own
 * `DragDropProvider` around the row, the moves shown through the provider's
 * preview, one write to the annotation store on release. The edges can be dragged
 * while the provider's `editable` option is on; `linkEndpoints` and
 * `continuousPlay` come from the same place (`useAnnotationOptions()`). The
 * touch setting and the snap of the drag are `ClipInteractionOptions`'
 * `touchOptimized` and `snap`.
 * The box colour is the theme's `annotationBoxBorder`.
 *
 * It is the one part of the view that reads the annotations and the active
 * annotation, so an annotation boundary during playback renders this and not
 * the waveform (#744). Memoized: a render of the component that composes the
 * view does not render it while its props keep their identity.
 */
export const WaveformAnnotationBoxes = React.memo(function WaveformAnnotationBoxes({
  getLabel,
  height = DEFAULT_ANNOTATION_LANE_HEIGHT,
  'aria-label': ariaLabel = DEFAULT_ANNOTATION_WIDGET_LABEL,
}: WaveformAnnotationBoxesProps) {
  const rowHeight = resolveRowHeight(height);
  // An edge is not held to the audio: annotations may mark what is not
  // recorded yet (chords, a lyric sheet), on an empty timeline or past the end
  // of a take (maintainer's choice, #686). Under the multitrack root it has no
  // end at all, and the view widens to the furthest annotation (#851); under
  // the MediaElement root it ends with the audio, as that timeline does.
  const { tracksFullWidth: width, annotationEdgeEnd } = useWaveformExtent('The annotation boxes');
  const integration = use(AnnotationIntegrationContext);
  const { annotations } = useAnnotations();
  const { editable, linkEndpoints, shortcuts } = useAnnotationOptions();
  const { activeAnnotationId, playingAnnotationId } = useActiveAnnotation();
  const {
    annotationStore,
    annotationPreview,
    playAnnotation,
    setActiveAnnotationId,
    getScrollContainers,
  } = usePlaybackControls();
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const { touchOptimized } = useClipInteraction();
  const theme = useTheme() as Partial<WaveformTheme>;
  // While an edge is dragged, the boxes follow the drag.
  const shownAnnotations = useAnnotationsWithPreview(annotations, annotationPreview);
  const sensors = useDragSensors({ touchOptimized });

  const { onDragStart, onDragMove, onDragEnd } = useAnnotationDragHandlers({
    store: annotationStore,
    preview: annotationPreview,
    samplesPerPixel,
    sampleRate,
    duration: annotationEdgeEnd,
    linkEndpoints,
  });

  // The lane is a listbox (#723): its keys act while one of its boxes has focus.
  const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
    store: annotationStore,
    activeAnnotationId,
    onActiveAnnotationChange: setActiveAnnotationId,
    duration: annotationEdgeEnd,
    linkEndpoints,
    editable,
    shortcuts,
    getScrollContainers,
    onPlay: playAnnotation,
  });
  const widgetProps = useMemo(
    () => ({
      role: 'listbox' as const,
      'aria-orientation': 'horizontal' as const,
      'aria-label': ariaLabel,
      onKeyDown,
      onFocus,
    }),
    [ariaLabel, onKeyDown, onFocus]
  );

  // Nothing to draw: mount no drag provider either.
  if (annotations.length === 0 || !integration) return null;

  return (
    <DragDropProvider
      sensors={sensors}
      plugins={withoutAccessibilityPlugin}
      onDragStart={onDragStart}
      onDragMove={onDragMove}
      onDragEnd={onDragEnd}
      modifiers={HORIZONTAL_ONLY}
    >
      <AnnotationDragWatch editable={editable} samplesPerPixel={samplesPerPixel} />
      <AnnotationBoxes
        annotations={shownAnnotations}
        activeAnnotationId={activeAnnotationId}
        playingAnnotationId={playingAnnotationId}
        editable={editable}
        touchOptimized={touchOptimized}
        width={width}
        height={rowHeight}
        color={theme.annotationBoxBorder}
        sampleRate={sampleRate}
        samplesPerPixel={samplesPerPixel}
        getLabel={getLabel}
        tabStopId={tabStopId}
        widgetProps={widgetProps}
        onSelect={playAnnotation}
      />
    </DragDropProvider>
  );
});

/** The height the row is drawn at: the one given in whole pixels, or the default with a warning. */
function resolveRowHeight(height: number): number {
  const pixels = drawnPixels(height);
  if (pixels !== null) return pixels;
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnOnce(
        `<WaveformAnnotationBoxes height> must be whole pixels from 1 to ${MAX_PIXELS}: ${shownValue(height)} ` +
          `is replaced by ${DEFAULT_ANNOTATION_LANE_HEIGHT}.`
      );
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return DEFAULT_ANNOTATION_LANE_HEIGHT;
}
