export interface CanvasMeta {
  canvasId: string;
  globalPixelOffset: number;
  widthPx: number;
}

export interface ViewportBounds {
  readonly visibleStartPx: number;
  readonly visibleEndPx: number;
  readonly bufferStartPx: number;
  readonly bufferEndPx: number;
}

export interface ClassifiedTiers<T extends CanvasMeta> {
  viewport: T[];
  buffer: T[];
  remaining: T[];
}

function intersects(a0: number, a1: number, b0: number, b1: number): boolean {
  return a1 > b0 && a0 < b1;
}

/** Where a canvas is: on screen, in the buffer around it, or beyond. */
export function tierOf(
  { globalPixelOffset: start, widthPx }: CanvasMeta,
  bounds: ViewportBounds
): keyof ClassifiedTiers<CanvasMeta> {
  const end = start + widthPx;
  if (intersects(start, end, bounds.visibleStartPx, bounds.visibleEndPx)) return 'viewport';
  if (intersects(start, end, bounds.bufferStartPx, bounds.bufferEndPx)) return 'buffer';
  return 'remaining';
}

export function classifyViewport<T extends CanvasMeta>(
  canvases: T[],
  bounds: ViewportBounds
): ClassifiedTiers<T> {
  const tiers: ClassifiedTiers<T> = { viewport: [], buffer: [], remaining: [] };
  for (const canvas of canvases) tiers[tierOf(canvas, bounds)].push(canvas);
  return tiers;
}
