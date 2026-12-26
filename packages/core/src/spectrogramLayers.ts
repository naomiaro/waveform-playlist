import { MAX_CANVAS_WIDTH } from './constants';
import { segmentPixel } from './clipSegments';
import type { ClipSegment } from './clipSegments';

/**
 * How long the picture a clip's spectrogram had stays while a new one is on
 * its way, in milliseconds. A receiver that never calls `onDrawn`
 * (`SpectrogramCanvasRegistration`), or a worker that fails, holds it no longer.
 */
export const SPECTROGRAM_DRAW_LIMIT_MS = 1000;

/** What a picture is of, and how it is drawn. */
interface SpectrogramPart {
  /** The width, in CSS pixels. */
  readonly length: number;
  /** Where in the audio it starts; none: not known, and nothing stays in its place. */
  readonly offset?: number;
  /** How much of the audio it covers, in the unit of `offset`. */
  readonly duration?: number;
  /** Pixels of different lengths, counted from the start of the part. Omitted: even ones. */
  readonly segments?: readonly ClipSegment[];
  /** Names all else that is in the picture: the clip, its channel, the zoom, the height. */
  readonly picture: string;
}

/** Two widths of one stretch of audio at the same scale: each picture is a whole number of pixels. */
const WIDTH_TOLERANCE = 2;

/** One picture of a clip: the canvases that were made for one part of its audio. */
interface SpectrogramLayer {
  readonly id: number;
  readonly part: SpectrogramPart;
  /** The chunks the worker has drawn. */
  readonly drawn: ReadonlySet<number>;
  /** The worker has canvases of it. Before, another part takes its place at once. */
  readonly isGiven: boolean;
}

/** A layer as it is shown now. */
interface ShownSpectrogramLayer {
  readonly layer: SpectrogramLayer;
  /** Where the layer starts, in CSS pixels from the clip's start. */
  readonly left: number;
  readonly chunks: readonly number[];
}

/**
 * The pictures of one channel of a clip's spectrogram. A canvas given to a
 * worker cannot be used again, so another part of the audio (a trim) needs new
 * canvases, which are empty until they are drawn. Until then the picture there
 * was stays under them, in its place on the timeline.
 *
 * Only one new picture is on its way at a time: parts asked for meanwhile wait,
 * and the latest is drawn next. Otherwise a fast drag would replace each picture
 * before it was drawn. And only one old picture stays: a drawn picture covers
 * what is on screen, so what the ones before it could still show is off screen,
 * and it would never be covered there where the worker is given only the
 * canvases near the view. A long drag would keep one more at each step.
 *
 * Immutable: each change is a new object, or the same one when nothing changed.
 * Shared by `SpectrogramChannel` and `<daw-spectrogram>`, not meant for apps.
 */
export class SpectrogramLayers {
  /** The layer whose canvases the worker has; the layers under it only show. */
  readonly top: SpectrogramLayer;

  /**
   * Calls back once a picture that was reported as drawn is on the screen: the
   * report can come before the browser shows what the worker drew, and the old
   * picture gone by then left a blank frame: up to 8 of 90 in films of the React
   * editor in headless Chromium, none with these two frames. In a hidden page
   * no frame comes, and `SPECTROGRAM_DRAW_LIMIT_MS` ends the wait.
   */
  static onScreen(callback: () => void): void {
    requestAnimationFrame(() => requestAnimationFrame(callback));
  }

  constructor(
    /** The part the clip has now. */
    readonly part: SpectrogramPart,
    /** From the lowest to the top one. */
    private readonly layers: readonly SpectrogramLayer[] = [emptyLayer(0, part)]
  ) {
    this.top = layers[layers.length - 1];
  }

  /** What to show, the lowest first. */
  get shown(): readonly ShownSpectrogramLayer[] {
    return this.layers.map((layer) => ({
      layer,
      left: shiftBetween(layer.part, this.part),
      chunks: layer === this.top ? chunksOf(layer.part.length) : this.keptChunks(layer),
    }));
  }

  /** True while an old picture is shown, or a part waits for the picture on its way. */
  get isWaiting(): boolean {
    return this.layers.length > 1 || compareParts(this.top.part, this.part) !== 'same';
  }

  /** The clip has this part now. */
  show(part: SpectrogramPart): SpectrogramLayers {
    if (compareParts(this.part, part) === 'same') return this;
    if (compareParts(this.top.part, part) === 'other') {
      return this.with(part, [emptyLayer(this.top.id + 1, part)]);
    }
    return this.with(part, this.layers).next(false);
  }

  /** The worker has drawn a chunk of the top layer: one under it takes no report. */
  drawn(id: number, chunk: number): SpectrogramLayers {
    const { top } = this;
    if (top.id !== id || top.drawn.has(chunk)) return this;
    return this.changeTop({ drawn: new Set([...top.drawn, chunk]) }).next(false);
  }

