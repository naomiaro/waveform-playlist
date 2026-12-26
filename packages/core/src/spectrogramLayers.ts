import { MAX_CANVAS_WIDTH } from './constants';

/**
 * How long the picture a clip's spectrogram had stays while a new one is on
 * its way, in milliseconds. A receiver that never calls `onDrawn`
 * (`SpectrogramCanvasRegistration`), or a worker that fails, holds it no longer.
 */
export const SPECTROGRAM_DRAW_LIMIT_MS = 1000;

/** One picture of a clip: the canvases that were made for one part of its audio. */
interface SpectrogramLayer<Part> {
  readonly id: number;
  readonly part: Part;
  /** The chunks the worker has drawn. */
  readonly drawn: ReadonlySet<number>;
}

interface SpectrogramLayerRules<Part> {
  /**
   * What `to` is beside `from`: the same picture, another part of the audio at
   * the same scale, or a picture that has nothing in common with it (another
   * zoom, height or channel).
   */
  readonly compare: (from: Part, to: Part) => 'same' | 'part' | 'other';
  /** Where `from` starts in a picture of `to`, in CSS pixels. */
  readonly shift: (from: Part, to: Part) => number;
}

/** A layer as it is shown now. */
interface ShownSpectrogramLayer<Part> {
  readonly layer: SpectrogramLayer<Part>;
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
 * before it was drawn.
 *
 * Immutable: each change is a new object, or the same one when nothing changed.
 * Shared by `SpectrogramChannel` and `<daw-spectrogram>`, not meant for apps.
 */
export class SpectrogramLayers<Part extends { readonly length: number }> {
  /** The layer whose canvases the worker has; the layers under it only show. */
  readonly top: SpectrogramLayer<Part>;

  constructor(
    /** The part the clip has now. */
    readonly part: Part,
    private readonly rules: SpectrogramLayerRules<Part>,
    /** From the lowest to the top one. */
    private readonly layers: readonly SpectrogramLayer<Part>[] = [emptyLayer(0, part)]
  ) {
    this.top = layers[layers.length - 1];
  }

  /** What to show, the lowest first. */
  get shown(): readonly ShownSpectrogramLayer<Part>[] {
    return this.layers.map((layer) => ({
      layer,
      left: this.rules.shift(layer.part, this.part),
      chunks: layer === this.top ? chunksOf(layer.part.length) : this.keptChunks(layer),
    }));
  }

  /** True while an old picture is shown, or a part waits for the picture on its way. */
  get isWaiting(): boolean {
    return this.layers.length > 1 || this.rules.compare(this.top.part, this.part) !== 'same';
  }

  /** The clip has this part now. */
  show(part: Part): SpectrogramLayers<Part> {
    if (this.rules.compare(this.part, part) === 'same') return this;
    if (this.rules.compare(this.top.part, part) === 'other') {
      return this.with(part, [emptyLayer(this.top.id + 1, part)]);
    }
    return this.with(part, this.layers).next(false);
  }

  /** The worker has drawn a chunk of a layer. */
  drawn(id: number, chunk: number): SpectrogramLayers<Part> {
    if (this.layers.every((layer) => layer.id !== id || layer.drawn.has(chunk))) return this;
    return this.withDrawn(id, (drawn) => new Set([...drawn, chunk])).next(false);
  }

  /** A canvas was made for a chunk: empty, also where one was drawn that is gone. */
  registered(id: number, chunk: number): SpectrogramLayers<Part> {
    if (!this.layers.some((layer) => layer.id === id && layer.drawn.has(chunk))) return this;
    return this.withDrawn(id, (drawn) => new Set([...drawn].filter((other) => other !== chunk)));
  }

  /** `SPECTROGRAM_DRAW_LIMIT_MS` is over for a layer: it counts as drawn. */
  expired(id: number): SpectrogramLayers<Part> {
    if (this.top.id !== id || !this.isWaiting) return this;
    return this.with(this.part, [this.top]).next(true);
  }

  private with(part: Part, layers: readonly SpectrogramLayer<Part>[]): SpectrogramLayers<Part> {
    const next = new SpectrogramLayers(part, this.rules, layers);
    const kept = layers.filter((l) => l === next.top || next.keptChunks(l).length > 0);
    return kept.length === layers.length ? next : new SpectrogramLayers(part, this.rules, kept);
  }

  private withDrawn(
    id: number,
    change: (drawn: ReadonlySet<number>) => ReadonlySet<number>
  ): SpectrogramLayers<Part> {
    return this.with(
      this.part,
      this.layers.map((l) => (l.id === id ? { ...l, drawn: change(l.drawn) } : l))
    );
  }

  /** The picture of the part that waits, once the one before it is there. */
  private next(isOver: boolean): SpectrogramLayers<Part> {
    // The worker draws what is on screen first and together, so one chunk is enough.
    if (this.top.drawn.size === 0 && !isOver) return this;
    if (this.rules.compare(this.top.part, this.part) === 'same') return this;
    return this.with(this.part, [...this.layers, emptyLayer(this.top.id + 1, this.part)]);
  }

  /** The drawn chunks of a layer that no drawn chunk above it covers. */
  private keptChunks(layer: SpectrogramLayer<Part>): number[] {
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
  private spanOf(layer: SpectrogramLayer<Part>, chunk: number): readonly [number, number] {
    const left = this.rules.shift(layer.part, this.part);
    const to = Math.min((chunk + 1) * MAX_CANVAS_WIDTH, layer.part.length);
    return [Math.max(0, left + chunk * MAX_CANVAS_WIDTH), Math.min(this.part.length, left + to)];
  }
}

const emptyLayer = <Part>(id: number, part: Part): SpectrogramLayer<Part> => ({
  id,
  part,
  drawn: new Set(),
});

const chunksOf = (length: number): number[] =>
  Array.from({ length: Math.max(0, Math.ceil(length / MAX_CANVAS_WIDTH)) }, (_, i) => i);
