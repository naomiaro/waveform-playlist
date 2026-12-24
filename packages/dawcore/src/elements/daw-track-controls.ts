import type { TrackId } from '@waveform-playlist/core';
import { LitElement, html, css, unsafeCSS } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { trackControlHostOf } from '../interactions/track-control-host';
import './daw-track-name';
import './daw-remove-track-button';
import './daw-move-track-button';
import './daw-track-grip';
import './daw-mute-button';
import './daw-solo-button';
import './daw-volume-slider';
import './daw-pan-slider';
import { MIN_TARGET_SIZE, trackSliderMinHeights } from '@waveform-playlist/core';
import { themeVar } from '../styles/theme';
import { TARGET_SIZE } from '../styles/track-button-look';

/** The row heights under which each slider is hidden; the other rows are the name's and the buttons'. */
const SLIDER_MIN_HEIGHTS = trackSliderMinHeights(2 * MIN_TARGET_SIZE);
/** The line at the bottom of a row, which the strip's content box is without. */
const ROW_LINE = 1;
/**
 * The limit a container rule compares the strip's content box with, half a
 * pixel lower than the row's height gives: the rows are whole pixels high, and
 * a zoomed browser rounds 97px to 96.99px.
 */
const below = (rowHeight: number) => unsafeCSS(`${rowHeight - ROW_LINE - 0.5}px`);

/** Each element's parts, forwarded with the control's name before them (`name` as it is). */
const MUTE_PARTS = 'control: mute-control';
const SOLO_PARTS = 'control: solo-control';
const VOLUME_PARTS = 'label: volume-label, value: volume-value, control: volume-control';
const PAN_PARTS = 'label: pan-label, value: pan-value, control: pan-control';
const NAME_PARTS = 'name';
const REMOVE_PARTS = 'control: remove-control';
const GRIP_PARTS = 'control: grip-control';
const MOVE_UP_PARTS = 'control: move-up-control';
const MOVE_DOWN_PARTS = 'control: move-down-control';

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
  'name',
  'remove-control',
  'grip-control',
  'move-up-control',
  'move-down-control',
];

type SliderName = 'volume' | 'pan';

/** The editor's selection, as the strip asks for it (a narrow view of `<daw-editor>`). */
interface SelectingEditor {
  selectedTrackId: TrackId | null;
  /** It is putting the focus back on a control (not a use of it). */
  readonly _returningFocus?: boolean;
}

/**
 * The built-in strip of one track in `<daw-editor>`'s controls column, made
 * of eight elements linked to the track by `trackId` + `editor`:
 * `<daw-track-name>`, `<daw-remove-track-button>`, `<daw-mute-button>`,
 * `<daw-solo-button>`, `<daw-volume-slider>`, `<daw-pan-slider>`, and while
 * `reorderable` `<daw-track-grip>` and two `<daw-move-track-button>`s. The
 * elements read the track's name, position and the reorder flag from the
 * editor and act through it; their words come from the editor's
 * `trackControlStrings`. The strip keeps no copy of any of it. A click, a
 * focus or a slider's change anywhere in the strip selects its track
 * (`editor.selectedTrackId`).
 */
@customElement('daw-track-controls')
export class DawTrackControlsElement extends LitElement {
  /** Track ID — set by the editor to link controls to a track row. */
  @property({ attribute: false }) trackId: TrackId | null = null;
  /** The `<daw-editor>` whose track this is (set by the editor). */
  @property({ attribute: false }) editor: Element | null = null;
  /** Show the reorder grip + move up/down buttons (set by the editor from
   *  its track-reordering attribute). */
  @property({ type: Boolean, attribute: false }) reorderable = false;

  /**
   * The slider each pointer pressed and has not released yet. Not read from
   * the focus or `:active`: WebKit gives a pressed range input no focus, and
   * ends its `:active` when the page moves under the pointer.
   */
  @state() private _presses: ReadonlyMap<number, SliderName> = new Map();

