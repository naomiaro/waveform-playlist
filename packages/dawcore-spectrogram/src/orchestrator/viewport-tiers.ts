export interface ViewportBounds {
  readonly visibleStartPx: number;
  readonly visibleEndPx: number;
  readonly bufferStartPx: number;
  readonly bufferEndPx: number;
}

/** Where a canvas is: on screen, in the buffer around it, or beyond. */
export type Tier = 'viewport' | 'buffer' | 'remaining';

function intersects(a0: number, a1: number, b0: number, b1: number): boolean {
  return a1 > b0 && a0 < b1;
}

export function tierOf(
  { globalPixelOffset: start, widthPx }: { globalPixelOffset: number; widthPx: number },
  bounds: ViewportBounds
): Tier {
  const end = start + widthPx;
  if (intersects(start, end, bounds.visibleStartPx, bounds.visibleEndPx)) return 'viewport';
  if (intersects(start, end, bounds.bufferStartPx, bounds.bufferEndPx)) return 'buffer';
  return 'remaining';
}
