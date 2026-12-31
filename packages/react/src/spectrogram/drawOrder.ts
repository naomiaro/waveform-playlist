import { drawHoldsUpScreen } from '@dawcore/spectrogram';
import {
  classifyChunkTiers,
  groupContiguousIndices,
  type ChannelChunkInfo,
  type ViewportMetrics,
} from './spectrogram-helpers';

const TIERS = ['viewportIndices', 'bufferIndices', 'remainingIndices'] as const;
type Tier = (typeof TIERS)[number];

/** A clip of a view that is drawn. */
export interface DrawJob {
  /** Its chunks over all channels, and the indices of those not begun. */
  readonly chunks: ChannelChunkInfo;
  readonly waiting: Set<number>;
  /** The pixel its box begins on now. */
  readonly left: () => number;
  /** The scrolling element of its view: one function for all the clips of a view. */
  readonly container: () => HTMLElement | null;
}

/** Neighbouring chunks of one clip. */
export interface Draw<J extends DrawJob> {
  readonly job: J;
  readonly group: readonly number[];
  readonly tier: Tier;
}

type Metrics = Map<DrawJob['container'], ViewportMetrics | null>;

/** What the places say, for as long as none of them changes. */
interface Look<J extends DrawJob> {
  readonly places: unknown;
  readonly metrics: Metrics;
  readonly queue: Array<Draw<J>>;
}

const metricsOf = (container: DrawJob['container']): ViewportMetrics | null => {
  const element = container();
  return element ? { scrollLeft: element.scrollLeft, viewportWidth: element.clientWidth } : null;
};

/**
 * What to draw next over all the clips: the chunks on screen first, then those of
 * the overscan, then the rest. Asked before each draw, as `SpectrogramOrchestrator`
 * does: a clip can move, and a view scroll. What is where is worked out again only
 * after such a change: for every draw anew it would grow with the square of the clips.
 *
 * `places` gives another object whenever a job's `left` can be another.
 */
export class DrawOrder<J extends DrawJob> {
  private look: Look<J> | null = null;

  constructor(
    private readonly jobs: ReadonlySet<J>,
    private readonly places: () => unknown
  ) {}

  /** The neighbouring chunks to draw next. */
  next(): Draw<J> | null {
    const { queue } = this.lookAround();
    for (; queue.length > 0; queue.shift()) {
      const { job, tier, group: indices } = queue[0];
      const waiting = indices.filter((index) => job.waiting.has(index));
      if (waiting.length === 0) continue;
      return { job, tier, group: groupContiguousIndices(job.chunks, waiting)[0] };
    }
    return null;
  }

  /** Whether to stop a draw under way for a chunk on screen (`drawHoldsUpScreen`). */
  holdsUpScreen({ job, group }: Draw<J>): boolean {
    const metrics = this.lookAround().metrics.get(job.container) ?? null;
    const tiers = classifyChunkTiers(job.chunks, job.left(), metrics);
    const draws = (tier: Tier) => tiers[tier].some((index) => group.includes(index));
    return drawHoldsUpScreen({
      isOnScreen: draws('viewportIndices'),
      isBeyondBuffer: draws('remainingIndices'),
      isScreenWaiting: this.next()?.tier === 'viewportIndices',
    });
  }

  /** Puts a draw that was stopped back among those that wait. */
  putBack({ job, group }: Draw<J>): void {
    for (const index of group) job.waiting.add(index);
    this.look = null;
  }

  private lookAround(): Look<J> {
    const places = this.places();
    const last = this.look;
    if (last && last.places === places && isUnscrolled(last.metrics)) return last;

    const jobs = [...this.jobs];
    const metrics: Metrics = new Map();
    const placed = jobs.map((job) => {
      if (!metrics.has(job.container)) metrics.set(job.container, metricsOf(job.container));
      const tiers = classifyChunkTiers(job.chunks, job.left(), metrics.get(job.container)!);
      return { job, tiers };
    });
    const queue = TIERS.flatMap((tier) =>
      placed.map(({ job, tiers }) => ({ job, tier, group: tiers[tier] }))
    ).filter(({ group }) => group.length > 0);
    const look = { places, metrics, queue };
    this.look = look;
    return look;
  }
}

const isUnscrolled = (metrics: Metrics) =>
  [...metrics].every(([container, then]) => {
    const now = metricsOf(container);
    return now?.scrollLeft === then?.scrollLeft && now?.viewportWidth === then?.viewportWidth;
  });
