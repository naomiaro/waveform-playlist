import { MAX_CANVAS_WIDTH, segmentPosition } from '@waveform-playlist/core';
import { clipErrorAction, getColorMap, type SpectrogramWorkerApi } from '@dawcore/spectrogram';
import type { CanvasRegistry, RegisteredCanvas } from './canvasRegistry';
import { DrawOrder, type Draw } from './drawOrder';
import type { PaintJob, PaintPlan, Picture } from './paintPlan';
import { computeChunkSampleRange, extractChunkNumber, infoOf } from './spectrogram-helpers';

/**
 * Draws the registered canvases that are not drawn yet, one FFT at a time, in
 * the order of `DrawOrder`. A canvas that registers or goes meanwhile joins or
 * leaves what waits; the draw under way ends early only when what it draws is
 * out of date (`redraw`) or when it holds up the screen, as in the
 * `SpectrogramOrchestrator` of `<daw-editor>`.
 */
export class SpectrogramPainter {
  private generation = 0;
  private api: SpectrogramWorkerApi | null = null;
  private plan: PaintPlan = () => [];
  // The canvases there were for the plan: the zoom of a newer one can be another.
  private planned: ReadonlySet<RegisteredCanvas> = new Set();
  // By registration, not by id: an id can name a new canvas.
  private readonly done = new WeakSet<RegisteredCanvas>();
  // Of a clip that failed, until the pass is over.
  private failed = new Set<RegisteredCanvas>();
  private order: DrawOrder<PaintJob> | null = null;
  private drawing: { draw: Draw<PaintJob>; canvases: readonly RegisteredCanvas[] } | null = null;
  private isRunning = false;
  private hasNewPlan = false;
  private wake: (() => void) | null = null;

  constructor(
    private readonly registry: CanvasRegistry,
    /** Gives another object whenever a job's `left` can be another. */
    private readonly places: () => unknown
  ) {}

  /** Draws these again: their look or their audio is new. */
  redraw(canvases: Iterable<RegisteredCanvas>): void {
    let isOutdated = false;
    for (const canvas of canvases) {
      this.done.delete(canvas);
      this.failed.delete(canvas);
      isOutdated ||= this.drawing?.canvases.includes(canvas) ?? false;
    }
    if (isOutdated) this.abort();
  }

  /** What there is to draw has changed. */
  paint(api: SpectrogramWorkerApi, plan: PaintPlan): void {
    this.api = api;
    this.plan = plan;
    this.planned = new Set(this.registry.canvases());
    this.order = null;
    this.hasNewPlan = true;
    this.stopForScreen();
    this.start();
  }

  /** Stops the draw under way when it holds up the screen: call it after a move. */
  stopForScreen = (): void => {
    if (this.drawing) {
      const { draw } = this.drawing;
      const isRegistered = (index: number) => draw.job.canvases[index].some(this.isRegistered);
      const group = draw.group.filter(isRegistered);
      if (!this.nextOrder().holdsUpScreen({ ...draw, group })) return;
      this.abort();
      this.start();
    } else if (this.wake && this.nextDraw()?.tier !== 'remainingIndices') {
      this.wake();
    }
  };

  /** Ends the pass: the pool it draws with goes. */
  stop(): void {
    this.abort();
    this.api = null;
  }

  private readonly isRegistered = (canvas: RegisteredCanvas): boolean =>
    this.registry.canvasOf(canvas.canvasId) === canvas;

  private readonly isWaiting = (canvas: RegisteredCanvas): boolean =>
    this.isRegistered(canvas) &&
    this.planned.has(canvas) &&
    !this.done.has(canvas) &&
    !this.failed.has(canvas) &&
    !this.drawing?.canvases.includes(canvas);

  private nextOrder(): DrawOrder<PaintJob> {
    return (this.order ??= new DrawOrder(this.plan(this.isWaiting), this.places));
  }

  private nextDraw(): Draw<PaintJob> | null {
    return this.nextOrder().next();
  }

  /** The draw under way, if any, is for nothing: its canvases wait again. */
  private abort(): void {
    this.generation += 1;
    this.drawing = null;
    this.order = null;
    this.setRunning(false);
    this.api?.abortGeneration(this.generation);
  }

  private start(): void {
    if (this.isRunning || !this.api) return;
    this.failed = new Set();
    this.hasNewPlan = false;
    this.setRunning(true);
    void this.run(this.api, this.generation);
  }

  // Not only a move: a scroll that mounts no canvas renders nothing.
  private setRunning(isRunning: boolean): void {
    this.isRunning = isRunning;
    const change = isRunning ? 'addEventListener' : 'removeEventListener';
    document[change]('scroll', this.stopForScreen, { capture: true, passive: true });
  }

