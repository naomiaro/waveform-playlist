import { LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import type { MidiNoteData } from '@waveform-playlist/core';
import {
  detachedWarning,
  linkHostOf,
  setCustomState,
  type ClipLinkValues,
} from '../interactions/element-links';
import {
  ATTRIBUTE_TEXT,
  NON_NEGATIVE,
  STRICT_NON_NEGATIVE,
  drawnNumber,
  strictIntegerFrom,
  requestedNumber,
  type DataNumberSpec,
  type DrawnNumberSpec,
} from '../utils/html-numbers';

const data = (
  attribute: string,
  fallback: number | null,
  rule = STRICT_NON_NEGATIVE
): DataNumberSpec => ({
  element: 'daw-clip',
  attribute,
  fallback,
  rule,
});
const midi = (attribute: string, max: number): DataNumberSpec =>
  data(attribute, null, strictIntegerFrom(0, max));
const START = data('start', 0);
const DURATION = data('duration', 0);
const OFFSET = data('offset', 0);
const GAIN = data('gain', 1);
const MIDI_CHANNEL = midi('midi-channel', 15);
const MIDI_PROGRAM = midi('midi-program', 127);
const fade = (attribute: string): DrawnNumberSpec => ({
  element: 'daw-clip',
  attribute,
  fallback: 0,
  rule: NON_NEGATIVE,
});
const FADE_IN = fade('fade-in');
const FADE_OUT = fade('fade-out');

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
  // `duration` 0 is the source's length.

  /** Timeline position in seconds. */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get start(): number {
    return this._linked('start');
  }
  set start(given: number | string | null) {
    const value = requestedNumber(given, START);
    if (value != null) this._request('start', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get duration(): number {
    return this._linked('duration');
  }
  set duration(given: number | string | null) {
    const value = requestedNumber(given, DURATION);
    if (value != null) this._request('duration', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get offset(): number {
    return this._linked('offset');
  }
  set offset(given: number | string | null) {
    const value = requestedNumber(given, OFFSET);
    if (value != null) this._request('offset', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get gain(): number {
    return this._linked('gain');
  }
  set gain(given: number | string | null) {
    const value = requestedNumber(given, GAIN);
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
  /** Fade-in length in seconds; a value that is not a number of 0 or more is
   *  drawn as 0, with a warning (the native rule, #980). Declaration only. */
  @property({ attribute: 'fade-in', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeIn(): number {
    return this._fadeIn;
  }
  set fadeIn(given: number | string | null) {
    const old = this._fadeIn;
    this._fadeIn = drawnNumber(given, FADE_IN);
    this.requestUpdate('fadeIn', old);
  }
  private _fadeIn = 0;
  /** Fade-out length in seconds; read as `fadeIn` is. */
  @property({ attribute: 'fade-out', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get fadeOut(): number {
    return this._fadeOut;
  }
  set fadeOut(given: number | string | null) {
    const old = this._fadeOut;
    this._fadeOut = drawnNumber(given, FADE_OUT);
    this.requestUpdate('fadeOut', old);
  }
  private _fadeOut = 0;
  @property({ attribute: 'fade-type' }) fadeType = 'linear';

  /** MIDI notes — JS property only, not reflected (note arrays are too large for attributes). */
  @property({ attribute: false, noAccessor: true })
  get midiNotes(): MidiNoteData[] | null {
    return this._linked('midiNotes');
  }
  set midiNotes(value: MidiNoteData[] | null) {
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
    const value = requestedNumber(given, MIDI_CHANNEL);
    if (value !== undefined) this._request('midiChannel', value);
  }

  /** MIDI program (GM instrument 0-127). Used by SoundFontToneTrack. Read
   *  as `midiChannel` is, from 0 to 127. */
  @property({ attribute: 'midi-program', noAccessor: true, converter: ATTRIBUTE_TEXT })
  get midiProgram(): number | null {
    return this._linked('midiProgram');
  }
  set midiProgram(given: number | string | null) {
    const value = requestedNumber(given, MIDI_PROGRAM);
    if (value !== undefined) this._request('midiProgram', value);
  }

  /** What the page declared: the attributes, and a property set before the clip entered. */
  private _declared: ClipLinkValues = {
    start: 0,
    duration: 0,
    offset: 0,
    gain: 1,
    name: '',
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

  private get _trackId(): string {
    return (this.closest('daw-track') as { trackId?: string } | null)?.trackId ?? '';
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
      host!._requestClipChange(trackId, this.clipId, { [key]: value } as Partial<ClipLinkValues>);
    } else if (state === 'detached') {
      const label = '<daw-clip> of track "' + trackId + '"';
      console.warn(detachedWarning(label, key + ' = ' + String(value), host!._detachedReason()));
    }
    this.requestUpdate(key, old);
  }

  /** @internal Shown as `:state(detached)` (#848). */
  _setDetached(detached: boolean): void {
    setCustomState(this._internals, 'detached', detached);
  }

  readonly clipId = crypto.randomUUID();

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
    // Defer dispatch so:
    //  1. The editor's connectedCallback (which registers the daw-clip-connected
    //     listener) has time to run when parsed all-at-once.
    //  2. The parent's deferred daw-track-connected event fires first; the
    //     editor reads the <daw-clip> children when the track enters, so this
    //     event is the late-append signal (and, from connectedMoveCallback,
    //     the signal of a move into another track).
    // _onClipConnected adds the clip to the descriptor of a track that has not
    // entered the arrangement yet, and appends it to an entered track as a
    // loading clip (a loaded one for MIDI) (#848).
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
      'fadeType',
      'midiNotes',
      'midiChannel',
      'midiProgram',
    ];
    if (clipProps.some((p) => changed.has(p as keyof this))) {
      // Resolve parent <daw-track> at dispatch time so consumers don't need
      // to walk closest('daw-track') themselves. trackId may be empty if the
      // clip is mounted outside a track (developer error).
      const trackEl = this.closest('daw-track') as { trackId?: string } | null;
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
