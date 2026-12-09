import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { MusicalTick, MeterEntry, BeatStripeRange, TimeTick } from '@waveform-playlist/core';
import {
  MAX_CANVAS_WIDTH,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  FORCED_GRID_MINOR_DASH,
  FORCED_SYSTEM_COLORS,
  beatStripeRanges,
  computeTimeTicks,
  getVisibleChunkIndices,
  initialVisibleRange,
} from '@waveform-playlist/core';
import { getCachedMusicalTicks } from '../utils/musical-tick-cache';
import { labelCharWidth } from '../utils/ruler-label-width';
import { RootFontSizeController } from '../controllers/root-font-size-controller';
import { canvasPixels, scaleToCanvas } from '../utils/canvas-pixels';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { ForcedColorsController } from '../controllers/forced-colors-controller';

const DEFAULT_HIGHLIGHT = 'rgba(255,255,255,0.02)';
const DEFAULT_MAJOR_LINE = 'rgba(255,255,255,0.1)';
const DEFAULT_MINOR_LINE = 'rgba(255,255,255,0.06)';
const SOLID: readonly number[] = [];

/**
 * `<daw-grid>` draws the grid behind the tracks, following `<daw-ruler>`, in
 * the ruler's two modes (`scaleMode`):
 *
 *   - **Lines** at every ruler tick in the visible chunks, full height: major
 *     ticks (bar lines, or every few bars when zoomed out; the labelled time
 *     ticks in time mode) in the major colour, the other ticks in the minor
 *     colour. Time mode reads `samplesPerPixel` and `sampleRate`; beats mode
 *     reads `ticksPerPixel`, `ppqn` and `meterEntries`.
 *   - **Stripes** (beats mode only) on every other beat, counted from each
 *     meter segment's first beat, in segments whose beat is 12 px or more and
 *     under 512 px.
 *
 * Uses chunked 1000px canvases with virtual scrolling (same as daw-waveform).
 * The ticks come from the same range and parameters as the ruler's, so both
 * read one cache entry.
 *
 * CSS custom properties:
 *   --daw-grid-highlight   Beat stripe fill   (default: rgba(255,255,255,0.02))
 *   --daw-grid-major-line  Major line colour  (default: rgba(255,255,255,0.1))
 *   --daw-grid-minor-line  Other line colour  (default: rgba(255,255,255,0.06))
 *
 * In forced colours (a high-contrast theme) these are not read: a canvas keeps
 * its own colours, so every line is drawn in the system grey text colour
 * (`GrayText`), major lines solid and the others dashed, and the stripes,
 * a tint no system colour has, are not drawn (#1140).
 */
@customElement('daw-grid')
export class DawGridElement extends LitElement {
  /** The device pixel ratio, followed: a change re-renders the canvases (#998). */
  private _dpr = new DevicePixelRatioController(this);
  /** Forced colours, followed: a change redraws the lines in a system colour (#1140). */
  private _forcedColors = new ForcedColorsController(this);

  constructor() {
    super();
    // The root font size, followed: the ticks are asked for with the ruler's
    // label width, so the grid shares the ruler's cached entry after a change.
    new RootFontSizeController(this);
  }

  @property({ type: String, attribute: false }) scaleMode: 'temporal' | 'beats' = 'temporal';
  @property({ type: Number, attribute: false }) samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL;
  @property({ type: Number, attribute: false }) sampleRate = DEFAULT_SAMPLE_RATE;
  @property({ type: Number, attribute: false }) ticksPerPixel = 24;
  @property({ attribute: false }) meterEntries: readonly MeterEntry[] = [
    { tick: 0, numerator: 4, denominator: 4 },
  ];
  @property({ type: Number, attribute: false }) ppqn = 960;
  @property({ type: Number, attribute: false }) visibleStart = initialVisibleRange().visibleStart;
  @property({ type: Number, attribute: false }) visibleEnd = initialVisibleRange().visibleEnd;
  @property({ type: Number, attribute: false }) length = 0;
  @property({ type: Number, attribute: false }) height = 200;

  /** Indices of the visible chunks. */
  private _chunks: number[] = [];
  /** The ticks of the visible chunks, sorted by pixel. */
  private _ticks: Array<MusicalTick | TimeTick> = [];
  /** The striped beats reaching into the visible chunks. */
  private _stripes: BeatStripeRange[] = [];

