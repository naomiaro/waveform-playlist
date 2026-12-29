/**
 * A clip whose pixels are of different lengths, under a tempo that changes inside
 * it: the stretches it is drawn in, each at a zoom of its own. Its waveform, its
 * MIDI notes and its spectrogram are placed with the same ones.
 */

/**
 * A stretch of a clip: from where to where in the clip, over which of its pixels.
 * Whoever takes a list of them says in which unit the positions are (seconds from
 * the clip's start, or a place in its peaks). The stretches of a list are in
 * order, and each starts where the one before it ends.
 */
export interface ClipSegment {
  /** Position in the clip where the stretch starts. */
  readonly start: number;
  /** Position in the clip where it ends. */
  readonly end: number;
  /** Pixel of the clip where it starts. Can be a fraction. */
  readonly pixelStart: number;
  /** Pixel of the clip where it ends. Can be a fraction. */
  readonly pixelEnd: number;
}

/** The two fields that hold where a stretch starts and ends: its positions, or its pixels. */
interface Ends {
  readonly from: keyof ClipSegment;
  readonly to: keyof ClipSegment;
}
const POSITIONS: Ends = { from: 'start', to: 'end' };
const PIXELS: Ends = { from: 'pixelStart', to: 'pixelEnd' };

/** The first segment that ends after `value`, else the last one. Not exported from the package. */
export function segmentAt<T extends ClipSegment>(
  segments: readonly T[],
  value: number,
  end: keyof ClipSegment
): T {
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (value >= segments[middle][end]) low = middle + 1;
    else high = middle;
  }
  return segments[low];
}

function mapping(segments: readonly ClipSegment[], given: Ends, wanted: Ends) {
  return (value: number): number => {
    if (segments.length === 0) return 0;
    const segment = segmentAt(segments, value, given.to);
    const [start, end] = [segment[given.from], segment[given.to]];
    const [first, last] = [segment[wanted.from], segment[wanted.to]];
    if (value >= end) return last;
    if (value <= start) return first;
    return first + ((value - start) / (end - start)) * (last - first);
  };
}

/** What rounding makes of a clip that moves: of the clip's length, and of a pixel. */
const SAME_PART = 1e-9;
const SAME_PIXEL = 1e-6;

/** Whether two lists of segments draw the same: a list is made again when its clip moves. */
export function sameSegments(
  a: readonly ClipSegment[] | undefined,
  b: readonly ClipSegment[] | undefined
): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  const length = a.length > 0 ? Math.max(1, Math.abs(a[a.length - 1].end)) : 1;
  const isNear = (one: number, other: number, by: number) => Math.abs(one - other) < by;
  return a.every((one, i) => {
    const other = b[i];
    return (
      isNear(one.start, other.start, SAME_PART * length) &&
      isNear(one.end, other.end, SAME_PART * length) &&
      isNear(one.pixelStart, other.pixelStart, SAME_PIXEL) &&
      isNear(one.pixelEnd, other.pixelEnd, SAME_PIXEL)
    );
  });
}

/**
 * The pixel of a position in a clip: the way back of `segmentPosition`, with the
 * same answers outside the segments, for a segment of no length and for an empty
 * list. For `placeNotes` and `SpectrogramLayers`; not exported from the package.
 */
export function segmentPixel(segments: readonly ClipSegment[]): (position: number) => number {
  return mapping(segments, POSITIONS, PIXELS);
}

/**
 * The position in a clip where a pixel of it starts, in the unit of its segments.
 * Made once for a list of segments, and asked for any number of pixels, in any order.
 *
 * A pixel before the first segment gives the position where that one starts, and
 * one after the last the position where that one ends. A segment of no pixels
 * (`pixelStart` equal to `pixelEnd`) holds none: where it is, the position is the
 * one where the next segment starts, and at the end of the list the one where it
 * ends itself. An empty list gives 0.
 */
export function segmentPosition(segments: readonly ClipSegment[]): (pixel: number) => number {
  return mapping(segments, PIXELS, POSITIONS);
}
