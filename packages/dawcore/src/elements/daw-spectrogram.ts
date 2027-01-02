import type { ClipId, ClipSegment, TrackId } from '@waveform-playlist/core';
import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
// The orchestrator's clip-relative sample math assumes chunk k starts at
// clip pixel k * MAX_CANVAS_WIDTH — the constant must be the shared one,
// not a local copy that can drift (#554 layout contract).
import {
  MAX_CANVAS_WIDTH,
  buildSpectrogramCanvasId,
  DEFAULT_WAVE_HEIGHT,
  shownValue,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_SAMPLE_RATE,
  POSITIVE_RULE,
  numberUnder,
  SpectrogramLayers,
  SPECTROGRAM_DRAW_LIMIT_MS,
} from '@waveform-playlist/core';
import { canvasPixels } from '../utils/canvas-pixels';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { segmentsChanged } from '../workers/segments';

interface SpectrogramHost extends HTMLElement {
  _spectrogramRegisterCanvas?: (reg: {
    canvasId: string;
    canvas: OffscreenCanvas;
    clipId: ClipId;
    trackId: TrackId;
    channelIndex: number;
    chunkIndex: number;
    readonly globalPixelOffset: number;
    widthPx: number;
    heightPx: number;
    mono?: boolean;
    segments?: readonly ClipSegment[];
    onDrawn?: () => void;
  }) => void;
  _spectrogramUnregisterCanvas?: (canvasId: string) => void;
}

/**
 * The elements that wait for a frame to register their canvases. The first frame
 * that comes registers those of all: with a callback each, the orchestrator began
 * between two of them, and told that a track was ready by its first clips (#1031).
 */
const unregistered = new Set<DawSpectrogramElement>();

function registerAll(): void {
  for (const element of unregistered) {
    // First: when one throws, the frame of the next goes on with the rest.
    unregistered.delete(element);
    element._registerCanvases();
  }
}

@customElement('daw-spectrogram')
export class DawSpectrogramElement extends LitElement {
  /** The device pixel ratio, followed: a change re-renders the canvases (#998). */
  private _dpr = new DevicePixelRatioController(this);
  @property({ attribute: false }) clipId: ClipId = '';
  @property({ attribute: false }) trackId: TrackId = '';
  @property({ type: Number, attribute: false }) channelIndex = 0;
  /**
   * The clip is drawn with one channel (core's `drawnChannelCount`): the FFT
   * is the mono mix, not this canvas's channel alone. A property only, set by
   * the editor from the number of channels it draws the clip with; a change
   * registers the canvases again.
   */
  @property({ type: Boolean, attribute: false }) mono = false;
  @property({ type: Number, attribute: false }) length = 0;
  @property({ type: Number, attribute: false }) waveHeight = DEFAULT_WAVE_HEIGHT;

  @property({ type: Number, attribute: false, noAccessor: true })
  get samplesPerPixel(): number {
    return this._samplesPerPixel;
  }
  // A number above 0, text read by HTML's float rules as the editor's
  // `samples-per-pixel` reads it ('512' is 512); anything else is ignored.
  set samplesPerPixel(given: number | string) {
    const value = numberUnder(given, POSITIVE_RULE);
    if (value === null) {
      console.warn(
        '[dawcore] daw-spectrogram samplesPerPixel ' + shownValue(given) + ' is invalid — ignored'
      );
      return;
    }
    const old = this._samplesPerPixel;
    this._samplesPerPixel = value;
    this.requestUpdate('samplesPerPixel', old);
  }
  private _samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL;

  @property({ type: Number, attribute: false, noAccessor: true })
  get sampleRate(): number {
    return this._sampleRate;
  }
  set sampleRate(given: number | string) {
    const value = numberUnder(given, POSITIVE_RULE);
    if (value === null) {
      console.warn(
        '[dawcore] daw-spectrogram sampleRate ' + shownValue(given) + ' is invalid — ignored'
      );
      return;
    }
    const old = this._sampleRate;
    this._sampleRate = value;
    this.requestUpdate('sampleRate', old);
  }
  private _sampleRate = DEFAULT_SAMPLE_RATE;

  @property({ type: Number, attribute: false }) clipOffsetSeconds = 0;
  @property({ type: Number, attribute: false }) originX = 0;
  /** The stretches of the clip, each drawn at a zoom of its own: under a tempo
   *  that changes inside it, a second is wider in one than in another. Their
   *  positions are seconds from the clip's start. Omitted: one zoom, the
   *  editor's. Other values register new canvases; a list with the same does not. */
  @property({ attribute: false, hasChanged: segmentsChanged }) segments?: readonly ClipSegment[];

