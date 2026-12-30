import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  MAX_CANVAS_WIDTH,
  FORCED_SYSTEM_COLORS,
  computeTimeTicks,
  getVisibleChunkIndices,
  initialVisibleRange,
  DEFAULT_TIMESCALE_HEIGHT,
  RULER_MINOR_TICK_ALPHA,
  rulerTickHeight,
  timeGrid,
} from '@waveform-playlist/core';
import type { MusicalTime, TickType, TimelineAxis } from '@waveform-playlist/core';
import { DEFAULT_AXIS, NO_MUSICAL_TIME } from '../utils/default-axis';
import { getCachedMusicalTicks, songGridOf } from '../utils/musical-tick-cache';
import { labelCharWidth } from '../utils/ruler-label-width';
import { canvasPixels, scaleToCanvas } from '../utils/canvas-pixels';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { ForcedColorsController } from '../controllers/forced-colors-controller';
import { RootFontSizeController } from '../controllers/root-font-size-controller';
import { THEME_DEFAULTS, themeVar } from '../styles/theme';

/** What the ruler draws of a tick, from either tick function. */
interface RulerTick {
  pixel: number;
  type: TickType;
  label?: string;
}

const DEFAULT_RULER_COLOR = THEME_DEFAULTS['--daw-ruler-color'];
/**
 * Every tier's colour in forced colours: a system colour, which a canvas
 * resolves to the forced palette (the browser does not force what a canvas
 * draws, and does force the background behind it).
 */
const FORCED_TICK_COLOR = FORCED_SYSTEM_COLORS.rulerTick;
@customElement('daw-ruler')
export class DawRulerElement extends LitElement {
  /** The device pixel ratio, followed: a change re-renders the canvases (#998). */
  private _dpr = new DevicePixelRatioController(this);
  /** Forced colours, followed: a change redraws the ticks in the system text colour. */
  private _forcedColors = new ForcedColorsController(this);
  /** Where the timeline's places are: the zoom, and what is evenly spaced. */
  @property({ attribute: false }) axis: TimelineAxis = DEFAULT_AXIS;
  /** The song's tempos and time signatures. The axis is made for the same ones. */
  @property({ attribute: false }) musicalTime: MusicalTime = NO_MUSICAL_TIME;
  @property({ type: Number, attribute: false }) duration = 0;
  @property({ type: Number, attribute: false }) rulerHeight = DEFAULT_TIMESCALE_HEIGHT;
  @property({ type: String, attribute: false }) scaleMode: 'temporal' | 'beats' = 'temporal';
  @property({ type: Number, attribute: false }) totalWidth = 0;
  /** First visible pixel: only the chunks in the visible range are drawn. */
  @property({ type: Number, attribute: false }) visibleStart = initialVisibleRange().visibleStart;
  /** End of the visible range (exclusive). */
  @property({ type: Number, attribute: false }) visibleEnd = initialVisibleRange().visibleEnd;

  constructor() {
    super();
    // The root font size, followed: a change spaces the labels again.
    new RootFontSizeController(this);
  }

  /** Width of the whole ruler in pixels. */
  private _widthX = 0;
  /** Indices of the visible chunks. */
  private _chunks: number[] = [];
  /** The ticks of the visible chunks, sorted by pixel. */
  private _ticks: RulerTick[] = [];

  static styles = css`
    :host {
      display: block;
      position: relative;
      background: ${themeVar('--daw-ruler-background')};
    }
    .container {
      position: relative;
      /* The line under the ruler, inside its height, as React's TimeScale draws it. */
      border-bottom: 1px solid ${themeVar('--daw-ruler-color')};
      box-sizing: border-box;
      /* The canvases start 1 px above the container: cut that row wherever the ruler is placed. */
      overflow-y: clip;
    }
    /* Anchored to the bottom, as React's TimeScale: the ticks end on the bottom line. */
    canvas {
      position: absolute;
      bottom: 0;
    }
    .label {
      position: absolute;
      /* Kept equal to LABEL_FONT_REM in utils/ruler-label-width.ts. */
      font-size: 0.7rem;
      line-height: 1;
      white-space: nowrap;
      color: ${themeVar('--daw-ruler-color')};
      top: 1px;
    }
    .label.major {
      font-weight: bold;
    }
    .label.minor {
      color: var(
        --daw-ruler-minor-label-color,
        color-mix(in srgb, ${themeVar('--daw-ruler-color')} 75%, transparent)
      );
    }
  `;

  willUpdate() {
    this._widthX = this._computeWidth();
    this._chunks = getVisibleChunkIndices(
      this._widthX,
      MAX_CANVAS_WIDTH,
      this.visibleStart,
      this.visibleEnd
    );
    this._ticks = this._computeTicks();
  }

