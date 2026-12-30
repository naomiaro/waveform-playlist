import { LitElement, css } from 'lit';
import { customElement } from 'lit/decorators.js';
import type { AnnotationData } from '@waveform-playlist/core';
import { STRICT_NON_NEGATIVE, requestedNumber, type DataNumberSpec } from '../utils/html-numbers';
import { setCustomState } from '../interactions/element-links';
import { ownerForHost, ownerOf, requestOnStash } from '../annotations/track-annotations';
import type { AnnotationRequest } from '../annotations/track-annotations';
import { copyAnnotation, textToLines } from '../annotations/track-patch';
import {
  isBeatBasedAnnotation as hasBothBeats,
  createAnnotationId,
  warnOfOldTicks,
} from '@waveform-playlist/core';

const time = (attribute: string): DataNumberSpec => ({
  element: 'daw-annotation',
  attribute,
  fallback: 0,
  rule: STRICT_NON_NEGATIVE,
});
const beat = (attribute: string): DataNumberSpec => ({
  element: 'daw-annotation',
  attribute,
  fallback: null,
  rule: STRICT_NON_NEGATIVE,
});

type BeatKey = 'startBeat' | 'endBeat';
type DataKey = 'start' | 'end' | BeatKey;

const DATA_KEYS: readonly DataKey[] = ['start', 'end', 'startBeat', 'endBeat'];

const SPECS: Readonly<Record<DataKey, DataNumberSpec>> = {
  start: time('start'),
  end: time('end'),
  startBeat: beat('start-beat'),
  endBeat: beat('end-beat'),
};

/** The attributes and properties in ticks, which only warn. */
const OLD_KEYS: Readonly<Record<string, 'startTick' | 'endTick'>> = {
  'start-tick': 'startTick',
  'end-tick': 'endTick',
};

/** The data attributes, read by `attributeChangedCallback` itself. */
const KEY_OF_ATTRIBUTE: Readonly<Record<string, DataKey | undefined>> = {
  start: 'start',
  end: 'end',
  'start-beat': 'startBeat',
  'end-beat': 'endBeat',
};

/** Beats as the store holds them (optional) or as the declaration does (null). */
type Beats = { [K in BeatKey]?: number | null };

/** A request of one field (a valid value: seconds are never null). */
function requestOf(key: DataKey, value: number | null): AnnotationRequest {
  switch (key) {
    case 'start':
      return { start: value as number };
    case 'end':
      return { end: value as number };
    case 'startBeat':
      return { startBeat: value };
    case 'endBeat':
      return { endBeat: value };
  }
}

/**
 * Declarative annotation. Its attributes (`start`, `end`, `start-beat`,
 * `end-beat`, `id`) and text content are the page's declaration, as an
 * `<input>`'s `value` attribute is its default value: the library never
 * writes them (#983). A direct child of a `<daw-annotation-track>` enters that
 * track's store; while it is live, its properties read the store, and a
 * property set, an attribute change or a text change is a request to it.
 * Pending (not in a track yet) or detached (refused by its track,
 * `:state(detached)`), it reads and changes its declaration. Its text stays a
 * light-DOM child; a shadow root with no slot draws nothing (#976).
 */
@customElement('daw-annotation')
export class DawAnnotationElement extends LitElement {
  /** Start time in seconds. Only text that is all a number is taken ("12.5",
   *  not "12.5s"), as `<input type=range>` does; an invalid value (not a
   *  number, negative) is ignored with a warning: nothing changes and the
   *  attribute keeps the page's text (#980). A set never writes the
   *  attribute. In an editor, the seconds of a live beat-based annotation are
   *  derived from its beats: a set is refused with a warning. */
  // Not a Lit @property: Lit's first update reads every property's getter,
  // and these getters flush the track. The attributes are observed and read
  // by attributeChangedCallback; a value set before the upgrade is replayed
  // by the constructor.
  get start(): number {
    const live = this._live();
    return live ? live.start : this._start;
  }
  set start(given: number | string | null) {
    this._setNumber('start', given, false);
  }
  private _start = 0;

  /** End time in seconds; read and set as `start` is. */
  get end(): number {
    const live = this._live();
    return live ? live.end : this._end;
  }
  set end(given: number | string | null) {
    this._setNumber('end', given, false);
  }
  private _end = 0;

  /** Musical start position, in beats: quarter notes from 0, whatever the time
   * signature. Authoritative when an end beat is also
   * set: in an editor, start/end seconds are then derived from the beats.
   * `null` removes it (a live annotation then keeps its current seconds). A
   * value that is not a number of 0 or more ("2.5x" too) is
   * ignored with a warning. A set never writes the attribute. */
  get startBeat(): number | null {
    const live = this._live();
    return live ? (live.startBeat ?? null) : this._startBeat;
  }
  set startBeat(given: number | string | null) {
    this._setNumber('startBeat', given, false);
  }
  private _startBeat: number | null = null;

