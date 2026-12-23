import React, { use } from 'react';
import {
  AnnotationIntegrationContext,
  type AnnotationBoxIntegrationProps,
  type AnnotationLaneWidgetProps,
} from '../AnnotationIntegrationContext';
import { annotationBoxName } from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import type { GetAnnotationBoxLabelFn } from '../types/annotations';

interface AnnotationBoxItemProps {
  AnnotationBox: React.ComponentType<AnnotationBoxIntegrationProps>;
  annotation: AnnotationData;
  index: number;
  startPosition: number;
  endPosition: number;
  label: string;
  color: string | undefined;
  isActive: boolean;
  isPlaying: boolean;
  editable: boolean;
  touchOptimized: boolean;
  isTabStop: boolean;
  onSelect: (annotation: AnnotationData) => void;
}

/**
 * One annotation box. Memoized: the playing annotation changes at every
 * annotation boundary during playback, and only the box that stops being
 * the playing one and the box that becomes it have a changed prop (#740).
 */
const AnnotationBoxItem = React.memo(function AnnotationBoxItem({
  AnnotationBox,
  annotation,
  index,
  startPosition,
  endPosition,
  label,
  color,
  isActive,
  isPlaying,
  editable,
  touchOptimized,
  isTabStop,
  onSelect,
}: AnnotationBoxItemProps) {
  return (
    <AnnotationBox
      annotationId={annotation.id}
      annotationIndex={index}
      startPosition={startPosition}
      endPosition={endPosition}
      label={label}
      color={color}
      isActive={isActive}
      isPlaying={isPlaying}
      onClick={() => onSelect(annotation)}
      editable={editable}
      touchOptimized={touchOptimized}
      tabIndex={isTabStop ? 0 : -1}
      accessibleName={annotationBoxName(label, annotation.start, annotation.end)}
    />
  );
});

export interface AnnotationBoxesProps {
  annotations: readonly AnnotationData[];
  /** The selected annotation. */
  activeAnnotationId: string | null;
  /** The annotation the playhead is in while playing. */
  playingAnnotationId: string | null;
  /** Whether the box edges can be dragged. */
  editable: boolean;
  /** Whether a finger drags an edge only after a hold. */
  touchOptimized: boolean;
  /** Width of the row in pixels (the full timeline width). */
  width: number;
  /** Height of the row in pixels. */
  height: number;
  /** Border colour of a box that is not active. Without it, the box's own default. */
  color: string | undefined;
  sampleRate: number;
  samplesPerPixel: number;
  /** Label for a box. Default: the annotation's id. */
  getLabel?: GetAnnotationBoxLabelFn;
  /** The annotation whose box is the lane's Tab stop. */
  tabStopId: string | null;
  /** The lane's listbox attributes and key handler. */
  widgetProps: AnnotationLaneWidgetProps;
  /**
   * Called with the annotation of a clicked box. It is a prop of every
   * memoized box, so it must keep its identity across renders in which only
   * the selected or the playing annotation changed.
   */
  onSelect: (annotation: AnnotationData) => void;
}

/**
 * The row of annotation boxes under the waveform (#744). The caller
 * (`WaveformAnnotationBoxes`) reads the provider and passes the values in;
 * drag-and-drop (`DragDropProvider`) is the caller's too. Renders nothing without the
 * annotation integration or without annotations.
 */
export const AnnotationBoxes: React.FC<AnnotationBoxesProps> = ({
  annotations,
  activeAnnotationId,
  playingAnnotationId,
  editable,
  touchOptimized,
  width,
  height,
  color,
  sampleRate,
  samplesPerPixel,
  getLabel,
  tabStopId,
  widgetProps,
  onSelect,
}) => {
  const annotationIntegration = use(AnnotationIntegrationContext);

  if (annotations.length === 0 || !annotationIntegration) return null;

  const { AnnotationBox, AnnotationBoxesWrapper } = annotationIntegration;

  return (
    <AnnotationBoxesWrapper height={height} width={width} widgetProps={widgetProps}>
      {annotations.map((annotation, index) => (
        <AnnotationBoxItem
          key={annotation.id}
          AnnotationBox={AnnotationBox}
          annotation={annotation}
          index={index}
          startPosition={(annotation.start * sampleRate) / samplesPerPixel}
          endPosition={(annotation.end * sampleRate) / samplesPerPixel}
          label={getLabel ? getLabel(annotation, index) : annotation.id}
          color={color}
          isActive={annotation.id === activeAnnotationId}
          isPlaying={annotation.id === playingAnnotationId}
          editable={editable}
          touchOptimized={touchOptimized}
          isTabStop={annotation.id === tabStopId}
          onSelect={onSelect}
        />
      ))}
    </AnnotationBoxesWrapper>
  );
};
