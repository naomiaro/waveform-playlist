import { css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { ignoreHeldEnter } from '@waveform-playlist/core';
import { TrackActionButtonElement } from './track-action-button-element';
import type { ResolvedTrackControlStrings } from './track-control-strings';
import { themeVar } from '../styles/theme';

/**
 * A track's remove button, usable anywhere on the page: `for` names a
 * `<daw-track>` by DOM id, or `trackId` + `editor` name a track. Its content
 * is what it draws (default `×`); the spoken name and title are the editor's
 * `trackControlStrings.removeTrack(name)` (default `Remove track <name>`),
 * replaced by `label`, not by the content. Click removes the track with
 * `editor.removeTrack()`. One press of Enter removes one track, however long
 * it is held. Unavailable (`aria-disabled`, focus kept) while a take is on the
 * track.
 */
@customElement('daw-remove-track-button')
export class DawRemoveTrackButtonElement extends TrackActionButtonElement {
  static styles = [
    TrackActionButtonElement.styles,
    css`
      button:hover:not([aria-disabled='true']) {
        color: ${themeVar('--daw-controls-remove-color')};
      }
    `,
  ];
  constructor() {
    super();
    this.addEventListener('keydown', ignoreHeldEnter, { capture: true });
  }
  protected readonly _glyph = '×';
  protected _spokenWord(strings: ResolvedTrackControlStrings, trackName: string): string {
    return strings.removeTrack(trackName);
  }
  /** Not while a take is on the track, which stays (maintainer, 2026-12-24). */
  protected _enabled(): boolean {
    return this._state!.mayRemove;
  }
  protected _act(): void {
    this._linkedHost!.removeTrack(this._linkedTrackId!);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-remove-track-button': DawRemoveTrackButtonElement;
  }
}
