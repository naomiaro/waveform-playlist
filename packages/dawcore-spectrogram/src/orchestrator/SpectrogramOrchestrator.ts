import type { ClipId, ColorMapValue, SpectrogramConfig, TrackId } from '@waveform-playlist/core';
import {
  DEFAULT_SPECTROGRAM_COLOR_MAP,
  isPositiveFinite,
  shownValue,
} from '@waveform-playlist/core';
import { MAX_CACHED_FFTS } from '../computation/workerLimits';
import { SpectrogramAbortError } from '../worker';
import type { ReportingWorkerApi } from '../worker/createSpectrogramWorker';
import { createReportingWorkerPool } from '../worker/createSpectrogramWorkerPool';
import { CanvasRegistry, type CanvasEntry } from './canvas-registry';
import { ClipRegistry, type SharedAudio } from './clip-registry';
import { ColorLUTCache } from './color-lut-cache';
import { byKey, firstGroup, holdsUpScreen, isUpToDate, lookAt } from './draw-order';
import type { Look } from './draw-order';
import { drawRequest, fftRequest, workOf, WORK_AT_ONCE, type GroupSource } from './group-requests';
import type {
  CanvasRegistration,
  ClipRegistration,
  SpectrogramOrchestratorOptions,
  SpectrogramTrackSettings,
  ViewportState,
} from './registrations';
import { isSameScale } from './registrations';
import { TrackStyles } from './track-styles';
import { tierOf, type Tier } from './viewport-tiers';

/** What a canvas is drawn with: once that is something else, it is drawn again. */
interface Picture {
  /** None: there was nothing to draw. */
  readonly audio: SharedAudio | undefined;
  /** The `key` of its track's style. */
  readonly style: string;
  readonly mono: boolean;
  /** Another one for another zoom, rate or pixel ratio. */
  readonly scale: object;
}

/** Neighbouring chunks drawn together, and where they are. */
interface NextGroup {
  readonly tier: Tier;
  readonly group: readonly CanvasEntry[];
}

/** One of the draws under way. */
interface Drawing {
  readonly group: readonly CanvasEntry[];
  readonly picture: Picture;
}

/**
 * How many small groups go to the worker at once. Each has to be in its cache until it
 * is drawn; half of that is as fast as all of it.
 */
const GROUPS_AT_ONCE = MAX_CACHED_FFTS / 2;

/** How long the pass waits for what is on screen to be handed over: a hidden page has no frames. */
const HANDOVER_LIMIT_MS = 100;

export class SpectrogramOrchestrator extends EventTarget {
  protected pool: ReportingWorkerApi;
  protected clips = new ClipRegistry();
  protected canvases = new CanvasRegistry();
  protected styles: TrackStyles;
  protected devicePixelRatio: number;
  protected scale: object = {};
  protected viewport: ViewportState | null = null;
  // The values the bounds had in the latest `setViewport`: the object can be the
  // caller's own, written over before the next call.
  protected viewportValues: ViewportState | null = null;
  protected generation = 0;
  // The `generation` of the events: it goes up with each new look, and a draw that
  // has nothing to do with that goes on.
  protected version = 0;
  protected colorLUT = new ColorLUTCache();
  protected disposed = false;
  protected renderInFlight = false;
  protected renderQueued = false;
  protected isLookQueued = false;
  // The canvases the pass under way has still to begin, and those it draws now.
  protected waiting = new Set<CanvasEntry>();
  protected drawing: readonly Drawing[] = [];
  // Ends the wait for the browser to have what is drawn, and that for an idle page.
  protected onShown: (() => void) | null = null;
  protected wake: (() => void) | null = null;
  // Worked out when first asked for after a change of a place, of what is
  // registered or of the bounds: for every draw anew it would grow with the
  // square of the canvases.
  protected look: Look | null = null;
  // The canvases drawn, and those with nothing to draw, with what they were drawn
  // with. A pass leaves them out for as long as that is what they would be drawn
  // with now.
  protected done = new Map<CanvasEntry, Picture>();
  // The canvases whose draw failed, with what they were to be drawn with: nothing tries
  // that again but the next pass, and something else is tried at once.
  protected failed = new Map<CanvasEntry, Picture>();
  // Those of `done` that the browser has: a worker hands a canvas over a while
  // after it has drawn it, and later still when it computes meanwhile.
  protected shown = new Set<CanvasEntry>();
  // The tracks told of by `viewport-ready`, each with the style it had then. Once
  // for each look and view: a render that a late canvas starts tells of no other
  // track again, and a move of a clip of none.
  protected told = new Map<TrackId, string>();

