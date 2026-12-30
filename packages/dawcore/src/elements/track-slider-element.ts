/**
 * The base of `<daw-volume-slider>` and `<daw-pan-slider>`: a word and a
 * readout (`part="label"`, `part="value"`) and a range input
 * (`part="control"`), drawn in two cells. One gesture per slider (#843):
 * the `input` events of one drag or one key press, a held key included,
 * are one undo step.
 */
import { html, css, nothing, unsafeCSS } from 'lit';
import type { PropertyValues } from 'lit';
import { property } from 'lit/decorators.js';
import { live } from 'lit/directives/live.js';
import {
  createMixerGesture,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  SLIDER_TOUCH_ACTION,
  callTextFunction,
  followSliderTouch,
  readableText,
} from '@waveform-playlist/core';
import type { MixerGesture } from '@waveform-playlist/core';
import { TrackControlElement } from './track-control-element';
import { DEFAULT_TRACK_CONTROL_STRINGS } from './track-control-strings';
import { warnOnce } from '../utils/transport-capability';
import { themeVar } from '../styles/theme';
import {
  CONTROL_RING,
  INSET_RING_OFFSET,
  TARGET_SIZE,
  UNAVAILABLE_OPACITY,
} from '../styles/track-button-look';

type Formatter = (value: number) => string;

/** The keys a range input moves its value with. */
const RANGE_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

export abstract class TrackSliderElement extends TrackControlElement {
  protected abstract readonly _key: 'volume' | 'pan';
  protected abstract readonly _min: number;
  /** The value drawn while no track is linked. */
  protected abstract readonly _rest: number;

  /** The visible readout of the value (replaces the editor's and English). */
  @property({ attribute: false }) formatValue?: Formatter;
  /** The spoken value, `aria-valuetext` (replaces the editor's and English). */
  @property({ attribute: false }) formatValueText?: Formatter;

  private readonly _gesture: MixerGesture = createMixerGesture();
  private _detachGesture: (() => void) | null = null;

  static styles = css`
    :host {
      display: flex;
      align-items: center;
      gap: 4px;
      min-height: ${TARGET_SIZE};
      font-size: 9px;
      letter-spacing: 0.5px;
    }
    :host([hidden]) {
      display: none;
    }
    .label-cell {
      display: flex;
      justify-content: space-between;
      gap: 4px;
      flex: 0 1 auto;
      min-width: 50px;
      max-width: 96px;
      /* A solid colour, not an opacity over whatever the page's text is (#493). */
      color: ${themeVar('--daw-controls-text-muted')};
    }
    [part='label'] {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      min-width: 0;
    }
    [part='value'] {
      font-family: 'Courier New', monospace;
      flex-shrink: 0;
    }
    input[type='range'] {
      flex: 1;
      min-width: ${TARGET_SIZE};
      height: ${TARGET_SIZE};
      margin: 0;
      -webkit-appearance: none;
      appearance: none;
      background: transparent;
      cursor: pointer;
      touch-action: ${unsafeCSS(SLIDER_TOUCH_ACTION)};
    }
    /* Inside: two sliders touch, and the strip clips at its edge. */
    input[type='range']:focus-visible {
      outline: ${CONTROL_RING};
      outline-offset: ${INSET_RING_OFFSET};
    }
    /* The track and the thumb are dimmed, not the input: an opacity on it
       would fade the focus ring of an unavailable slider (it keeps focus). */
    input[type='range'][aria-disabled='true'] {
      cursor: default;
    }
    input[type='range'][aria-disabled='true']::-webkit-slider-runnable-track,
    input[type='range'][aria-disabled='true']::-webkit-slider-thumb {
      opacity: ${UNAVAILABLE_OPACITY};
    }
    /* Their own rule: a list naming an unknown pseudo-element is dropped whole. */
    input[type='range'][aria-disabled='true']::-moz-range-track,
    input[type='range'][aria-disabled='true']::-moz-range-thumb {
      opacity: ${UNAVAILABLE_OPACITY};
    }
    input[type='range']::-webkit-slider-runnable-track {
      height: 3px;
      background: ${themeVar('--daw-controls-slider-track')};
      border-radius: 2px;
    }
    input[type='range']::-webkit-slider-thumb {
      -webkit-appearance: none;
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: ${themeVar('--daw-controls-slider-thumb')};
      margin-top: -4.5px;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    }
    input[type='range']::-moz-range-track {
      height: 3px;
      background: ${themeVar('--daw-controls-slider-track')};
      border-radius: 2px;
      border: none;
    }
    input[type='range']::-moz-range-thumb {
      width: 12px;
      height: 12px;
      border-radius: 50%;
      background: ${themeVar('--daw-controls-slider-thumb')};
      border: none;
      box-shadow: 0 1px 3px rgba(0, 0, 0, 0.4);
    }
    /* Forced colours would paint the track and the thumb, both backgrounds,
       in the page colour (#1149): core's system colours instead. !important:
       after the opt-out a page's ::part(control) rule would show. */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      input[type='range'] {
        forced-color-adjust: none !important;
        background: transparent !important;
      }
      input[type='range']::-webkit-slider-runnable-track {
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.sliderTrack)} !important;
      }
      input[type='range']::-moz-range-track {
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.sliderTrack)} !important;
      }
      input[type='range']::-webkit-slider-thumb {
        box-sizing: content-box;
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.sliderThumb)} !important;
        border: 2px solid Canvas !important;
        margin-top: -6.5px;
        box-shadow: none !important;
      }
      input[type='range']::-moz-range-thumb {
        box-sizing: content-box;
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.sliderThumb)} !important;
        border: 2px solid Canvas !important;
        box-shadow: none !important;
      }
      /* The opt-out keeps the browser's focus ring in its own colour:
         core's focus-ring colour instead, as React's sliders. */
      input[type='range']:focus-visible {
        outline: 2px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)} !important;
      }
      /* The focused thumb's ring is Highlight, as in the React editor. */
      input[type='range']:focus::-webkit-slider-thumb {
        border-color: Highlight !important;
      }
      input[type='range']:focus::-moz-range-thumb {
        border-color: Highlight !important;
      }
    }
  `;

