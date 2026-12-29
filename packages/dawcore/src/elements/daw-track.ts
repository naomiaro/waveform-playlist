import { createTrackId, shownValue } from '@waveform-playlist/core';
import { LitElement, html } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import type { PropertyValues } from 'lit';
import type {
  PanLaw,
  RenderMode,
  ColorMapValue,
  SpectrogramConfig,
  Timebase,
  TrackKind,
  TrackId,
} from '@waveform-playlist/core';
import type { EffectState as TrackEffectState, SerializedEffectEntry } from '../effects/types';
import { normalizeRenderMode } from '../types';
import type { DawTrackUpdateDetail } from '../events';
import {
  detachedWarning,
  linkHostOf,
  setCustomState,
  type TrackLinkValues,
} from '../interactions/element-links';
import { declaredPanLaw } from '../utils/track-mix';
import { declaredTimebase } from '../utils/declared-timebase';
import { ATTRIBUTE_TEXT, requestedNumber } from '../utils/html-numbers';
import { TRACK_NUMBERS } from '../utils/number-specs';
import { editorNotDefinedYet, hostEditorOf } from '../utils/host-editor';

/** The properties whose change the editor hears about (`daw-track-update`). */
const TRACK_PROPS: readonly string[] = [
  'volume',
  'pan',
  'panLaw',
  'muted',
  'soloed',
  'src',
  'name',
  'kind',
  'renderMode',
  'spectrogramConfig',
  'spectrogramColorMap',
];

/** Structural view of the editor's public per-track effects API (keyed by
 *  trackId) — avoids a value-import cycle between daw-track and daw-editor.
 *  These are the same methods consumers can call directly on <daw-editor> for
 *  element-less (drag-dropped / programmatic) tracks; the element just supplies
 *  its own trackId. */
interface TrackEffectsDelegate {
  addTrackEffect(trackId: TrackId, type: string, params?: Record<string, number>): string;
  trackEffects(trackId: TrackId): TrackEffectState[];
  removeTrackEffect(trackId: TrackId, effectId: string): void;
  setTrackEffectParams(trackId: TrackId, effectId: string, params: Record<string, number>): void;
  setTrackEffectBypassed(trackId: TrackId, effectId: string, bypassed: boolean): void;
  moveTrackEffect(trackId: TrackId, effectId: string, newIndex: number): void;
  addTrackWamPlugin(trackId: TrackId, url: string, initialState?: unknown): Promise<string>;
  addTrackFaustEffect(
    trackId: TrackId,
    dspCode: string,
    options?: { name?: string }
  ): Promise<string>;
  openTrackEffectGui(
    trackId: TrackId,
    effectId: string,
    container: HTMLElement
  ): Promise<HTMLElement>;
  closeTrackEffectGui(trackId: TrackId, effectId: string): void;
  getTrackEffectsState(trackId: TrackId): Promise<SerializedEffectEntry[]>;
  setTrackEffectsState(trackId: TrackId, entries: SerializedEffectEntry[]): Promise<void>;
}

@customElement('daw-track')
export class DawTrackElement extends LitElement {
  @property() src = '';

  // --- Live properties (#848): the arrangement's values while the track is
  // in it; the declaration (attributes, a set before entry) otherwise. ---

