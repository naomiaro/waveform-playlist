import { css } from 'lit';
import type { PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { TrackActionButtonElement, TRACK_ACTION_HOST_STYLES } from './track-action-button-element';
import type { ResolvedTrackControlStrings } from './track-control-strings';
import { warnOnce } from '../utils/transport-capability';
import { themeVar } from '../styles/theme';
import { INSET_BUTTON_RING, UNAVAILABLE_PERCENT } from '../styles/track-button-look';

/**
 * A track's move-up or move-down button, usable anywhere on the page: `for`
 * names a `<daw-track>` by DOM id, or `trackId` + `editor` name a track.
 * `direction` is `up` (default) or `down`. Its content is what it draws
 * (default `▲` / `▼`); the spoken name and title are the editor's
 * `trackControlStrings.moveTrackUp(name)` / `moveTrackDown(name)`, replaced
 * by `label`. Click moves the track one place with `editor.reorderTrack()`.
 *
 * Disabled while the editor's `track-reordering` is off, for a track not in
 * the arrangement played (one waiting to enter), and at the first (up) or
 * last (down) place. The position and the flag are read from the editor at
 * render and again at the click, so two clicks before a redraw move the
 * track two places, never past the end.
 */
@customElement('daw-move-track-button')
export class DawMoveTrackButtonElement extends TrackActionButtonElement {
  /** `up` or `down`; any other value is `up`, with one warning. */
  @property() direction: 'up' | 'down' = 'up';

  /** The look the strip's move buttons had (its `.btn` rule until #484), not the base's look. */
  static styles = [
    TRACK_ACTION_HOST_STYLES,
    css`
      button {
        background: ${themeVar('--daw-controls-button-background')};
        border: 1px solid ${themeVar('--daw-controls-button-border')};
        border-radius: 3px;
        color: ${themeVar('--daw-controls-text')};
        cursor: pointer;
        font-size: 10px;
        font-weight: 600;
        padding: 2px 8px;
        text-align: center;
      }
      button:hover:not([aria-disabled='true']) {
        background: ${themeVar('--daw-controls-button-hover-background')};
      }
      ${INSET_BUTTON_RING}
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
    `,
  ];

  private get _down(): boolean {
    return this.direction === 'down';
  }

  protected get _glyph(): string {
    return this._down ? '▼' : '▲';
  }

  protected _spokenWord(strings: ResolvedTrackControlStrings, trackName: string): string {
    return this._down ? strings.moveTrackDown(trackName) : strings.moveTrackUp(trackName);
  }

  protected _enabled(): boolean {
    const host = this._linkedHost;
    const trackId = this._linkedTrackId;
    if (!host || trackId === null || !host.trackReordering) return false;
    const { index, count } = host._trackPosition(trackId);
    if (index === -1) return false;
    return this._down ? index < count - 1 : index > 0;
  }

  protected _act(): void {
    const host = this._linkedHost!;
    const trackId = this._linkedTrackId!;
    const { index } = host._trackPosition(trackId);
    host.reorderTrack(trackId, this._down ? index + 1 : index - 1);
  }

  protected willUpdate(changed: PropertyValues): void {
    super.willUpdate(changed);
    if (!changed.has('direction')) return;
    // Lit sets null when the attribute is removed: back to the default, no warning.
    const direction: unknown = this.direction;
    if (direction == null || direction === 'up' || direction === 'down') return;
    warnOnce(
      this,
      '[dawcore] <daw-move-track-button>: direction "' +
        String(direction) +
        '" is not "up" or "down"; "up" is used'
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-move-track-button': DawMoveTrackButtonElement;
  }
}
