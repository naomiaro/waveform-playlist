import { css } from 'lit';
import { customElement } from 'lit/decorators.js';
import { TrackButtonElement } from './track-button-element';
import type { TrackControlState } from '../interactions/track-control-host';
import { themeVar } from '../styles/theme';

/**
 * A track's solo button, usable anywhere on the page: `for` names a
 * `<daw-track>` by DOM id, or `trackId` + `editor` name a track. Its text
 * content is its word (default `S`, or the editor's `trackControlStrings`);
 * `label` replaces the spoken name (default `Solo, <track name>`).
 */
@customElement('daw-solo-button')
export class DawSoloButtonElement extends TrackButtonElement {
  static styles = [
    TrackButtonElement.styles,
    css`
      :host {
        --_pressed-color: ${themeVar('--daw-controls-solo-color')};
      }
    `,
  ];
  protected readonly _key = 'solo' as const;
  protected _pressed(state: TrackControlState): boolean {
    return state.mix.soloed;
  }
  protected _toggle(state: TrackControlState): void {
    this._update({ soloed: !state.mix.soloed });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-solo-button': DawSoloButtonElement;
  }
}
