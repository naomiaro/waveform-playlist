import type {
  ClipSegment,
  SpectrogramConfig,
  ColorMapValue,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import {
  SPECTROGRAM_DEFAULTS,
  DEFAULT_SPECTROGRAM_COLOR_MAP,
  MAX_CANVAS_WIDTH,
  shownValue,
  isPositiveFinite,
  trackSpectrogramConfig,
} from '@waveform-playlist/core';
import { SpectrogramAbortError } from '../worker';
import { createReportingWorkerPool } from '../worker/createSpectrogramWorkerPool';
import { clipErrorAction } from './render-rules';
import type { ReportingWorkerApi } from '../worker/createSpectrogramWorker';
import { computePaddedFftRange } from '../computation/fftSampleRange';
import { segmentSampleAt } from '../computation/segmentSamples';
import { ColorLUTCache } from './color-lut-cache';
import {
  classifyViewport,
  type CanvasMeta,
  type ClassifiedTiers,
  type ViewportBounds,
} from './viewport-classify';
import { groupRenderableChunks } from './chunk-grouping';

export interface SpectrogramOrchestratorOptions {
  readonly workerFactory: () => Worker;
  readonly workerPoolSize?: number;
  readonly config: SpectrogramConfig;
  readonly colorMap?: ColorMapValue;
  readonly devicePixelRatio?: number;
}

/** How one track is drawn, where it is not as `setConfig` and `setColorMap` say. */
export interface SpectrogramTrackSettings {
  /** The fields it gives count for this track; the others come from the shared config. */
  readonly config?: SpectrogramConfig | null;
  readonly colorMap?: ColorMapValue | null;
}

export interface ClipRegistration {
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelData: ReadonlyArray<Float32Array>;
  readonly sampleRate: number;
  readonly durationSamples: number;
  readonly offsetSamples: number;
}

export interface CanvasRegistration {
  readonly canvasId: string;
  readonly canvas: OffscreenCanvas;
  readonly clipId: ClipId;
  readonly trackId: TrackId;
  readonly channelIndex: number;
  readonly chunkIndex: number;
  /**
   * TIMELINE-absolute pixel where this chunk starts. Layout contract: every
   * canvas of a clip must satisfy
   * `globalPixelOffset === clipOriginPx + chunkIndex * MAX_CANVAS_WIDTH` —
   * renderGroup's clip-relative sample math depends on it (#554), and
   * registerCanvas warns when a registration violates it.
   *
   * The registration is kept, and this is read again before each draw: for a
   * clip that can move, make it a getter that gives the place it has now. So
   * each canvas needs a registration object of its own.
   */
  readonly globalPixelOffset: number;
  readonly widthPx: number;
  readonly heightPx: number;
  /**
   * Set when the caller draws the clip with one channel: the FFT is then the
   * mono mix of every channel of the clip's audio, not this canvas's channel
   * alone. `<daw-editor>` sets it from core's `drawnChannelCount`. Defaults to
   * false.
   */
  readonly mono?: boolean;
  /**
   * The stretches of the clip, each drawn at a zoom of its own: a clip under a
   * tempo that changes inside it. Their positions are seconds from the clip's
   * start, their pixels the clip's, chunk 0 starting at 0. Read at
   * registration, the same for every canvas of a channel. Omitted: one zoom,
   * the viewport's `samplesPerPixel`.
   */
  readonly segments?: readonly ClipSegment[];
  /** Called once, when the worker has first drawn this canvas. */
  readonly onDrawn?: () => void;
}

/**
 * What `setViewport` is given. The object is kept, and its bounds are read again
 * before each draw: they can be getters for a view that scrolls between two calls.
 */
export interface ViewportState extends ViewportBounds {
  readonly samplesPerPixel: number;
  /**
   * The rate `samplesPerPixel` is expressed in (the editor's adapter
   * AudioContext rate). Optional: when absent, pixel-derived sample positions
   * are taken to already be in each clip's buffer rate.
   */
  readonly sampleRate?: number;
}

type ClipPart = Pick<ClipRegistration, 'offsetSamples' | 'durationSamples'>;

interface ClipEntry {
  trackId: TrackId;
  channelData: Float32Array[];
  sampleRate: number;
  durationSamples: number;
  offsetSamples: number;
}

/** Neighbouring chunks of one channel, and where they were when their draw began. */
interface NextGroup {
  tier: keyof ClassifiedTiers<CanvasEntry>;
  group: CanvasEntry[];
}

interface CanvasEntry extends CanvasMeta {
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

export class SpectrogramOrchestrator extends EventTarget {
  protected pool: ReportingWorkerApi;
  protected config: SpectrogramConfig;
  protected colorMap: ColorMapValue;
  protected trackSettings = new Map<TrackId, SpectrogramTrackSettings>();
  protected devicePixelRatio: number;
  protected clips = new Map<ClipId, ClipEntry>();
  protected canvases = new Map<string, CanvasEntry>();
  protected viewport: ViewportState | null = null;
  protected generation = 0;
  protected colorLUT = new ColorLUTCache();
  protected disposed = false;
  protected renderInFlight = false;
  protected renderQueued = false;
  // The registered canvases of each channel of a clip: a new one is held
  // against the first, to detect layout-contract violations. Per channel: while
  // a clip is trimmed, one channel can have its new canvases before the other.
  protected channelCanvases = new Map<string, Set<CanvasEntry>>();
  // The canvases the pass under way has still to begin, and those it draws now.
  protected waiting = new Set<CanvasEntry>();
  protected drawing: NextGroup | null = null;
  // The canvases drawn with the look and the view there are now, and those with
  // nothing to draw. A pass leaves them out, so that one begun by a move goes on
  // where the last one was.
  protected done = new Set<CanvasEntry>();
  // Tracks which trackIds have already emitted `viewport-ready` for the
  // current generation. Cleared on every generation bump (setViewport with a
  // real change, setConfig, setColorMap, setTrackSettings, setDevicePixelRatio)
  // AND in dispose().
  // Without this, every render — including those triggered by late
  // `registerCanvas` calls during track-by-track loading — would re-fire the
  // event for every track in the canvas map (N×N-ish ascending fan-in:
  // 3 tracks → 4+3+2+1 = 10 events; the dedup reduces this to 3).
  protected readyDispatched = new Set<string>();

  constructor(opts: SpectrogramOrchestratorOptions) {
    super();
    const poolSize = opts.workerPoolSize ?? 2;
    this.pool = createReportingWorkerPool(opts.workerFactory, poolSize);
    this.config = opts.config;
    this.colorMap = opts.colorMap ?? DEFAULT_SPECTROGRAM_COLOR_MAP;
    this.devicePixelRatio =
      opts.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
  }

  registerClip(reg: ClipRegistration): void {
    if (this.disposed) return;
    // Defensive copy of the channel-array container — the typed-array buffers
    // are shared (Web Audio needs that), but the outer array is owned by us.
    const channelData: Float32Array[] = [...reg.channelData];
    this.clips.set(reg.clipId, {
      trackId: reg.trackId,
      channelData,
      sampleRate: reg.sampleRate,
      durationSamples: reg.durationSamples,
      offsetSamples: reg.offsetSamples,
    });
    this.pool.registerAudioData(reg.clipId, channelData, reg.sampleRate);
    // Drawn again from this audio, also those that registered BEFORE it came
    // (race during track-by-track loading), which renderGroup left black.
    const canvases = [...this.canvases.values()].filter(({ clipId }) => clipId === reg.clipId);
    for (const canvas of canvases) {
      canvas.part = undefined;
      this.done.delete(canvas);
      this.waiting.add(canvas);
    }
    if (canvases.length > 0) this.scheduleRender();
  }

  /**
   * The part of a clip's audio that canvases registered from now on are drawn
   * from, as while the clip is trimmed; the audio is not sent to the workers
   * again. A canvas already registered keeps the part it was laid out for: to
   * draw the new part, unregister it and register a new one.
   */
  setClipPart(clipId: ClipId, { offsetSamples, durationSamples }: ClipPart): void {
    if (this.disposed) return;
    const clip = this.clips.get(clipId);
    if (!clip) {
      console.warn('[dawcore-spectrogram] setClipPart: unknown clip ' + clipId);
      return;
    }
    if (
      !(Number.isFinite(offsetSamples) && offsetSamples >= 0 && isPositiveFinite(durationSamples))
    ) {
      console.warn(
        '[dawcore-spectrogram] setClipPart: invalid part of clip ' +
          clipId +
          ' (offsetSamples ' +
          shownValue(offsetSamples) +
          ', durationSamples ' +
          shownValue(durationSamples) +
          '), ignored'
      );
      return;
    }
    // The canvases without a part of their own have the clip's until now.
    const { offsetSamples: offset, durationSamples: duration } = clip;
    for (const canvas of this.canvases.values()) {
      if (canvas.clipId === clipId) {
        canvas.part ??= { offsetSamples: offset, durationSamples: duration };
      }
    }
    clip.offsetSamples = offsetSamples;
    clip.durationSamples = durationSamples;
  }

  unregisterClip(clipId: ClipId): void {
    if (this.disposed) return;
    if (!this.clips.has(clipId)) {
      console.warn('[dawcore-spectrogram] unregisterClip: unknown clip ' + clipId);
      return;
    }
    this.clips.delete(clipId);
    for (const canvas of this.canvases.values()) {
      if (canvas.clipId === clipId) canvas.isClipRemoved = true;
    }
    this.pool.unregisterAudioData(clipId);
  }

  registerCanvas(reg: CanvasRegistration): void {
    if (this.disposed) {
      console.warn(
        '[dawcore-spectrogram] registerCanvas after dispose — canvas ' +
          reg.canvasId +
          ' will not render (OffscreenCanvas is now dead)'
      );
      return;
    }
    const entry: CanvasEntry = {
      canvasId: reg.canvasId,
      get globalPixelOffset() {
        return reg.globalPixelOffset;
      },
      widthPx: reg.widthPx,
      heightPx: reg.heightPx,
      clipId: reg.clipId,
      trackId: reg.trackId,
      channelIndex: reg.channelIndex,
      chunkIndex: reg.chunkIndex,
      mono: reg.mono ?? false,
      segments: reg.segments,
      onDrawn: reg.onDrawn,
    };
    this.canvases.set(reg.canvasId, entry);
    const siblings = this.channelCanvases.get(channelKey(reg)) ?? new Set();
    this.channelCanvases.set(channelKey(reg), siblings);
    const [sibling = entry] = siblings;
    siblings.add(entry);
    const [originPx, siblingOriginPx] = [originOf(entry), originOf(sibling)];
    if (siblingOriginPx !== originPx) {
      console.warn(
        '[dawcore-spectrogram] registerCanvas: ' +
          reg.canvasId +
          ' violates the chunk layout contract (chunk ' +
          reg.chunkIndex +
          ' at ' +
          reg.globalPixelOffset +
          'px implies clip origin ' +
          originPx +
          'px, but other canvases imply ' +
          siblingOriginPx +
          'px) — sample math assumes chunkIndex * ' +
          MAX_CANVAS_WIDTH +
          'px and this clip will render shifted audio'
      );
    }
    this.pool.registerCanvas(reg.canvasId, reg.canvas);
    this.waiting.add(entry);
    this.scheduleRender();
  }

  unregisterCanvas(canvasId: string): void {
    if (this.disposed) return;
    const entry = this.canvases.get(canvasId);
    if (!entry) {
      console.warn('[dawcore-spectrogram] unregisterCanvas: unknown canvas ' + canvasId);
      return;
    }
    this.canvases.delete(canvasId);
    this.waiting.delete(entry);
    this.done.delete(entry);
    const siblings = this.channelCanvases.get(channelKey(entry));
    siblings?.delete(entry);
    if (siblings?.size === 0) this.channelCanvases.delete(channelKey(entry));
    this.pool.unregisterCanvas(canvasId);
  }

  /**
   * What is on screen. Another range, zoom or rate draws every canvas again.
   * With the same ones nothing drawn is drawn again, but work off screen stops
   * for a canvas that a move has brought on screen: call it after a move too.
   */
  setViewport(state: ViewportState): void {
    if (this.disposed) return;
    if (
      !Number.isFinite(state.visibleStartPx) ||
      !Number.isFinite(state.visibleEndPx) ||
      !Number.isFinite(state.bufferStartPx) ||
      !Number.isFinite(state.bufferEndPx) ||
      !isPositiveFinite(state.samplesPerPixel) ||
      (state.sampleRate !== undefined && !isPositiveFinite(state.sampleRate)) ||
      state.visibleStartPx > state.visibleEndPx ||
      state.bufferStartPx > state.bufferEndPx
    ) {
      console.warn(
        '[dawcore-spectrogram] setViewport: invalid state — ignored (' + JSON.stringify(state) + ')'
      );
      return;
    }
    if (this.viewport && viewportsEqual(this.viewport, state)) {
      if (!this.isScreenHeldUp()) return;
      this.abortPass();
      this.scheduleRender();
      return;
    }
    this.bumpGenerationAndAbortStale();
    this.viewport = state;
    this.scheduleRender();
  }

  /** The config of every track, for the fields a track does not give itself (`setTrackSettings`). */
  setConfig(config: SpectrogramConfig): void {
    if (this.disposed) return;
    this.config = config;
    this.bumpGenerationAndAbortStale();
    this.colorLUT.clear();
    this.scheduleRender();
  }

  /** The colour map of every track without one of its own (`setTrackSettings`). */
  setColorMap(colorMap: ColorMapValue): void {
    if (this.disposed) return;
    this.colorMap = colorMap;
    this.bumpGenerationAndAbortStale();
    this.scheduleRender();
  }

  /**
   * A track's own config and colour map, in place of those it had. What it
   * leaves out comes from `setConfig` and `setColorMap`; `null` takes its own
   * away. Can be called before the track has a canvas, and is kept until then.
   */
  setTrackSettings(trackId: TrackId, settings: SpectrogramTrackSettings | null): void {
    if (this.disposed) return;
    const old = this.trackSettings.get(trackId);
    const { config = null, colorMap = null } = settings ?? {};
    if ((old?.config ?? null) === config && (old?.colorMap ?? null) === colorMap) return;
    if (config === null && colorMap === null) this.trackSettings.delete(trackId);
    else this.trackSettings.set(trackId, { config, colorMap });
    // Nothing is drawn of a track without a canvas: the others go on.
    if (![...this.canvases.values()].some((canvas) => canvas.trackId === trackId)) return;
    this.bumpGenerationAndAbortStale();
    this.scheduleRender();
  }

  setDevicePixelRatio(dpr: number): void {
    if (this.disposed) return;
    if (!isPositiveFinite(dpr)) {
      console.warn(
        '[dawcore-spectrogram] setDevicePixelRatio: invalid value ' + shownValue(dpr) + ' — ignored'
      );
      return;
    }
    if (this.devicePixelRatio === dpr) return;
    this.devicePixelRatio = dpr;
    this.bumpGenerationAndAbortStale();
    this.scheduleRender();
  }

  /** Starts a new generation for another look or view: every canvas is drawn again. */
  protected bumpGenerationAndAbortStale(): void {
    this.readyDispatched.clear();
    this.done.clear();
    this.abortPass();
  }

  /**
   * Start a new render generation and cancel in-flight work from older ones.
   *
   * The worker treats work as stale iff `generation < latestGeneration`, so
   * the abort message must carry the NEW generation — passing the previous
   * one leaves its in-flight FFTs running to completion (#555).
   */
  protected abortPass(): void {
    this.generation += 1;
    this.waiting.clear();
    this.drawing = null;
    this.pool.abortGeneration(this.generation);
  }

  /**
   * Whether work begun off screen holds up a canvas that is on screen now: one
   * that waits, or one of the group itself, whose FFT can be of a long clip.
   * Work begun on screen is never stopped for a move, or moves that go on would
   * leave it undone.
   */
  protected isScreenHeldUp(): boolean {
    if (!this.viewport || !this.drawing || this.drawing.tier === 'viewport') return false;
    const group = this.drawing.group.filter((c) => this.canvases.get(c.canvasId) === c);
    const { viewport } = classifyViewport([...group, ...this.waiting], { ...this.viewport });
    const isGroupOnScreen = group.length > 0 && group.every((c) => viewport.includes(c));
    return viewport.length > 0 && !isGroupOnScreen;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.clips.clear();
    this.canvases.clear();
    this.channelCanvases.clear();
    this.waiting.clear();
    this.drawing = null;
    this.done.clear();
    this.trackSettings.clear();
    this.viewport = null;
    this.colorLUT.clear();
    this.readyDispatched.clear();
    this.pool.terminate();
  }

  /**
   * Coalesce render requests: `renderInFlight` is held for the WHOLE async
   * render, not just until the microtask fires — a request arriving
   * mid-render (e.g. a late registerCanvas) queues one follow-up run instead
   * of starting a concurrent runRender for the same generation (#558).
   */
  protected scheduleRender(): void {
    if (!this.viewport) return;
    if (this.renderInFlight) {
      this.renderQueued = true;
      return;
    }
    this.renderInFlight = true;
    queueMicrotask(() => {
      void this.runRenderLoop();
    });
  }

  protected async runRenderLoop(): Promise<void> {
    try {
      do {
        this.renderQueued = false;
        await this.runRender(this.generation).catch((err) => {
          if (err instanceof SpectrogramAbortError) return;
          console.warn(
            '[dawcore-spectrogram] runRender unhandled rejection (generation ' +
              this.generation +
              '): ' +
              (err instanceof Error ? err.message : String(err))
          );
        });
      } while (this.renderQueued && !this.disposed);
    } finally {
      this.renderInFlight = false;
    }
  }

  /**
   * Draws the canvases that are not drawn yet, over all the clips of all tracks:
   * those on screen first, then the buffer's, then the rest while the page is
   * idle. What comes next is looked up before each draw, so a clip that moves
   * and a canvas that registers meanwhile get their place.
   */
  protected async runRender(generation: number): Promise<void> {
    if (this.disposed || !this.viewport) return;
    const isOver = () => this.generation !== generation || this.disposed;
    this.waiting = new Set([...this.canvases.values()].filter((c) => !this.done.has(c)));

    for (;;) {
      this.reportReady();
      // A listener of the event can change the look, too.
      if (isOver()) return;
      let next = this.nextGroup();
      if (next?.tier === 'remaining') {
        await this.yieldUntilIdle();
        if (isOver()) return;
        next = this.nextGroup();
      }
      if (!next) return;
      const { tier, group } = next;
      for (const canvas of group) this.waiting.delete(canvas);
      this.drawing = next;
      try {
        // A group whose computation was dropped while another pass is queued
        // is drawn later: its track is not ready before (#928).
        const isDone = await this.renderGroup(group, generation, this.viewport);
        if (isDone && !isOver()) this.markDone(group);
      } catch (err) {
        if (isOver()) return;
        this.reportFailure(err, group[0], tier);
      }
      if (isOver()) return;
      this.drawing = null;
    }
  }

  protected markDone(canvases: readonly CanvasEntry[]): void {
    for (const canvas of canvases) {
      if (this.canvases.get(canvas.canvasId) === canvas) this.done.add(canvas);
    }
  }

  /** The neighbouring chunks of one channel to draw next, and where they are. */
  protected nextGroup(): NextGroup | null {
    if (!this.viewport) return null;
    const tiers = classifyViewport([...this.waiting], { ...this.viewport });
    for (const tier of ['viewport', 'buffer', 'remaining'] as const) {
      const [first] = tiers[tier];
      if (!first) continue;
      const ofClip = tiers[tier].filter(({ clipId }) => clipId === first.clipId);
      return { tier, group: renderGroups(ofClip, this.clips)[0] };
    }
    return null;
  }

  /**
   * Tells of each track once per look and view: when its canvases on screen are
   * done, or with none there, those of the buffer.
   */
  protected reportReady(): void {
    if (!this.viewport) return;
    const { generation } = this;
    const byTrack = new Map<TrackId, CanvasEntry[]>();
    for (const canvas of this.canvases.values()) {
      const { trackId } = canvas;
      if (this.readyDispatched.has(trackId)) continue;
      const list = byTrack.get(trackId) ?? [];
      byTrack.set(trackId, list);
      list.push(canvas);
    }
    for (const [trackId, canvases] of byTrack) {
      const { viewport, buffer } = classifyViewport(canvases, { ...this.viewport });
      const awaited = viewport.length > 0 ? viewport : buffer;
      if (!awaited.every((canvas) => this.done.has(canvas))) continue;
      this.readyDispatched.add(trackId);
      this.dispatchEvent(new CustomEvent('viewport-ready', { detail: { trackId, generation } }));
      if (this.generation !== generation || this.disposed) return;
    }
  }

  /** The rest of the clip is left in this pass; the other clips go on. */
  protected reportFailure(
    err: unknown,
    { clipId, trackId }: CanvasEntry,
    tier: keyof ClassifiedTiers<CanvasEntry>
  ): void {
    const { generation } = this;
    for (const canvas of this.waiting) if (canvas.clipId === clipId) this.waiting.delete(canvas);
    const error = err instanceof Error ? err : new Error(String(err));
    if (tier === 'remaining') {
      console.warn(
        '[dawcore-spectrogram] remaining-tier render failed for canvas group: ' + error.message
      );
      return;
    }
    console.warn(
      '[dawcore-spectrogram] render failed for track ' +
        trackId +
        ' (generation ' +
        generation +
        '): ' +
        error.message
    );
    this.dispatchEvent(
      new CustomEvent('viewport-error', { detail: { trackId, generation, error } })
    );
  }

  /**
   * Renders one group. Returns false when its computation was dropped, or its
   * clip was replaced before the draw found the cache empty, and another pass
   * is queued (registerClip queues one for a clip registered again meanwhile
   * that still has canvases, #928): that pass draws it. The same for canvases
   * replaced while their FFT ran. True otherwise, also when there is nothing
   * to draw or nothing will draw it.
   */
  protected async renderGroup(
    group: CanvasEntry[],
    generation: number,
    viewport: ViewportState
  ): Promise<boolean> {
    if (group.length === 0) return true;
    const first = group[0];
    const clip = this.clips.get(first.clipId);
    if (!clip) {
      // Canvases that go with a removed clip can be in a pass that has begun.
      const waiting = group.find((c) => !c.isClipRemoved && this.canvases.get(c.canvasId) === c);
      if (!waiting) return true;
      console.warn(
        '[dawcore-spectrogram] renderGroup: no clip audio for ' +
          first.clipId +
          ' (canvas ' +
          waiting.canvasId +
          ') — canvas will stay black until registerClip is called'
      );
      return true;
    }

    // Two tries at most: the second is the retry after a cache miss, and its
    // errors follow the same rules as the first one's.
    for (let retried = false; ; retried = true) {
      try {
        const isWhole = await this.renderGroupOnce(group, generation, viewport, clip);
        return isWhole || !this.renderQueued;
      } catch (err) {
        const action = clipErrorAction(err, this.generation === generation && !this.disposed);
        if (action === 'end-pass') throw err;
        if (action === 'next-clip') {
          // The worker dropped a computation whose clip audio was replaced or
          // removed while it ran (#928). Skip this group only; the rest of the
          // pass still draws. Wait for the next pass only when one is queued:
          // an unregister, or a register of a clip with no canvas left, queues
          // none, and the track is ready in this pass.
          return !this.renderQueued;
        }
        if (!(err instanceof Error) || !err.message.includes('cache-miss')) throw err;
        // The worker also forgets what it computed for a clip whose audio is
        // replaced or removed: this group is dropped as above, since a retry
        // would ask for the part the clip had, and draw a clip that is gone.
        if (this.clips.get(first.clipId) !== clip) return !this.renderQueued;
        // Concurrent computes can LRU-evict the FFT entry between computeFFT
        // resolving and renderChunks executing (16-entry cache). Recompute once
        // instead of surfacing a viewport-error for a transient race (#558).
        if (retried) throw err;
        console.warn(
          '[dawcore-spectrogram] FFT cache entry evicted between compute and render — retrying group once'
        );
      }
    }
  }

  /** False when a canvas of the group, or the clip's audio, was replaced meanwhile. */
  protected async renderGroupOnce(
    group: CanvasEntry[],
    generation: number,
    viewport: ViewportState,
    entry: ClipEntry
  ): Promise<boolean> {
    const first = group[0];
    // Read once: the clip can get another part while the FFT runs.
    const clip = { ...entry, ...first.part };
    // Read once too; a change of them starts a new generation.
    const settings = this.trackSettings.get(first.trackId);
    const config = trackSpectrogramConfig(this.config, settings?.config);
    const fftSize = config.fftSize ?? SPECTROGRAM_DEFAULTS.fftSize;
    // `globalPixelOffset` is TIMELINE-absolute (viewport classification needs
    // scroll-pixel space), but file-space sample math needs CLIP-RELATIVE
    // pixels — chunk k starts at clip pixel k * MAX_CANVAS_WIDTH by the
    // chunked-canvas layout contract. Mixing the spaces shifts the FFT range
    // by the clip's timeline position (#554).
    const { segments } = first;
    const { paddedStart, paddedEnd } = computePaddedFftRange({
      chunks: group.map((c) => ({ chunkIndex: c.chunkIndex, widthPx: c.widthPx })),
      fftSize,
      offsetSamples: clip.offsetSamples,
      durationSamples: clip.durationSamples,
      samplesPerPixel: viewport.samplesPerPixel,
      bufferSampleRate: clip.sampleRate,
      contextSampleRate: viewport.sampleRate,
      segments,
    });

    const { cacheKey } = await this.pool.computeFFT(
      {
        clipId: first.clipId,
        channelDataArrays: clip.channelData,
        config,
        sampleRate: clip.sampleRate,
        offsetSamples: clip.offsetSamples,
        durationSamples: clip.durationSamples,
        mono: first.mono,
        sampleRange: { start: paddedStart, end: paddedEnd },
      },
      generation
    );
    if (this.generation !== generation || this.disposed) return false;
    // The ids of canvases replaced meanwhile name new ones, which are drawn by
    // the pass their registration queued.
    const current = group.filter((c) => this.canvases.get(c.canvasId) === c);
    if (current.length === 0) return false;
    const pixelOffsets = current.map((c) => c.chunkIndex * MAX_CANVAS_WIDTH);

    // The worker cannot import core, so it is given the sample of each column.
    const sampleAt = segments && segmentSampleAt(segments, clip);
    const columnSamples =
      sampleAt &&
      current.map(({ widthPx }, i) =>
        Float64Array.from({ length: widthPx }, (_, x) => sampleAt(pixelOffsets[i] + x))
      );
    const colorLUT = this.colorLUT.get(settings?.colorMap ?? this.colorMap);
    await this.pool.renderChunks(
      {
        cacheKey,
        canvasIds: current.map((c) => c.canvasId),
        canvasWidths: current.map((c) => c.widthPx),
        globalPixelOffsets: pixelOffsets,
        columnSamples,
        canvasHeight: first.heightPx,
        devicePixelRatio: this.devicePixelRatio,
        samplesPerPixel: viewport.samplesPerPixel,
        contextSampleRate: viewport.sampleRate,
        colorLUT,
        frequencyScale: String(config.frequencyScale ?? SPECTROGRAM_DEFAULTS.frequencyScale),
        minFrequency: config.minFrequency ?? SPECTROGRAM_DEFAULTS.minFrequency,
        maxFrequency: config.maxFrequency ?? clip.sampleRate / 2,
        gainDb: config.gainDb ?? SPECTROGRAM_DEFAULTS.gainDb,
        rangeDb: config.rangeDb ?? SPECTROGRAM_DEFAULTS.rangeDb,
        channelIndex: first.channelIndex,
      },
      generation,
      () => this.reportDrawn(current)
    );
    if (this.generation !== generation) return false;
    // Other audio came while they were drawn: they are drawn again.
    if (this.clips.get(first.clipId) !== entry) return false;
    this.markDone(current);
    return current.length === group.length;
  }

  /** Calls `onDrawn` of the canvases still registered that have not had it called. */
  protected reportDrawn(drawn: readonly CanvasEntry[]): void {
    for (const canvas of drawn) {
      const { onDrawn, canvasId } = canvas;
      if (!onDrawn || this.canvases.get(canvasId) !== canvas) continue;
      canvas.onDrawn = undefined;
      try {
        onDrawn();
      } catch (err) {
        console.warn('[dawcore-spectrogram] onDrawn failed for ' + canvasId + ': ' + String(err));
      }
    }
  }

  protected yieldUntilIdle(): Promise<void> {
    return new Promise((resolve) => {
      if (typeof requestIdleCallback === 'function') {
        requestIdleCallback(() => resolve());
      } else {
        setTimeout(resolve, 0);
      }
    });
  }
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

const channelKey = ({ clipId, channelIndex }: Pick<CanvasEntry, 'clipId' | 'channelIndex'>) =>
  `${channelIndex}-${clipId}`;

/** Where a canvas says that its clip begins on the timeline. */
const originOf = ({ globalPixelOffset, chunkIndex }: CanvasEntry) =>
  globalPixelOffset - chunkIndex * MAX_CANVAS_WIDTH;

function viewportsEqual(a: ViewportState, b: ViewportState): boolean {
  return (
    a.visibleStartPx === b.visibleStartPx &&
    a.visibleEndPx === b.visibleEndPx &&
    a.bufferStartPx === b.bufferStartPx &&
    a.bufferEndPx === b.bufferEndPx &&
    a.samplesPerPixel === b.samplesPerPixel &&
    a.sampleRate === b.sampleRate
  );
}

// Compile-time guard: any future field added to ViewportState must be added
// to viewportsEqual or this `satisfies` check will fail.
const _VIEWPORT_STATE_FIELDS_COVERED_BY_EQUAL = {
  visibleStartPx: true,
  visibleEndPx: true,
  bufferStartPx: true,
  bufferEndPx: true,
  samplesPerPixel: true,
  sampleRate: true,
} satisfies Record<keyof ViewportState, true>;
// Mark as used so noUnusedLocals doesn't complain
void _VIEWPORT_STATE_FIELDS_COVERED_BY_EQUAL;
