/** Height in pixels of an annotation lane whose `<daw-annotation-track>` sets none. */
export const ANNOTATION_LANE_HEIGHT = 32;

/** Whether a `<daw-annotation-track>` height can be drawn: a finite number above 0. */
export function isValidAnnotationLaneHeight(height: unknown): height is number {
  return typeof height === 'number' && Number.isFinite(height) && height > 0;
}

/** The height a lane is drawn at: the track's own, or the default when it is not valid. */
export function annotationLaneHeight(height: unknown): number {
  return isValidAnnotationLaneHeight(height) ? height : ANNOTATION_LANE_HEIGHT;
}