  /** Musical end position (beats). See startBeat. */
  get endBeat(): number | null {
    const live = this._live();
    return live ? (live.endBeat ?? null) : this._endBeat;
  }
  set endBeat(given: number | string | null) {
    this._setNumber('endBeat', given, false);
  }
  private _endBeat: number | null = null;

  static get observedAttributes(): string[] {
    return [
      ...super.observedAttributes,
      ...Object.keys(KEY_OF_ATTRIBUTE),
      ...Object.keys(OLD_KEYS),
    ];
  }

  constructor() {
    super();
    // A value set before the upgrade is an own property that hides the
    // accessors: take it off and set it through them. Nothing links an
    // element before its upgrade, so this changes the declaration. The page's
    // property set wins over the attribute, as Lit's replay did:
    // the upgrade's attributeChangedCallback calls for those keys come right
    // after the constructor, in the same task, and are skipped until a
    // microtask (also for customElements.upgrade out of the document).
    const preset = new Set<DataKey>();
    for (const key of DATA_KEYS) {
      if (!Object.prototype.hasOwnProperty.call(this, key)) continue;
      const value: unknown = (this as Record<string, unknown>)[key];
      delete (this as Record<string, unknown>)[key];
      this._setNumber(key, value, false);
      preset.add(key);
    }
    for (const key of Object.values(OLD_KEYS)) {
      const given = Object.getOwnPropertyDescriptor(this, key);
      if (!given) continue;
      delete (this as Record<string, unknown>)[key];
      warnOfOldTicks({ [key]: given.value }, 'annotation');
    }
    if (preset.size === 0) return;
    this._preset = preset;
    queueMicrotask(() => {
      this._preset = null;
    });
  }

  /** Keys the page set as properties before the upgrade (until a microtask). */
  private _preset: ReadonlySet<DataKey> | null = null;

  /** A data attribute's change changes the declaration; while the element is
   *  live it is also a request. The same text again is no change. */
  attributeChangedCallback(name: string, old: string | null, value: string | null): void {
    const key = KEY_OF_ATTRIBUTE[name];
    if (key === undefined) {
      if (name in OLD_KEYS) warnOfOldTicks({ [OLD_KEYS[name]]: value }, 'annotation');
      super.attributeChangedCallback(name, old, value);
      return;
    }
    if (old === value) return;
    // The upgrade's call for an attribute the page also set as a property:
    // the property wins, the attribute keeps its text.
    if (old === null && this._preset?.has(key)) return;
    this._setNumber(key, value, true);
  }

  /**
   * One set of a number; a refused value changes nothing (#980). While live it
   * is a request to the track the element is linked to, judged with the task's
   * other sets (landed at the track's next flush when it fits, refused only at the
   * end of the task; no flush here). It changes the
   * declaration when it comes from the attribute, when the element is not
   * live, and when the element is not a direct child of a track: a set right
   * after a removal stays in the declaration, and is also a request so that a
   * move through a fragment in this task carries it. On an element in no track
   * that waits with a removal stash, the stash takes it too.
   */
  private _setNumber(key: DataKey, given: unknown, fromAttribute: boolean): void {
    const value = requestedNumber(given, SPECS[key]);
    if (value === undefined) return;
    const owner = ownerOf(this);
    // No target while live: a take-over in progress yields the link (inside a flush).
    const target = owner?.requestTarget(this) ?? null;
    if (fromAttribute || !target || !this._inTrack()) this._declare(key, value);
    if (!owner) {
      requestOnStash(this, requestOf(key, value));
      return;
    }
    if (!target) return;
    owner.request(this, requestOf(key, value));
    // updated() checks the half state once the task's sets are in.
    if (key !== 'start' && key !== 'end') this.requestUpdate();
  }

  /** A direct child of a `<daw-annotation-track>` (one with an owner). */
  private _inTrack(): boolean {
    const parent = this.parentElement;
    return parent !== null && ownerForHost(parent) !== undefined;
  }

  private _declare(key: DataKey, value: number | null): void {
    if (key === 'start') this._start = value as number;
    else if (key === 'end') this._end = value as number;
    else {
      if (key === 'startBeat') this._startBeat = value;
      else this._endBeat = value;
      // updated() warns about a half-declared pair.
      this.requestUpdate();
    }
  }

  /** Beat-based iff both beats are set (authority rule). */
  get isBeatBased(): boolean {
    return hasBothBeats(this._live() ?? { startBeat: this._startBeat, endBeat: this._endBeat });
  }

