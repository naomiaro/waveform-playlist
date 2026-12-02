/**
 * The size in device pixels of a canvas that is `cssSize` CSS pixels long at
 * the device pixel ratio `ratio` (#998). A canvas's `width` and `height` are
 * whole numbers and the browser truncates a fraction (the last 1 px chunk of a
 * clip at 1.25 is 1.25 device pixels; a 101 px height is 126.25), so the
 * product is rounded here. A drawing takes its CSS size from the layout, not
 * from `canvas.width / ratio`, and scales with `scaleToCanvas`. ui-components
 * keeps its own copy (`utils/canvasPixels.ts`): no cross-package re-exports.
 */
export function canvasPixels(cssSize: number, ratio: number): number {
  return Math.round(cssSize * ratio);
}

/**
 * Scale a context so a drawing of `cssWidth × cssHeight` CSS pixels fills the
 * canvas's whole bitmap. After rounding, the bitmap is not exactly
 * `css × ratio`: scaling by the ratio left the last column or row of a
 * rounded-up canvas half drawn (#998).
 */
export function scaleToCanvas(
  ctx: CanvasRenderingContext2D,
  canvas: { width: number; height: number },
  cssWidth: number,
  cssHeight: number
): void {
  if (!(cssWidth > 0) || !(cssHeight > 0)) return;
  ctx.scale(canvas.width / cssWidth, canvas.height / cssHeight);
}
