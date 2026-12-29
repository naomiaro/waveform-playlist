import { LitElement, html, css, unsafeCSS } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { guard } from 'lit/directives/guard.js';
import type { MusicalTick, MeterChange, BeatStripeRange, TimeTick } from '@waveform-playlist/core';
import {
  meterUnits,
  BEAT_UNITS_PER_QUARTER,
  MAX_CANVAS_WIDTH,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  beatStripeRanges,
  computeTimeTicks,
  getVisibleChunkIndices,
  initialVisibleRange,
} from '@waveform-playlist/core';
import { unitsPerPixel } from '../utils/beat-view';
import { getCachedMusicalTicks } from '../utils/musical-tick-cache';
import { labelCharWidth } from '../utils/ruler-label-width';
import { RootFontSizeController } from '../controllers/root-font-size-controller';

/**
 * `<daw-grid>` draws the grid behind the tracks, following `<daw-ruler>`, in
 * the ruler's two modes (`scaleMode`):
 *
 *   - **Lines** at every ruler tick in the visible chunks, full height: major
 *     ticks (bar lines, or every few bars when zoomed out; the labelled time
 *     ticks in time mode) in the major colour, the other ticks in the minor
 *     colour. Time mode reads `samplesPerPixel` and `sampleRate`; beats mode
 *     reads `ticksPerPixel` and `meterEntries`.
 *   - **Stripes** (beats mode only) on every other beat, counted from each
 *     meter segment's first beat, in segments whose beat is 12 px or more and
 *     under 512 px.
 *
 * Each line is an element 1 CSS px wide (a 0-wide element with a 1 px left
 * border) at its tick's pixel, and each stripe an element over its pixels,
 * under the lines. Only the visible 1000 px chunks are rendered, each a
 * positioned box holding its own lines; a chunk is rebuilt only when the zoom,
 * mode, meter or width changes. The ticks come from the same range and
 * parameters as the ruler's, so both read one cache entry.
 *
 * CSS custom properties:
 *   --daw-grid-highlight   Beat stripe fill   (default: rgba(255,255,255,0.02))
 *   --daw-grid-major-line  Major line colour  (default: rgba(255,255,255,0.1))
 *   --daw-grid-minor-line  Other line colour  (default: rgba(255,255,255,0.06))
 *
 * In forced colours (a high-contrast theme) these are not read: every line is
 * the system grey text colour (`GrayText`), major lines solid and the others
 * dashed, and the stripes, a tint no system colour has, are not drawn.
 */
@customElement('daw-grid')
export class DawGridElement extends LitElement {
  constructor() {
    super();
    // The root font size, followed: the ticks are asked for with the ruler's
    // label width, so the grid shares the ruler's cached entry after a change.
    // The label width moves no tick, so the lines are not rebuilt.
    new RootFontSizeController(this);
  }

  @property({ type: String, attribute: false }) scaleMode: 'temporal' | 'beats' = 'temporal';
  @property({ type: Number, attribute: false }) samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL;
  @property({ type: Number, attribute: false }) sampleRate = DEFAULT_SAMPLE_RATE;
  @property({ type: Number, attribute: false }) ticksPerPixel = 24;
  @property({ attribute: false }) meterEntries: readonly MeterChange[] = [
    { beat: 0, numerator: 4, denominator: 4 },
  ];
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

  // The colours are in these rules, never inline: an inline style would win
  // over the forced-colours rule.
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
      overflow: hidden;
    }
    .chunk,
    .line,
    .stripe {
      position: absolute;
      top: 0;
      bottom: 0;
    }
    .line {
      width: 0;
      border-left: 1px solid var(--daw-grid-minor-line, rgba(255, 255, 255, 0.06));
    }
    .line.major {
      border-left-color: var(--daw-grid-major-line, rgba(255, 255, 255, 0.1));
    }
    .stripe {
      background: var(--daw-grid-highlight, rgba(255, 255, 255, 0.02));
    }
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      :host {
        forced-color-adjust: none;
      }
      .line {
        border-left: 1px dashed ${unsafeCSS(FORCED_SYSTEM_COLORS.gridLine)};
      }
      /* As specific as the major colour rule above, which it must beat. */
      .line.major {
        border-left: 1px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.gridLine)};
      }
      .stripe {
        display: none;
      }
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
      meterEntries: meterUnits(this.meterEntries),
      ticksPerPixel: unitsPerPixel(this),
      ppqn: BEAT_UNITS_PER_QUARTER,
      startPixel,
      endPixel,
    };
    this._ticks = getCachedMusicalTicks({ ...range, labelCharWidth: labelCharWidth() }).ticks;
    this._stripes = beatStripeRanges(range);
  }

  render() {
    if (this._chunks.length === 0) return html``;
    // What a chunk's lines and stripes depend on: a render that changes none
    // of these (a scroll, a height, a root font size) keeps the chunk's elements.
    const inputs = [
      this.scaleMode,
      this.samplesPerPixel,
      this.sampleRate,
      this.ticksPerPixel,
      // By value: the editor derives a new list from its time signature on every render.
      this.meterEntries.map((m) => `${m.beat}:${m.numerator}/${m.denominator}`).join(),
      this.length,
    ];
    return html`
      <div
        class="container"
        aria-hidden="true"
        style="width: ${this.length}px; height: ${this.height}px;"
      >
        ${repeat(
          this._chunks,
          (i) => i,
          (i) => {
            const left = i * MAX_CANVAS_WIDTH;
            const right = Math.min(this.length, left + MAX_CANVAS_WIDTH);
            return html`<div
              class="chunk"
              data-index=${i}
              style="left: ${left}px; width: ${right - left}px;"
            >
              ${guard([...inputs, i], () => this._renderChunk(left, right))}
            </div>`;
          }
        )}
      </div>
    `;
  }

  /** The stripes, then the lines, of the chunk from `left` to `right`, at chunk-local pixels. */
  private _renderChunk(left: number, right: number) {
    const stripes = this._stripes.flatMap((stripe) => {
      // A stripe across a chunk edge is cut at it in both chunks.
      const from = Math.max(stripe.start, left);
      const to = Math.min(stripe.end, right);
      return to > from
        ? [html`<div class="stripe" style="left: ${from - left}px; width: ${to - from}px;"></div>`]
        : [];
    });
    const lines = this._ticks
      .filter((tick) => tick.pixel >= left && tick.pixel < right)
      .map(
        (tick) =>
          html`<div
            class=${tick.type === 'major' ? 'line major' : 'line minor'}
            style="left: ${tick.pixel - left}px;"
          ></div>`
      );
    return html`${stripes}${lines}`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-grid': DawGridElement;
  }
}
