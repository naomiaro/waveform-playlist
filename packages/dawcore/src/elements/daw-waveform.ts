import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import type { Peaks, Bits, BarRect, SampleLine } from '@waveform-playlist/core';
import {
  MAX_CANVAS_WIDTH,
  FORCED_SYSTEM_COLORS,
  SAMPLE_LINE_STYLE,
  getVisibleChunkIndices,
  initialVisibleRange,
  addBarToPath,
  addSampleLineToPath,
  aggregatePeaks,
  barStep,
  scalePeakByGain,
  sampleLineZoom,
  calculateBarRects,
  DEFAULT_WAVE_HEIGHT,
  DEFAULT_BAR_WIDTH,
  DEFAULT_BAR_GAP,
} from '@waveform-playlist/core';
import { canvasPixels, scaleToCanvas } from '../utils/canvas-pixels';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { ForcedColorsController } from '../controllers/forced-colors-controller';
import { THEME_DEFAULTS } from '../styles/theme';

/** A segment mapping a peak-index range to a pixel range within the waveform. */
export interface WaveformSegment {
  /** Start position in the peaks array (fractional index). */
  peakStart: number;
  /** End position in the peaks array (fractional index). */
  peakEnd: number;
  /** Start pixel position within the waveform. */
  pixelStart: number;
  /** End pixel position within the waveform. */
  pixelEnd: number;
}

/** A canvas stays with its chunk: a scroll draws only the new ones. */
const chunkKey = (index: number) => index;

/** Layout/data properties that require a full redraw when changed. */
const LAYOUT_PROPS = new Set([
  'length',
  'waveHeight',
  'barWidth',
  'barGap',
  'roundedBars',
  'segments',
  'gain',
  'lineSamplesPerPixel',
  // Not a declared property: DevicePixelRatioController reports a change of
  // the ratio under this name. The canvases are resized, which clears them.
  'devicePixelRatio',
  // Not a declared property either: ForcedColorsController reports a change
  // of forced colours under this name. Every bar is drawn in another colour.
  'forcedColors',
]);

/**
 * Group dirty peak indices by canvas chunk. Returns bar-pixel-aligned
 * min/max positions per chunk for correct clearRect coordinates,
 * including when barWidth > 1 or barGap > 0.
 */
function groupDirtyByChunk(
  dirtyPixels: Set<number>,
  step: number,
  barWidth: number
): Map<number, { min: number; max: number }> {
  const dirtyByChunk = new Map<number, { min: number; max: number }>();
  const mark = (chunkIdx: number, barPixel: number) => {
    const existing = dirtyByChunk.get(chunkIdx);
    if (existing) {
      dirtyByChunk.set(chunkIdx, {
        min: Math.min(existing.min, barPixel),
        max: Math.max(existing.max, barPixel),
      });
    } else {
      dirtyByChunk.set(chunkIdx, { min: barPixel, max: barPixel });
    }
  };
  for (const peakIdx of dirtyPixels) {
    // Map peak index to its bar's global pixel position
    const barPixel = Math.floor(peakIdx / step) * step;
    const chunkIdx = Math.floor(barPixel / MAX_CANVAS_WIDTH);
    mark(chunkIdx, barPixel);
    // A bar straddling the chunk boundary (barWidth+barGap not dividing
    // MAX_CANVAS_WIDTH) has pixels on the NEXT canvas too — mark that chunk
    // dirty for the same bar, or its clipped remainder is a permanent 1-2px
    // gap at every boundary. _drawChunk's loop is global-indexed, so the
    // next chunk draws the bar at a negative local x.
    // The bar's last pixel, also for a fractional barWidth that reaches a
    // fraction of a pixel into the next chunk.
    const endChunkIdx = Math.floor((Math.ceil(barPixel + barWidth) - 1) / MAX_CANVAS_WIDTH);
    if (endChunkIdx !== chunkIdx) {
      mark(endChunkIdx, barPixel);
    }
  }
  return dirtyByChunk;
}