  static styles = css`
    :host {
      display: block;
      position: absolute;
      top: 0;
      left: 0;
      pointer-events: none;
      z-index: 0;
    }
    .container {
      position: relative;
    }
    canvas {
      position: absolute;
      top: 0;
    }
  `;

  willUpdate() {
    this._chunks =
      this.length > 0
        ? getVisibleChunkIndices(this.length, MAX_CANVAS_WIDTH, this.visibleStart, this.visibleEnd)
        : [];
    if (this._chunks.length === 0) {
      this._ticks = [];
      this._stripes = [];
      return;
    }
    // The range `<daw-ruler>` asks for: the visible chunks, end at the width.
    const first = this._chunks[0];
    const last = this._chunks[this._chunks.length - 1];
    const startPixel = first * MAX_CANVAS_WIDTH;
    const endPixel = Math.min(this.length, (last + 1) * MAX_CANVAS_WIDTH);
    if (this.scaleMode === 'temporal') {
      this._ticks = computeTimeTicks({
        samplesPerPixel: this.samplesPerPixel,
        sampleRate: this.sampleRate,
        width: this.length,
        startPixel,
        endPixel,
        labelCharWidth: labelCharWidth(),
      });
      this._stripes = [];
      return;
    }
    const range = {
      meterEntries: this.meterEntries,
      ticksPerPixel: this.ticksPerPixel,
      ppqn: this.ppqn,
      startPixel,
      endPixel,
    };
    this._ticks = getCachedMusicalTicks({ ...range, labelCharWidth: labelCharWidth() }).ticks;
    this._stripes = beatStripeRanges(range);
  }

  render() {
    if (this._chunks.length === 0) return html``;

    const totalWidth = this.length;
    const dpr = this._dpr.value;

    return html`
      <div class="container" style="width: ${totalWidth}px; height: ${this.height}px;">
        ${this._chunks.map((i) => {
          const width = Math.min(MAX_CANVAS_WIDTH, totalWidth - i * MAX_CANVAS_WIDTH);
          return html`
            <canvas
              data-index=${i}
              width=${canvasPixels(width, dpr)}
              height=${canvasPixels(this.height, dpr)}
              style="left: ${i * MAX_CANVAS_WIDTH}px; width: ${width}px; height: ${this.height}px;"
            ></canvas>
          `;
        })}
      </div>
    `;
  }

  updated() {
    this._drawGrid();
  }

  private _drawGrid() {
    const canvases = this.shadowRoot?.querySelectorAll('canvas');
    if (!canvases) return;

    const forced = this._forcedColors.active;
    const style = getComputedStyle(this);
    const highlight = style.getPropertyValue('--daw-grid-highlight').trim() || DEFAULT_HIGHLIGHT;
    const majorLine = forced
      ? FORCED_SYSTEM_COLORS.gridLine
      : style.getPropertyValue('--daw-grid-major-line').trim() || DEFAULT_MAJOR_LINE;
    const minorLine = forced
      ? FORCED_SYSTEM_COLORS.gridLine
      : style.getPropertyValue('--daw-grid-minor-line').trim() || DEFAULT_MINOR_LINE;
    const minorDash = forced ? FORCED_GRID_MINOR_DASH : SOLID;

    for (const canvas of canvases) {
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;

      const chunkLeft = Number(canvas.dataset.index) * MAX_CANVAS_WIDTH;
      const chunkRight = chunkLeft + Math.min(MAX_CANVAS_WIDTH, this.length - chunkLeft);

      ctx.resetTransform();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      scaleToCanvas(ctx, canvas, chunkRight - chunkLeft, this.height);

      // A stripe that starts in the chunk before is drawn from its start; the
      // canvas clips it. None in forced colours.
      ctx.fillStyle = highlight;
      for (const stripe of forced ? [] : this._stripes) {
        if (stripe.end <= chunkLeft || stripe.start >= chunkRight) continue;
        ctx.fillRect(stripe.start - chunkLeft, 0, stripe.end - stripe.start, this.height);
      }

      ctx.lineWidth = 1;
      for (const tick of this._ticks) {
        if (tick.pixel < chunkLeft || tick.pixel >= chunkRight) continue;
        const x = tick.pixel - chunkLeft + 0.5;
        const major = tick.type === 'major';
        ctx.strokeStyle = major ? majorLine : minorLine;
        // Set for every line: the context keeps its dash from the last draw.
        ctx.setLineDash(major ? SOLID : minorDash);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, this.height);
        ctx.stroke();
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-grid': DawGridElement;
  }
}