  /** The track's name: the arrangement's, or as declared. Setting it renames the track (an undo step). */
  @property({ noAccessor: true })
  get name(): string {
    return this._linked('name');
  }
  set name(value: string) {
    this._request('name', value ?? '');
  }
  /** The track's volume, 0 or more (1 is unity). Only text that is all a
   *  number is taken ("0.8", not "0.8x"), as `<input type=range>` does; an
   *  invalid value is ignored with a warning, and the attribute keeps the
   *  page's text (#980). */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get volume(): number {
    return this._linked('volume');
  }
  set volume(given: number | string | null) {
    const value = requestedNumber(given, TRACK_NUMBERS.volume);
    if (value != null) this._request('volume', value);
  }
  /** The track's pan, from -1 (left) to 1 (right); read as `volume` is. */
  @property({ noAccessor: true, converter: ATTRIBUTE_TEXT })
  get pan(): number {
    return this._linked('pan');
  }
  set pan(given: number | string | null) {
    const value = requestedNumber(given, TRACK_NUMBERS.pan);
    if (value != null) this._request('pan', value);
  }
  /**
   * The track's pan law (#684): `'mono'` (equal power, −3 dB per side at
   * centre) or `'stereo'` (unity at centre, panning folds one channel into
   * the other). `pan-law` declares the law the track enters with; without
   * it the track's first decoded audio decides, and the track then keeps
   * that law whatever clips follow. Live: reads the arrangement's value
   * (`'auto'` while the track has no audio), and the editor writes no
   * attribute. Setting `'mono'` or `'stereo'` on an entered track is a
   * request (an undo step); `'auto'` there changes nothing.
   */
  @property({ attribute: 'pan-law', noAccessor: true })
  get panLaw(): PanLaw {
    return this._linked('panLaw');
  }
  set panLaw(value: PanLaw) {
    this._request('panLaw', declaredPanLaw(value));
  }
  /** The stored mute (a take's mute is not shown here). */
  @property({ type: Boolean, noAccessor: true })
  get muted(): boolean {
    return this._linked('muted');
  }
  set muted(value: boolean) {
    this._request('muted', Boolean(value));
  }
  @property({ type: Boolean, noAccessor: true })
  get soloed(): boolean {
    return this._linked('soloed');
  }
  set soloed(value: boolean) {
    this._request('soloed', Boolean(value));
  }

  /**
   * What places the track's clips: in `'seconds'` they stay where they are when
   * the tempo changes, in `'beats'` they stay on their beats. `null` without
   * one: beats for a MIDI track, and for an audio track beats in
   * `timeline-axis="beats"`, once imported, else seconds. Setting it moves nothing; the next
   * tempo change goes by it. Live: the arrangement's value, and a set is an
   * undo step. A value that is none, and `'seconds'` on a MIDI track, is
   * ignored with a warning.
   */
  @property({ noAccessor: true })
  get timebase(): Timebase | null {
    return this._linked('timebase');
  }
  set timebase(given: Timebase | null) {
    const value = declaredTimebase(given, '<daw-track>');
    if (value !== undefined) this._request('timebase', value);
  }

  /** The track's position in the arrangement the editor plays; -1 when it is not there. */
  get index(): number {
    return linkHostOf(this)?._trackIndex(this.trackId) ?? -1;
  }

