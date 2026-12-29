import { LitElement } from 'lit';
import { property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import { createClipId } from '@waveform-playlist/core';
import type { TrackId } from '@waveform-playlist/core';
import {
  detachedWarning,
  linkHostOf,
  setCustomState,
  type BaseClipLinkValues,
  type ClipChange,
  type ElementLinkHost,
} from '../interactions/element-links';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import type { ClipTimeNumbers } from '../utils/number-specs';

/** What a clip element of either kind declares when the page says nothing. */
export const NO_CLIP_VALUES: Readonly<BaseClipLinkValues> = {
  start: 0,
  duration: 0,
  offset: 0,
  name: '',
};

/**
 * What `<daw-audio-clip>` and `<daw-midi-clip>` have in common: the times, the
 * name and the colour, the link to the arrangement and the announcement to the
 * editor. Not a tag and not exported from the package: a clip is one of the two.
 * `Values` are the properties of the kind that the arrangement holds.
 */
export abstract class ClipElementBase<Values extends BaseClipLinkValues> extends LitElement {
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
    const value = requestedNumber(given, this._times.start);
    if (value != null) this._request('start', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get duration(): number {
    return this._linked('duration');
  }
  set duration(given: number | string | null) {
    const value = requestedNumber(given, this._times.duration);
    if (value != null) this._request('duration', value);
  }
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get offset(): number {
    return this._linked('offset');
  }
  set offset(given: number | string | null) {
    const value = requestedNumber(given, this._times.offset);
    if (value != null) this._request('offset', value);
  }
  @property({ noAccessor: true })
  get name(): string {
    return this._linked('name');
  }
  set name(value: string) {
    this._request('name', value ?? '');
  }
  @property() color = '';

  /** The number rules of the times, with this element's tag in their warnings. */
  protected abstract readonly _times: ClipTimeNumbers;
  /** What the page declared: the attributes, and a property set before the clip entered. */
  protected abstract _declared: Values;
  protected _fromAttribute = false;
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

  /** The editor that holds this element's clip in its arrangement, null while it does not. */
  protected _liveHost(): ElementLinkHost | null {
    const host = linkHostOf(this);
    const trackId = this._trackId;
    return host && trackId && host._clipLinkState(trackId, this.clipId) === 'live' ? host : null;
  }

  protected _linked<K extends keyof Values>(key: K): Values[K] {
    // An editor refuses a clip whose kind is not its element's, so the live
    // values of this id are of this kind.
    const live = this._liveHost()?._clipValues(this._trackId, this.clipId) as
      | Values
      | null
      | undefined;
    return live ? live[key] : this._declared[key];
  }

  protected _request<K extends keyof Values & string>(key: K, value: Values[K]): void {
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
        { [key]: value } as ClipChange,
        this._fromAttribute
      );
    } else if (state === 'detached') {
      const label = '<' + this.localName + '> of track "' + trackId + '"';
      console.warn(detachedWarning(label, key + ' = ' + String(value), host!._detachedReason()));
    }
    this.requestUpdate(key, old);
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
    // defined in one task. The editor reads the clip elements when the track
    // enters, so this event is the late-append signal (and, from
    // connectedMoveCallback, the signal of a move into another track). It
    // may come before or after its track registered: the package entry
    // defines the clip elements first, and an editor registers the tracks
    // already inside it when it connects (#981); a clip the track took at
    // entry returns early in _onClipConnected.
    // A track that has not entered reads its upgraded clip elements when it
    // enters; _onClipConnected appends the clip to an entered track as a
    // loading clip (a loaded one for MIDI notes) (#848), also one that was not
    // defined yet when its track entered (#981).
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

  /** The properties whose change is announced with `daw-clip-update`. */
  protected _announcedProperties(): readonly string[] {
    return Object.keys(this._declared);
  }

  updated(changed: PropertyValues) {
    if (!this._hasRendered) {
      this._hasRendered = true;
      return;
    }
    if (this._announcedProperties().some((p) => changed.has(p as keyof this))) {
      // Resolve parent <daw-track> at dispatch time so consumers don't need
      // to walk closest('daw-track') themselves. trackId may be empty if the
      // clip is mounted outside a track (developer error).
      this.dispatchEvent(
        new CustomEvent('daw-clip-update', {
          bubbles: true,
          composed: true,
          detail: { trackId: this._trackId, clipId: this.clipId },
        })
      );
    }
  }
}
