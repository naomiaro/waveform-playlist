/**
 * The size in device pixels of a canvas that is `cssSize` CSS pixels long at
 * the device pixel ratio `ratio` (#998). A canvas's `width` and `height` are
 * whole numbers and the browser truncates a fractional attribute (1001 × 1.25 =
 * 1251.25 became 1251), so the product is rounded here. A drawing takes its
 * CSS size from the layout, not from `canvas.width / ratio`, which is off by
 * up to half a device pixel after rounding.
 */
export function canvasPixels(cssSize: number, ratio: number): number {
  return Math.round(cssSize * ratio);
}
