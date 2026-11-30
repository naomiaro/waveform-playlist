import { LitElement, html, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { DawTrackReorderDetail, DawTrackReorderGrabDetail } from '../events';
import {
  DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS,
  type ResolvedTrackControlStrings,
} from './track-control-strings';
import { trackControlHostOf } from '../interactions/track-control-host';
import './daw-mute-button';
import './daw-solo-button';
import './daw-volume-slider';
import './daw-pan-slider';

/** Each element's parts, forwarded with the control's name before them. */
const MUTE_PARTS = 'control: mute-control';
const SOLO_PARTS = 'control: solo-control';
const VOLUME_PARTS = 'label: volume-label, value: volume-value, control: volume-control';
const PAN_PARTS = 'label: pan-label, value: pan-value, control: pan-control';

/** The parts the strip forwards; the editor forwards each as `track-controls-<name>`. */
export const TRACK_CONTROLS_PARTS: readonly string[] = [
  'volume-label',
  'volume-value',
  'volume-control',
  'pan-label',
  'pan-value',
  'pan-control',
  'mute-control',
  'solo-control',
];

/** The editor's selection, as the strip asks for it (a narrow view of `<daw-editor>`). */
interface SelectingEditor {
  selectedTrackId: string | null;
}

/**
 * The built-in strip of one track in `<daw-editor>`'s controls column: the
 * track's name, its remove button and reorder buttons, and the four control
 * elements (`<daw-mute-button>`, `<daw-solo-button>`, `<daw-volume-slider>`,
 * `<daw-pan-slider>`) linked to the track by `trackId` + `editor`. Their
 * words come from the editor's `trackControlStrings`. A pointerdown or a
 * focus anywhere in the strip selects its track
 * (`editor.selectedTrackId`).
 */
@customElement('daw-track-controls')
export class DawTrackControlsElement extends LitElement {
  /** Track ID — set by the editor to link controls to a track row. */
  @property({ attribute: false }) trackId: string | null = null;
  /** The track's stored name, shown in the strip. */
  @property({ attribute: false }) trackName = '';
  /** The `<daw-editor>` whose track this is (set by the editor). */
  @property({ attribute: false }) editor: Element | null = null;
  /** The resolved words (set by the editor from its `trackControlStrings`). */
  @property({ attribute: false }) strings: ResolvedTrackControlStrings =
    DEFAULT_RESOLVED_TRACK_CONTROL_STRINGS;
  /** Show the reorder grip + move up/down buttons (set by the editor from
   *  its track-reordering attribute). */
  @property({ type: Boolean, attribute: false }) reorderable = false;
  @property({ type: Number, attribute: false }) trackIndex = 0;
  @property({ type: Number, attribute: false }) trackCount = 1;

  static styles = css`
    /* The hidden attribute hides the element: :host sets display (modern-web-guidance custom-elements). */
    :host([hidden]) {
      display: none;
    }
    :host {
      display: grid;
      grid-template-columns: minmax(50px, max-content) minmax(0, 1fr);
      align-content: start;
      column-gap: 4px;
      box-sizing: border-box;
      padding: 6px 8px;
      background: var(--daw-controls-background, #0f0f1a);
      color: var(--daw-controls-text, #c49a6c);
      border-bottom: 1px solid rgba(255, 255, 255, 0.05);
      font-family: system-ui, sans-serif;
      font-size: 11px;
      overflow: hidden;
      container-type: size;
    }
    .header,
    .buttons {
      grid-column: 1 / -1;
    }
    .header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 4px;
      margin-bottom: 3px;
      min-width: 0;
    }
    .name {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      font-weight: 600;
      font-size: 11px;
    }
    .remove-btn {
      background: none;
      border: none;
      color: var(--daw-controls-text, #c49a6c);
      cursor: pointer;
      padding: 0 2px;
      font-size: 14px;
      line-height: 1;
      opacity: 0.4;
    }
    .remove-btn:hover {
      opacity: 1;
      color: #d08070;
    }
    .grip {
      background: none;
      border: none;
      color: var(--daw-controls-text, #c49a6c);
      cursor: grab;
      padding: 0 2px;
      font-size: 12px;
      line-height: 1;
      opacity: 0.4;
      touch-action: none;
    }
    .grip:hover {
      opacity: 1;
    }
    .buttons {
      display: flex;
      gap: 3px;
      margin-bottom: 3px;
    }
    .btn {
      background: rgba(255, 255, 255, 0.06);
      border: 1px solid rgba(255, 255, 255, 0.1);
      border-radius: 3px;
      color: var(--daw-controls-text, #c49a6c);
      cursor: pointer;
      font-size: 10px;
      font-weight: 600;
      padding: 2px 8px;
      text-align: center;
    }
    .btn:hover {
      background: rgba(255, 255, 255, 0.12);
    }
    .btn:disabled {
      opacity: 0.3;
      cursor: default;
    }
    /* Both slider rows share the strip's label column. */
    daw-volume-slider,
    daw-pan-slider {
      display: grid;
      grid-template-columns: subgrid;
      grid-column: 1 / -1;
      align-items: center;
      height: 16px;
    }
    /* Compact modes: drop sliders when the row is too short for the full
       stack. Thresholds are CONTENT-BOX heights — the host is border-box
       with 12px vertical padding + 1px border, so an editor-given height H
       enters compact mode at H <= 89px (Pan hidden) and H <= 73px (Volume also
       hidden). NOTE: container-type: size requires an explicit height on
       the host — the editor always provides one; standalone consumers must
       too (see the firstUpdated guard). */
    @container (max-height: 76px) {
      .pan-row {
        display: none;
      }
    }
    @container (max-height: 60px) {
      .vol-row {
        display: none;
      }
    }
  `;

  connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener('pointerdown', this._select);
    this.addEventListener('focusin', this._select);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener('pointerdown', this._select);
    this.removeEventListener('focusin', this._select);
  }

  protected firstUpdated(): void {
    requestAnimationFrame(() => {
      if (!this.isConnected) return;
      const rect = this.getBoundingClientRect();
      // width > 0 proves a real layout engine ran (happy-dom reports 0×0,
      // so unit tests stay quiet); height 0 then means size containment
      // collapsed the element because no explicit height was provided.
      if (rect.width > 0 && rect.height === 0) {
        console.warn(
          '[dawcore] <daw-track-controls> has zero height: container-type: size requires an explicit height on the element (the editor sets one automatically; standalone usage must too). The controls are currently invisible.'
        );
      }
    });
  }

  /** The strip selects its track (the editor fires daw-track-select; nothing when it is selected). */
  private _select = () => {
    const host = trackControlHostOf(this.editor);
    if (!this.trackId || !host || host === 'undefined-yet') return;
    // The setter changes nothing (no event) for the id already selected.
    (host as unknown as SelectingEditor).selectedTrackId = this.trackId;
  };

  private _onRemoveClick = () => {
    if (!this.trackId) return;
    this.dispatchEvent(
      new CustomEvent('daw-track-remove', {
        bubbles: true,
        composed: true,
        detail: { trackId: this.trackId },
      })
    );
  };

  private _dispatchReorder(toIndex: number) {
    if (!this.trackId) return;
    this.dispatchEvent(
      new CustomEvent<DawTrackReorderDetail>('daw-track-reorder', {
        bubbles: true,
        composed: true,
        detail: { trackId: this.trackId, fromIndex: this.trackIndex, toIndex },
      })
    );
  }

  private _onMoveUp = () => this._dispatchReorder(this.trackIndex - 1);
  private _onMoveDown = () => this._dispatchReorder(this.trackIndex + 1);

  private _onGripPointerDown = (e: PointerEvent) => {
    if (!this.trackId) return;
    e.preventDefault();
    this.dispatchEvent(
      new CustomEvent<DawTrackReorderGrabDetail>('daw-track-reorder-grab', {
        bubbles: true,
        composed: true,
        detail: {
          trackId: this.trackId,
          pointerEvent: e,
          gripElement: e.currentTarget as HTMLElement,
        },
      })
    );
  };

  render() {
    const name = this.trackName || this.strings.untitledTrack;
    const strings = this.strings;
    const removeName = strings.removeTrack(name);
    const gripName = strings.dragToReorder(name);
    const upName = strings.moveTrackUp(name);
    const downName = strings.moveTrackDown(name);

    return html`
      <div class="header">
        ${this.reorderable
          ? html`<button
              class="grip"
              title=${gripName}
              aria-label=${gripName}
              @pointerdown=${this._onGripPointerDown}
            >
              <span aria-hidden="true">⠿</span>
            </button>`
          : ''}
        <span class="name" title=${name}>${name}</span>
        <button
          class="remove-btn"
          title=${removeName}
          aria-label=${removeName}
          @click=${this._onRemoveClick}
        >
          <span aria-hidden="true">&times;</span>
        </button>
      </div>
      <div class="buttons">
        <daw-mute-button
          exportparts=${MUTE_PARTS}
          .trackId=${this.trackId}
          .editor=${this.editor}
        ></daw-mute-button>
        <daw-solo-button
          exportparts=${SOLO_PARTS}
          .trackId=${this.trackId}
          .editor=${this.editor}
        ></daw-solo-button>
        ${this.reorderable
          ? html`<button
                class="btn reorder-up"
                title=${upName}
                aria-label=${upName}
                ?disabled=${this.trackIndex <= 0}
                @click=${this._onMoveUp}
              >
                <span aria-hidden="true">▲</span>
              </button>
              <button
                class="btn reorder-down"
                title=${downName}
                aria-label=${downName}
                ?disabled=${this.trackIndex >= this.trackCount - 1}
                @click=${this._onMoveDown}
              >
                <span aria-hidden="true">▼</span>
              </button>`
          : ''}
      </div>
      <daw-volume-slider
        class="vol-row"
        exportparts=${VOLUME_PARTS}
        .trackId=${this.trackId}
        .editor=${this.editor}
      ></daw-volume-slider>
      <daw-pan-slider
        class="pan-row"
        exportparts=${PAN_PARTS}
        .trackId=${this.trackId}
        .editor=${this.editor}
      ></daw-pan-slider>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-track-controls': DawTrackControlsElement;
  }
}
