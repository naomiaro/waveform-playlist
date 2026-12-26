import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import type { ClipSegment, MidiNoteData } from '@waveform-playlist/core';
import {
  MAX_CANVAS_WIDTH,
  FORCED_SYSTEM_COLORS,
  addBarToPath,
  getVisibleChunkIndices,
  initialVisibleRange,
  segmentPixel,
  DEFAULT_WAVE_HEIGHT,
  DEFAULT_SAMPLE_RATE,
  DEFAULT_SAMPLES_PER_PIXEL,
  POSITIVE_RULE,
} from '@waveform-playlist/core';
import { canvasPixels, scaleToCanvas } from '../utils/canvas-pixels';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { ForcedColorsController } from '../controllers/forced-colors-controller';
import { ATTRIBUTE_TEXT, drawnNumber } from '../utils/html-numbers';
import { CANVAS_THEME_DEFAULTS, themeVar } from '../styles/theme';
import { segmentsChanged } from '../workers/segments';
import type { DrawnNumberSpec } from '../utils/html-numbers';

/** Drawn numbers (#980): an invalid value draws the default, with a warning. */
const SAMPLES_PER_PIXEL: DrawnNumberSpec = {
  element: 'daw-piano-roll',
  attribute: 'samples-per-pixel',
  fallback: DEFAULT_SAMPLES_PER_PIXEL,
  rule: POSITIVE_RULE,
};
const SAMPLE_RATE: DrawnNumberSpec = {
  element: 'daw-piano-roll',
  attribute: 'sample-rate',
  fallback: DEFAULT_SAMPLE_RATE,
  rule: POSITIVE_RULE,
};

/** Layout/data properties that require a full redraw when changed. */
const LAYOUT_PROPS = new Set([
  'length',
  'waveHeight',
  'samplesPerPixel',
  'sampleRate',
  'clipOffsetSeconds',
  'midiNotes',
  'segments',
]);

