import type { ClipId, ClipSegment, TrackId } from '@waveform-playlist/core';
import { groupRenderableChunks } from './chunk-grouping';
import type { ClipRegistration } from './registrations';
import {
  classifyViewport,
  type CanvasMeta,
  type ClassifiedTiers,
  type ViewportBounds,
} from './viewport-classify';

export type ClipPart = Pick<ClipRegistration, 'offsetSamples' | 'durationSamples'>;

export interface CanvasEntry extends CanvasMeta {
  clipId: ClipId;
  trackId: TrackId;
  channelIndex: number;
  chunkIndex: number;
  heightPx: number;
  mono: boolean;
  segments?: readonly ClipSegment[];
  /** The part the clip had when the canvas registered; none: the clip's own. */
  part?: ClipPart;
  /** Its clip was unregistered: the canvas goes too, and nothing is missing. */
  isClipRemoved?: boolean;
  /** Set until it has been called. */
  onDrawn?: () => void;
}

export type Tier = keyof ClassifiedTiers<CanvasEntry>;

/** What the places of the canvases say, for as long as none of them changes. */
export interface Look {
  readonly bounds: ViewportBounds;
  /** The canvases that waited, by clip, in the order they are to be drawn. */
  readonly queue: Array<{ readonly tier: Tier; readonly canvases: readonly CanvasEntry[] }>;
  /** Of each track not reported as ready: the canvases near the view not shown yet. */
  readonly awaited: Map<TrackId, Set<CanvasEntry>>;
}

/** What the places say now of the canvases that wait, and of those of tracks not told of. */
export function lookAt(
  bounds: ViewportBounds,
  {
    waiting,
    untold,
    shown,
  }: {
    readonly waiting: Iterable<CanvasEntry>;
    readonly untold: readonly CanvasEntry[];
    readonly shown: ReadonlySet<CanvasEntry>;
  }
): Look {
  const tiers = classifyViewport([...waiting], bounds);
  const queue = (['viewport', 'buffer', 'remaining'] as const).flatMap((tier) =>
    [...byKey(tiers[tier], (c) => c.clipId).values()].map((canvases) => ({ tier, canvases }))
  );
  const awaited = new Map<TrackId, Set<CanvasEntry>>();
  for (const [trackId, canvases] of byKey(untold, (c) => c.trackId)) {
    const { viewport: onScreen, buffer } = classifyViewport(canvases, bounds);
    const near = onScreen.length > 0 ? onScreen : buffer;
    awaited.set(trackId, new Set(near.filter((c) => !shown.has(c))));
  }
  return { bounds, queue, awaited };
}

/** The neighbouring chunks of one channel to draw next, and where they are. */
export function firstGroup(
  { queue }: Look,
  waiting: ReadonlySet<CanvasEntry>,
  clips: ReadonlyMap<ClipId, ClipPart>
): { tier: Tier; group: CanvasEntry[] } | null {
  for (; queue.length > 0; queue.shift()) {
    const [{ tier, canvases }] = queue;
    const left = canvases.filter((c) => waiting.has(c));
    if (left.length > 0) return { tier, group: renderGroups(left, clips)[0] };
  }
  return null;
}

/**
 * The groups drawn together: neighbouring chunks of one channel, made for one
 * part. A canvas without a part of its own has the clip's, which its neighbour
 * was perhaps given when `setClipPart` was called between the two registrations.
 */
function renderGroups(
  canvases: readonly CanvasEntry[],
  clips: ReadonlyMap<ClipId, ClipPart>
): CanvasEntry[][] {
  const byPart = new Map<string, CanvasEntry[]>();
  for (const canvas of canvases) {
    const part = canvas.part ?? clips.get(canvas.clipId);
    const key = part ? `${part.offsetSamples}-${part.durationSamples}` : '';
    byPart.set(key, [...(byPart.get(key) ?? []), canvas]);
  }
  return [...byPart.values()].flatMap(groupRenderableChunks);
}

/** The entries by a key, in the order each key came first. */
function byKey<K>(entries: readonly CanvasEntry[], keyOf: (entry: CanvasEntry) => K) {
  const groups = new Map<K, CanvasEntry[]>();
  for (const entry of entries) {
    const group = groups.get(keyOf(entry));
    if (group) group.push(entry);
    else groups.set(keyOf(entry), [entry]);
  }
  return groups;
}

export const isSameBounds = (a: ViewportBounds, b: ViewportBounds) =>
  a.visibleStartPx === b.visibleStartPx &&
  a.visibleEndPx === b.visibleEndPx &&
  a.bufferStartPx === b.bufferStartPx &&
  a.bufferEndPx === b.bufferEndPx;
