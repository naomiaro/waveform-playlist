import type { ClipId, ClipSegment, TrackId } from '@waveform-playlist/core';
import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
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
    globalPixelOffset: number;
    widthPx: number;
    heightPx: number;
    mono?: boolean;
    segments?: readonly ClipSegment[];
  }) => void;
  _spectrogramUnregisterCanvas?: (canvasId: string) => void;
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

  private _canvases: HTMLCanvasElement[] = [];
  private _registeredCanvasIds: string[] = [];
  /** The editor the canvases in `_registeredCanvasIds` went to (#1004). */
  private _registeredHost: SpectrogramHost | null = null;
  /** Removed while its canvases were registered: they belong to the worker now, so put back, the element needs new ones. */
  private _canvasesSpent = false;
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

  willUpdate(changed: PropertyValues): void {
    const layoutChanged =
      changed.has('length') ||
      changed.has('waveHeight') ||
      changed.has('samplesPerPixel') ||
      changed.has('clipId') ||
      changed.has('channelIndex') ||
      // The orchestrator reads mono and the segments at registration (new canvases: an OffscreenCanvas transfers once).
      changed.has('mono') ||
      changed.has('segments') ||
      // Reported by DevicePixelRatioController: canvases at the new ratio.
      changed.has('devicePixelRatio');
    if (layoutChanged) {
      this._rebuildChunks();
    }
  }

  private _rebuildChunks(): void {
    this._unregisterAllCanvases();
    this._canvases = [];
    this._canvasesSpent = false;

    if (this.length <= 0) return;

    const chunkCount = Math.ceil(this.length / MAX_CANVAS_WIDTH);
    for (let i = 0; i < chunkCount; i++) {
      const widthPx = Math.min(MAX_CANVAS_WIDTH, this.length - i * MAX_CANVAS_WIDTH);
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.left = i * MAX_CANVAS_WIDTH + 'px';
      canvas.style.width = widthPx + 'px';
      const dpr = this._dpr.value;
      canvas.width = canvasPixels(widthPx, dpr);
      canvas.height = canvasPixels(this.waveHeight, dpr);
      this._canvases.push(canvas);
    }
  }

  protected updated(_changed: PropertyValues): void {
    if (this._registeredCanvasIds.length === 0 && this._canvases.length > 0) {
      requestAnimationFrame(() => this._registerCanvases());
    }
  }

  private _registerCanvases(): void {
    // A frame that fires while the element is removed (it registers when put
    // back), or a second frame queued before the first registered the canvases.
    if (!this.isConnected || this._registeredCanvasIds.length > 0) return;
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

    for (let i = 0; i < this._canvases.length; i++) {
      const canvas = this._canvases[i];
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
        globalPixelOffset: this.originX + i * MAX_CANVAS_WIDTH,
        widthPx: parseFloat(canvas.style.width),
        heightPx: this.waveHeight,
        mono: this.mono,
        segments: this.segments,
      });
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
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Put back after a removal (a keyed `repeat` moving an item). Canvases
    // that were transferred are the worker's now, so make new ones; then
    // updated() queues the frame that registers them (none are registered
    // here: the removal unregistered them, and a frame does not register a
    // removed element's).
    if (this._canvasesSpent) this._rebuildChunks();
    this.requestUpdate();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    if (this._registeredCanvasIds.length > 0) this._canvasesSpent = true;
    this._unregisterAllCanvases();
  }

  render() {
    return html`${this._canvases.map((c) => c)}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-spectrogram': DawSpectrogramElement;
  }
}
