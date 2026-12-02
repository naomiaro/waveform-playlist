/**
 * The size in device pixels of a canvas that is `cssSize` CSS pixels long at
 * the device pixel ratio `ratio` (#998). A canvas's `width` and `height` are
 * whole numbers and the browser truncates a fraction (1001 × 1.5 = 1501.5
 * became 1501), so the product is rounded here. A drawing takes its CSS size
 * from the layout, not from `canvas.width / ratio`. ui-components keeps its own
 * copy (`utils/canvasPixels.ts`): no cross-package re-exports.
 */
export function canvasPixels(cssSize: number, ratio: number): number {
  return Math.round(cssSize * ratio);
}
