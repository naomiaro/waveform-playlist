/**
 * The base of `<daw-mute-button>` and `<daw-solo-button>`: a toggle
 * `<button part="control" aria-pressed>` drawing its word, named by the
 * spoken-name order, with `:state(pressed)` on the host.
 */
import { html, css, nothing } from 'lit';
import type { CSSResultGroup, PropertyValues } from 'lit';
import { TrackControlElement } from './track-control-element';
import type { TrackControlState } from '../interactions/track-control-host';

export abstract class TrackButtonElement extends TrackControlElement {
  /** Which word and which mixer field. */
  protected abstract readonly _key: 'mute' | 'solo';
  /** Whether the state shows the button pressed. */
  protected abstract _pressed(state: TrackControlState): boolean;
  /** The change a click asks for. */
  protected abstract _toggle(state: TrackControlState): void;
  /** Whether the state makes the button unavailable although it is linked. */
  protected _blocked(_state: TrackControlState): boolean {
    return false;
  }

  static styles: CSSResultGroup = css`
    :host {
      display: inline-flex;
    }
    :host([hidden]) {
      display: none;
    }
    button {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 3px;
      color: var(--daw-controls-text, #c49a6c);
      cursor: pointer;
      font: inherit;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 8px;
      text-align: center;
    }
    button:hover:not([aria-disabled='true']) {
      background: rgba(255, 255, 255, 0.12);
    }
    button[aria-pressed='true'] {
      background: var(--_pressed-background);
      border-color: var(--_pressed-border);
      color: var(--_pressed-color);
    }
    button[aria-disabled='true'] {
      opacity: 0.3;
      cursor: default;
    }
  `;

  /**
   * Unlinked, or blocked by the state: the inner button gets
   * `aria-disabled="true"` and keeps focus (#726). Read again at click time,
   * since a click can land before the redraw of a change.
   */
  private get _unavailable(): boolean {
    const state = this._state;
    return !this._writable || state === null || this._blocked(state);
  }

  private _onClick = (event: Event) => {
    const state = this._state;
    if (this._unavailable || !state) {
      // As a disabled button's click, it reaches nothing.
      event.stopPropagation();
      return;
    }
    this._toggle(state);
  };

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const state = this._state;
    this._setState('pressed', state !== null && this._pressed(state));
    this._setState('unavailable', this._unavailable);
  }

  render() {
    const state = this._state;
    const name = this._spokenName(this._key);
    const pressed = state !== null && this._pressed(state);
    return html`<button
      part="control"
      aria-pressed=${pressed ? 'true' : 'false'}
      aria-label=${name}
      title=${name}
      aria-disabled=${this._unavailable ? 'true' : nothing}
      @click=${this._onClick}
    >
      ${this._visibleWord(this._key)}
    </button>`;
  }
}