  static styles = css`
    :host {
      display: block;
      position: relative;
      /* A picture that stays while a trimmed clip is drawn anew can be the longer one. */
      overflow: hidden;
      background: var(--daw-spectrogram-background, #000);
    }
    canvas {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      pointer-events: none;
    }
  `;

  /** The picture there is, and the one that stays under it until it is drawn. */
  private _layers: SpectrogramLayers | null = null;
  /** What `_canvases` was made from. */
  private _laidOut: SpectrogramLayers | null = null;
  /** The canvases shown, by layer and chunk. */
  private _canvases: ReadonlyMap<string, HTMLCanvasElement> = new Map();
  /** Where each starts, in pixels from the clip's start: read for every draw of the editor. */
  private _lefts: ReadonlyMap<HTMLCanvasElement, number> = new Map();
  private _registeredCanvasIds: string[] = [];
  /** The layer the registered canvases are of. */
  private _registeredLayer: number | null = null;
  /** The editor the canvases in `_registeredCanvasIds` went to (#1004). */
  private _registeredHost: SpectrogramHost | null = null;
  /** How often it was removed while its canvases were registered: they belong to
   *  the worker now, so put back, the element needs new ones. */
  private _removals = 0;
  private _limit: { layer: number; timer: ReturnType<typeof setTimeout> } | null = null;
  private _warnedNoHost = false;

  /**
   * Walk up to the editor host. `closest('daw-editor')` does NOT cross
   * shadow boundaries — and this element lives inside the editor's shadow
   * DOM — so use getRootNode().host to step out.
   */
  private _findHostEditor(): SpectrogramHost | null {
    const root = this.getRootNode();
    const host = root instanceof ShadowRoot ? root.host : null;
    if (!host) return null;
    if (host.tagName === 'DAW-EDITOR') return host as SpectrogramHost;
    return host.closest('daw-editor') as SpectrogramHost | null;
  }

  willUpdate(): void {
    const part = this._part();
    const layers = this._layers?.show(part) ?? new SpectrogramLayers(part);
    this._layers = layers;
    if (layers === this._laidOut) return;
    this._laidOut = layers;
    const { shown } = layers;
    // Another zoom, height or channel: nothing of the registered canvases stays.
    if (!shown.some(({ layer }) => layer.id === this._registeredLayer)) {
      this._unregisterAllCanvases();
    }
    const lefts = new Map<HTMLCanvasElement, number>();
    this._canvases = new Map(
      shown.flatMap(({ layer, left, chunks }) =>
        chunks.map((chunk) => {
          const key = `${layer.id}-${chunk}`;
          const canvas = this._canvases.get(key) ?? this._makeCanvas(chunk, layer.part.length);
          lefts.set(canvas, left + chunk * MAX_CANVAS_WIDTH);
          canvas.style.left = lefts.get(canvas) + 'px';
          return [key, canvas] as const;
        })
      )
    );
    this._lefts = lefts;
  }

  /** What the clip's picture is of now. The orchestrator reads mono and the segments at registration. */
  private _part(): SpectrogramLayers['part'] {
    const { length, segments } = this;
    return {
      length,
      segments,
      offset: this.clipOffsetSeconds,
      duration: segments?.length
        ? segments[segments.length - 1].end
        : (length * this.samplesPerPixel) / this.sampleRate,
      picture: [
        this._removals,
        this.channelIndex,
        this.mono,
        this.waveHeight,
        this.samplesPerPixel,
        this._dpr.value,
        this.clipId,
      ].join('-'),
    };
  }

  private _makeCanvas(chunk: number, length: number): HTMLCanvasElement {
    const widthPx = Math.min(MAX_CANVAS_WIDTH, length - chunk * MAX_CANVAS_WIDTH);
    const canvas = document.createElement('canvas');
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.width = widthPx + 'px';
    const dpr = this._dpr.value;
    canvas.width = canvasPixels(widthPx, dpr);
    canvas.height = canvasPixels(this.waveHeight, dpr);
    return canvas;
  }

  protected updated(): void {
    this._watchLimit();
    if (this._layers && this._layers.top.id !== this._registeredLayer) {
      unregistered.add(this);
      requestAnimationFrame(registerAll);
    }
  }