  /** The document whose releases it follows: a move into another one changes `ownerDocument` first. */
  private _document: Document = this.ownerDocument;

  static styles = css`
    /* The hidden attribute hides the element: :host sets display (modern-web-guidance custom-elements). */
    :host([hidden]) {
      display: none;
    }
    :host {
      display: grid;
      grid-template-columns: minmax(50px, max-content) minmax(${TARGET_SIZE}, 1fr);
      align-content: start;
      column-gap: 4px;
      box-sizing: border-box;
      /* No block padding: each row below is one pointer target high, and four
         of them need 96px. At the start, room for a button's focus ring (up to
         5px out of it) beside the bar that marks the selected track (4px, 6px
         in forced colours, where ring and bar can be one colour). */
      padding: 0 8px 0 12px;
      background: ${themeVar('--daw-controls-background')};
      color: ${themeVar('--daw-controls-text')};
      border-bottom: 1px solid ${themeVar('--daw-track-border')};
      font-family: system-ui, sans-serif;
      font-size: 11px;
      overflow: hidden;
      container-type: size;
      /* Keeps the grip's and the remove button's z-index (below) in the strip. */
      isolation: isolate;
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
      height: ${TARGET_SIZE};
      min-width: 0;
    }
    /* The name takes the header's free width; its element clips it with an
       ellipsis. The remove, grip and move buttons carry their own look. */
    daw-track-name {
      flex: 1;
      font-weight: 600;
      font-size: 11px;
    }
    .buttons {
      display: flex;
      gap: 3px;
    }
    /* The glyphs line up with the rows below; their targets reach into the
       strip's inline padding. */
    daw-track-grip {
      margin-inline-start: -6px;
    }
    daw-remove-track-button {
      margin-inline-end: -6px;
    }
    /* They meet the row's top edge: above the selected track's mark (2 in the
       editor, whose own strips are not isolated), whose line would cover the
       top of their focus ring. */
    daw-track-grip,
    daw-remove-track-button {
      position: relative;
      z-index: 3;
    }
    /* Both slider rows share the strip's label column. */
    daw-volume-slider,
    daw-pan-slider {
      display: grid;
      grid-template-columns: subgrid;
      grid-column: 1 / -1;
      align-items: center;
      height: ${TARGET_SIZE};
    }
    /* Compact modes: drop sliders when the row is too short for the full
       stack of four, each one pointer target high (core's rule, which gives
       React's default panel the same limits). Thresholds are
       CONTENT-BOX heights; in the editor the strip fills its row's content
       box (the row has the 1px border, the strip none), so a row of height H
       enters compact mode at H < 98px (Pan hidden) and H < 74px (Volume also
       hidden). A slider that has the focus stays until the focus leaves it:
       hiding it would drop the focus to the page's body; and one being dragged
       stays until the release (.held). NOTE: container-type: size requires an explicit height on
       the host — the editor always provides one; standalone consumers must
       too (see the firstUpdated guard). */
    @container (height < ${below(SLIDER_MIN_HEIGHTS.pan)}) {
      .pan-row:not(:focus-within, .held) {
        display: none;
      }
    }
    @container (height < ${below(SLIDER_MIN_HEIGHTS.volume)}) {
      .vol-row:not(:focus-within, .held) {
        display: none;
      }
    }
  `;

  constructor() {
    super();
    // Capture: before a slider's own handler holds it.
    this.addEventListener('pointerdown', this._endLostPresses, true);
  }