  /** What the page declared: the attributes, and a property set before the track entered. */
  private _declared: TrackLinkValues = {
    name: '',
    volume: 1,
    pan: 0,
    panLaw: 'auto',
    muted: false,
    soloed: false,
    timebase: null,
    renderMode: 'waveform',
    spectrogramConfig: null,
    spectrogramColorMap: null,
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

  private _linked<K extends keyof TrackLinkValues>(key: K): TrackLinkValues[K] {
    const host = linkHostOf(this);
    const live =
      host?._trackLinkState(this.trackId) === 'live' ? host._trackValues(this.trackId) : null;
    return live ? live[key] : this._declared[key];
  }

  private _request<K extends keyof TrackLinkValues>(key: K, value: TrackLinkValues[K]): void {
    const old = this._linked(key);
    const host = linkHostOf(this);
    const state = host?._trackLinkState(this.trackId) ?? 'pending';
    if (this._fromAttribute || state === 'pending') {
      this._declared = { ...this._declared, [key]: value };
    }
    if (state === 'live') {
      host!._requestTrackChange(this.trackId, { [key]: value } as Partial<TrackLinkValues>);
    } else if (state === 'detached') {
      const label = '<daw-track name="' + this._declared.name + '">';
      const shown = typeof value === 'object' ? shownValue(value) : String(value);
      console.warn(detachedWarning(label, key + ' = ' + shown, host!._detachedReason()));
    }
    this.requestUpdate(key, old);
  }

  /** @internal Shown as `:state(detached)` (#848). */
  _setDetached(detached: boolean): void {
    setCustomState(this._internals, 'detached', detached);
  }

  /**
   * What the track holds: `'audio'` (default) or `'midi'`. Every clip element
   * child must be of this kind (#756). Set it before the track enters: the
   * editor reads it then. Live (#848): once the track has entered, it reads
   * the track's kind, which cannot change; a later change keeps the attribute
   * (the page's declaration) and warns.
   */
  @property({ reflect: true, noAccessor: true, useDefault: true })
  get kind(): TrackKind {
    const host = linkHostOf(this);
    const live =
      host?._trackLinkState(this.trackId) === 'live' ? host._trackKind(this.trackId) : null;
    return live ?? this._kind;
  }
  set kind(value: TrackKind) {
    const host = linkHostOf(this);
    const live =
      host?._trackLinkState(this.trackId) === 'live' ? host._trackKind(this.trackId) : null;
    if (live && value !== live) {
      console.warn(
        '[dawcore] <daw-track> "' +
          (this._declared.name || 'Untitled') +
          '": kind cannot change after the track has loaded (still "' +
          live +
          '"). Remove the track and add one of the other kind.'
      );
      // The attribute is the page's declaration: it keeps what was written.
      if (!this._fromAttribute) return;
    }
    if (value !== 'audio' && value !== 'midi') {
      console.warn(
        '[dawcore] <daw-track kind="' +
          String(value) +
          "\"> is not a track kind ('audio' or 'midi'); keeping \"" +
          this._kind +
          '"'
      );
      return;
    }
    const old = this._kind;
    this._kind = value;
    this.requestUpdate('kind', old);
  }
  private _kind: TrackKind = 'audio';

  /**
   * How an audio track is drawn: `'waveform'` or `'spectrogram'`. `'both'` is
   * kept as set and drawn as a spectrogram until #491, with a warning. A MIDI
   * track is drawn as its piano roll, and once entered its mode does not
   * change. Any other value is `'waveform'`, with a warning. Live: the
   * arrangement's value, and a set is an undo step.
   */
  @property({ attribute: 'render-mode', noAccessor: true })
  get renderMode(): RenderMode {
    return this._linked('renderMode');
  }
  set renderMode(value: RenderMode) {
    // From markup any string, and null when the attribute is removed.
    this._request('renderMode', normalizeRenderMode(value));
  }

  /**
   * This track's spectrogram settings; a field it does not give comes from the
   * editor's. Live: the arrangement's value, and a set is an undo step (give a
   * new object: a changed field of the one it has is not seen).
   */
  @property({ attribute: false, noAccessor: true })
  get spectrogramConfig(): SpectrogramConfig | null {
    return this._linked('spectrogramConfig');
  }
  set spectrogramConfig(value: SpectrogramConfig | null) {
    this._request('spectrogramConfig', value ?? null);
  }

  /** This track's spectrogram colour map; `null`: the editor's. Live, as `spectrogramConfig`. */
  @property({ attribute: false, noAccessor: true })
  get spectrogramColorMap(): ColorMapValue | null {
    return this._linked('spectrogramColorMap');
  }
  set spectrogramColorMap(value: ColorMapValue | null) {
    this._request('spectrogramColorMap', value ?? null);
  }

  readonly trackId = createTrackId();

  // The children stay light-DOM children, so the clip elements are queryable; the
  // shadow root draws only `slot="controls"` content (#484).
  render() {
    return html`<slot name="controls" @slotchange=${this._onControlsSlotChange}></slot>`;
  }

  private _onControlsSlotChange = (): void => {
    linkHostOf(this)?._controlsContentChanged();
  };

  // --- Effects API (delegates to the owning <daw-editor>) ---

  addEffect(type: string, params?: Record<string, number>): string {
    return this._effectsEditor().addTrackEffect(this.trackId, type, params);
  }

  /** Load a WAM plugin (via the optional @dawcore/wam peer) into this track's chain. */
  addWamPlugin(url: string, initialState?: unknown): Promise<string> {
    return this._effectsEditor().addTrackWamPlugin(this.trackId, url, initialState);
  }

  /**
   * Compile Faust DSP source in the browser (via the optional @dawcore/faust
   * peer) and add the resulting WAM to this track's chain. Compile errors
   * keep their Faust line/column diagnostics and leave the chain untouched.
   */
  addFaustEffect(dspCode: string, options?: { name?: string }): Promise<string> {
    return this._effectsEditor().addTrackFaustEffect(this.trackId, dspCode, options);
  }

  /** Snapshot this track's chain in its persisted form (see dawcore README). */
  getEffectsState(): Promise<SerializedEffectEntry[]> {
    return this._hostEditor()?.getTrackEffectsState(this.trackId) ?? Promise.resolve([]);
  }

  /** Replace this track's chain with a persisted snapshot. */
  setEffectsState(entries: SerializedEffectEntry[]): Promise<void> {
    return this._effectsEditor().setTrackEffectsState(this.trackId, entries);
  }

  /**
   * Open (lazily creating) the GUI for one of this track's effects into a
   * consumer-provided container. Closing hides without interrupting audio;
   * the element is cached for reopen. See <daw-editor>.openEffectGui.
   */
  openEffectGui(effectId: string, container: HTMLElement): Promise<HTMLElement> {
    return this._effectsEditor().openTrackEffectGui(this.trackId, effectId, container);
  }

  /** Hide an effect's GUI (cached for reopen — never destroys). */
  closeEffectGui(effectId: string): void {
    this._effectsEditor().closeTrackEffectGui(this.trackId, effectId);
  }

  removeEffect(effectId: string): void {
    this._effectsEditor().removeTrackEffect(this.trackId, effectId);
  }

  setEffectParams(effectId: string, params: Record<string, number>): void {
    this._effectsEditor().setTrackEffectParams(this.trackId, effectId, params);
  }

  setEffectBypassed(effectId: string, bypassed: boolean): void {
    this._effectsEditor().setTrackEffectBypassed(this.trackId, effectId, bypassed);
  }

  moveEffect(effectId: string, newIndex: number): void {
    this._effectsEditor().moveTrackEffect(this.trackId, effectId, newIndex);
  }

  get effects(): TrackEffectState[] {
    return this._hostEditor()?.trackEffects(this.trackId) ?? [];
  }

  /** The editor around this track; null when there is none, or it is not defined yet (#981). */
  private _hostEditor(): TrackEffectsDelegate | null {
    return hostEditorOf<TrackEffectsDelegate>(this, 'trackEffects');
  }

  private _effectsEditor(): TrackEffectsDelegate {
    const editor = this._hostEditor();
    if (!editor) {
      throw new Error(
        editorNotDefinedYet(this)
          ? '[waveform-playlist] <daw-track> effects API: its parent <daw-editor> is not defined yet'
          : '[waveform-playlist] <daw-track> effects API requires the track to be inside a <daw-editor>'
      );
    }
    return editor;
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
    // Defer so the editor's connectedCallback (which registers the
    // daw-track-connected listener) has time to run when the elements are
    // defined in one task. An editor defined in a later task misses this
    // event and finds the track when it connects (#981).
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-track-connected', {
          bubbles: true,
          composed: true,
          detail: { trackId: this.trackId, element: this },
        })
      );
    }, 0);
  }

  // Track removal is detected by the editor's MutationObserver,
  // not by dispatching from disconnectedCallback (detached elements
  // cannot bubble events to ancestors).

  private _hasRendered = false;

  updated(changed: PropertyValues) {
    // Skip the initial render — all properties appear in `changed` on first
    // update, but the editor handles initial state via daw-track-connected.
    if (!this._hasRendered) {
      this._hasRendered = true;
      return;
    }

    // The names go in the event (#843): the editor's _onTrackUpdate takes src
    // when it is among them. The others do not go through this event: their
    // setters ask the editor directly (#848).
    const trackChanged = TRACK_PROPS.filter((p) => changed.has(p as keyof this));

    if (trackChanged.length > 0) {
      const detail: DawTrackUpdateDetail = { trackId: this.trackId, changed: trackChanged };
      this.dispatchEvent(
        new CustomEvent('daw-track-update', {
          bubbles: true,
          composed: true,
          detail,
        })
      );
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-track': DawTrackElement;
  }
}