  /** Lets go of the old picture when the new one is not drawn in time. */
  private _watchLimit(): void {
    const layer = this._layers?.isWaiting && this.isConnected ? this._layers.top.id : null;
    if (this._limit?.layer === layer) return;
    if (this._limit) clearTimeout(this._limit.timer);
    this._limit =
      layer === null
        ? null
        : {
            layer,
            timer: setTimeout(
              () => this._setLayers((layers) => layers.expired(layer)),
              SPECTROGRAM_DRAW_LIMIT_MS
            ),
          };
  }

  private _setLayers(change: (layers: SpectrogramLayers) => SpectrogramLayers): void {
    if (!this._layers) return;
    const next = change(this._layers);
    if (next === this._layers) return;
    this._layers = next;
    this.requestUpdate();
  }

  /** @internal */
  _registerCanvases(): void {
    // A frame that fires while the element is removed (it registers when put
    // back), or a second frame queued before the first registered the canvases.
    const top = this._layers?.top;
    if (!this.isConnected || !top || top.id === this._registeredLayer) return;
    // Those of the picture that stays for now: the worker is done with them.
    this._unregisterAllCanvases();
    const editor = this._findHostEditor();
    if (!editor || typeof editor._spectrogramRegisterCanvas !== 'function') {
      if (!this._warnedNoHost) {
        this._warnedNoHost = true;
        console.warn(
          '[dawcore] <daw-spectrogram> (clip ' +
            this.clipId +
            ') could not find host <daw-editor>. Canvases will not render. ' +
            'Ensure the element is mounted inside a <daw-editor>.'
        );
      }
      return;
    }

    // Where a canvas is on the timeline, by the tracks: its clip can move (while
    // it is held for that, this is still the old place), and its picture lies
    // beside the clip's start while an edge is held.
    const placeOf = (canvas: HTMLCanvasElement) => this.originX + (this._lefts.get(canvas) ?? 0);
    this._registeredLayer = top.id;
    for (let i = 0; i * MAX_CANVAS_WIDTH < top.part.length; i++) {
      const canvas = this._canvases.get(`${top.id}-${i}`);
      if (!canvas) continue;
      const canvasId = buildSpectrogramCanvasId({
        clipId: this.clipId,
        channelIndex: this.channelIndex,
        chunkIndex: i,
      });
      let offscreen: OffscreenCanvas;
      try {
        offscreen = canvas.transferControlToOffscreen();
      } catch (err) {
        console.warn(
          '[dawcore] daw-spectrogram transferControlToOffscreen failed for ' +
            canvasId +
            ': ' +
            (err instanceof Error ? err.message : String(err))
        );
        continue;
      }
      editor._spectrogramRegisterCanvas({
        canvasId,
        canvas: offscreen,
        clipId: this.clipId,
        trackId: this.trackId,
        channelIndex: this.channelIndex,
        chunkIndex: i,
        get globalPixelOffset() {
          return placeOf(canvas);
        },
        widthPx: parseFloat(canvas.style.width),
        heightPx: this.waveHeight,
        mono: this.mono,
        segments: top.part.segments,
        onDrawn: () =>
          SpectrogramLayers.onScreen(() => this._setLayers((layers) => layers.drawn(top.id, i))),
      });
      this._layers = this._layers!.registered(top.id, i);
      this._registeredCanvasIds.push(canvasId);
      this._registeredHost = editor;
    }
  }

  private _unregisterAllCanvases(): void {
    // The editor they went to, not the one found now: a removed element no
    // longer reaches it through its root node.
    const editor = this._registeredHost;
    if (editor && typeof editor._spectrogramUnregisterCanvas === 'function') {
      for (const id of this._registeredCanvasIds) {
        editor._spectrogramUnregisterCanvas(id);
      }
    }
    this._registeredCanvasIds = [];
    this._registeredHost = null;
    this._registeredLayer = null;
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Put back after a removal (a keyed `repeat` moving an item). Canvases
    // that were transferred are the worker's now, so the update makes new ones
    // (`_removals`) and queues the frame that registers them (none are
    // registered here: the removal unregistered them, and a frame does not
    // register a removed element's).
    this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this._registeredCanvasIds.length > 0) this._removals += 1;
    this._unregisterAllCanvases();
    this._watchLimit();
  }

  render() {
    return html`${[...this._canvases.values()]}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-spectrogram': DawSpectrogramElement;
  }
}
