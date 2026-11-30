import { html, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { TrackLinkedElement } from './track-linked-element';

/**
 * A track's name, usable anywhere on the page: `for` names a `<daw-track>` by
 * DOM id, or `trackId` + `editor` name a track. It draws the name the editor
 * holds (`Untitled`, or the editor's `trackControlStrings.untitledTrack`, for
 * an empty one) and follows a rename and an undo. Text, not a control: it
 * takes no focus. Unlinked, it draws nothing.
 */
@customElement('daw-track-name')
export class DawTrackNameElement extends TrackLinkedElement {
  static styles = css`
    :host {
      display: block;
      min-width: 0;
    }
    :host([hidden]) {
      display: none;
    }
    span {
      display: block;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
  `;

  render() {
    const name = this._state ? this._trackName : '';
    return html`<span part="name" title=${name}>${name}</span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-track-name': DawTrackNameElement;
  }
}