  constructor(opts: SpectrogramOrchestratorOptions) {
    super();
    const poolSize = opts.workerPoolSize ?? 2;
    this.pool = createReportingWorkerPool(opts.workerFactory, poolSize);
    this.styles = new TrackStyles(opts.config, opts.colorMap ?? DEFAULT_SPECTROGRAM_COLOR_MAP);
    this.devicePixelRatio =
      opts.devicePixelRatio ?? (typeof window !== 'undefined' ? window.devicePixelRatio : 1);
  }

  /**
   * A clip and the part of its audio it plays, for the canvases that name no part
   * of their own. Call it again for every change of the clip, or at every look at
   * the clips: what is the same does nothing. Under another `audio` its canvases are
   * drawn again. With another part of the same audio, as while it is trimmed, the
   * canvases there are keep the part they were laid out for: to draw the new one,
   * unregister them and register new ones. A canvas can come before its clip: it
   * waits for the audio.
   */
  registerClip(reg: ClipRegistration): void {
    if (this.disposed) return;
    const { clipId, offsetSamples, durationSamples } = reg;
    if (
      !(Number.isFinite(offsetSamples) && offsetSamples >= 0 && isPositiveFinite(durationSamples))
    ) {
      console.warn(
        '[dawcore-spectrogram] registerClip: invalid part of clip ' +
          clipId +
          ' (offsetSamples ' +
          shownValue(offsetSamples) +
          ', durationSamples ' +
          shownValue(durationSamples) +
          '), ignored'
      );
      return;
    }
    const change = this.clips.add(reg);
    // A canvas of it can have become one of another number of channels (`mono`).
    if (!change) return this.drawOutdated(this.canvases.ofClip(clipId));
    const { before, now, newChannels, unused } = change;
    if (newChannels) this.pool.registerAudioData(now.audio.key, [...newChannels], reg.sampleRate);
    if (unused) this.pool.unregisterAudioData(unused.key);
    const canvases = this.canvases.ofClip(clipId);
    const keptPart = before?.audio === now.audio ? before : undefined;
    for (const canvas of canvases) {
      canvas.keptPart = keptPart && (canvas.keptPart ?? keptPart);
    }
    this.drawOutdated(canvases);
  }

  unregisterClip(clipId: ClipId): void {
    if (this.disposed) return;
    if (!this.clips.get(clipId)) {
      console.warn('[dawcore-spectrogram] unregisterClip: unknown clip ' + clipId);
      return;
    }
    const unused = this.clips.remove(clipId);
    if (unused) this.pool.unregisterAudioData(unused.key);
  }

  /** The ids of the clips registered now. */
  registeredClipIds(): ClipId[] {
    return this.clips.ids();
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
    const replaced = this.canvases.get(reg.canvasId);
    if (replaced) this.forget(replaced);
    this.waiting.add(this.canvases.add(reg));
    this.pool.registerCanvas(reg.canvasId, reg.canvas);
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
    this.forget(entry);
    this.pool.unregisterCanvas(canvasId);
    if (this.drawing.length > 0) this.putScreenFirstSoon();
  }

  hasCanvas(canvasId: string): boolean {
    return this.canvases.get(canvasId) !== undefined;
  }