  private async run(api: SpectrogramWorkerApi, generation: number): Promise<void> {
    const isOver = () => this.generation !== generation;
    for (;;) {
      let draw = this.nextDraw();
      if (draw?.tier === 'remainingIndices') {
        await this.untilIdle();
        if (isOver()) return;
        draw = this.nextDraw();
      }
      if (!draw) {
        // As in `<daw-editor>`: a clip that failed is tried again in a pass begun
        // by a change since.
        if (this.failed.size > 0 && this.hasNewPlan) {
          this.failed = new Set();
          this.order = null;
          this.hasNewPlan = false;
          continue;
        }
        this.setRunning(false);
        return;
      }
      const { job, group } = draw;
      const canvases = group.flatMap((index) => job.canvases[index].filter(this.isWaiting));
      this.drawing = { draw, canvases };
      try {
        const drawn = await this.draw(api, draw, canvases, generation);
        if (!isOver()) for (const canvas of drawn) this.done.add(canvas);
        this.reportDrawn(drawn);
      } catch (err) {
        // The rule both editors follow (@dawcore/spectrogram): a pass no
        // longer current ends; an abort in the current one means this
        // clip's audio was replaced or removed while it ran (#928), and the
        // rest of the pass still draws (#1003).
        const action = clipErrorAction(err, !isOver());
        if (action === 'end-pass') return;
        for (const canvas of job.canvases.flat()) this.failed.add(canvas);
        if (action === 'report') {
          console.warn(
            `[waveform-playlist] Spectrogram worker error for clip ${job.picture.clipId}: ${err instanceof Error ? err.message : String(err)}`
          );
        }
      }
      if (isOver()) return;
      this.drawing = null;
    }
  }

  /** What is on screen does not wait for an idle page (`wake`). */
  private untilIdle(): Promise<void> {
    return new Promise((resolve) => {
      const wake = () => {
        if (this.wake === wake) this.wake = null;
        resolve();
      };
      this.wake = wake;
      if (typeof requestIdleCallback === 'function') requestIdleCallback(wake);
      else setTimeout(wake, 0);
    });
  }

  /** One FFT covers every channel. Returns the canvases that were drawn. */
  private async draw(
    api: SpectrogramWorkerApi,
    { job, group }: Draw<PaintJob>,
    canvases: readonly RegisteredCanvas[],
    generation: number
  ): Promise<RegisteredCanvas[]> {
    const { picture } = job;
    // The window-padded samples of these chunks, never one FFT for the whole clip
    // (which OOMs on 1hr+ files, e.g. 310K frames x 2048 bins = 2.5GB).
    const { paddedStart, paddedEnd } = computeChunkSampleRange({
      channelInfo: job.chunks,
      indices: group,
      fftSize: picture.config.fftSize ?? 2048,
      offsetSamples: picture.offsetSamples,
      durationSamples: picture.durationSamples,
      samplesPerPixel: picture.samplesPerPixel,
      bufferSampleRate: picture.sampleRate,
      contextSampleRate: picture.viewSampleRate,
      segments: picture.segments,
    });
    const { cacheKey } = await api.computeFFT(
      {
        // The pool's "clip id" names the registered audio: the buffer's key.
        clipId: picture.audioKey,
        channelDataArrays: picture.channelDataArrays,
        config: picture.config,
        sampleRate: picture.sampleRate,
        offsetSamples: picture.offsetSamples,
        durationSamples: picture.durationSamples,
        mono: picture.mono,
        sampleRange: { start: paddedStart, end: paddedEnd },
      },
      generation
    );
    const drawn: RegisteredCanvas[] = [];
    for (const channel of new Set(canvases.map(({ channelIndex }) => channelIndex))) {
      if (this.generation !== generation) break;
      // One that went meanwhile has perhaps left its id to a canvas of another part.
      const own = canvases.filter((c) => c.channelIndex === channel && this.isRegistered(c));
      if (own.length === 0) continue;
      await this.renderChannel(api, cacheKey, picture, own, generation);
      drawn.push(...own);
    }
    return drawn;
  }

  private async renderChannel(
    api: SpectrogramWorkerApi,
    cacheKey: string,
    picture: Picture,
    canvases: readonly RegisteredCanvas[],
    generation: number
  ): Promise<void> {
    const { canvasIds, canvasWidths } = infoOf(canvases);
    const { config, segments } = picture;
    // From the chunk numbers: with virtual scrolling the first canvases of a
    // clip may not be there, so adding up the widths gives wrong offsets.
    const globalPixelOffsets = canvasIds.map((id) => extractChunkNumber(id) * MAX_CANVAS_WIDTH);
    const inClip = segments && segmentPosition(segments);
    const columnSamples =
      inClip &&
      canvasWidths.map((width, i) =>
        Float64Array.from(
          { length: width },
          (_, x) => picture.offsetSamples + inClip(globalPixelOffsets[i] + x)
        )
      );
    await api.renderChunks(
      {
        cacheKey,
        canvasIds,
        canvasWidths,
        globalPixelOffsets,
        columnSamples,
        // The chunks of one channel are all as tall as the first.
        canvasHeight: canvases[0].heightPx,
        devicePixelRatio: picture.devicePixelRatio,
        samplesPerPixel: picture.samplesPerPixel,
        contextSampleRate: picture.viewSampleRate,
        colorLUT: getColorMap(picture.colorMap),
        frequencyScale: config.frequencyScale ?? 'mel',
        minFrequency: config.minFrequency ?? 0,
        maxFrequency: config.maxFrequency ?? 0,
        gainDb: config.gainDb ?? 20,
        rangeDb: config.rangeDb ?? 80,
        channelIndex: canvases[0].channelIndex,
      },
      generation
    );
  }

  // After every channel of the group: a view registers its next canvases when
  // it hears this.
  private reportDrawn(canvases: readonly RegisteredCanvas[]): void {
    for (const canvas of canvases) {
      const { onDrawn } = canvas;
      if (!onDrawn || !this.isRegistered(canvas)) continue;
      canvas.onDrawn = undefined;
      try {
        onDrawn();
      } catch (err) {
        console.warn(`[waveform-playlist] onDrawn failed for ${canvas.canvasId}: ${String(err)}`);
      }
    }
  }
}
