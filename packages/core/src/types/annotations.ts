/**
 * Shared annotation types used across waveform-playlist packages
 */

/**
 * Base annotation data structure
 */
export interface AnnotationData {
  id: string;
  start: number;
  end: number;
  lines: string[];
  language?: string;
  /** Musical position, in quarter notes from 0. Authoritative when BOTH are set —
   * start/end seconds are then a derived cache (as a clip's `startBeat`), which
   * follows the tempo in both editors (`createAnnotationSecondsSweep`). */
  startBeat?: number;
  endBeat?: number;
}

/**
 * Annotation format definition for parsing/serializing
 */
export interface AnnotationFormat {
  name: string;
  parse: (data: unknown) => AnnotationData[];
  serialize: (annotations: readonly AnnotationData[]) => unknown;
}

/**
 * Configuration options passed to annotation action handlers.
 * Used by the React providers and the annotations entry.
 */
export interface AnnotationActionOptions {
  /** Whether annotation endpoints are linked (moving one endpoint moves the other) */
  linkEndpoints?: boolean;
  /** Whether to continue playing after an annotation ends */
  continuousPlay?: boolean;
  /** Additional custom properties */
  [key: string]: unknown;
}

/**
 * An action control shown on annotation items (e.g., delete, split).
 */
export interface AnnotationAction {
  class?: string;
  text?: string;
  title: string;
  action: (
    annotation: AnnotationData,
    index: number,
    annotations: AnnotationData[],
    opts: AnnotationActionOptions
  ) => void;
  /**
   * An Enter held on the button runs the action again and again, for one that
   * is a step (a little longer, a little shorter). Default `false`: one press
   * runs it once, however long the key is held.
   */
  repeats?: boolean;
}

/**
 * Props passed to the renderAnnotationItem function for custom rendering.
 */
export interface RenderAnnotationItemProps {
  annotation: AnnotationData;
  index: number;
  /** The annotation is the selected one. */
  isActive: boolean;
  /** The playhead is in the annotation while playing (on pause: the cursor is). */
  isPlaying: boolean;
  onClick: () => void;
  /** The list's own formatter, `formatAnnotationTime`: `m:ss.mmm`, `h:mm:ss.mmm` from an hour. */
  formatTime: (seconds: number) => string;
  /**
   * The `tabIndex` for the row's own fields and buttons: -1 while the row is
   * one stop of the list (the grid pattern), 0 once F2 has moved focus into
   * the row. Give it to every focusable element of a custom row.
   */
  fieldTabIndex: 0 | -1;
}