/** The bars of a canvas chunk, for a redraw of all `peakCount` peaks. As
 *  `groupDirtyByChunk` gives for every index, without listing them. */
function wholeChunk(
  chunkIdx: number,
  peakCount: number,
  step: number,
  barWidth: number
): { min: number; max: number } | undefined {
  const start = chunkIdx * MAX_CANVAS_WIDTH;
  const lastBar = Math.floor((peakCount - 1) / step) * step;
  let min = Math.ceil(start / step) * step;
  // The bar before it can reach into this chunk.
  if (min >= step && Math.ceil(min - step + barWidth) > start) min -= step;
  const max = Math.min(lastBar, Math.floor((start + MAX_CANVAS_WIDTH - 1) / step) * step);
  return min <= max ? { min, max } : undefined;
}

/** The pixels of each canvas chunk that a line through changed samples crosses:
 *  from the sample before each to the one after it, and the line's width. */
function groupDirtyLineByChunk(
  dirtySamples: Set<number>,
  samplesPerPixel: number
): Map<number, { start: number; end: number }> {
  const byChunk = new Map<number, { start: number; end: number }>();
  const { lineWidth } = SAMPLE_LINE_STYLE;
  for (const sample of dirtySamples) {
    const start = Math.max(0, (sample - 1) / samplesPerPixel - lineWidth);
    const end = (sample + 1) / samplesPerPixel + lineWidth;
    const last = Math.floor(end / MAX_CANVAS_WIDTH);
    for (let chunk = Math.floor(start / MAX_CANVAS_WIDTH); chunk <= last; chunk++) {
      const marked = byChunk.get(chunk);
      byChunk.set(chunk, {
        start: Math.min(marked?.start ?? start, start),
        end: Math.max(marked?.end ?? end, end),
      });
    }
  }
  return byChunk;
}

@customElement('daw-waveform')
export class DawWaveformElement extends LitElement {
  /** The device pixel ratio, followed: a change re-renders the canvases (#998). */
  private _dpr = new DevicePixelRatioController(this);
  /** Forced colours, followed: a change redraws the bars in the system text colour (#1140). */
  private _forcedColors = new ForcedColorsController(this);
  private _peaks: Peaks = new Int16Array(0);
  private _dirtyPixels: Set<number> = new Set();
  /** Every peak is to be drawn. A flag: a long clip zoomed in has millions (#1262). */
  private _allDirty = false;
  private _drawScheduled = false;
  private _rafId = 0;
  /** Chunks that came into view, to be drawn whole. */
  private _newChunks: Set<number> = new Set();
  /** Chunk indices visible in the last draw pass — used to detect new chunks on scroll. */
  private _drawnChunks: Set<number> = new Set();

  /** The colour of what is on the canvases. */
  private _drawnColor = '';

  /**
   * Set again with the same array, it draws nothing: Lit sets it at every render
   * of the editor, a scroll step too. An array changed in place is drawn with
   * `updatePeaks`.
   */
  set peaks(value: Peaks) {
    if (value === this._peaks) {
      this._scheduleDraw(); // the page can have changed the colour
      return;
    }
    this._peaks = value;
    this._markAllDirty();
    this.requestUpdate();
  }

  get peaks(): Peaks {
    return this._peaks;
  }

  /**
   * Replace the internal peaks reference without marking all dirty.
   * Use with updatePeaks() for incremental recording updates where
   * appendPeaks() returns a new array but only the tail changed.
   */
  setPeaksQuiet(value: Peaks) {
    this._peaks = value;
  }

  get bits(): Bits {
    return this._peaks instanceof Int8Array ? 8 : 16;
  }

