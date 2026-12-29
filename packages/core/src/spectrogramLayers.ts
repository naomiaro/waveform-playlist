import { MAX_CANVAS_WIDTH } from './constants';
import { sameSegments, segmentPixel } from './clipSegments';
import type { ClipSegment } from './clipSegments';

/**
 * How long the picture a clip's spectrogram had stays while a new one is on
 * its way, in milliseconds. A receiver that never calls `onDrawn`
 * (`SpectrogramCanvasRegistration`), or a worker that fails, holds it no longer.
 */
export const SPECTROGRAM_DRAW_LIMIT_MS = 1500;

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
  /** The chunks the worker has drawn; of a layer under the top one, those still needed. */
  readonly drawn: ReadonlySet<number>;
  /** The chunks the worker has canvases for and has not drawn. */
  readonly given: ReadonlySet<number>;
}

/** From one pixel of the clip to another. */
type Span = readonly [number, number];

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
 * before it was drawn. What was drawn before goes chunk by chunk, once drawn
 * chunks cover it: a canvas can be drawn later than its neighbour, or never
 * where the worker is given only those near the view.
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
      // One that is on its way stays too: its report can still come.
      chunks:
        layer === this.top
          ? chunksOf(layer.part.length)
          : [...layer.drawn, ...layer.given].sort((a, b) => a - b),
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

  /** The worker has drawn a chunk, also of the picture before: its canvas still shows. */
  drawn(id: number, chunk: number): SpectrogramLayers {
    const layer = this.layers.find((l) => l.id === id);
    if (!layer?.given.has(chunk)) return this;
    const given = without(layer.given, chunk);
    return this.changed(layer, { given, drawn: new Set([...layer.drawn, chunk]) }).next(false);
  }

  /** The worker was given a canvas for a chunk: empty, also where one was drawn that is gone. */
  registered(id: number, chunk: number): SpectrogramLayers {
    const { top } = this;
    if (top.id !== id || top.given.has(chunk)) return this;
    const given = new Set([...top.given, chunk]);
    return this.changed(top, { given, drawn: without(top.drawn, chunk) });
  }

  /** `SPECTROGRAM_DRAW_LIMIT_MS` is over for a layer: it counts as drawn. */
  expired(id: number): SpectrogramLayers {
    if (this.top.id !== id || !this.isWaiting) return this;
    return this.with(this.part, [this.top]).next(true);
  }

  private changed(layer: SpectrogramLayer, change: Partial<SpectrogramLayer>): SpectrogramLayers {
    return this.with(
      this.part,
      this.layers.map((l) => (l === layer ? { ...l, ...change } : l))
    );
  }

  private with(part: SpectrogramPart, layers: readonly SpectrogramLayer[]): SpectrogramLayers {
    return new SpectrogramLayers(part, withoutCovered(layers, part));
  }

  /** The picture of the part that waits, once the one before it is there. */
  private next(isOver: boolean): SpectrogramLayers {
    // The worker draws what is on screen first and together, so one chunk is enough.
    if (this.top.given.size > 0 && this.top.drawn.size === 0 && !isOver) return this;
    if (compareParts(this.top.part, this.part) === 'same') return this;
    // A canvas under the last picture that was not drawn by now never is.
    const old = this.layers.map((l) =>
      l === this.top && !isOver ? l : { ...l, given: new Set<number>() }
    );
    return this.with(this.part, [...old, emptyLayer(this.top.id + 1, this.part)]);
  }
}

/** Where a chunk of a layer lies on a clip that has `part` now, cut at the clip's ends. */
function spanOf(layer: SpectrogramLayer, chunk: number, part: SpectrogramPart): Span {
  const left = shiftBetween(layer.part, part);
  const to = Math.min((chunk + 1) * MAX_CANVAS_WIDTH, layer.part.length);
  return [Math.max(0, left + chunk * MAX_CANVAS_WIDTH), Math.min(part.length, left + to)];
}

const isCovered = ([from, to]: Span, by: readonly Span[]): boolean =>
  [...by]
    .sort(([a], [b]) => a - b)
    .reduce((at, [a, b]) => (a <= at ? Math.max(at, b) : at), from) >= to;

/**
 * The layers without the chunks that drawn ones of the others cover, the oldest
 * gone first. All show the same audio in the same place, so a chunk is also covered
 * by an older one: that keeps their number bounded while an edge moves on.
 */
function withoutCovered(
  layers: readonly SpectrogramLayer[],
  part: SpectrogramPart
): readonly SpectrogramLayer[] {
  const top = layers[layers.length - 1];
  const spans = new Map(
    layers.map((layer) => [
      layer.id,
      new Map([...layer.drawn].map((chunk) => [chunk, spanOf(layer, chunk, part)])),
    ])
  );
  const kept = layers.map((layer) => {
    const own = spans.get(layer.id)!;
    if (layer === top) return layer;
    const isNeeded = (span: Span) =>
      !isCovered(
        span,
        [...spans.values()].flatMap((of) => [...of.values()])
      );
    for (const [chunk, span] of [...own]) {
      own.delete(chunk);
      if (isNeeded(span)) own.set(chunk, span);
    }
    // Only by newer ones: under a picture that is older, it takes that one's place.
    const above = [...spans].filter(([id]) => id > layer.id).flatMap(([, of]) => [...of.values()]);
    const given = [...layer.given].filter((chunk) => !isCovered(spanOf(layer, chunk, part), above));
    if (own.size === layer.drawn.size && given.length === layer.given.size) return layer;
    return { ...layer, drawn: new Set(own.keys()), given: new Set(given) };
  });
  return kept.filter((l) => l === top || l.drawn.size + l.given.size > 0);
}

const without = (chunks: ReadonlySet<number>, chunk: number): ReadonlySet<number> =>
  new Set([...chunks].filter((other) => other !== chunk));

const emptyLayer = (id: number, part: SpectrogramPart): SpectrogramLayer => ({
  id,
  part,
  drawn: new Set(),
  given: new Set(),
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
    sameSegments(from.segments, to.segments)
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
