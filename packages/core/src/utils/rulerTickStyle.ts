import type { TickType } from './musicalTicks';

/**
 * Opacity of a ruler's minor and minorMinor ticks when the app gives them no
 * colour of their own: both editors draw them in the ruler colour at 60 %.
 */
export const RULER_MINOR_TICK_ALPHA = 0.6;

/**
 * Height of a ruler tick of `type` on a ruler `height` pixels high, drawn up
 * from the bottom: a major tick as high as the ruler, a minor tick half, a
 * minorMinor tick a quarter. Both editors' rulers draw with it.
 */
export function rulerTickHeight(type: TickType, height: number): number {
  if (type === 'major') return height;
  return type === 'minor' ? height / 2 : height / 4;
}
