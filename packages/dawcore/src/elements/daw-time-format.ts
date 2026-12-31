import { LitElement, html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { TransportTargetController } from '../controllers/transport-target-controller';
import { TIME_DISPLAY_FORMATS, timeFormatOf } from '../utils/time-display-format';
import { themeVar } from '../styles/theme';
import { FILLED_CONTROL_RING } from '../styles/track-button-look';

interface TimeFormatTarget extends HTMLElement {
  setTimeFormat?(format: string): void;
}

/**
 * Time format select for <daw-transport>. The target owns the format: a pick
 * asks for it (`target.setTimeFormat(...)`), and the select shows the target's
 * `timeFormat`, read when it draws and again at the bubbled
 * `daw-time-format-change` event. Renders disabled when the target doesn't
 * implement setTimeFormat (duck-typed capability detection, #474).
 */
@customElement('daw-time-format')
export class DawTimeFormatElement extends LitElement {
  static styles = css`
    select {
      cursor: pointer;
      background: ${themeVar('--daw-controls-background')};
      color: ${themeVar('--daw-controls-text')};
      border: 1px solid currentColor;
      padding: 4px 8px;
      font: inherit;
    }
    ${FILLED_CONTROL_RING}
    select:disabled {
      opacity: 0.4;
      cursor: default;
    }
  `;

  private readonly _link = new TransportTargetController(this, {
    requires: ['setTimeFormat'],
    on: { 'daw-time-format-change': () => this.requestUpdate() },
  });

  protected updated() {
    // <option selected> attribute toggles stop working once the user has
    // picked an option (HTML selectedness dirtiness) — sync the IDL value
    // imperatively so the select always shows the target's format.
    const select = this.shadowRoot?.querySelector('select');
    const format = timeFormatOf(this._link.target);
    if (select && select.value !== format) select.value = format;
  }

  private _onSelectChange(e: Event) {
    const target = this._link.require() as TimeFormatTarget | null;
    target?.setTimeFormat?.((e.target as HTMLSelectElement).value);
    // A pick the target did not take, or that had no target, goes back.
    this.requestUpdate();
  }

  render() {
    const format = timeFormatOf(this._link.target);
    return html`
      <select
        aria-label="Time format"
        ?disabled=${!this._link.supported}
        @change=${this._onSelectChange}
      >
        ${TIME_DISPLAY_FORMATS.map(
          (f) => html`<option value=${f} ?selected=${f === format}>${f}</option>`
        )}
      </select>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-time-format': DawTimeFormatElement;
  }
}
