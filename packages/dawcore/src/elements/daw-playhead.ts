import { LitElement, html, css, unsafeCSS } from 'lit';
import {
  DEFAULT_PLAYHEAD_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
} from '@waveform-playlist/core';
import { customElement } from 'lit/decorators.js';
import { themeVar } from '../styles/theme';

@customElement('daw-playhead')
export class DawPlayheadElement extends LitElement {
  private _line: HTMLElement | null = null;

  static styles = css`
    :host {
      position: absolute;
      top: 0;
      bottom: 0;
      left: 0;
      pointer-events: none;
      z-index: 10;
    }
    div {
      position: absolute;
      top: 0;
      bottom: 0;
      /* Core's default, which React's playhead draws too (#1164). */
      width: ${unsafeCSS(DEFAULT_PLAYHEAD_WIDTH)}px;
      background: ${themeVar('--daw-playhead-color')};
      will-change: transform;
    }
    /* Forced colours force a background to the page colour, which hid the
       line: there it takes a system colour (#1140). */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      div {
        forced-color-adjust: none;
        background: ${unsafeCSS(FORCED_SYSTEM_COLORS.playhead)};
      }
    }
  `;

  render() {
    return html`<div></div>`;
  }

  firstUpdated() {
    this._line = this.shadowRoot!.querySelector('div');
  }

  /** Position the playhead line at an absolute pixel offset on the timeline.
   *  The editor's PlaybackAnimationController drives this each frame — the
   *  playhead owns no animation loop or time math of its own. */
  setPosition(px: number) {
    if (this._line) {
      this._line.style.transform = `translate3d(${px}px, 0, 0)`;
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-playhead': DawPlayheadElement;
  }
}