  @property({ type: Number, attribute: false }) length = 0;
  @property({ type: Number, attribute: false }) waveHeight = DEFAULT_WAVE_HEIGHT;
  @property({ type: Number, attribute: false }) barWidth = DEFAULT_BAR_WIDTH;
  @property({ type: Number, attribute: false }) barGap = DEFAULT_BAR_GAP;
  /** Draw bars with pill-shaped rounded caps (radius barWidth/2). */
  @property({ type: Boolean, attribute: false }) roundedBars = false;
  /** Linear gain applied to the DRAWN bars (clamped to the channel height).
   *  Display-only — peaks are untouched, so changing it never regenerates
   *  them. The editor feeds it a clip's gain under `gain-scaled-waveforms`. */
  @property({ type: Number, attribute: false }) gain = 1;
  /** `PeakData.lineSamplesPerPixel` of the peaks: each pair is one sample, and
   *  this many fill a pixel. They are drawn as a line through the samples, and
   *  the bar options do not apply. With `segments` each segment has a zoom of
   *  its own, and those farther out are drawn as bars. Omitted: bars. */
  @property({ type: Number, attribute: false }) lineSamplesPerPixel?: number;
  /** Visible viewport start in pixels (relative to timeline origin). */
  @property({ type: Number, attribute: false }) visibleStart = initialVisibleRange().visibleStart;
  /** Visible viewport end in pixels (relative to timeline origin). */
  @property({ type: Number, attribute: false }) visibleEnd = initialVisibleRange().visibleEnd;
  /** This element's left offset on the timeline (for viewport intersection). */
  @property({ type: Number, attribute: false }) originX = 0;
  /** When set, draws per-segment with independent samples-per-pixel ratios. */
  @property({ attribute: false }) segments?: WaveformSegment[];

  static styles = css`
    :host {
      display: block;
      position: relative;
    }
    .container {
      position: relative;
    }
    canvas {
      position: absolute;
      top: 0;
    }
  `;

  private _getVisibleChunkIndices(): number[] {
    return getVisibleChunkIndices(
      this.length,
      MAX_CANVAS_WIDTH,
      this.visibleStart,
      this.visibleEnd,
      this.originX
    );
  }

  /**
   * Mark a range of peak indices as dirty for incremental redraw.
   * The caller must have already updated the underlying peaks array.
   * Does NOT trigger a Lit re-render — bypasses Lit entirely.
   */
  updatePeaks(startIndex: number, endIndex: number) {
    const peakCount = Math.floor(this._peaks.length / 2);
    const clampedStart = Math.max(0, startIndex);
    const clampedEnd = Math.min(peakCount, endIndex);
    for (let i = clampedStart; i < clampedEnd; i++) {
      this._dirtyPixels.add(i);
    }
    this._scheduleDraw();
  }

  private _markAllDirty() {
    if (this._peaks.length > 0) this._allDirty = true;
    this._scheduleDraw();
  }

  private get _isDirty(): boolean {
    return this._allDirty || this._newChunks.size > 0 || this._dirtyPixels.size > 0;
  }

  private _clearDirty() {
    this._allDirty = false;
    this._newChunks.clear();
    this._dirtyPixels.clear();
  }

  private _scheduleDraw() {
    if (!this._drawScheduled) {
      this._drawScheduled = true;
      this._rafId = requestAnimationFrame(() => {
        this._drawScheduled = false;
        this._drawDirty();
      });
    }
  }

  /** The colour of the wave. In forced colours a canvas keeps its own colours: it
   *  is drawn in a system colour, which resolves to the forced palette (#1140). */
  private _waveColor(): string {
    if (this._forcedColors.active) return FORCED_SYSTEM_COLORS.waveform;
    const color = getComputedStyle(this).getPropertyValue('--daw-wave-color').trim();
    return color || THEME_DEFAULTS['--daw-wave-color'];
  }

