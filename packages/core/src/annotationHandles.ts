/**
 * The edge handles of an annotation box, the same in both editors (React's
 * `AnnotationBox`, `<daw-editor>`'s `.annotation-boundary`): the pointer
 * target at each end of the box that drags that edge (#1111).
 */
import { MIN_TARGET_SIZE } from './trackButtonLook';

/**
 * The width, in CSS pixels, of the strip at the box's edge where a handle is
 * drawn, and of a handle in a box too narrow for more. The pointer target
 * reaches further in ({@link annotationHandleWidth}) and draws nothing there.
 */
export const ANNOTATION_HANDLE_STRIP_WIDTH = 8;

/**
 * The CSS width of an edge handle's pointer target: {@link MIN_TARGET_SIZE}
 * (WCAG 2.5.8) in a box wide enough for two of them and as much between them,
 * the part a press cannot drag by accident (72 px). In a narrower box the
 * handles shrink first, down to {@link ANNOTATION_HANDLE_STRIP_WIDTH} at 40 px,
 * then the part between them, and under 16 px each handle is half the box. A
 * handle lies inside its own box, so those of two annotations that touch do not
 * overlap.
 *
 * @param box The width of the box as a CSS length, for a handle whose
 *   containing block is not the whole box. Default `100%`.
 */
export function annotationHandleWidth(box = '100%'): string {
  const target = `${MIN_TARGET_SIZE}px`;
  return `min(${box} / 2, clamp(${ANNOTATION_HANDLE_STRIP_WIDTH}px, (${box} - ${target}) / 2, ${target}))`;
}
