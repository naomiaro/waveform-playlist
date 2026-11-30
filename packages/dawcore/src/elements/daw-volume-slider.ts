import { customElement } from 'lit/decorators.js';
import { TrackSliderElement } from './track-slider-element';

/**
 * A track's volume slider (0 to 1), usable anywhere on the page: `for`
 * names a `<daw-track>` by DOM id, or `trackId` + `editor` name a track.
 * Its text content is its word (default `Volume`, or the editor's
 * `trackControlStrings`); `label` replaces the spoken name (default
 * `Volume, <track name>`); `formatValue` / `formatValueText` replace the
 * readout and the spoken value (default `100%`). One drag is one undo step.
 */
@customElement('daw-volume-slider')
export class DawVolumeSliderElement extends TrackSliderElement {
  protected readonly _key = 'volume' as const;
  protected readonly _min = 0;
  protected readonly _rest = 1;
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-volume-slider': DawVolumeSliderElement;
  }
}