  protected forget(entry: CanvasEntry): void {
    this.canvases.remove(entry);
    this.waiting.delete(entry);
    this.failed.delete(entry);
    const wasDone = this.done.delete(entry);
    const wasShown = this.shown.delete(entry);
    if (wasDone && !wasShown) this.onShown?.();
    this.look = null;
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
      this.viewport = state;
      this.viewportValues = values;
      this.drawAllAgain();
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
      this.told.clear();
    }
    const isHeldUp = this.putScreenFirst();
    if (isHeldUp || !isSameRange) this.scheduleRender();
    // Elements that follow a move of their own can do so just after this call.
    this.look = null;
  }

  /** The config of every track, for the fields a track does not give itself (`setTrackSettings`). */
  setConfig(config: SpectrogramConfig): void {
    if (!this.disposed && this.styles.setConfig(config)) this.followLook();
  }

  /** The colour map of every track without one of its own (`setTrackSettings`). */
  setColorMap(colorMap: ColorMapValue): void {
    if (!this.disposed && this.styles.setColorMap(colorMap)) this.followLook();
  }

  /**
   * A track's own config and colour map, in place of those it had. What it
   * leaves out comes from `setConfig` and `setColorMap`; `null` takes its own
   * away. Can be called before the track has a canvas, and is kept until then.
   */
  setTrackSettings(trackId: TrackId, settings: SpectrogramTrackSettings | null): void {
    if (!this.disposed && this.styles.setOwn(trackId, settings)) this.followLook();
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
    this.drawAllAgain();
  }

  /** For another zoom, rate or pixel ratio: every canvas is drawn again. */
  protected drawAllAgain(): void {
    this.scale = {};
    this.version += 1;
    this.told.clear();
    this.abortPass();
    this.drawOutdated();
    this.scheduleRender();
  }

  /** Draws the tracks that look different now again, and those alone. */
  protected followLook(): void {
    this.version += 1;
    this.look = null;
    this.drawOutdated();
    this.scheduleRender();
  }

  /** What a canvas would be drawn with now. */
  protected pictureOf({ clipId, trackId, mono }: CanvasEntry): Picture {
    const audio = this.clips.get(clipId)?.audio;
    return { audio, mono, style: this.styles.of(trackId).key, scale: this.scale };
  }

  /** A canvas whose clip is gone goes with it, and keeps what it shows until then. */
  protected isOutdated(canvas: CanvasEntry, picture: Picture): boolean {
    const clip = this.clips.get(canvas.clipId);
    return (
      clip !== undefined &&
      this.canvases.has(canvas) &&
      (picture.audio !== clip.audio ||
        picture.scale !== this.scale ||
        picture.mono !== canvas.mono ||
        picture.style !== this.styles.of(canvas.trackId).key)
    );
  }

  /** Those of the canvases drawn, failed or being drawn with something else wait again. */
  protected drawOutdated(canvases: Iterable<CanvasEntry> = this.done.keys()): void {
    let isAnyOutdated = false;
    for (const canvas of canvases) {
      const picture = this.done.get(canvas) ?? this.failed.get(canvas);
      if (!picture || !this.isOutdated(canvas, picture)) continue;
      isAnyOutdated = true;
      this.failed.delete(canvas);
      this.done.delete(canvas);
      this.shown.delete(canvas);
      this.waiting.add(canvas);
      this.told.delete(canvas.trackId);
    }
    const isStale = this.drawing.some(({ group, picture }) =>
      group.some((c) => this.isOutdated(c, picture))
    );
    if (isStale) this.abortPass();
    if (!isAnyOutdated && !isStale) return;
    this.look = null;
    this.onShown?.();
    this.scheduleRender();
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
    this.drawing = [];
    this.pool.abortGeneration(this.generation);
  }

  /** After all the canvases that come or go in one task. */
  protected putScreenFirstSoon(): void {
    if (this.isLookQueued) return;
    this.isLookQueued = true;
    queueMicrotask(() => {
      this.isLookQueued = false;
      if (this.putScreenFirst()) this.scheduleRender();
    });
  }

  /**
   * After a change of what is on screen: stops the draw under way when it holds up
   * the screen, which is true then, or the wait for an idle page.
   */
  protected putScreenFirst(): boolean {
    const { viewport, drawing } = this;
    if (!viewport) return false;
    if (drawing.length > 0) {
      const tiers = drawing
        .flatMap(({ group }) => group)
        .filter((c) => this.canvases.has(c))
        .map((c) => tierOf(c, c.viewBounds?.() ?? viewport));
      if (!holdsUpScreen(tiers, this.nextGroup()?.tier === 'viewport')) return false;
      this.abortPass();
      return true;
    }
    if (this.wake && this.nextGroup()?.tier !== 'remaining') this.wake();
    return false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.onShown?.();
    this.wake?.();
    this.clips.clear();
    this.canvases.clear();
    this.styles.clear();
    this.waiting.clear();
    this.drawing = [];
    this.done.clear();
    this.failed.clear();
    this.shown.clear();
    this.told.clear();
    this.look = null;
    this.viewport = null;
    this.viewportValues = null;
    this.colorLUT.clear();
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
      this.putScreenFirstSoon();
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
    this.waiting = new Set(this.canvases.all().filter((c) => !this.done.has(c)));
    this.failed.clear();
    this.look = null;
    const reported = new Set<string>();
    let handingOver: readonly CanvasEntry[] = [];

    for (;;) {
      this.reportReady();
      // A listener of the event can change the look, too.
      if (isOver()) return;
      let next = this.nextGroup();
      const isWaitOver = handingOver.every((c) => this.shown.has(c) || !this.canvases.has(c));
      if (next && next.tier !== 'viewport' && (!isWaitOver || next.tier === 'remaining')) {
        if (!isWaitOver) await this.untilHandedOver();
        handingOver = [];
        if (next.tier === 'remaining') await this.yieldUntilIdle();
        if (isOver()) return;
        next = this.nextGroup();
      }
      if (!next) return;
      const { tier } = next;
      const { viewport } = this;
      this.drawing = this.takeGroups(next, viewport);
      if (tier === 'viewport') handingOver = this.drawing.flatMap(({ group }) => group);
      await Promise.all(
        this.drawing.map((drawing) =>
          this.drawGroup(drawing, generation, viewport).catch((err) => {
            this.reportFailure(err, drawing, tier, reported);
            handingOver = handingOver.filter((c) => !drawing.group.includes(c));
          })
        )
      );
      if (isOver()) return;
      this.drawing = [];
    }
  }

  /**
   * The group to draw next, and small ones that come after it in the same tier. All
   * together they are little work (`WORK_AT_ONCE`): they are drawn when the last of them
   * is computed, and what comes on screen meanwhile waits for them.
   */
  protected takeGroups(first: NextGroup, viewport: ViewportState): Drawing[] {
    const drawings: Drawing[] = [];
    let work = 0;
    for (let next: NextGroup | null = first; next?.tier === first.tier; next = this.nextGroup()) {
      const { group } = next;
      const source = this.sourceOf(group, viewport);
      work += source ? workOf(fftRequest(group, source)) : 0;
      if (drawings.length > 0 && work > WORK_AT_ONCE) break;
      for (const canvas of group) this.waiting.delete(canvas);
      drawings.push({ group, picture: this.pictureOf(group[0]) });
      if (drawings.length === GROUPS_AT_ONCE) break;
    }
    return drawings;
  }

  protected markDone(canvases: readonly CanvasEntry[], picture: Picture): void {
    for (const c of canvases) if (this.canvases.has(c)) this.done.set(c, picture);
  }

  /** The browser has these canvases, or there is nothing to draw on them. */
  protected markShown(canvases: readonly CanvasEntry[]): void {
    for (const canvas of canvases) {
      if (!this.canvases.has(canvas)) continue;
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
    if (this.look && isUpToDate(this.look, viewport)) return this.look;
    const untold = this.canvases
      .all()
      .filter(({ trackId }) => this.told.get(trackId) !== this.styles.of(trackId).key);
    return (this.look = lookAt(viewport, { waiting: this.waiting, untold, shown: this.shown }));
  }

  /** The neighbouring chunks of a clip to draw next, and where they are. */
  protected nextGroup(): NextGroup | null {
    if (!this.viewport) return null;
    return firstGroup(this.lookAround(this.viewport), this.waiting, (id) => this.clips.get(id));
  }

  /**
   * Tells of each track once per look and view: when its canvases on screen are
   * shown, or with none there, those of the buffer.
   */
  protected reportReady(): void {
    const { generation, version, viewport } = this;
    if (!viewport) return;
    const look = this.lookAround(viewport);
    for (const [trackId, awaited] of look.awaited) {
      if (awaited.size > 0) continue;
      look.awaited.delete(trackId);
      this.told.set(trackId, this.styles.of(trackId).key);
      this.dispatchEvent(
        new CustomEvent('viewport-ready', { detail: { trackId, generation: version } })
      );
      // A listener changed the zoom: another pass tells of the tracks.
      if (this.generation !== generation) return;
      // Or the look, the range or what is registered.
      if (this.look !== look) return this.reportReady();
    }
  }

  /**
   * The rest of the clip is left in this pass; the other clips go on. Told of
   * once per track and pass (`told`), on screen or in the buffer, and beyond it.
   */
  protected reportFailure(
    err: unknown,
    { group, picture }: Drawing,
    tier: Tier,
    told: Set<string>
  ): void {
    const { version: generation } = this;
    const [{ clipId, trackId }] = group;
    for (const canvas of this.canvases.ofClip(clipId)) {
      if (this.waiting.delete(canvas)) this.failed.set(canvas, this.pictureOf(canvas));
      else if (group.includes(canvas)) this.failed.set(canvas, picture);
    }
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
   * Draws one group. For a clip without audio (yet, or any more) there is nothing to
   * draw, and nothing to wait for: once the audio comes it is drawn (`registerClip`).
   * The same for a canvas of a channel that is not drawn.
   */
  protected async drawGroup(
    { group, picture }: Drawing,
    generation: number,
    viewport: ViewportState
  ): Promise<void> {
    const [first] = group;
    const clip = this.clips.get(first.clipId);
    const channelCount = !clip ? 0 : first.mono ? 1 : clip.audio.channelCount;
    const [drawn, blank] = [true, false].map((isDrawn) =>
      group.filter((c) => c.channelIndex < channelCount === isDrawn)
    );
    if (clip && drawn.length > 0) {
      await this.drawWithRetry(drawn, { picture, viewport }, generation);
    }
    if (this.generation !== generation || this.disposed) return;
    const nothing = this.clips.get(first.clipId) ? blank : group;
    this.markDone(nothing, picture);
    this.markShown(nothing);
  }

  /** Two tries at most. An error of a clip that is gone is none. */
  protected async drawWithRetry(
    group: readonly CanvasEntry[],
    from: { picture: Picture; viewport: ViewportState },
    generation: number
  ): Promise<void> {
    for (let retried = false; ; retried = true) {
      try {
        return await this.drawOnce(group, from, generation);
      } catch (err) {
        if (this.generation !== generation || this.disposed) return;
        // The worker drops a computation, and what it has computed, when the clip's
        // audio goes: the rest of the pass still draws (#928).
        if (err instanceof SpectrogramAbortError) return;
        if (!this.clips.get(group[0].clipId)) return;
        // Concurrent computes can LRU-evict the FFT entry between computeFFT
        // resolving and renderChunks executing (`MAX_CACHED_FFTS`). Recompute once
        // instead of surfacing a viewport-error for a transient race (#558).
        if (retried || !(err instanceof Error) || !err.message.includes('cache-miss')) throw err;
        console.warn(
          '[dawcore-spectrogram] FFT cache entry evicted between compute and render — retrying group once'
        );
      }
    }
  }

  /** What the group is drawn from now; nothing for a clip without audio. */
  protected sourceOf(
    [{ clipId, ownPart, keptPart, trackId }]: readonly CanvasEntry[],
    viewport: ViewportState
  ): GroupSource | undefined {
    const clip = this.clips.get(clipId);
    if (!clip) return undefined;
    const { offsetSamples, durationSamples } = ownPart ?? keptPart ?? clip;
    return {
      clip: { ...clip, offsetSamples, durationSamples },
      style: this.styles.of(trackId),
      viewport,
    };
  }

  protected async drawOnce(
    group: readonly CanvasEntry[],
    { picture, viewport }: { picture: Picture; viewport: ViewportState },
    generation: number
  ): Promise<void> {
    // Read once: the clip can get another part while the FFT runs, and another
    // style starts a new generation.
    const source = this.sourceOf(group, viewport);
    if (!source) return;
    const { cacheKey } = await this.pool.computeFFT(fftRequest(group, source), generation);
    if (this.generation !== generation || this.disposed) return;
    // The ids of canvases replaced meanwhile name new ones, which are drawn by
    // the pass their registration queued.
    const canvases = group.filter((c) => this.canvases.has(c));
    const request = {
      cacheKey,
      colorLUT: this.colorLUT.get(source.style.colorMap),
      devicePixelRatio: this.devicePixelRatio,
    };
    const notShown = new Set(canvases);
    await Promise.all(
      [...byKey(canvases, (c) => c.channelIndex).values()].map((ofChannel) =>
        this.pool.renderChunks(drawRequest(ofChannel, source, request), generation, () => {
          // Drawn with something else by now: these canvases are drawn again.
          this.markShown(ofChannel.filter((c) => !this.isOutdated(c, picture)));
          this.reportReady();
          for (const canvas of ofChannel) notShown.delete(canvas);
          // The channels of a clip change together.
          if (notShown.size === 0) this.reportDrawn(canvases);
        })
      )
    );
    // Of a pass stopped meanwhile: what is still to look like this is not drawn again.
    const isLate = this.generation !== generation;
    const wanted = canvases.filter((c) => !this.isOutdated(c, picture));
    this.markDone(isLate ? wanted : canvases, picture);
    // One can have been shown while it was to look otherwise for a moment.
    this.markShown(wanted.filter((c) => !notShown.has(c)));
  }

  /** Calls `onDrawn` of the canvases still registered that have not had it called. */
  protected reportDrawn(drawn: readonly CanvasEntry[]): void {
    for (const canvas of drawn) {
      const { onDrawn, canvasId } = canvas;
      if (!onDrawn || !this.canvases.has(canvas)) continue;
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