  private _drawDirty() {
    const waveColor = this._waveColor();
    // The chunks drawn before are never left in another colour than a new one.
    if (this._drawnColor && waveColor !== this._drawnColor) this._allDirty = true;
    if (!this._isDirty || this.length === 0 || this._peaks.length === 0) {
      this._clearDirty();
      return;
    }

    const canvases = this.shadowRoot?.querySelectorAll('canvas');
    if (!canvases || canvases.length === 0) {
      // Don't clear _dirtyPixels — canvases may appear after Lit renders.
      // connectedCallback or updated() will reschedule the draw.
      return;
    }

    const step = barStep(this.barWidth, this.barGap);
    const halfHeight = this.waveHeight / 2;
    const bits = this.bits;
    this._drawnColor = waveColor;
    this._drawnChunks.clear();
    const isWhole = (chunk: number) => this._allDirty || this._newChunks.has(chunk);

    if (this.segments) {
      // Segment mode: a chunk is drawn whole (segments have variable SPP), and
      // changed peaks can be in any.
      for (const canvas of canvases) {
        const chunkIdx = Number(canvas.dataset.index);
        this._drawnChunks.add(chunkIdx);
        if (this._dirtyPixels.size === 0 && !isWhole(chunkIdx)) continue;
        this._drawSegments(canvas, chunkIdx, halfHeight, bits, waveColor);
      }
    } else if (this.lineSamplesPerPixel !== undefined) {
      const dirtyByChunk = groupDirtyLineByChunk(this._dirtyPixels, this.lineSamplesPerPixel);
      const samples = {
        data: this._peaks,
        bits,
        samplesPerPixel: this.lineSamplesPerPixel,
        halfHeight,
        gain: this.gain,
      };
      for (const canvas of canvases) {
        const chunkIdx = Number(canvas.dataset.index);
        this._drawnChunks.add(chunkIdx);
        const chunkStart = chunkIdx * MAX_CANVAS_WIDTH;
        const range = isWhole(chunkIdx)
          ? { start: chunkStart, end: chunkStart + MAX_CANVAS_WIDTH }
          : dirtyByChunk.get(chunkIdx);
        if (!range) continue;
        this._drawRegion(canvas, chunkIdx, range.start, range.end, waveColor, (ctx, from, to) => {
          const line = { ...samples, x: -chunkStart };
          this._strokeLines(ctx, [line], from - chunkStart, to - chunkStart);
        });
      }
    } else {
      const peakCount = Math.floor(this._peaks.length / 2);
      const dirtyByChunk = groupDirtyByChunk(this._dirtyPixels, step, this.barWidth);
      for (const canvas of canvases) {
        const chunkIdx = Number(canvas.dataset.index);
        this._drawnChunks.add(chunkIdx);
        const range = isWhole(chunkIdx)
          ? wholeChunk(chunkIdx, peakCount, step, this.barWidth)
          : dirtyByChunk.get(chunkIdx);
        if (!range) continue;
        this._drawChunk(canvas, chunkIdx, range, step, halfHeight, bits, waveColor);
      }
    }

    this._clearDirty();
  }

  private _drawChunk(
    canvas: HTMLCanvasElement,
    chunkIdx: number,
    range: { min: number; max: number },
    step: number,
    halfHeight: number,
    bits: Bits,
    waveColor: string
  ) {
    const globalOffset = chunkIdx * MAX_CANVAS_WIDTH;
    // range.min/max are bar-pixel-aligned global positions from groupDirtyByChunk
    const end = range.max + this.barWidth;
    this._drawRegion(canvas, chunkIdx, range.min, end, waveColor, (ctx, regionStart, regionEnd) => {
      // The first bar on the bar grid that reaches into the region.
      const firstBar = Math.floor((regionStart - this.barWidth) / step) * step;

      // Rounded bars batch into one path with a single fill per region draw.
      const barRadius = this.roundedBars ? this.barWidth / 2 : null;
      if (barRadius !== null) ctx.beginPath();

      for (let bar = Math.max(0, firstBar); bar < regionEnd; bar += step) {
        if (bar + this.barWidth <= regionStart) continue;
        const source = aggregatePeaks(this._peaks, bits, bar, bar + step);
        if (!source) continue;
        const peak = scalePeakByGain(source, this.gain);
        const rects = calculateBarRects(
          bar - globalOffset,
          this.barWidth,
          halfHeight,
          peak.min,
          peak.max,
          'normal'
        );
        this._drawBarRects(ctx, rects, barRadius);
      }

      if (barRadius !== null) ctx.fill();
    });
  }