  /**
   * Temporal: the larger of the natural duration and the drawn width, so the
   * ticks run across the whole timeline drawn past the audio (#851). Beats:
   * the drawn width.
   */
  private _computeWidth(): number {
    if (this.scaleMode === 'beats') return this.totalWidth;
    return Math.ceil(Math.max(this.totalWidth, this.axis.pixelAtSeconds(this.duration)));
  }

  /** The ticks of the visible chunks, in one call over their range. */
  private _computeTicks(): RulerTick[] {
    if (this._chunks.length === 0) return [];
    const first = this._chunks[0];
    const last = this._chunks[this._chunks.length - 1];
    const startPixel = first * MAX_CANVAS_WIDTH;
    const endPixel = Math.min(this._widthX, (last + 1) * MAX_CANVAS_WIDTH);
    const charWidth = labelCharWidth();
    if (this.scaleMode === 'beats') {
      return getCachedMusicalTicks({
        ...songGridOf(this.musicalTime, this.axis),
        startPixel,
        endPixel,
        labelCharWidth: charWidth,
      }).ticks;
    }
    return computeTimeTicks({
      ...timeGrid(this.musicalTime, this.axis),
      width: this._widthX,
      startPixel,
      endPixel,
      labelCharWidth: charWidth,
    });
  }

  render() {
    if (this._chunks.length === 0) return html``;
    const widthX = this._widthX;
    const dpr = this._dpr.value;
    const labels = this._ticks.filter((t) => t.label);

    // Visual only: the labels repeat what the canvases draw, so a screen
    // reader's virtual cursor does not read them.
    return html`
      <div
        class="container"
        aria-hidden="true"
        style="width: ${widthX}px; height: ${this.rulerHeight}px;"
      >
        ${this._chunks.map((i) => {
          const width = Math.min(MAX_CANVAS_WIDTH, widthX - i * MAX_CANVAS_WIDTH);
          return html`
            <canvas
              data-index=${i}
              width=${canvasPixels(width, dpr)}
              height=${canvasPixels(this.rulerHeight, dpr)}
              style="left: ${i * MAX_CANVAS_WIDTH}px; width: ${width}px; height: ${this
                .rulerHeight}px;"
            ></canvas>
          `;
        })}
        ${labels.map(
          (t) =>
            html`<span
              class="label ${t.type === 'major' ? 'major' : 'minor'}"
              style="left: ${t.pixel + 2}px;"
              >${t.label}</span
            >`
        )}
      </div>
    `;
  }

  updated() {
    this._drawTicks();
  }

  private _drawTicks() {
    const canvases = this.shadowRoot?.querySelectorAll('canvas');
    if (!canvases) return;

    const style = getComputedStyle(this);
    const forced = this._forcedColors.active;
    const rulerColor = forced
      ? FORCED_TICK_COLOR
      : style.getPropertyValue('--daw-ruler-color').trim() || DEFAULT_RULER_COLOR;
    const minorTickColor = forced
      ? FORCED_TICK_COLOR
      : style.getPropertyValue('--daw-ruler-minor-tick-color').trim();

    for (const canvas of canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      const chunkLeft = Number(canvas.dataset.index) * MAX_CANVAS_WIDTH;
      const canvasWidth = Math.min(MAX_CANVAS_WIDTH, this._widthX - chunkLeft);
      const chunkTicks = this._ticks.filter(
        (t) => t.pixel >= chunkLeft && t.pixel < chunkLeft + canvasWidth
      );

      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      scaleToCanvas(ctx, canvas, canvasWidth, this.rulerHeight);
      ctx.lineWidth = 1;

      // The major ticks, in the ruler colour.
      ctx.globalAlpha = 1;
      ctx.strokeStyle = rulerColor;
      this._strokeTicks(ctx, chunkTicks, chunkLeft, (type) => type === 'major');

      // Minor and minorMinor ticks: their own colour, else the ruler colour
      // faded; in forced colours the system text colour, solid.
      ctx.strokeStyle = minorTickColor || rulerColor;
      ctx.globalAlpha = minorTickColor ? 1 : RULER_MINOR_TICK_ALPHA;
      this._strokeTicks(ctx, chunkTicks, chunkLeft, (type) => type !== 'major');
      ctx.globalAlpha = 1;
    }
  }

  /** Strokes the ticks `include` accepts, from the bottom of the chunk. */
  private _strokeTicks(
    ctx: CanvasRenderingContext2D,
    ticks: RulerTick[],
    chunkLeft: number,
    include: (type: TickType) => boolean
  ) {
    const h = this.rulerHeight;
    for (const tick of ticks) {
      if (!include(tick.type)) continue;
      const x = tick.pixel - chunkLeft + 0.5;
      const tickH = rulerTickHeight(tick.type, h);
      ctx.beginPath();
      ctx.moveTo(x, h);
      ctx.lineTo(x, h - tickH);
      ctx.stroke();
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-ruler': DawRulerElement;
  }
}