  private _warnedHalfBeat = false;

  private _warnIfHalfBeat(beats: Beats, id: string): void {
    const halfBeat = (beats.startBeat != null) !== (beats.endBeat != null);
    if (!halfBeat || this._warnedHalfBeat) return;
    this._warnedHalfBeat = true;
    console.warn(
      '[dawcore] daw-annotation "' +
        id +
        '": only one of start-beat/end-beat is set — treated as seconds-based until both are present'
    );
  }

  private readonly _generatedId = createAnnotationId();

  /** Live: the id of its annotation (a page `id` change re-keys it at the next
   *  flush). Otherwise the `id` attribute, else a generated one (`annotation_` and a UUID). */
  get annotationId(): string {
    return this._live()?.id ?? this._declaredId();
  }

  private _declaredId(): string {
    return this.id || this._generatedId;
  }

  /** Live: a fresh copy of its annotation in the store (a lone beat included).
   *  Otherwise the declaration, with beats only when both are set. */
  toAnnotationData(): AnnotationData {
    const live = this._live();
    if (live) return copyAnnotation(live);
    const data = this.declaredData();
    if (hasBothBeats(data)) return data;
    const { id, start, end, lines } = data;
    return { id, start, end, lines };
  }

  /** @internal The declaration the track enters (`id`: the id it asks for). */
  declaredData(): AnnotationData {
    const data: AnnotationData = {
      id: this._declaredId(),
      start: this._start,
      end: this._end,
      lines: textToLines(this.textContent ?? ''),
    };
    if (this._startBeat !== null) data.startBeat = this._startBeat;
    if (this._endBeat !== null) data.endBeat = this._endBeat;
    return data;
  }

  // A page written for ticks. `protected`, so that TypeScript refuses it.
  protected set startTick(value: unknown) {
    warnOfOldTicks({ startTick: value }, 'annotation');
  }
  protected set endTick(value: unknown) {
    warnOfOldTicks({ endTick: value }, 'annotation');
  }

  // Guarded: happy-dom and older browsers have no attachInternals.
  private _internals: ElementInternals | null = this.attachInternals?.() ?? null;

  /** @internal Shown as `:state(detached)` (refused by its track, #983). */
  _setDetached(on: boolean): void {
    setCustomState(this._internals, 'detached', on);
  }

  /**
   * The store's annotation while live, else null. A read flushes the track the
   * element is linked to and the one it is a child of.
   */
  private _live(): AnnotationData | null {
    const parent = this.parentElement;
    const owner = ownerOf(this) ?? (parent ? ownerForHost(parent) : undefined);
    return owner ? owner.liveData(this) : null;
  }

  // A shadow root with no slot draws none of the children (#976: until then
  // this.style.display = 'none' wrote a style attribute onto the page's
  // markup). Views (the editor's lane, <daw-annotation-list>) present the
  // data.
  static styles = css`
    :host {
      display: none;
    }
  `;

  connectedCallback() {
    super.connectedCallback();
    this._enterParent();
    this._announceConnected();
  }

  /** `moveBefore()` gives no disconnect and connect: the same steps run here. */
  connectedMoveCallback() {
    this._enterParent();
    this._announceConnected();
  }

  /**
   * An upgrade gives the track's observer no record, so the parent track is
   * told here; a live element moved in from another track is taken over at
   * once (a move). A parent track not defined yet has no owner:
   * its first flush reads this child.
   */
  private _enterParent(): void {
    const parent = this.parentElement;
    const owner = parent ? ownerForHost(parent) : undefined;
    if (!owner) return;
    const from = ownerOf(this);
    if (from && from !== owner) owner.takeOver(this);
    else owner.childConnected();
  }

  private _announceConnected(): void {
    // Deferred so ancestor listeners (editor / annotation track) register first
    // when parsed all-at-once — same pattern as the clip elements.
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-annotation-connected', {
          bubbles: true,
          composed: true,
          detail: { annotationId: this.annotationId, element: this },
        })
      );
    }, 0);
  }

  protected updated(): void {
    // A half beat pair warns once, checked after the task's sets (as two sets
    // in a row pass through one). Lifecycle code never reads the getters
    // (they flush the track): the store's values without a flush while live,
    // else the private declaration.
    const live = ownerOf(this)?.requestTarget(this) ?? null;
    if (live) this._warnIfHalfBeat(live, live.id);
    else {
      const beats = { startBeat: this._startBeat, endBeat: this._endBeat };
      this._warnIfHalfBeat(beats, this._declaredId());
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation': DawAnnotationElement;
  }
}