  connectedCallback(): void {
    super.connectedCallback();
    // A reconnect: the input is still in the shadow root (firstUpdated attaches the first time).
    if (this.hasUpdated) this._attachGesture();
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this._detachGesture?.();
    this._detachGesture = null;
  }

  protected firstUpdated(changed: PropertyValues): void {
    super.firstUpdated(changed);
    this._attachGesture();
  }

  private _attachGesture(): void {
    this._detachGesture?.();
    const range = this.renderRoot.querySelector<HTMLInputElement>('input');
    this._detachGesture = range ? this._gesture.attach(range) : null;
  }

  /**
   * Unlinked: the range carries `aria-disabled="true"` and keeps focus
   * (#726), so the element stops what would move it: the keys a range takes
   * (`keydown`, default prevented), a pointer starting a drag (`pointerdown`
   * and `mousedown`, default prevented; the range is focused here, since a
   * prevented `mousedown` would also keep focus from it), and any `input`
   * that still arrives is drawn back to the shown value (`_update` refuses it).
   */
  private _onKeyDown = (e: KeyboardEvent) => {
    if (!this._writable && RANGE_KEYS.has(e.key)) e.preventDefault();
  };

  private _onPointerDown = (e: PointerEvent) => {
    // A scroll that starts on the slider leaves its value as it was (#1293). An
    // unlinked one takes no value: `_onInput` draws the shown one back at once.
    if (this._writable) followSliderTouch(e.currentTarget as HTMLInputElement, e);
    this._onPress(e);
  };

  private _onPress = (e: Event) => {
    if (this._writable) return;
    e.preventDefault();
    (e.currentTarget as HTMLInputElement).focus();
  };

  private _onInput = (e: Event) => {
    const value = Number((e.target as HTMLInputElement).value);
    if (Number.isFinite(value)) this._update({ [this._key]: value }, this._gesture.id);
    // A refused change must not stay on the input: draw the stored value (live()).
    this.requestUpdate();
  };

  /** The formatters already warned about (the value as set: one warning each). */
  private _warnedFormatters = new Set<unknown>();

  /**
   * An app formatter, guarded: not a function, a throw or a non-string
   * gives the English default, warned once per value set (a render never
   * breaks); an empty or blank text gives it too, with no warning (core's
   * `callTextFunction` and `readableText`, as the React editor's sliders).
   */
  private _format(name: string, fn: unknown, value: number, fallback: Formatter): string {
    const warn = (detail: string) => {
      if (this._warnedFormatters.has(fn)) return;
      this._warnedFormatters.add(fn);
      warnOnce(this, this._problem(name, detail));
    };
    if (typeof fn !== 'function') {
      warn('is not a function');
      return fallback(value);
    }
    return readableText(callTextFunction(fn as Formatter, value, warn)) ?? fallback(value);
  }

  private _problem(name: string, detail: string): string {
    return '[dawcore] <' + this.localName + '>.' + name + ' ' + detail + '; the default is used';
  }

  private get _englishReadout(): Formatter {
    return this._key === 'volume'
      ? DEFAULT_TRACK_CONTROL_STRINGS.formatVolume
      : DEFAULT_TRACK_CONTROL_STRINGS.formatPan;
  }

  private get _englishText(): Formatter {
    return this._key === 'volume'
      ? DEFAULT_TRACK_CONTROL_STRINGS.formatVolumeText
      : DEFAULT_TRACK_CONTROL_STRINGS.formatPanText;
  }

  /** The readout: own `formatValue`, else the editor's (or English). */
  private _readout(value: number): string {
    if (this.formatValue) {
      return this._format('formatValue', this.formatValue, value, this._englishReadout);
    }
    const strings = this._strings;
    return (this._key === 'volume' ? strings.formatVolume : strings.formatPan)(value);
  }

  /**
   * The spoken value: own `formatValueText`; else own `formatValue` (an
   * app's "-6 dB" is never spoken as "50%"); else the editor's text (which
   * is its readout when it gave only that), else English.
   */
  private _valueText(value: number): string {
    if (this.formatValueText) {
      return this._format('formatValueText', this.formatValueText, value, this._englishText);
    }
    if (this.formatValue) {
      return this._format('formatValue', this.formatValue, value, this._englishText);
    }
    const strings = this._strings;
    return (this._key === 'volume' ? strings.formatVolumeText : strings.formatPanText)(value);
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    this._setState('unavailable', !this._writable);
  }

  render() {
    const state = this._state;
    const value = state ? state.mix[this._key] : this._rest;
    return html`<span class="label-cell"
        ><span part="label">${this._visibleWord(this._key)}</span
        ><span part="value">${this._readout(value)}</span></span
      ><input
        part="control"
        type="range"
        min=${this._min}
        max="1"
        step="0.01"
        .value=${live(String(value))}
        aria-label=${this._spokenName(this._key)}
        aria-valuetext=${this._valueText(value)}
        aria-disabled=${this._writable ? nothing : 'true'}
        @keydown=${this._onKeyDown}
        @pointerdown=${this._onPointerDown}
        @mousedown=${this._onPress}
        @input=${this._onInput}
      />`;
  }
}
