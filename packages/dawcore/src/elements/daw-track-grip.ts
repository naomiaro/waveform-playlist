import { css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { TrackActionButtonElement, TRACK_ACTION_HOST_STYLES } from './track-action-button-element';
import type { ResolvedTrackControlStrings } from './track-control-strings';
import type { TrackControlHost } from '../interactions/track-control-host';

/**
 * A track's reorder grip, usable anywhere on the page: `for` names a
 * `<daw-track>` by DOM id, or `trackId` + `editor` name a track. Its content
 * is what it draws (default `⠿`); the spoken name and title are the
 * editor's `trackControlStrings.dragToReorder(name)`, replaced by `label`.
 * A pointerdown on it starts the editor's reorder drag of the track: the
 * track's row in the controls column follows the pointer's movement, and
 * the release moves the track (one undo step).
 *
 * Disabled while the editor's `track-reordering` is off, while the editor
 * is out of the page (a drag needs its drawn rows; the move and remove
 * buttons work on it there), and for a track not in the arrangement played
 * (one waiting to enter). An editor in the page with no layout (`display:
 * none`) leaves it enabled; the press is refused there. A grip removed or moved
 * while its drag is in progress (a framework re-render) gets no pointerup:
 * it cancels that drag, in the editor it began it with. So does a grip whose
 * link changes during its drag (`for`, `trackId` or `editor` names another
 * track, or none).
 */
@customElement('daw-track-grip')
export class DawTrackGripElement extends TrackActionButtonElement {
  /** The look the strip's grip had (its `.grip` rule until #484), on the inner button. */
  static styles = [
    TRACK_ACTION_HOST_STYLES,
    css`
      /* The glyph is dimmed through its colour, not the button's opacity,
         which would fade the focus ring: at rest 40 %, unavailable 30 %. */
      button {
        background: none;
        border: none;
        color: color-mix(in srgb, var(--daw-controls-text, #c49a6c) 40%, transparent);
        cursor: grab;
        padding: 0 2px;
        font-size: 12px;
        line-height: 1;
        touch-action: none;
      }
      button:hover:not([aria-disabled='true']),
      button:focus-visible:not([aria-disabled='true']) {
        color: var(--daw-controls-text, #c49a6c);
      }
      /* Slotted content fades with the glyph, by its own opacity. */
      button ::slotted(*) {
        color: var(--daw-controls-text, #c49a6c);
        opacity: 0.4;
      }
      button:hover:not([aria-disabled='true']) ::slotted(*),
      button:focus-visible:not([aria-disabled='true']) ::slotted(*) {
        opacity: 1;
      }
      button[aria-disabled='true'] {
        color: color-mix(in srgb, var(--daw-controls-text, #c49a6c) 30%, transparent);
        cursor: default;
      }
    `,
  ];

  protected readonly _glyph = '⠿';
  protected readonly _actionEvent = 'pointerdown' as const;

  /**
   * The editor this grip last pressed on (also when it refused the drag):
   * a cancel goes there, and the editor ends a drag only when this grip
   * began it. Cleared when the link changes or the grip leaves.
   */
  private _dragHost: TrackControlHost | null = null;

  protected _spokenWord(strings: ResolvedTrackControlStrings, trackName: string): string {
    return strings.dragToReorder(trackName);
  }

  protected _enabled(): boolean {
    const host = this._linkedHost;
    const trackId = this._linkedTrackId;
    if (!host || trackId === null || !host.trackReordering || !host.isConnected) return false;
    return host._trackPosition(trackId).index !== -1;
  }

  protected _act(e: Event): void {
    const host = this._linkedHost!;
    e.preventDefault();
    this._dragHost = host;
    host._beginTrackReorder(this._linkedTrackId!, e as PointerEvent, this);
  }

  /**
   * Linked to another track or editor, or to none: the drag this grip
   * started ends. A grip taken out of the page comes here too (its link is
   * cleared on disconnect), so a removed grip ends its drag.
   */
  protected _linkChanged(): void {
    this._cancelOwnDrag();
  }

  /** `moveBefore()`: a new place; the drag this grip started ends, then the link is resolved. */
  connectedMoveCallback(): void {
    this._cancelOwnDrag();
    super.connectedMoveCallback();
  }

  private _cancelOwnDrag(): void {
    this._dragHost?._cancelTrackReorderFrom(this);
    this._dragHost = null;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-track-grip': DawTrackGripElement;
  }
}
