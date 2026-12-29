/**
 * Which lines of the beats ruler are drawn where beats are not evenly spaced in
 * pixels: a song of several tempos on a timeline that spaces time evenly. The
 * steps come from one zoom for the whole timeline (`beatRulerSteps`), so where
 * the song is faster its lines come closer, and some are left out. Internal to
 * core: the ruler, the grid and the smart snap read the same rule.
 */

/** Where ticks are drawn when they are not evenly spaced. Both ways are exact, and neither ever decreases. */
export interface TickAxis {
  /** The pixel of a tick, not rounded. */
  pixelAt(tick: number): number;
  /** The tick at a pixel, not rounded. */
  tickAt(pixel: number): number;
}

/** Smallest gap between two ticks of one segment, in pixels. */
export const MIN_TICK_GAP_PX = 12;

/** A gap that is the limit itself is wide enough, however it was rounded. */
const GAP_TOLERANCE_PX = 1e-6;

/** True where two neighbouring pixels are one number: nothing is drawn there. */
export const isPastEveryView = (pixel: number): boolean =>
  !(Math.abs(pixel) < Number.MAX_SAFE_INTEGER);

/** The lines of one meter segment: line `n` is at `start + n * stepTicks`. */
export interface BeatLines {
  axis: TickAxis;
  start: number;
  stepTicks: number;
  /** Lines to a bar, 1 when a step is a bar or more. */
  linesPerBar: number;
}

/** The largest power of two that divides `n`, a whole number above 0. */
function powerOfTwoIn(n: number): number {
  let power = 1;
  while (n % (power * 2) === 0) power *= 2;
  return power;
}

/**
 * True when the place `index * spacing` ticks from `start` has `minPx` on both
 * sides, up to the places as many indices away as the largest power of two in
 * `index`. Two places that both pass are `minPx` apart: the smaller of their two
 * powers divides the distance between them. The answer depends on the place
 * alone, never on what is in view. Place 0 always passes.
 */
export function hasRoom(
  axis: TickAxis,
  start: number,
  spacing: number,
  index: number,
  minPx: number
): boolean {
  if (index === 0) return true;
  const reach = powerOfTwoIn(index);
  const pixel = (i: number) => axis.pixelAt(start + i * spacing);
  const at = pixel(index);
  const least = minPx - GAP_TOLERANCE_PX;
  return at - pixel(index - reach) >= least && pixel(index + reach) - at >= least;
}

/** True when line `n` is drawn: a line inside a bar with room to the lines beside it, a bar line with room for its power of two. */
export function isLineDrawn(lines: BeatLines, n: number): boolean {
  const { axis, start, stepTicks, linesPerBar } = lines;
  if (n % linesPerBar === 0) {
    return hasRoom(axis, start, stepTicks * linesPerBar, n / linesPerBar, MIN_TICK_GAP_PX);
  }
  const pixel = (i: number) => axis.pixelAt(start + i * stepTicks);
  const at = pixel(n);
  const least = MIN_TICK_GAP_PX - GAP_TOLERANCE_PX;
  return at - pixel(n - 1) >= least && pixel(n + 1) - at >= least;
}

/**
 * The drawn line among `first` to `last`, which are all within about a pixel, or
 * -1. Of several, only the bar line with the largest power of two can be drawn,
 * so the lines of a very fast stretch are not walked one by one.
 */
function lineAmong(lines: BeatLines, first: number, last: number): number {
  if (first === last) return isLineDrawn(lines, first) ? first : -1;
  if (first === 0) return 0;
  const low = Math.ceil(first / lines.linesPerBar);
  const high = Math.floor(last / lines.linesPerBar);
  if (low > high) return -1;
  let power = 1;
  while (Math.floor(high / (power * 2)) * power * 2 >= low) power *= 2;
  const n = Math.floor(high / power) * power * lines.linesPerBar;
  return isLineDrawn(lines, n) ? n : -1;
}

/** The index of the last line at or before `tick`. */
const indexAt = (lines: BeatLines, tick: number): number =>
  Math.floor((tick - lines.start) / lines.stepTicks);

/** The drawn lines from `first` to `last`, in order. At most a turn per line and per pixel. */
export function drawnLines(lines: BeatLines, first: number, last: number): number[] {
  const drawn: number[] = [];
  for (let n = first; n <= last; ) {
    const pixel = lines.axis.pixelAt(lines.start + n * lines.stepTicks);
    const end = Math.max(n, Math.min(last, indexAt(lines, lines.axis.tickAt(pixel + 1))));
    const found = lineAmong(lines, n, end);
    if (found >= 0) drawn.push(found);
    n = end + 1;
  }
  return drawn;
}

/** The last drawn line at or before line `from`, 0 at the least: the first line of a segment is always drawn. */
export function drawnLineBefore(lines: BeatLines, from: number): number {
  for (let n = from; n > 0; ) {
    const pixel = lines.axis.pixelAt(lines.start + n * lines.stepTicks);
    const first = Math.max(0, Math.min(n, indexAt(lines, lines.axis.tickAt(pixel - 1)) + 1));
    const found = lineAmong(lines, first, n);
    if (found >= 0) return found;
    n = first - 1;
  }
  return 0;
}

/** The tick of the first drawn line from line `from` on, or `end`, where the next segment's first line is. */
export function drawnLineAfter(lines: BeatLines, from: number, end: number): number {
  for (let n = from; lines.start + n * lines.stepTicks < end; ) {
    const pixel = lines.axis.pixelAt(lines.start + n * lines.stepTicks);
    // At a tempo near 0 the next line can be where a pixel is no longer a number apart.
    if (isPastEveryView(pixel)) return end;
    const last = Math.max(n, indexAt(lines, lines.axis.tickAt(pixel + 1)));
    const found = lineAmong(lines, n, last);
    if (found >= 0) return Math.min(end, lines.start + found * lines.stepTicks);
    n = last + 1;
  }
  return end;
}
