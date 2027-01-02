import { MAX_CANVAS_WIDTH } from '@waveform-playlist/core';
import type { ClipId, ClipSegment, TrackId } from '@waveform-playlist/core';
import type { CanvasRegistration, ClipPart } from './registrations';
import type { ViewportBounds } from './viewport-tiers';

/** A registered canvas. What its registration can give anew is read at each use. */
export interface CanvasEntry {
  readonly canvasId: string;
  readonly globalPixelOffset: number;
  readonly widthPx: number;
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelIndex: number;
  readonly chunkIndex: number;
  readonly heightPx: number;
  readonly mono: boolean;
  readonly segments?: readonly ClipSegment[];
  /** The part it registered with. */
  readonly ownPart?: ClipPart;
  /** Without one: the part its clip had before it was given another of the same audio. */
  keptPart?: ClipPart;
  /** What its view shows; none: the bounds of `setViewport`. */
  readonly viewBounds?: () => ViewportBounds;
  /** Set until it has been called. */
  onDrawn?: () => void;
}

const entryOf = (reg: CanvasRegistration): CanvasEntry => ({
  canvasId: reg.canvasId,
  clipId: reg.clipId,
  channelIndex: reg.channelIndex,
  chunkIndex: reg.chunkIndex,
  widthPx: reg.widthPx,
  heightPx: reg.heightPx,
  ownPart: reg.part,
  viewBounds: reg.viewBounds,
  onDrawn: reg.onDrawn,
  get globalPixelOffset() {
    return reg.globalPixelOffset;
  },
  get trackId() {
    return reg.trackId;
  },
  get mono() {
    return reg.mono ?? false;
  },
  get segments() {
    return reg.segments;
  },
});

/** The registered canvases, by id and by clip. */
export class CanvasRegistry {
  private readonly byId = new Map<string, CanvasEntry>();
  private readonly byClip = new Map<ClipId, Set<CanvasEntry>>();

  get(canvasId: string): CanvasEntry | undefined {
    return this.byId.get(canvasId);
  }

  /** Whether this canvas is registered still, and not another one under its id. */
  has(canvas: CanvasEntry): boolean {
    return this.byId.get(canvas.canvasId) === canvas;
  }

  all(): CanvasEntry[] {
    return [...this.byId.values()];
  }

  ofClip(clipId: ClipId): ReadonlySet<CanvasEntry> {
    return this.byClip.get(clipId) ?? new Set();
  }

  add(reg: CanvasRegistration): CanvasEntry {
    const entry = entryOf(reg);
    const siblings = this.byClip.get(entry.clipId) ?? new Set();
    warnOfOtherLayout(entry, siblings);
    this.byId.set(entry.canvasId, entry);
    this.byClip.set(entry.clipId, siblings.add(entry));
    return entry;
  }

  remove(entry: CanvasEntry): void {
    this.byId.delete(entry.canvasId);
    const siblings = this.byClip.get(entry.clipId);
    siblings?.delete(entry);
    if (siblings?.size === 0) this.byClip.delete(entry.clipId);
  }

  clear(): void {
    this.byId.clear();
    this.byClip.clear();
  }
}

/**
 * Held against the other canvases of its channel in its view: while a clip is
 * trimmed, one channel can have its new canvases before the other, and one view
 * can show a trim that is held while another does not.
 */
function warnOfOtherLayout(entry: CanvasEntry, siblings: ReadonlySet<CanvasEntry>): void {
  let sibling = entry;
  for (const other of siblings) {
    if (other.channelIndex !== entry.channelIndex || other.viewBounds !== entry.viewBounds)
      continue;
    sibling = other;
    break;
  }
  const [originPx, siblingOriginPx] = [originOf(entry), originOf(sibling)];
  if (siblingOriginPx === originPx) return;
  console.warn(
    '[dawcore-spectrogram] registerCanvas: ' +
      entry.canvasId +
      ' violates the chunk layout contract (chunk ' +
      entry.chunkIndex +
      ' at ' +
      entry.globalPixelOffset +
      'px implies clip origin ' +
      originPx +
      'px, but other canvases imply ' +
      siblingOriginPx +
      'px) — sample math assumes chunkIndex * ' +
      MAX_CANVAS_WIDTH +
      'px and this clip will render shifted audio'
  );
}

/** Where a canvas says that its clip begins on the timeline. */
const originOf = ({ globalPixelOffset, chunkIndex }: CanvasEntry) =>
  globalPixelOffset - chunkIndex * MAX_CANVAS_WIDTH;
