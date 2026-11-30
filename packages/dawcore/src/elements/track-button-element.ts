/**
 * The base of `<daw-mute-button>` and `<daw-solo-button>`: a toggle
 * `<button part="control" aria-pressed>` drawing its word, named by the
 * spoken-name order, with `:state(pressed)` on the host.
 */
import { html, css } from 'lit';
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
  /** Whether the state disables the button although it is linked. */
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
    button:hover {
      background: rgba(255, 255, 255, 0.12);
    }
    button[aria-pressed='true'] {
      background: var(--_pressed-background);
      border-color: var(--_pressed-border);
      color: var(--_pressed-color);
    }
    button:disabled {
      opacity: 0.3;
      cursor: default;
    }
  `;

  private _onClick = () => {
    const state = this._state;
    if (!state || this._blocked(state)) return;
    this._toggle(state);
  };

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    const state = this._state;
    this._setState('pressed', state !== null && this._pressed(state));
  }

  render() {
    const state = this._state;
    const name = this._spokenName(this._key);
    const pressed = state !== null && this._pressed(state);
    const disabled = !this._writable || (state !== null && this._blocked(state));
    return html`<button
      part="control"
      aria-pressed=${pressed ? 'true' : 'false'}
      aria-label=${name}
      title=${name}
      ?disabled=${disabled}
      @click=${this._onClick}
    >
      ${this._visibleWord(this._key)}
    </button>`;
  }
}
