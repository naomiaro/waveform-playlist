/**
 * The base of `<daw-mute-button>` and `<daw-solo-button>`: a toggle
 * `<button part="control" aria-pressed>` drawing its word, named by the
 * spoken-name order, with `:state(pressed)` on the host. It flips once however
 * long Enter is held.
 */
import { html, css, nothing, unsafeCSS } from 'lit';
import type { CSSResultGroup, PropertyValues } from 'lit';
import {
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  ignoreHeldEnter,
} from '@waveform-playlist/core';
import { TrackControlElement } from './track-control-element';
import { themeVar } from '../styles/theme';
import { TARGET_SIZE, TOGGLE_RING_OFFSET, UNAVAILABLE_PERCENT } from '../styles/track-button-look';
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
      background: ${themeVar('--daw-controls-button-background')};
      border: 1px solid ${themeVar('--daw-controls-button-border')};
      border-radius: 3px;
      color: ${themeVar('--daw-controls-text')};
      cursor: pointer;
      font: inherit;
      font-size: 10px;
      font-weight: 600;
      box-sizing: border-box;
      min-width: ${TARGET_SIZE};
      min-height: ${TARGET_SIZE};
      padding: 2px 8px;
      text-align: center;
    }
    button:hover:not([aria-disabled='true']) {
      background: ${themeVar('--daw-controls-button-hover-background')};
    }
    /* Pressed: a solid fill of the subclass's colour (3:1 or more against
       the strip), the word in the pressed text colour; the hover keeps it. */
    button[aria-pressed='true'],
    button[aria-pressed='true']:hover:not([aria-disabled='true']) {
      background: var(--_pressed-color);
      border-color: var(--_pressed-color);
      color: ${themeVar('--daw-controls-pressed-text')};
    }
    /* A toggle's ring outside its fill, which the browser's ring does not
       reach 3:1 against when pressed; unpressed too, as in the React editor,
       whose hover fill is solid (core's offset). */
    button[aria-pressed]:focus-visible {
      outline-offset: ${TOGGLE_RING_OFFSET};
    }
    /* Forced colours would paint both states in the button colours: a
       pressed button takes core's system colours instead (#493). !important,
       here and below: after the opt-out a page's ::part(control) rule would
       show, and an unavailable button in its colour would be forced to the
       look of an available one. */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      button[aria-pressed='true'] {
        forced-color-adjust: none !important;
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)} !important;
        border-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedFill)} !important;
        color: ${unsafeCSS(FORCED_SYSTEM_COLORS.pressedText)} !important;
      }
      /* The opt-out keeps the browser's focus ring in its normal colour, on
         the button's edge over the fill: ring a keyboard focus outside it. */
      button[aria-pressed='true']:focus-visible {
        outline: 2px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)} !important;
        outline-offset: 1px !important;
      }
    }
    /* Dimmed through the colours, not the opacity, which would fade the
       focus ring of an unavailable button (it keeps focus). */
    button[aria-disabled='true'] {
      color: color-mix(
        in srgb,
        ${themeVar('--daw-controls-text')} ${UNAVAILABLE_PERCENT},
        transparent
      );
      background: color-mix(
        in srgb,
        ${themeVar('--daw-controls-button-background')} ${UNAVAILABLE_PERCENT},
        transparent
      );
      border-color: color-mix(
        in srgb,
        ${themeVar('--daw-controls-button-border')} ${UNAVAILABLE_PERCENT},
        transparent
      );
      cursor: default;
    }
    button[aria-pressed='true'][aria-disabled='true'] {
      color: color-mix(
        in srgb,
        ${themeVar('--daw-controls-pressed-text')} ${UNAVAILABLE_PERCENT},
        transparent
      );
      background: color-mix(in srgb, var(--_pressed-color) ${UNAVAILABLE_PERCENT}, transparent);
      border-color: color-mix(in srgb, var(--_pressed-color) ${UNAVAILABLE_PERCENT}, transparent);
    }
    /* Forced colours replace the dimmed colours of an unavailable button:
       GrayText, as a disabled native control is drawn. A pressed one, which
       opts out of the forcing, is a GrayText fill under the Canvas colour. */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      button[aria-disabled='true'] {
        color: GrayText !important;
        border-color: GrayText !important;
      }
      button[aria-pressed='true'][aria-disabled='true'] {
        background: GrayText !important;
        border-color: GrayText !important;
        color: Canvas !important;
      }
    }
  `;

  constructor() {
    super();
    this.addEventListener('keydown', ignoreHeldEnter);
  }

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
