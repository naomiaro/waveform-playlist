import { css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { TrackButtonElement } from './track-button-element';
import type { TrackControlState } from '../interactions/track-control-host';

/**
 * A track's mute button, usable anywhere on the page: `for` names a
 * `<daw-track>` by DOM id, or `trackId` + `editor` name a track. Its text
 * content is its word (default `M`, or the editor's `trackControlStrings`);
 * `label` replaces the spoken name (default `Mute, <track name>`). Disabled
 * while a take records onto the track (it plays muted then).
 */
@customElement('daw-mute-button')
export class DawMuteButtonElement extends TrackButtonElement {
  static styles = [
    TrackButtonElement.styles,
    css`
      :host {
        --_pressed-background: rgba(208, 128, 112, 0.25);
        --_pressed-border: rgba(208, 128, 112, 0.5);
        --_pressed-color: #d08070;
      }
    `,
  ];
  protected readonly _key = 'mute' as const;
  protected _pressed(state: TrackControlState): boolean {
    return state.mix.muted;
  }
  protected _blocked(state: TrackControlState): boolean {
    return state.recording;
  }
  protected _toggle(state: TrackControlState): void {
    this._update({ muted: !state.mix.muted });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-mute-button': DawMuteButtonElement;
  }
}