  /** Strokes lines through samples in the fill colour, as one path. */
  private _strokeLines(
    ctx: CanvasRenderingContext2D,
    lines: readonly SampleLine[],
    from: number,
    to: number
  ) {
    ctx.beginPath();
    for (const line of lines) addSampleLineToPath(ctx, line, from, to);
    Object.assign(ctx, SAMPLE_LINE_STYLE, { strokeStyle: ctx.fillStyle });
    ctx.stroke();
  }

  /**
   * Clear a region of a chunk (global pixels) and draw it again: `draw` gets the
   * region as widened to whole device pixels, and is clipped to it.
   */
  private _drawRegion(
    canvas: HTMLCanvasElement,
    chunkIdx: number,
    start: number,
    end: number,
    waveColor: string,
    draw: (ctx: CanvasRenderingContext2D, regionStart: number, regionEnd: number) => void
  ) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const globalOffset = chunkIdx * MAX_CANVAS_WIDTH;
    const canvasWidth = Math.min(MAX_CANVAS_WIDTH, this.length - globalOffset);
    const clearStart = Math.max(0, start - globalOffset);
    const clearEnd = end - globalOffset;

    // The region in device pixels, widened to whole pixels. At a fractional
    // ratio its edges fall inside a pixel: a clear there kept part of what was
    // drawn, and the bars drawn again added to it, so an incremental redraw
    // (a recording) differed from a full draw at every region edge (#998).
    // The whole pixels are cleared, and every bar that reaches into them is
    // drawn again inside a clip to them, as a full draw would build them.
    const scaleX = canvas.width / canvasWidth;
    const left = Math.max(0, Math.floor(clearStart * scaleX));
    const right = Math.min(canvas.width, Math.ceil(clearEnd * scaleX));

    ctx.resetTransform();
    ctx.save();
    ctx.beginPath();
    ctx.rect(left, 0, right - left, canvas.height);
    ctx.clip();
    ctx.clearRect(left, 0, right - left, canvas.height);
    scaleToCanvas(ctx, canvas, canvasWidth, this.waveHeight);
    ctx.fillStyle = waveColor;

