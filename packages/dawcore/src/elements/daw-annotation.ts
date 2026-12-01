import { LitElement, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import type { AnnotationData } from '@waveform-playlist/core';

/** Valid tick value: finite non-negative integer. */
function isValidTick(value: number): boolean {
  return Number.isFinite(value) && Number.isInteger(value) && value >= 0;
}

/**
 * Declarative annotation data element. Its text stays a light-DOM child; a
 * shadow root with no slot draws nothing (#976). Its `start`/`end`
 * attributes and text content ARE the single source of truth — the editor's
 * annotation lane and <daw-annotation-list> both derive from them.
 */
@customElement('daw-annotation')
export class DawAnnotationElement extends LitElement {
  /** Start time in seconds. Reflected — attribute writes drive both views. */
  @property({ type: Number, noAccessor: true, reflect: true, useDefault: true })
  get start(): number {
    return this._start;
  }
  set start(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      console.warn('[dawcore] daw-annotation start ' + String(value) + ' is invalid — ignored');
      return;
    }
    const old = this._start;
    this._start = value;
    this.requestUpdate('start', old);
  }
  private _start = 0;

  /** End time in seconds. Reflected. */
  @property({ type: Number, noAccessor: true, reflect: true, useDefault: true })
  get end(): number {
    return this._end;
  }
  set end(value: number) {
    if (!Number.isFinite(value) || value < 0) {
      console.warn('[dawcore] daw-annotation end ' + String(value) + ' is invalid — ignored');
      return;
    }
    const old = this._end;
    this._end = value;
    this.requestUpdate('end', old);
  }
  private _end = 0;

  /** Musical start position (ticks). Authoritative when end-tick is also set —
   * start/end seconds become a derived cache the host editor keeps fresh
   * (clip startTick pattern). A set from code writes the attribute (null
   * removes it); a refused value keeps the page's text. */
  // Not `reflect`: Lit reflects a getter-backed property's value at the first
  // update, and a null reflected is a removal, so a page's invalid
  // start-tick="abc" was deleted on connect. `useDefault` cannot help with a
  // null default (Lit records `oldValue ?? this[name]`, so the first valid
  // value would become the default). The setter writes the attribute itself,
  // as <daw-track>'s kind tells its attribute sets apart (#976).
  @property({ type: Number, noAccessor: true, attribute: 'start-tick' })
  get startTick(): number | null {
    return this._startTick;
  }
  set startTick(value: number | null) {
    const old = this._startTick;
    if (value === null) {
      this._startTick = null;
      this.requestUpdate('startTick', old);
      this._writeTickAttribute('start-tick', null);
      return;
    }
    if (!isValidTick(value)) {
      console.warn(
        '[dawcore] daw-annotation start-tick ' + String(value) + ' is invalid — ignored'
      );
      return;
    }
    this._startTick = value;
    this.requestUpdate('startTick', old);
    this._writeTickAttribute('start-tick', value);
  }
  private _startTick: number | null = null;

  /** Musical end position (ticks). See startTick. */
  // Written by the setter, not `reflect`: see startTick.
  @property({ type: Number, noAccessor: true, attribute: 'end-tick' })
  get endTick(): number | null {
    return this._endTick;
  }
  set endTick(value: number | null) {
    const old = this._endTick;
    if (value === null) {
      this._endTick = null;
      this.requestUpdate('endTick', old);
      this._writeTickAttribute('end-tick', null);
      return;
    }
    if (!isValidTick(value)) {
      console.warn('[dawcore] daw-annotation end-tick ' + String(value) + ' is invalid — ignored');
      return;
    }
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
    if (
      changed.has('start') ||
      changed.has('end') ||
      changed.has('startTick') ||
      changed.has('endTick')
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