  connectedCallback(): void {
    super.connectedCallback();
    this.addEventListener('click', this._select, { capture: true });
    this.addEventListener('input', this._select, { capture: true });
    this.addEventListener('focusin', this._select);
    // A drag can end anywhere on the page, and the page can stop its event.
    this._document = this.ownerDocument;
    this._document.addEventListener('pointerup', this._letGo, true);
    this._document.addEventListener('pointercancel', this._letGo, true);
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    this.removeEventListener('click', this._select, { capture: true });
    this.removeEventListener('input', this._select, { capture: true });
    this.removeEventListener('focusin', this._select);
    this._document.removeEventListener('pointerup', this._letGo, true);
    this._document.removeEventListener('pointercancel', this._letGo, true);
    this._presses = new Map();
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

  /**
   * The strip selects its track (the editor fires daw-track-select; nothing
   * when it is selected) on a click, on focus and when a slider's value
   * changes, not on `pointerdown`: a press can be given up before the release
   * (WCAG 2.5.2), and a scroll can start on a slider. A finger on a slider
   * gives no click and no focus. WebKit gives a
   * pressed button no focus, so the click has to select there, and it is
   * caught on its way down (capture): an unavailable button stops its click.
   */
  private _select = () => {
    const host = trackControlHostOf(this.editor);
    if (!this.trackId || !host || host === 'undefined-yet') return;
    const editor = host as unknown as SelectingEditor;
    if (editor._returningFocus) return;
    // The setter changes nothing (no event) for the id already selected.
    editor.selectedTrackId = this.trackId;
  };

  /** A release can be lost: a new first finger or mouse press means that the presses before it are over. */
  private _endLostPresses = (event: PointerEvent) => {
    if (event.isPrimary && this._presses.size > 0) this._presses = new Map();
  };

  private _hold(slider: SliderName, event: PointerEvent) {
    this._presses = new Map([...this._presses, [event.pointerId, slider]]);
  }

  private _letGo = (event: PointerEvent) => {
    if (!this._presses.has(event.pointerId)) return;
    this._presses = new Map([...this._presses].filter(([id]) => id !== event.pointerId));
  };

  render() {
    const trackId = this.trackId;
    const editor = this.editor;
    const held = [...this._presses.values()];
    return html`
      <div class="header">
        ${this.reorderable
          ? html`<daw-track-grip
              exportparts=${GRIP_PARTS}
              .trackId=${trackId}
              .editor=${editor}
            ></daw-track-grip>`
          : ''}
        <daw-track-name
          exportparts=${NAME_PARTS}
          .trackId=${trackId}
          .editor=${editor}
        ></daw-track-name>
        <daw-remove-track-button
          exportparts=${REMOVE_PARTS}
          .trackId=${trackId}
          .editor=${editor}
        ></daw-remove-track-button>
      </div>
      <div class="buttons">
        <daw-mute-button
          exportparts=${MUTE_PARTS}
          .trackId=${trackId}
          .editor=${editor}
        ></daw-mute-button>
        <daw-solo-button
          exportparts=${SOLO_PARTS}
          .trackId=${trackId}
          .editor=${editor}
        ></daw-solo-button>
        ${this.reorderable
          ? html`<daw-move-track-button
                direction="up"
                exportparts=${MOVE_UP_PARTS}
                .trackId=${trackId}
                .editor=${editor}
              ></daw-move-track-button>
              <daw-move-track-button
                direction="down"
                exportparts=${MOVE_DOWN_PARTS}
                .trackId=${trackId}
                .editor=${editor}
              ></daw-move-track-button>`
          : ''}
      </div>
      <daw-volume-slider
        class="vol-row ${held.includes('volume') ? 'held' : ''}"
        @pointerdown=${(event: PointerEvent) => this._hold('volume', event)}
        exportparts=${VOLUME_PARTS}
        .trackId=${trackId}
        .editor=${editor}
      ></daw-volume-slider>
      <daw-pan-slider
        class="pan-row ${held.includes('pan') ? 'held' : ''}"
        @pointerdown=${(event: PointerEvent) => this._hold('pan', event)}
        exportparts=${PAN_PARTS}
        .trackId=${trackId}
        .editor=${editor}
      ></daw-pan-slider>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-track-controls': DawTrackControlsElement;
  }
}
