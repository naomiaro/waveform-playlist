import { LitElement, html, css, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY, FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import { customElement, property } from 'lit/decorators.js';
import { themeVar } from '../styles/theme';

@customElement('daw-selection')
export class DawSelectionElement extends LitElement {
  @property({ type: Number, attribute: false }) startPx = 0;
  @property({ type: Number, attribute: false }) endPx = 0;

  static styles = css`
    :host {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      pointer-events: none;
      z-index: 5;
    }
    div {
      position: absolute;
      top: 0;
      bottom: 0;
      background: ${themeVar('--daw-selection-color')};
    }
    /* Forced colours force a background to the page colour, so the selection
       takes the system selection colour: a see-through fill over the waveform
       and solid edges at its start and end (#1140). */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      div {
        forced-color-adjust: none;
        box-sizing: border-box;
        background: color-mix(
          in srgb,
          ${unsafeCSS(FORCED_SYSTEM_COLORS.selection)} 30%,
          transparent
        );
        border-inline: 2px solid ${unsafeCSS(FORCED_SYSTEM_COLORS.selection)};
      }
    }
  `;

  render() {
    const left = Math.min(this.startPx, this.endPx);
    const width = Math.abs(this.endPx - this.startPx);
    if (width === 0) return html``;
    return html`<div style="left: ${left}px; width: ${width}px;"></div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-selection': DawSelectionElement;
  }
}
