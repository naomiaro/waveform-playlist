import type { SpectrogramConfig, ColorMapValue, ClipId, TrackId } from '@waveform-playlist/core';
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
import { clipErrorAction, drawHoldsUpScreen } from './render-rules';
import type { ReportingWorkerApi } from '../worker/createSpectrogramWorker';
import { computePaddedFftRange } from '../computation/fftSampleRange';
import { segmentSampleAt } from '../computation/segmentSamples';
import { ColorLUTCache } from './color-lut-cache';
import { firstGroup, isSameBounds, lookAt } from './draw-order';
import type { CanvasEntry, ClipPart, Look, Tier } from './draw-order';
import type {
  CanvasRegistration,
  ClipRegistration,
  SpectrogramOrchestratorOptions,
  SpectrogramTrackSettings,
  ViewportState,
} from './registrations';
import { isSameScale } from './registrations';
import { classifyViewport } from './viewport-classify';

interface ClipEntry {
  trackId: TrackId;
  channelData: Float32Array[];
  sampleRate: number;
  durationSamples: number;
  offsetSamples: number;
}

/** How long the pass waits for what is on screen to be handed over: a hidden page has no frames. */
const HANDOVER_LIMIT_MS = 100;

export class SpectrogramOrchestrator extends EventTarget {
  protected pool: ReportingWorkerApi;
  protected config: SpectrogramConfig;
  protected colorMap: ColorMapValue;
  protected trackSettings = new Map<TrackId, SpectrogramTrackSettings>();
  protected devicePixelRatio: number;
  protected clips = new Map<ClipId, ClipEntry>();
  protected canvases = new Map<string, CanvasEntry>();
  protected viewport: ViewportState | null = null;
  // The values the bounds had in the latest `setViewport`: the object can be the
  // caller's own, written over before the next call.
  protected viewportValues: ViewportState | null = null;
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
  protected drawing: readonly CanvasEntry[] | null = null;
  protected onShown: (() => void) | null = null;
  // Ends the wait for an idle page.
  protected wake: (() => void) | null = null;
  // Worked out when first asked for after a change of a place, of what is
  // registered or of the bounds: for every draw anew it would grow with the
  // square of the canvases.
  protected look: Look | null = null;
  // The canvases drawn with the look and the zoom there are now, and those with
  // nothing to draw. A pass leaves them out, so that one begun by a move or a
  // scroll goes on where the last one was.
  protected done = new Set<CanvasEntry>();
  // Those of `done` that the browser has: a worker hands a canvas over a while
  // after it has drawn it, and later still when it computes meanwhile.
  protected shown = new Set<CanvasEntry>();
  // Tracks which trackIds have already emitted `viewport-ready` for the
  // current look and view. Cleared when one of them changes (setViewport with a
  // real change, setConfig, setColorMap, setTrackSettings, setDevicePixelRatio)
  // AND in dispose(), not for a move.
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
      this.shown.delete(canvas);
      this.waiting.add(canvas);
    }
    this.look = null;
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
    this.look = null;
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
    this.shown.delete(entry);
    this.look = null;
    const siblings = this.channelCanvases.get(channelKey(entry));
    siblings?.delete(entry);
    if (siblings?.size === 0) this.channelCanvases.delete(channelKey(entry));
    this.pool.unregisterCanvas(canvasId);
  }

  /**
   * What is on screen. Another zoom or rate draws every canvas again. Another
   * range draws none again, and tells of each track again when it is ready. Work
   * that holds up the screen stops, also with the same range: call it after a
   * clip has moved too, and on each scroll event. With getters the order follows
   * a scroll by itself, but a computation under way off screen is stopped only by
   * this call.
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
    const { viewport: old, viewportValues: before } = this;
    const values = { ...state };
    this.look = null;
    if (!old || !before || !isSameScale(before, values)) {
      this.bumpGenerationAndAbortStale();
      this.viewport = state;
      this.viewportValues = values;
      this.scheduleRender();
      return;
    }
    const isSameRange =
      old.visibleStartPx === state.visibleStartPx &&
      old.visibleEndPx === state.visibleEndPx &&
      before.bufferStartPx === values.bufferStartPx &&
      before.bufferEndPx === values.bufferEndPx;
    if (!isSameRange) {
      this.viewport = state;
      this.viewportValues = values;
      this.readyDispatched.clear();
    }
    const isHeldUp = this.putScreenFirst();
    if (isHeldUp || !isSameRange) this.scheduleRender();
    // Elements that follow a move of their own can do so just after this call.
    this.look = null;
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

  /** Starts a new generation for another look or zoom: every canvas is drawn again. */
  protected bumpGenerationAndAbortStale(): void {
    this.readyDispatched.clear();
    this.done.clear();
    // Another set: what the worker hands over from now on can be of the old look.
    this.shown = new Set();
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
    this.onShown?.();
    this.wake?.();
    this.generation += 1;
    this.drawing = null;
    this.pool.abortGeneration(this.generation);
  }

  /** Whether to stop the draw under way for a canvas on screen (`drawHoldsUpScreen`). */
  protected isScreenHeldUp(): boolean {
    if (!this.viewport || !this.drawing) return false;
    const group = this.drawing.filter((c) => this.canvases.get(c.canvasId) === c);
    const { viewport, remaining } = classifyViewport(group, { ...this.viewport });
    return drawHoldsUpScreen({
      isOnScreen: viewport.length > 0,
      isBeyondBuffer: remaining.length > 0,
      isScreenWaiting: this.nextGroup()?.tier === 'viewport',
    });
  }

  /**
   * After a change of what is on screen: stops the draw under way, which is true
   * then, or the wait for an idle page.
   */
  protected putScreenFirst(): boolean {
    const isHeldUp = this.isScreenHeldUp();
    if (isHeldUp) this.abortPass();
    else if (this.wake && this.nextGroup()?.tier !== 'remaining') this.wake();
    return isHeldUp;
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
    this.shown.clear();
    this.look = null;
    this.trackSettings.clear();
    this.viewport = null;
    this.viewportValues = null;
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
      // After all the canvases that register in one task.
      queueMicrotask(() => this.putScreenFirst());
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
    this.look = null;
    const told = new Set<string>();
    let handingOver: readonly CanvasEntry[] = [];

    for (;;) {
      this.reportReady();
      // A listener of the event can change the look, too.
      if (isOver()) return;
      let next = this.nextGroup();
      const isWaitOver = handingOver.every((c) => this.shown.has(c));
      if (next && next.tier !== 'viewport' && (!isWaitOver || next.tier === 'remaining')) {
        if (!isWaitOver) await this.untilHandedOver();
        handingOver = [];
        if (next.tier === 'remaining') await this.yieldUntilIdle();
        if (isOver()) return;
        next = this.nextGroup();
      }
      if (!next) return;
      const { tier, group } = next;
      for (const canvas of group) this.waiting.delete(canvas);
      this.drawing = group;
      if (tier === 'viewport') handingOver = group;
      try {
        const hasNothing = await this.renderGroup(group, generation, this.viewport);
        if (hasNothing && !isOver()) {
          this.markDone(group);
          this.markShown(group);
        }
      } catch (err) {
        if (isOver()) return;
        this.reportFailure(err, group[0], tier, told);
        handingOver = [];
      }
      if (isOver()) return;
      this.drawing = null;
    }
  }

  protected markDone(canvases: readonly CanvasEntry[]): void {
    for (const c of canvases) if (this.canvases.get(c.canvasId) === c) this.done.add(c);
  }

  /** The browser has these canvases, or there is nothing to draw on them. */
  protected markShown(canvases: readonly CanvasEntry[]): void {
    for (const canvas of canvases) {
      if (this.canvases.get(canvas.canvasId) !== canvas) continue;
      this.shown.add(canvas);
      this.look?.awaited.get(canvas.trackId)?.delete(canvas);
    }
    this.onShown?.();
  }

  /**
   * Until the browser has what the worker drew last. The worker hands it over in a
   * frame of its own, for which an FFT begun before would make it wait.
   */
  protected untilHandedOver(): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.onShown?.(), HANDOVER_LIMIT_MS);
      this.onShown = () => {
        clearTimeout(timer);
        this.onShown = null;
        resolve();
      };
    });
  }

  /** What the places say now. */
  protected lookAround(viewport: ViewportState): Look {
    const { visibleStartPx, visibleEndPx, bufferStartPx, bufferEndPx } = viewport;
    const bounds = { visibleStartPx, visibleEndPx, bufferStartPx, bufferEndPx };
    if (this.look && isSameBounds(this.look.bounds, bounds)) return this.look;
    const untold = [...this.canvases.values()].filter((c) => !this.readyDispatched.has(c.trackId));
    return (this.look = lookAt(bounds, { waiting: this.waiting, untold, shown: this.shown }));
  }

  /** The neighbouring chunks of one channel to draw next, and where they are. */
  protected nextGroup(): { tier: Tier; group: CanvasEntry[] } | null {
    if (!this.viewport) return null;
    return firstGroup(this.lookAround(this.viewport), this.waiting, this.clips);
  }

  /**
   * Tells of each track once per look and view: when its canvases on screen are
   * shown, or with none there, those of the buffer.
   */
  protected reportReady(): void {
    const { generation, viewport } = this;
    if (!viewport) return;
    const look = this.lookAround(viewport);
    for (const [trackId, awaited] of look.awaited) {
      if (awaited.size > 0) continue;
      look.awaited.delete(trackId);
      this.readyDispatched.add(trackId);
      this.dispatchEvent(new CustomEvent('viewport-ready', { detail: { trackId, generation } }));
      // A listener changed the look or the zoom: another pass tells of the tracks.
      if (this.generation !== generation) return;
      // Or the range, or what is registered.
      if (this.look !== look) return this.reportReady();
    }
  }

  /**
   * The rest of the clip is left in this pass; the other clips go on. Told of
   * once per track and pass (`told`), on screen or in the buffer, and beyond it.
   */
  protected reportFailure(
    err: unknown,
    { clipId, trackId }: CanvasEntry,
    tier: Tier,
    told: Set<string>
  ): void {
    const { generation } = this;
    for (const canvas of this.waiting) if (canvas.clipId === clipId) this.waiting.delete(canvas);
    const error = err instanceof Error ? err : new Error(String(err));
    const key = `${tier === 'remaining'}-${trackId}`;
    if (told.has(key)) return;
    told.add(key);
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
   * Renders one group. Returns true when there is nothing to draw for it, now or
   * later: its clip has no audio, or the draw was dropped because the audio went
   * and no other pass is queued. `registerClip` queues one for a clip registered
   * again meanwhile that still has canvases (#928), and so does the registration
   * of canvases that replace others while their FFT runs.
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
        return !isWhole && !this.renderQueued;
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
    const { shown } = this;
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
      () => {
        // Of another look or other audio by now: these canvases are drawn again.
        if (this.shown === shown && this.clips.get(first.clipId) === entry) {
          this.markShown(current);
          this.reportReady();
        }
        this.reportDrawn(current);
      }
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

  protected async yieldUntilIdle(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.wake = resolve;
      if (typeof requestIdleCallback === 'function') requestIdleCallback(() => resolve());
      else setTimeout(resolve, 0);
    });
    this.wake = null;
  }
}

const channelKey = ({ clipId, channelIndex }: Pick<CanvasEntry, 'clipId' | 'channelIndex'>) =>
  `${channelIndex}-${clipId}`;

/** Where a canvas says that its clip begins on the timeline. */
const originOf = ({ globalPixelOffset, chunkIndex }: CanvasEntry) =>
  globalPixelOffset - chunkIndex * MAX_CANVAS_WIDTH;