    draw(ctx, globalOffset + left / scaleX, globalOffset + right / scaleX);
    ctx.restore();
  }

  /** Draw bar rects: fillRect when radius is null, else add rounded bars to the current path. */
  private _drawBarRects(
    ctx: CanvasRenderingContext2D,
    rects: Array<BarRect>,
    radius: number | null
  ) {
    for (const r of rects) {
      if (radius === null) {
        ctx.fillRect(r.x, r.y, r.width, r.height);
      } else {
        addBarToPath(ctx, r, radius);
      }
    }
  }

  private _drawSegments(
    canvas: HTMLCanvasElement,
    chunkIdx: number,
    halfHeight: number,
    bits: Bits,
    waveColor: string
  ) {
    if (!this.segments) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const globalOffset = chunkIdx * MAX_CANVAS_WIDTH;
    const canvasWidth = Math.min(MAX_CANVAS_WIDTH, this.length - globalOffset);

    ctx.resetTransform();
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    scaleToCanvas(ctx, canvas, canvasWidth, this.waveHeight);
    ctx.fillStyle = waveColor;

    const step = barStep(this.barWidth, this.barGap);
    const barRadius = this.roundedBars ? this.barWidth / 2 : null;
    if (barRadius !== null) ctx.beginPath();

    const isSamples = this.lineSamplesPerPixel !== undefined;
    const lines: SampleLine[] = [];

    for (const seg of this.segments) {
      // Skip segments outside this chunk
      if (seg.pixelEnd <= globalOffset || seg.pixelStart >= globalOffset + canvasWidth) continue;

      const localStart = Math.max(0, seg.pixelStart - globalOffset);
      const localEnd = Math.min(canvasWidth, seg.pixelEnd - globalOffset);
      const segPixelWidth = seg.pixelEnd - seg.pixelStart;
      const segPeakWidth = seg.peakEnd - seg.peakStart;
      if (segPixelWidth <= 0 || segPeakWidth <= 0) continue;

      // Per-segment peaks-per-pixel ratio
      const peaksPerPixel = segPeakWidth / segPixelWidth;

      // Its line ends on the sample where the next segment's starts.
      if (isSamples && sampleLineZoom(1, peaksPerPixel) !== undefined) {
        lines.push({
          data: this._peaks,
          bits,
          x: seg.pixelStart - globalOffset,
          samplesPerPixel: peaksPerPixel,
          halfHeight,
          gain: this.gain,
          start: seg.peakStart,
          end: seg.peakEnd,
        });
        continue;
      }

      for (let px = Math.floor(localStart); px < Math.ceil(localEnd); px += step) {
        // Map this pixel to a peak index range
        const pxInSeg = px + globalOffset - seg.pixelStart;
        const peakPos = seg.peakStart + pxInSeg * peaksPerPixel;
        const peakEnd = peakPos + step * peaksPerPixel;

        const source = aggregatePeaks(this._peaks, bits, Math.floor(peakPos), Math.ceil(peakEnd));
        if (!source) continue;
        const peak = scalePeakByGain(source, this.gain);

        const rects = calculateBarRects(
          px,
          this.barWidth,
          halfHeight,
          peak.min,
          peak.max,
          'normal'
        );
        this._drawBarRects(ctx, rects, barRadius);
      }
    }

    if (barRadius !== null) ctx.fill();
    if (lines.length > 0) this._strokeLines(ctx, lines, 0, canvasWidth);
  }

  connectedCallback() {
    super.connectedCallback();
    // Reschedule draw if dirty pixels survived a disconnect/reconnect cycle
    if (this._isDirty) {
      this._scheduleDraw();
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._drawScheduled) {
      cancelAnimationFrame(this._rafId);
      this._drawScheduled = false;
    }
    // Keep _dirtyPixels — connectedCallback will reschedule if reconnected
  }

  render() {
    const indices = this._getVisibleChunkIndices();
    const dpr = this._dpr.value;

    return html`
      <div
        class="container"
        aria-hidden="true"
        style="width: ${this.length}px; height: ${this.waveHeight}px;"
      >
        ${repeat(indices, chunkKey, (i) => {
          const width = Math.min(MAX_CANVAS_WIDTH, this.length - i * MAX_CANVAS_WIDTH);
          return html`
            <canvas
              data-index=${i}
              width=${canvasPixels(width, dpr)}
              height=${canvasPixels(this.waveHeight, dpr)}
              style="left: ${i * MAX_CANVAS_WIDTH}px; width: ${width}px; height: ${this
                .waveHeight}px;"
            ></canvas>
          `;
        })}
      </div>
    `;
  }

  /** Have the chunks drawn that weren't in the previous frame. */
  private _markNewChunksDirty() {
    if (this._peaks.length > 0) {
      for (const chunk of this._getVisibleChunkIndices()) {
        if (!this._drawnChunks.has(chunk)) this._newChunks.add(chunk);
      }
    }
    if (this._isDirty) {
      this._scheduleDraw();
    }
  }

  updated(changedProperties: Map<string, unknown>) {
    // The canvas of a chunk scrolled out of view is gone, with what was on it.
    const shown = new Set(this._getVisibleChunkIndices());
    this._drawnChunks = new Set([...this._drawnChunks].filter((chunk) => shown.has(chunk)));
    // Layout/data changes require full redraw of all peaks
    const needsFullDirty = [...changedProperties.keys()].some((key) => LAYOUT_PROPS.has(key));
    if (needsFullDirty) {
      this._markAllDirty();
      return;
    }
    // Viewport-only changes: only draw newly visible chunks, skip already-drawn ones
    if (
      changedProperties.has('visibleStart') ||
      changedProperties.has('visibleEnd') ||
      changedProperties.has('originX')
    ) {
      this._markNewChunksDirty();
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-waveform': DawWaveformElement;
  }
}