@customElement('daw-piano-roll')
export class DawPianoRollElement extends LitElement {
  /** The device pixel ratio, followed: a change re-renders the canvases (#998). */
  private _dpr = new DevicePixelRatioController(this);
  /** Forced colours, followed: a change redraws the notes in the system text colour (#1140). */
  private _forcedColors = new ForcedColorsController(this);
  @property({ attribute: false }) midiNotes: readonly MidiNoteData[] = [];
  @property({ type: Number, attribute: false }) length = 0;
  @property({ type: Number, attribute: false }) waveHeight = DEFAULT_WAVE_HEIGHT;
  @property({ attribute: 'samples-per-pixel', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get samplesPerPixel(): number {
    return this._samplesPerPixel;
  }
  set samplesPerPixel(given: number | string | null) {
    const old = this._samplesPerPixel;
    this._samplesPerPixel = drawnNumber(given, SAMPLES_PER_PIXEL);
    this.requestUpdate('samplesPerPixel', old);
  }
  private _samplesPerPixel = DEFAULT_SAMPLES_PER_PIXEL;

  @property({ attribute: 'sample-rate', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get sampleRate(): number {
    return this._sampleRate;
  }
  set sampleRate(given: number | string | null) {
    const old = this._sampleRate;
    this._sampleRate = drawnNumber(given, SAMPLE_RATE);
    this.requestUpdate('sampleRate', old);
  }
  private _sampleRate = DEFAULT_SAMPLE_RATE;
  @property({ type: Number, attribute: false }) clipOffsetSeconds = 0;
  /** The stretches of the clip, each drawn at a zoom of its own: under a tempo
   *  that changes inside it, a second is wider in one than in another. Their
   *  positions are seconds from the clip's start. Omitted: one zoom, of
   *  `samplesPerPixel` and `sampleRate`. A list with the same values draws nothing new. */
  @property({ attribute: false, hasChanged: segmentsChanged }) segments?: readonly ClipSegment[];
  /** Visible viewport start in pixels (relative to timeline origin). */
  @property({ type: Number, attribute: false }) visibleStart = initialVisibleRange().visibleStart;
  /** Visible viewport end in pixels (relative to timeline origin). */
  @property({ type: Number, attribute: false }) visibleEnd = initialVisibleRange().visibleEnd;
  /** This element's left offset on the timeline (for viewport intersection). */
  @property({ type: Number, attribute: false }) originX = 0;
  @property({ type: Boolean, reflect: true }) selected = false;

  static styles = css`
    :host {
      display: block;
      position: relative;
    }
    .container {
      position: relative;
      background: ${themeVar('--daw-piano-roll-background')};
    }
    :host([selected]) .container {
      background: ${themeVar('--daw-piano-roll-selected-background')};
    }
    canvas {
      position: absolute;
      top: 0;
      image-rendering: pixelated;
      image-rendering: crisp-edges;
    }
  `;

  private _rafHandle: number | null = null;

  private _scheduleDraw() {
    if (this._rafHandle !== null) return;
    this._rafHandle = requestAnimationFrame(() => {
      this._rafHandle = null;
      this._draw();
    });
  }

  /**
   * A selection changes the background, a stylesheet rule, and no note, so it
   * draws nothing. (The followed pixel ratio and forced colours name their
   * changes too, so one in the same update as a selection is seen.)
   */
  willUpdate(changed: PropertyValues) {
    if (changed.size === 1 && changed.has('selected')) return;
    this._scheduleDraw();
  }

  updated(changedProperties: Map<string, unknown>) {
    // Layout/data changes: willUpdate already scheduled a draw — nothing extra needed.
    const needsFullDraw = [...changedProperties.keys()].some((key) => LAYOUT_PROPS.has(key));
    if (needsFullDraw) return;
    // Viewport-only changes: new canvases may have mounted; schedule a draw so they get painted.
    if (
      changedProperties.has('visibleStart') ||
      changedProperties.has('visibleEnd') ||
      changedProperties.has('originX')
    ) {
      this._scheduleDraw();
    }
  }

  private _getPitchRange(): { minMidi: number; maxMidi: number } {
    if (this.midiNotes.length === 0) return { minMidi: 0, maxMidi: 127 };
    let min = 127;
    let max = 0;
    for (const note of this.midiNotes) {
      if (note.midi < min) min = note.midi;
      if (note.midi > max) max = note.midi;
    }
    return {
      minMidi: Math.max(0, min - 1),
      maxMidi: Math.min(127, max + 1),
    };
  }

  private _getNoteColor(): string {
    // A canvas keeps its own colours in forced colours: the notes are drawn
    // in a system colour, which resolves to the forced palette (#1140).
    if (this._forcedColors.active) return FORCED_SYSTEM_COLORS.pianoRollNote;
    const cs = getComputedStyle(this);
    return (
      cs.getPropertyValue('--daw-piano-roll-note-color').trim() ||
      CANVAS_THEME_DEFAULTS['--daw-piano-roll-note-color']
    );
  }

  /** The notes of the part the clip plays, and the pixels of the clip they fill. */
  private _placedNotes(): { note: MidiNoteData; left: number; width: number }[] {
    const { segments, midiNotes, clipOffsetSeconds } = this;
    const pixelsPerSecond = this.sampleRate / this.samplesPerPixel;
    const pixelAt = segments && segmentPixel(segments);
    const clipEnd = segments ? (segments[segments.length - 1]?.end ?? 0) : Infinity;
    return midiNotes.flatMap((note) => {
      const start = note.time - clipOffsetSeconds;
      const end = start + note.duration;
      // By time: a note is at least 2 pixels wide, also one that ends before the clip.
      if (end <= 0 || start >= clipEnd) return [];
      const left = pixelAt ? pixelAt(start) : start * pixelsPerSecond;
      const width = pixelAt ? pixelAt(end) - left : note.duration * pixelsPerSecond;
      return [{ note, left, width: Math.max(2, width) }];
    });
  }

  private _draw() {
    if (!this.shadowRoot) return;
    const canvases = this.shadowRoot.querySelectorAll('canvas');
    if (canvases.length === 0) return;

    const { minMidi, maxMidi } = this._getPitchRange();
    const noteRange = maxMidi - minMidi + 1;
    const noteHeight = Math.max(2, this.waveHeight / noteRange);
    const notes = this._placedNotes();
    const color = this._getNoteColor();
    // Velocity is shown as opacity, but not in forced colours, where a faded
    // note would fall under 3:1 against the forced page colour.
    const forced = this._forcedColors.active;

    for (const canvas of canvases) {
      // Read data-index (matching daw-waveform pattern)
      const chunkIdx = Number((canvas as HTMLCanvasElement).dataset.index);
      const chunkPixelStart = chunkIdx * MAX_CANVAS_WIDTH;
      const canvasWidth = Math.min(this.length - chunkPixelStart, MAX_CANVAS_WIDTH);

      const ctx = (canvas as HTMLCanvasElement).getContext('2d');
      if (!ctx) continue;

      ctx.resetTransform();
      ctx.clearRect(
        0,
        0,
        (canvas as HTMLCanvasElement).width,
        (canvas as HTMLCanvasElement).height
      );
      ctx.imageSmoothingEnabled = false;
      scaleToCanvas(ctx, canvas as HTMLCanvasElement, canvasWidth, this.waveHeight);

      for (const { note, left, width } of notes) {
        const x = left - chunkPixelStart;
        if (x + width <= 0 || x >= canvasWidth) continue;

        const y = ((maxMidi - note.midi) / noteRange) * this.waveHeight;

        const alpha = forced ? 1 : 0.3 + note.velocity * 0.7;
        ctx.fillStyle = color;
        ctx.globalAlpha = alpha;

        // Square corners where the canvas has no roundRect.
        ctx.beginPath();
        addBarToPath(ctx, { x, y, width, height: noteHeight }, 1);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
  }

  connectedCallback() {
    super.connectedCallback();
    // Reschedule draw if a RAF was pending during disconnect/reconnect cycle
    this._scheduleDraw();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    if (this._rafHandle !== null) {
      cancelAnimationFrame(this._rafHandle);
      this._rafHandle = null;
    }
  }

  render() {
    if (this.length <= 0)
      return html`<div class="container" style="width: 0; height: ${this.waveHeight}px;"></div>`;
    const dpr = this._dpr.value;
    const visibleIndices = getVisibleChunkIndices(
      this.length,
      MAX_CANVAS_WIDTH,
      this.visibleStart,
      this.visibleEnd,
      this.originX
    );
    // Wrap canvases in a .container div with explicit width/height,
    // matching daw-waveform's container pattern. Background is on .container (not :host)
    // so it has the correct measurable size.
    return html`
      <div
        class="container"
        aria-hidden="true"
        style="width: ${this.length}px; height: ${this.waveHeight}px;"
      >
        ${visibleIndices.map((i) => {
          const chunkLeft = i * MAX_CANVAS_WIDTH;
          const chunkWidth = Math.min(this.length - chunkLeft, MAX_CANVAS_WIDTH);
          // Use data-index (not data-chunk-idx) to match daw-waveform pattern
          return html`<canvas
            data-index=${i}
            width=${canvasPixels(chunkWidth, dpr)}
            height=${canvasPixels(this.waveHeight, dpr)}
            style="left: ${chunkLeft}px; width: ${chunkWidth}px; height: ${this.waveHeight}px;"
          ></canvas>`;
        })}
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-piano-roll': DawPianoRollElement;
  }
}
