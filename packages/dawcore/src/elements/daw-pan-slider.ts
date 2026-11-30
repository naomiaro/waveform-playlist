import { customElement } from 'lit/decorators.js';
import { TrackSliderElement } from './track-slider-element';

/**
 * A track's pan slider (-1 to 1), usable anywhere on the page: `for` names
 * a `<daw-track>` by DOM id, or `trackId` + `editor` name a track. Its text
 * content is its word (default `Pan`, or the editor's
 * `trackControlStrings`); `label` replaces the spoken name (default
 * `Pan, <track name>`); `formatValue` / `formatValueText` replace the
 * readout and the spoken value (default `L30` shown, `Left 30` spoken). One
 * drag is one undo step.
 */
@customElement('daw-pan-slider')
export class DawPanSliderElement extends TrackSliderElement {
  protected readonly _key = 'pan' as const;
  protected readonly _min = -1;
  protected readonly _rest = 0;
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-pan-slider': DawPanSliderElement;
  }
}
