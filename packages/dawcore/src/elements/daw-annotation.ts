import { LitElement, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import type { AnnotationData } from '@waveform-playlist/core';
import {
  ATTRIBUTE_TEXT,
  STRICT_NON_NEGATIVE,
  requestedNumber,
  strictIntegerFrom,
  type DataNumberSpec,
} from '../utils/html-numbers';

const time = (attribute: string): DataNumberSpec => ({
  element: 'daw-annotation',
  attribute,
  fallback: 0,
  rule: STRICT_NON_NEGATIVE,
});
const tick = (attribute: string): DataNumberSpec => ({
  element: 'daw-annotation',
  attribute,
  fallback: null,
  rule: strictIntegerFrom(0),
});
const START = time('start');
const END = time('end');
const START_TICK = tick('start-tick');
const END_TICK = tick('end-tick');

/**
 * Declarative annotation data element. Its text stays a light-DOM child; a
 * shadow root with no slot draws nothing (#976). Its `start`/`end`
 * attributes and text content ARE the single source of truth — the editor's
 * annotation lane and <daw-annotation-list> both derive from them.
 */
@customElement('daw-annotation')
export class DawAnnotationElement extends LitElement {
  /** Start time in seconds. Reflected — attribute writes drive both views.
   *  Only text that is all a number is taken ("12.5", not "12.5s"), as
   *  `<input type=range>` does; an invalid value (not a number, negative) is
   *  ignored with a warning: the start stays where it was and the attribute
   *  keeps the page's text (#980). */
  // hasChanged: every set from code writes the attribute, also one that
  // leaves the value as it was (after a refused "abc", `start = 5` writes "5"),
  // as the tick setters and canvas.height do; a set from the attribute is
  // never reflected back.
  @property({
    noAccessor: true,
    reflect: true,
    useDefault: true,
    hasChanged: () => true,
    converter: ATTRIBUTE_TEXT,
  })
  get start(): number {
    return this._start;
  }
  set start(given: number | string | null) {
    const value = requestedNumber(given, START);
    if (value == null) return;
    const old = this._start;
    this._start = value;
    this.requestUpdate('start', old);
  }
  private _start = 0;

  /** End time in seconds. Reflected; read as `start` is. */
  // hasChanged: every set from code writes the attribute, also one that
  // leaves the value as it was (after a refused "abc", `start = 5` writes "5"),
  // as the tick setters and canvas.height do; a set from the attribute is
  // never reflected back.
  @property({
    noAccessor: true,
    reflect: true,
    useDefault: true,
    hasChanged: () => true,
    converter: ATTRIBUTE_TEXT,
  })
  get end(): number {
    return this._end;
  }
  set end(given: number | string | null) {
    const value = requestedNumber(given, END);
    if (value == null) return;
    const old = this._end;
    this._end = value;
    this.requestUpdate('end', old);
  }
  private _end = 0;

  /** Musical start position (ticks). Authoritative when end-tick is also set —
   * start/end seconds become a derived cache the host editor keeps fresh
   * (clip startTick pattern). A set from code writes the attribute (null
   * removes it). A value that is not a whole number of 0 or more ("480.5" and
   * "480x" too) is ignored with a warning, and keeps the page's text. */
  // Not `reflect`: Lit reflects a getter-backed property's value at the first
  // update, and a null reflected is a removal, so a page's invalid
  // start-tick="abc" was deleted on connect. `useDefault` cannot help with a
  // null default (Lit records `oldValue ?? this[name]`, so the first valid
  // value would become the default). The setter writes the attribute itself,
  // as <daw-track>'s kind tells its attribute sets apart (#976).
  @property({ noAccessor: true, attribute: 'start-tick', converter: ATTRIBUTE_TEXT })
  get startTick(): number | null {
    return this._startTick;
  }
  set startTick(given: number | string | null) {
    const value = requestedNumber(given, START_TICK);
    if (value === undefined) return;
    const old = this._startTick;
    this._startTick = value;
    this.requestUpdate('startTick', old);
    this._writeTickAttribute('start-tick', value);
  }
  private _startTick: number | null = null;

  /** Musical end position (ticks). See startTick. */
  // Written by the setter, not `reflect`: see startTick.
  @property({ noAccessor: true, attribute: 'end-tick', converter: ATTRIBUTE_TEXT })
  get endTick(): number | null {
    return this._endTick;
  }
  set endTick(given: number | string | null) {
    const value = requestedNumber(given, END_TICK);
    if (value === undefined) return;
    const old = this._endTick;
    this._endTick = value;
    this.requestUpdate('endTick', old);
    this._writeTickAttribute('end-tick', value);
  }
  private _endTick: number | null = null;

  /** True while Lit hands an attribute's value to a setter. */
  private _fromAttribute = false;

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    this._fromAttribute = true;
    try {
      super.attributeChangedCallback(name, old, value);
    } finally {
      this._fromAttribute = false;
    }
  }

  /** Every tick set from code writes its attribute, also one that keeps the
   *  value held (as `canvas.height = 150` does; Lit's `reflect` would skip
   *  it); a set that came from the attribute leaves the page's text as it is. */
  private _writeTickAttribute(attribute: 'start-tick' | 'end-tick', value: number | null): void {
    if (this._fromAttribute) return;
    if (value === null) this.removeAttribute(attribute);
    else this.setAttribute(attribute, String(value));
  }

  /** Tick-based iff BOTH tick attributes are set (authority rule). */
  get isTickBased(): boolean {
    return this._startTick !== null && this._endTick !== null;
  }

  private _warnedHalfTick = false;

  private readonly _generatedId = 'annotation-' + crypto.randomUUID();

  /** Stable identity: the id attribute when present, else a generated UUID. */
  get annotationId(): string {
    return this.id || this._generatedId;
  }

  toAnnotationData(): AnnotationData {
    const text = this.textContent?.trim() ?? '';
    const data: AnnotationData = {
      id: this.annotationId,
      start: this.start,
      end: this.end,
      lines: text.length > 0 ? text.split('\n') : [''],
    };
    if (this.isTickBased) {
      data.startTick = this._startTick as number;
      data.endTick = this._endTick as number;
    }
    return data;
  }

  // A shadow root with no slot draws none of the children (#976: until then
  // this.style.display = 'none' wrote a style attribute onto the page's
  // markup). Views (the editor's lane, <daw-annotation-list>) present the
  // data.
  static styles = css`
    :host {
      display: none;
    }
  `;

  connectedCallback() {
    super.connectedCallback();
    // Deferred so ancestor listeners (editor / annotation track) register first
    // when parsed all-at-once — same pattern as <daw-clip>.
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-annotation-connected', {
          bubbles: true,
          composed: true,
          detail: { annotationId: this.annotationId, element: this },
        })
      );
    }, 0);
  }

  private _hasRendered = false;

  updated(changed: PropertyValues) {
    // Exactly one tick attribute set is a half-configured state — warn once.
    const halfTick = (this._startTick !== null) !== (this._endTick !== null);
    if (halfTick && !this._warnedHalfTick) {
      this._warnedHalfTick = true;
      console.warn(
        '[dawcore] daw-annotation "' +
          this.annotationId +
          '": only one of start-tick/end-tick is set — treated as seconds-based until both are present'
      );
    }
    if (!this._hasRendered) {
      this._hasRendered = true;
      return;
    }
    // start and end are recorded on every set (hasChanged), so compare the
    // value they had: the event says the annotation changed, as documented.
    const changedValue = (key: 'start' | 'end' | 'startTick' | 'endTick') =>
      changed.has(key) && changed.get(key) !== this[key];
    if (
      changedValue('start') ||
      changedValue('end') ||
      changedValue('startTick') ||
      changedValue('endTick')
    ) {
      this.dispatchEvent(
        new CustomEvent('daw-annotation-update', {
          bubbles: true,
          composed: true,
          detail: { annotationId: this.annotationId },
        })
      );
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation': DawAnnotationElement;
  }
}
