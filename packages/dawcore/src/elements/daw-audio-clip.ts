import { customElement, property } from 'lit/decorators.js';
import { DEFAULT_FADE_TYPE } from '@waveform-playlist/core';
import type { FadeType } from '@waveform-playlist/core';
import type { AudioClipLinkValues } from '../interactions/element-links';
import {
  requestedFadeType,
  warnTypeWaits,
  warnTypeWithoutFade,
  type FadeSide,
} from '../interactions/clip-fades';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import { AUDIO_CLIP_NUMBERS } from '../utils/number-specs';
import { ClipElementBase, NO_CLIP_VALUES } from './clip-element';

/** An audio clip of a `<daw-track>`: it plays a part of the audio at `src`. */
@customElement('daw-audio-clip')
export class DawAudioClipElement extends ClipElementBase<AudioClipLinkValues> {
  @property() src = '';
  @property({ attribute: 'peaks-src' }) peaksSrc = '';
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get gain(): number {
    return this._linked('gain');
  }
  set gain(given: number | string | null) {
    const value = requestedNumber(given, AUDIO_CLIP_NUMBERS.gain);
    if (value != null) this._request('gain', value);
  }
  /** Fade-in length in seconds, 0 or more; read as `start` is (a typo is
   *  ignored with a warning; 0 is no fade). A change keeps the fade's type. */
  @property({ attribute: 'fade-in', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeIn(): number {
    return this._linked('fadeIn');
  }
  set fadeIn(given: number | string | null) {
    const value = requestedNumber(given, AUDIO_CLIP_NUMBERS.fadeIn);
    if (value != null) this._request('fadeIn', value);
  }
  /** Fade-out length in seconds; read as `fadeIn` is. */
  @property({ attribute: 'fade-out', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeOut(): number {
    return this._linked('fadeOut');
  }
  set fadeOut(given: number | string | null) {
    const value = requestedNumber(given, AUDIO_CLIP_NUMBERS.fadeOut);
    if (value != null) this._request('fadeOut', value);
  }
  // The curve type of each fade (#489), one of core's `FADE_TYPES`. It reads
  // core's `DEFAULT_FADE_TYPE` (logarithmic, the curve an untyped fade plays)
  // when the fade has none or there is no such fade, as a missing enumerated
  // attribute reads its default; setting from code the value it reads
  // changes nothing, and an attribute is stored as written. Another value is
  // ignored with a warning and the previous one is kept, as a number's;
  // removing the attribute (or `null`) takes the type off the fade. A type
  // needs its fade: set
  // from code where that fade has no length it is ignored with a warning and
  // kept nowhere; the attribute waits, and applies when the fade gets a
  // length (the attributes decide; maintainer, 2026-12-17).
  /** The fade-in's curve type. */
  @property({ attribute: 'fade-in-type', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeInType(): FadeType {
    return this._linked('fadeInType') ?? DEFAULT_FADE_TYPE;
  }
  set fadeInType(given: FadeType | string | null) {
    const value = requestedFadeType(given, '<daw-audio-clip> fade-in-type');
    if (value !== undefined) this._requestFadeType('fadeIn', value);
  }
  /** The fade-out's curve type; read as `fadeInType` is. */
  @property({ attribute: 'fade-out-type', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeOutType(): FadeType {
    return this._linked('fadeOutType') ?? DEFAULT_FADE_TYPE;
  }
  set fadeOutType(given: FadeType | string | null) {
    const value = requestedFadeType(given, '<daw-audio-clip> fade-out-type');
    if (value !== undefined) this._requestFadeType('fadeOut', value);
  }

  protected readonly _times = AUDIO_CLIP_NUMBERS;
  protected _declared: AudioClipLinkValues = {
    ...NO_CLIP_VALUES,
    gain: 1,
    fadeIn: 0,
    fadeOut: 0,
    fadeInType: null,
    fadeOutType: null,
  };

  protected _announcedProperties(): readonly string[] {
    return ['src', 'peaksSrc', ...super._announcedProperties()];
  }

  /**
   * A fade type set (#489). From code, the type the property already reads
   * changes nothing. Where that fade has no length the attribute is kept as
   * the declaration and waits (with a warning on a live clip; at entry the
   * editor gives it), a set from code is refused with a warning and kept
   * nowhere (the default type, which such a fade reads, is no refusal).
   * Otherwise a request as any other: a type is stored as asked, `null`
   * takes the type off.
   */
  private _requestFadeType(side: FadeSide, type: FadeType | null): void {
    const key = side === 'fadeIn' ? 'fadeInType' : 'fadeOutType';
    if (!this._fromAttribute && type === (this._linked(key) ?? DEFAULT_FADE_TYPE)) return;
    if (type === null || type === DEFAULT_FADE_TYPE || this._linked(side) > 0) {
      this._request(key, type);
      return;
    }
    const clip = this.name || this.clipId;
    if (!this._fromAttribute) {
      warnTypeWithoutFade(side, type, clip);
      return;
    }
    const old = this._linked(key);
    this._declared = { ...this._declared, [key]: type };
    this.requestUpdate(key, old);
    if (this._liveHost()) warnTypeWaits(side, type, clip);
  }

  /** @internal The fade type the attributes declare, for a fade that gets a length (#489). */
  _declaredFadeType(side: FadeSide): FadeType | null {
    return this._declared[side === 'fadeIn' ? 'fadeInType' : 'fadeOutType'];
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-audio-clip': DawAudioClipElement;
  }
}
