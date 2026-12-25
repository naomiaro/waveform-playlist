import { LitElement, html, css, unsafeCSS } from 'lit';
import type { PropertyValues } from 'lit';
import {
  DEFAULT_PLAYHEAD_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  playheadEdgeColor,
  playheadEdgeCss,
  snapToDevicePixel,
  snapWidthToDevicePixel,
} from '@waveform-playlist/core';
import { customElement } from 'lit/decorators.js';
import { styleMap } from 'lit/directives/style-map.js';
import { DevicePixelRatioController } from '../controllers/device-pixel-ratio-controller';
import { themeVar } from '../styles/theme';

const LINE_COLOR = themeVar('--daw-playhead-color').cssText;
/** No default in the theme table: unset, it follows the line's colour. */
const EDGE_COLOR = `var(--daw-playhead-edge-color, ${playheadEdgeColor(LINE_COLOR)})`;

@customElement('daw-playhead')
export class DawPlayheadElement extends LitElement {
  private _line: HTMLElement | null = null;
  /** The position last given, before it is put on a device pixel. */
  private _px: number | null = null;
  private _ratio = new DevicePixelRatioController(this);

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
      background: ${themeVar('--daw-playhead-color')};
      will-change: transform;
      ${unsafeCSS(playheadEdgeCss(LINE_COLOR, EDGE_COLOR))}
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
    // Core's default width, which React's playhead draws too (#1164).
    const width = snapWidthToDevicePixel(DEFAULT_PLAYHEAD_WIDTH, this._ratio.value);
    return html`<div style=${styleMap({ width: `${width}px` })}></div>`;
  }

  firstUpdated() {
    this._line = this.shadowRoot!.querySelector('div');
  }

  updated(changed: PropertyValues) {
    if (changed.has('devicePixelRatio')) this._draw();
  }

  /** Position the playhead line at an absolute pixel offset on the timeline.
   *  It is drawn on the nearest whole device pixel.
   *  The editor's PlaybackAnimationController drives this each frame — the
   *  playhead owns no animation loop or time math of its own. */
  setPosition(px: number) {
    if (!this._line) return;
    this._px = px;
    this._draw();
  }

  private _draw() {
    if (!this._line || this._px === null) return;
    const px = snapToDevicePixel(this._px, this._ratio.value);
    this._line.style.transform = `translate3d(${px}px, 0, 0)`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-playhead': DawPlayheadElement;
  }
}
