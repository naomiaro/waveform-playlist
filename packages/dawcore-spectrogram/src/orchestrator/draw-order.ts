import type { ClipId, TrackId } from '@waveform-playlist/core';
import type { CanvasEntry } from './canvas-registry';
import { groupContiguousChunks } from './chunk-grouping';
import type { ClipPart } from './registrations';
import { tierOf, type ClassifiedTiers, type ViewportBounds } from './viewport-classify';

export type Tier = keyof ClassifiedTiers<CanvasEntry>;

type Views = Map<CanvasEntry['viewBounds'], ViewportBounds>;

/** What the places of the canvases say, for as long as none of them changes. */
export interface Look {
  /** What each view showed. */
  readonly views: Views;
  /** The canvases that waited, by clip, in the order they are to be drawn. */
  readonly queue: Array<{ readonly tier: Tier; readonly canvases: readonly CanvasEntry[] }>;
  /** Of each track not reported as ready: the canvases near the view not shown yet. */
  readonly awaited: Map<TrackId, Set<CanvasEntry>>;
}

/** What the places say now of the canvases that wait, and of those of tracks not told of. */
export function lookAt(
  shared: ViewportBounds,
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
  const views: Views = new Map();
  const tierNow = (canvas: CanvasEntry): Tier => {
    const { viewBounds } = canvas;
    const bounds = views.get(viewBounds) ?? { ...(viewBounds?.() ?? shared) };
    views.set(viewBounds, bounds);
    return tierOf(canvas, bounds);
  };
  const tiers = byKey([...waiting], tierNow);
  const queue = (['viewport', 'buffer', 'remaining'] as const).flatMap((tier) =>
    [...byKey(tiers.get(tier) ?? [], (c) => c.clipId).values()].map((canvases) => ({
      tier,
      canvases,
    }))
  );
  const awaited = new Map<TrackId, Set<CanvasEntry>>();
  for (const [trackId, canvases] of byKey(untold, (c) => c.trackId)) {
    const at = byKey(canvases, tierNow);
    const near = at.get('viewport') ?? at.get('buffer') ?? [];
    awaited.set(trackId, new Set(near.filter((c) => !shown.has(c))));
  }
  return { views, queue, awaited };
}

/** Whether every view still shows what it did. */
export const isUpToDate = ({ views }: Look, shared: ViewportBounds) =>
  [...views].every(([viewBounds, then]) => isSameBounds(then, viewBounds?.() ?? shared));

type PartOfClip = (clipId: ClipId) => ClipPart | undefined;

/** The neighbouring chunks to draw next, of every channel, and where they are. */
export function firstGroup(
  { queue }: Look,
  waiting: ReadonlySet<CanvasEntry>,
  partOfClip: PartOfClip
): { tier: Tier; group: CanvasEntry[] } | null {
  for (; queue.length > 0; queue.shift()) {
    const [{ tier, canvases }] = queue;
    const left = canvases.filter((c) => waiting.has(c));
    if (left.length > 0) return { tier, group: renderGroup(left, partOfClip) };
  }
  return null;
}

/**
 * The first of the groups drawn together: neighbouring chunks of one view, made for
 * one part, over the channels. One FFT covers them. A canvas without a part of its
 * own has the clip's.
 */
function renderGroup(canvases: readonly CanvasEntry[], partOfClip: PartOfClip): CanvasEntry[] {
  const partOf = (c: CanvasEntry) => c.ownPart ?? c.keptPart ?? partOfClip(c.clipId);
  const [first] = canvases;
  const part = partOf(first);
  const together = canvases.filter((c) => {
    const own = partOf(c);
    return (
      c.viewBounds === first.viewBounds &&
      c.mono === first.mono &&
      c.segments === first.segments &&
      c.heightPx === first.heightPx &&
      own?.offsetSamples === part?.offsetSamples &&
      own?.durationSamples === part?.durationSamples
    );
  });
  return groupContiguousChunks(together)[0];
}

/**
 * Whether to stop the draw under way for a chunk that is on screen now: when
 * nothing of what it draws is on screen and something else there waits, or when
 * it reaches beyond the buffer, so that its computation can be of a long clip and
 * keep its own chunks on screen waiting. Anything else is soon there: stopped at
 * each step of a scroll, it would never be drawn.
 */
export const holdsUpScreen = (drawing: readonly Tier[], isScreenWaiting: boolean) =>
  drawing.includes('viewport') ? drawing.includes('remaining') : isScreenWaiting;

/** The entries by a key, in the order each key came first. */
export function byKey<K>(entries: readonly CanvasEntry[], keyOf: (entry: CanvasEntry) => K) {
  const groups = new Map<K, CanvasEntry[]>();
  for (const entry of entries) {
    const key = keyOf(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

export const isSameBounds = (a: ViewportBounds, b: ViewportBounds) =>
  a.visibleStartPx === b.visibleStartPx &&
  a.visibleEndPx === b.visibleEndPx &&
  a.bufferStartPx === b.bufferStartPx &&
  a.bufferEndPx === b.bufferEndPx;