  /** The worker was given a canvas for a chunk: empty, also where one was drawn that is gone. */
  registered(id: number, chunk: number): SpectrogramLayers {
    const { top } = this;
    if (top.id !== id || (top.isGiven && !top.drawn.has(chunk))) return this;
    const drawn = new Set([...top.drawn].filter((other) => other !== chunk));
    return this.changeTop({ drawn, isGiven: true });
  }

  /** `SPECTROGRAM_DRAW_LIMIT_MS` is over for a layer: it counts as drawn. */
  expired(id: number): SpectrogramLayers {
    if (this.top.id !== id || !this.isWaiting) return this;
    return this.with(this.part, [this.top]).next(true);
  }

  private with(part: SpectrogramPart, layers: readonly SpectrogramLayer[]): SpectrogramLayers {
    const next = new SpectrogramLayers(part, layers);
    const kept = layers.filter((l) => l === next.top || next.keptChunks(l).length > 0);
    return kept.length === layers.length ? next : new SpectrogramLayers(part, kept);
  }

  private changeTop(change: Partial<SpectrogramLayer>): SpectrogramLayers {
    return this.with(this.part, [...this.layers.slice(0, -1), { ...this.top, ...change }]);
  }

  /** The picture of the part that waits, once the one before it is there. */
  private next(isOver: boolean): SpectrogramLayers {
    // The worker draws what is on screen first and together, so one chunk is enough.
    if (this.top.isGiven && this.top.drawn.size === 0 && !isOver) return this;
    if (compareParts(this.top.part, this.part) === 'same') return this;
    const old = this.layers.filter((layer) => layer.drawn.size > 0).slice(-1);
    return this.with(this.part, [...old, emptyLayer(this.top.id + 1, this.part)]);
  }

  /** The drawn chunks of a layer that no drawn chunk above it covers. */
  private keptChunks(layer: SpectrogramLayer): number[] {
    const above = this.layers
      .slice(this.layers.indexOf(layer) + 1)
      .flatMap((l) => [...l.drawn].map((chunk) => this.spanOf(l, chunk)))
      .sort(([a], [b]) => a - b);
    return [...layer.drawn]
      .sort((a, b) => a - b)
      .filter((chunk) => {
        const [from, to] = this.spanOf(layer, chunk);
        const covered = above.reduce((at, [a, b]) => (a <= at ? Math.max(at, b) : at), from);
        return covered < to;
      });
  }

  /** Where a chunk of a layer lies on the clip, cut at the clip's ends. */
  private spanOf(layer: SpectrogramLayer, chunk: number): readonly [number, number] {
    const left = shiftBetween(layer.part, this.part);
    const to = Math.min((chunk + 1) * MAX_CANVAS_WIDTH, layer.part.length);
    return [Math.max(0, left + chunk * MAX_CANVAS_WIDTH), Math.min(this.part.length, left + to)];
  }
}

const emptyLayer = (id: number, part: SpectrogramPart): SpectrogramLayer => ({
  id,
  part,
  drawn: new Set(),
  isGiven: false,
});

const chunksOf = (length: number): number[] =>
  Array.from({ length: Math.max(0, Math.ceil(length / MAX_CANVAS_WIDTH)) }, (_, i) => i);

/** The pixel of a point of the audio in a picture of `part`. */
function pixelIn({ length, offset = 0, duration = 0, segments }: SpectrogramPart, at: number) {
  const inside = at - offset;
  if (inside === 0) return 0;
  return segments ? segmentPixel(segments)(inside) : (inside * length) / duration;
}

/** Where `from` starts in a picture of `to`, both at one scale. */
function shiftBetween(from: SpectrogramPart, to: SpectrogramPart): number {
  const [a, b] = [from.offset ?? 0, to.offset ?? 0];
  // Asked of the picture that holds the point: segments know nothing outside.
  return a >= b ? Math.round(pixelIn(to, a)) : -Math.round(pixelIn(from, b));
}

/**
 * What `to` is beside `from`: the same picture, another part of the audio at the
 * same scale, or a picture that has nothing in common with it.
 */
function compareParts(from: SpectrogramPart, to: SpectrogramPart): 'same' | 'part' | 'other' {
  if (from.picture !== to.picture) return 'other';
  if (
    from.length === to.length &&
    from.offset === to.offset &&
    from.duration === to.duration &&
    from.segments === to.segments
  ) {
    return 'same';
  }
  const [a, b] = [from, to].map(({ offset = NaN, duration = NaN }) => [offset, offset + duration]);
  const [start, end] = [Math.max(a[0], b[0]), Math.min(a[1], b[1])];
  // Also false without places (NaN).
  if (!(start < end)) return 'other';
  const [before, after] = [from, to].map((p) => pixelIn(p, end) - pixelIn(p, start));
  return Math.abs(before - after) <= WIDTH_TOLERANCE ? 'part' : 'other';
}
