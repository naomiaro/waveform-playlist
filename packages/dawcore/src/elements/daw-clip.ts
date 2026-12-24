import { LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import { DEFAULT_FADE_TYPE, createClipId } from '@waveform-playlist/core';
import type { FadeType, MidiNoteData, TrackId } from '@waveform-playlist/core';
import {
  detachedWarning,
  linkHostOf,
  setCustomState,
  type ClipLinkValues,
} from '../interactions/element-links';
import {
  requestedFadeType,
  warnTypeWaits,
  warnTypeWithoutFade,
  type FadeSide,
} from '../interactions/clip-fades';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import { CLIP_NUMBERS } from '../utils/number-specs';

@customElement('daw-clip')
export class DawClipElement extends LitElement {
  @property() src = '';
  @property({ attribute: 'peaks-src' }) peaksSrc = '';
  // --- Live properties (#848): the arrangement's values while the clip is in
  // it; the declaration (attributes, a set before entry) otherwise. Setting
  // one is a request to the arrangement (an undo step) and never writes the
  // attribute. ---

  // The numbers take only text that is all a number ("1.5", not "1.5s"), as
  // <input type=range> does; an invalid one (not a number, negative) is
  // ignored with a warning, and the attribute keeps the page's text (#980).
  // `duration` 0 (and removing the attribute) is the source's length when the
  // clip enters; a clip in the arrangement keeps the length it has then.

  /** Timeline position in seconds. */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get start(): number {
    return this._linked('start');
  }
  set start(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.start);
    if (value != null) this._request('start', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get duration(): number {
    return this._linked('duration');
  }
  set duration(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.duration);
    if (value != null) this._request('duration', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get offset(): number {
    return this._linked('offset');
  }
  set offset(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.offset);
    if (value != null) this._request('offset', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get gain(): number {
    return this._linked('gain');
  }
  set gain(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.gain);
    if (value != null) this._request('gain', value);
  }
  @property({ noAccessor: true })
  get name(): string {
    return this._linked('name');
  }
  set name(value: string) {
    this._request('name', value ?? '');
  }
  @property() color = '';
  /** Fade-in length in seconds, 0 or more; read as `start` is (a typo is
   *  ignored with a warning; 0 is no fade). A change keeps the fade's type. */
  @property({ attribute: 'fade-in', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeIn(): number {
    return this._linked('fadeIn');
  }
  set fadeIn(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.fadeIn);
    if (value != null) this._request('fadeIn', value);
  }
  /** Fade-out length in seconds; read as `fadeIn` is. */
  @property({ attribute: 'fade-out', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeOut(): number {
    return this._linked('fadeOut');
  }
  set fadeOut(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.fadeOut);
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
    const value = requestedFadeType(given, '<daw-clip> fade-in-type');
    if (value !== undefined) this._requestFadeType('fadeIn', value);
  }
  /** The fade-out's curve type; read as `fadeInType` is. */
  @property({ attribute: 'fade-out-type', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeOutType(): FadeType {
    return this._linked('fadeOutType') ?? DEFAULT_FADE_TYPE;
  }
  set fadeOutType(given: FadeType | string | null) {
    const value = requestedFadeType(given, '<daw-clip> fade-out-type');
    if (value !== undefined) this._requestFadeType('fadeOut', value);
  }

  /** MIDI notes — JS property only, not reflected (note arrays are too large for attributes). */
  @property({ attribute: false, noAccessor: true })
  get midiNotes(): readonly MidiNoteData[] | null {
    return this._linked('midiNotes');
  }
  set midiNotes(value: readonly MidiNoteData[] | null) {
    this._request('midiNotes', value ?? null);
  }

  /** MIDI channel (0-indexed). Channel 9 = GM percussion. A value that is not
   *  a whole number from 0 to 15 ("3.5" and "3x" too) is ignored with a
   *  warning. */
  @property({ attribute: 'midi-channel', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiChannel(): number | null {
    return this._linked('midiChannel');
  }
  set midiChannel(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.midiChannel);
    if (value !== undefined) this._request('midiChannel', value);
  }

  /** MIDI program (GM instrument 0-127). Used by SoundFontToneTrack. Read
   *  as `midiChannel` is, from 0 to 127. */
  @property({ attribute: 'midi-program', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiProgram(): number | null {
    return this._linked('midiProgram');
  }
  set midiProgram(given: number | string | null) {
    const value = requestedNumber(given, CLIP_NUMBERS.midiProgram);
    if (value !== undefined) this._request('midiProgram', value);
  }

  /** What the page declared: the attributes, and a property set before the clip entered. */
  private _declared: ClipLinkValues = {
    start: 0,
    duration: 0,
    offset: 0,
    gain: 1,
    name: '',
    fadeIn: 0,
    fadeOut: 0,
    fadeInType: null,
    fadeOutType: null,
    midiNotes: null,
    midiChannel: null,
    midiProgram: null,
  };
  private _fromAttribute = false;
  private _internals: ElementInternals | null = this.attachInternals?.() ?? null;

  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    // An attribute is the declaration, whatever the link state.
    this._fromAttribute = true;
    try {
      super.attributeChangedCallback(name, old, value);
    } finally {
      this._fromAttribute = false;
    }
  }

  private get _trackId(): TrackId {
    return (this.closest('daw-track') as { trackId?: TrackId } | null)?.trackId ?? '';
  }

  private _linked<K extends keyof ClipLinkValues>(key: K): ClipLinkValues[K] {
    const host = linkHostOf(this);
    const trackId = this._trackId;
    const live =
      host && trackId && host._clipLinkState(trackId, this.clipId) === 'live'
        ? host._clipValues(trackId, this.clipId)
        : null;
    return live ? live[key] : this._declared[key];
  }

  private _request<K extends keyof ClipLinkValues>(key: K, value: ClipLinkValues[K]): void {
    const old = this._linked(key);
    const host = linkHostOf(this);
    const trackId = this._trackId;
    const state = host && trackId ? host._clipLinkState(trackId, this.clipId) : 'pending';
    if (this._fromAttribute || state === 'pending') {
      this._declared = { ...this._declared, [key]: value };
    }
    if (state === 'live') {
      host!._requestClipChange(
        trackId,
        this.clipId,
        { [key]: value } as Partial<ClipLinkValues>,
        this._fromAttribute
      );
    } else if (state === 'detached') {
      const label = '<daw-clip> of track "' + trackId + '"';
      console.warn(detachedWarning(label, key + ' = ' + String(value), host!._detachedReason()));
    }
    this.requestUpdate(key, old);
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
    const host = linkHostOf(this);
    const trackId = this._trackId;
    if (host && trackId && host._clipLinkState(trackId, this.clipId) === 'live') {
      warnTypeWaits(side, type, clip);
    }
  }

  /** @internal The fade type the attributes declare, for a fade that gets a length (#489). */
  _declaredFadeType(side: FadeSide): FadeType | null {
    return this._declared[side === 'fadeIn' ? 'fadeInType' : 'fadeOutType'];
  }

  /** @internal Shown as `:state(detached)` (#848). */
  _setDetached(detached: boolean): void {
    setCustomState(this._internals, 'detached', detached);
  }

  readonly clipId = createClipId();

  // Light DOM — no visual rendering, just a data container
  createRenderRoot() {
    return this;
  }

  /**
   * A move with `Node.moveBefore()` (#848; modern-web-guidance
   * `custom-elements`): the browser calls this instead of
   * `disconnectedCallback` → `connectedCallback`, so the element stays
   * connected, and Lit's disconnect and connect do not run. It announces
   * itself again, as a connect does, so the editor sees its new place: a
   * clip in another track, a track back in an editor (#848; a real-Chromium
   * check found both missed with an empty hook).
   */
  connectedMoveCallback(): void {
    this._announceConnected();
  }

  connectedCallback() {
    super.connectedCallback();
    this._announceConnected();
  }

  /** Tell the editor this element is here (a connect or a moveBefore() move). */
  private _announceConnected(): void {
    // Defer dispatch so the editor's connectedCallback (which registers the
    // daw-clip-connected listener) has time to run when the elements are
    // defined in one task. The editor reads the <daw-clip> children when the
    // track enters, so this event is the late-append signal (and, from
    // connectedMoveCallback, the signal of a move into another track). It
    // may come before or after its track registered: the package entry
    // defines daw-clip first, and an editor registers the tracks already
    // inside it when it connects (#981); a clip the track took at entry
    // returns early in _onClipConnected.
    // A track that has not entered reads its upgraded <daw-clip> children
    // when it enters; _onClipConnected appends the clip to an entered track
    // as a loading clip (a loaded one for MIDI) (#848), also one that was
    // not defined yet when its track entered (#981).
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-clip-connected', {
          bubbles: true,
          composed: true,
          detail: { clipId: this.clipId, element: this },
        })
      );
    }, 0);
  }

  // Removal is detected by the editor's MutationObserver — detached elements
  // cannot bubble events to ancestors.

  private _hasRendered = false;

  updated(changed: PropertyValues) {
    if (!this._hasRendered) {
      this._hasRendered = true;
      return;
    }
    const clipProps = [
      'src',
      'peaksSrc',
      'start',
      'duration',
      'offset',
      'gain',
      'name',
      'fadeIn',
      'fadeOut',
      'fadeInType',
      'fadeOutType',
      'midiNotes',
      'midiChannel',
      'midiProgram',
    ];
    if (clipProps.some((p) => changed.has(p as keyof this))) {
      // Resolve parent <daw-track> at dispatch time so consumers don't need
      // to walk closest('daw-track') themselves. trackId may be empty if the
      // clip is mounted outside a track (developer error).
      const trackEl = this.closest('daw-track') as { trackId?: TrackId } | null;
      this.dispatchEvent(
        new CustomEvent('daw-clip-update', {
          bubbles: true,
          composed: true,
          detail: { trackId: trackEl?.trackId ?? '', clipId: this.clipId },
        })
      );
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-clip': DawClipElement;
  }
}
