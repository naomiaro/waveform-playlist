import { LitElement, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  annotationIndexAfter,
  annotationWidgetAction,
  compareAnnotationOrder,
  isTickBasedAnnotation,
  moveAnnotationEdge,
  remapBindings,
  takenByShortcutsFirst,
  DEFAULT_ANNOTATION_LANE_HEIGHT,
  DEFAULT_ANNOTATION_SHORTCUTS,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationEdgeMove,
  AnnotationShortcutMap,
  AnnotationShortcutAction,
  AnnotationStore,
  ShortcutBindings,
} from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import type { DawAnnotationElement } from './daw-annotation';
import { TrackAnnotations } from '../annotations/track-annotations';
import { copyAnnotation } from '../annotations/track-patch';
import { editorTempo } from '../annotations/editor-tempo';
import { editorNotDefinedYet, hostEditorOf, missingEditorText } from '../utils/host-editor';
import { annotationLaneHeight, isValidAnnotationLaneHeight } from '../utils/annotation-lane-height';

/** The properties the editor draws in this track's lane and spacer row: a
 *  change to one after the track connected asks the editor to redraw. */
const DRAWN_PROPERTIES = ['height', 'name', 'boxLabel', 'editable'] as const;

/** Structural view of the host editor — only what this element touches. */
interface AnnotationHostEditor extends HTMLElement {
  requestUpdate(): void;
  /** A play of the annotation; with continuous play off it ends at the
   *  annotation's end, and a Pause and a Play from the cursor carry it on. */
  _playAnnotation(track: DawAnnotationTrackElement, annotation: AnnotationData): Promise<void>;
  /** Switching continuous play on while playing an annotation from `track`
   *  drops its end and ends that annotation play (#1271). */
  _onAnnotationContinuousPlay(track: DawAnnotationTrackElement): void;
  /** Before the first ready a play does nothing: true then. */
  _refusePlayBeforeReady(): boolean;
  readonly _playheadHeld: boolean;
  _annotationSecondsToTicks(seconds: number): number;
  _annotationTicksToSeconds(ticks: number): number;
  readonly _hasAnnotationTempo: boolean;
  ppqn: number;
}

/**
 * Declarative annotation track. It owns its annotations (#983): a store made
 * with the element and kept for its life, entered from its direct
 * <daw-annotation> children (their attributes and text are the page's
 * declaration, never written). The page reads `annotations` and
 * `annotationStore` and changes annotations through the elements; the
 * library's edits (boundary keys, the editor's drag, the list's text edit)
 * write the store. It also owns the selection and the programmatic API; the
 * host <daw-editor> renders the timeline lane, <daw-annotation-list> the text
 * panel. Its children stay light-DOM children; a shadow root with no slot
 * draws nothing (#976).
 */
@customElement('daw-annotation-track')
export class DawAnnotationTrackElement extends LitElement {
  @property({ type: Boolean, reflect: true }) editable = false;
  @property({ type: Boolean, reflect: true, attribute: 'link-endpoints' }) linkEndpoints = false;
  private _continuousPlay = false;

  @property({ type: Boolean, reflect: true, noAccessor: true, attribute: 'continuous-play' })
  get continuousPlay(): boolean {
    return this._continuousPlay;
  }

  set continuousPlay(value: boolean) {
    const next = Boolean(value);
    const prev = this._continuousPlay;
    if (next === prev) return;
    this._continuousPlay = next;
    this.requestUpdate('continuousPlay', prev);
    // Notify synchronously on false -> true so the editor drops the running
    // annotation play's end at once (#1271), before a pause() in the same
    // task can arm a resume. Switching it off leaves playback untouched.
    if (next) {
      this._hostEditor('_onAnnotationContinuousPlay')?._onAnnotationContinuousPlay(this);
    }
  }
  /** Lane box label mode: 'text' (default) | 'id' (the annotation's id,
   * or its 1-based position when the id is a generated one) | 'none' (pure region bars). The list
   * always shows full text — this only affects the timeline lane. */
  @property({ reflect: true, useDefault: true, attribute: 'box-label' })
  boxLabel: 'text' | 'id' | 'none' = 'text';
  /** Display label for the editor's controls-column lane row (mirrors
   * <daw-track name>). Empty = blank spacer (opt-in, no layout change). */
  @property({ reflect: true, useDefault: true }) name = '';
  /** The height as the page gave it: the attribute's text, a property value,
   *  or null for none. `height` reports the height drawn from it. */
  private _givenHeight: unknown = null;
  private _warnedInvalidHeight = false;

  /** Height in pixels of this track's lane in the editor (and of its row in
   *  the controls column). Default 32. Follows `canvas.height`: the text is
   *  read by HTML's integer rules ("40px" is 40, "12.5" is 12), a number set
   *  from JavaScript is cut to whole pixels, and a value that gives no whole
   *  pixels from 1 to 2147483647 draws 32; the property reports what is
   *  drawn, while the attribute keeps the page's text (except that a
   *  property set and a later attribute set before the next update end with
   *  the drawn value: Lit reflects at the update, not at the set). Unlike canvas, 0 is
   *  refused too, we warn once per element, and a string set from JavaScript
   *  is read as the attribute is ("50px" is 50; canvas gives 0). Every
   *  property set writes the drawn value to the attribute, null included
   *  (it draws and writes 32); the default is not written until then, and
   *  removing the attribute goes back to it. */
  // useDefault: Lit records a getter-backed property's value as a change at
  // the first update and reflects it (it cannot tell an initializer apart),
  // which wrote height="32" onto every track, over a page's "abc" too. With
  // useDefault that first call only records the default.
  // hasChanged: every set is a change, so a property set always writes the
  // drawn value (as canvas.height does), also when it leaves the drawn
  // height as it was; a set from the attribute is never reflected back.
  @property({
    reflect: true,
    noAccessor: true,
    useDefault: true,
    hasChanged: () => true,
    converter: {
      fromAttribute: (text: string | null) => text,
      toAttribute: (height: number) => String(height),
    },
  })
  get height(): number {
    return this._givenHeight == null
      ? DEFAULT_ANNOTATION_LANE_HEIGHT
      : annotationLaneHeight(this._givenHeight);
  }

  set height(value: number | string | null | undefined) {
    const drawn = this.height;
    this._givenHeight = value ?? null;
    if (value != null) this._warnIfInvalidHeight(value);
    // The warning is given here: only the setter sees the given value; the
    // update sees the drawn one.
    this.requestUpdate('height', drawn);
  }

  // --- The annotations (#983) ---

  /** The owner of this track's annotations, made with the element and kept
   *  for its life. Private, so its writes are not in the package's
   *  declarations: the editor's controller, the drag and the list reach it
   *  through `trackOwner()`. */
  private readonly _owner = new TrackAnnotations(this);

  /** @internal True while a connected editor's AnnotationController draws
   *  this track (the controller sets and clears it). A seconds set on a live
   *  tick-based annotation is then refused: in an editor its seconds follow
   *  its ticks. */
  _isDrawnByEditor = false;
  /**
   * @internal Connected since the editor last registered it: a removal the
   * editor reads then took the track out and put it back, which a
   * `moveBefore()` does not.
   */
  _isConnectedAnew = false;

  /** The store's annotations, read-only: `getAnnotations()` (a frozen array,
   *  the same until a change) and `subscribe()`. The page changes annotations
   *  through the `<daw-annotation>` elements. The listener gets no argument:
   *  a page follows an element's id change through the element, and the
   *  track's selection follows it by itself. */
  get annotationStore(): Pick<AnnotationStore, 'getAnnotations'> & {
    subscribe(listener: () => void): () => void;
  } {
    return this._owner.view;
  }

  /** The annotations in time order (by start tick in a tick-based track), as
   *  fresh mutable copies. */
  get annotations(): AnnotationData[] {
    return this._owner.list().map(copyAnnotation);
  }

  /** Child `<daw-annotation>` elements: those of the track's kind (tick-based
   *  or seconds-based, as the store's annotations are; seconds-based while the
   *  store is empty) in the store's time order of their read times (core's
   *  `compareAnnotationOrder`; a read time includes a set that waits for the end
   *  of the task), then any of the other kind, which the track
   *  refuses, in their own time order. Pending and detached children are
   *  included, so this does not pair one to one with `annotations`. */
  get annotationElements(): DawAnnotationElement[] {
    // Each read flushes: read each element's times once, then sort.
    const children = this.querySelectorAll<DawAnnotationElement>(':scope > daw-annotation');
    const first = this._owner.list()[0];
    const trackTicks = first !== undefined && isTickBasedAnnotation(first);
    const read = Array.from(children, (el) => {
      const times = {
        start: el.start,
        end: el.end,
        startTick: el.startTick ?? undefined,
        endTick: el.endTick ?? undefined,
      };
      return { el, times, otherKind: isTickBasedAnnotation(times) !== trackTicks };
    });
    // Two kinds are never compared with each other: ticks and seconds are not
    // one scale (a detached element's seconds need not follow its ticks).
    return read
      .sort(
        (a, b) =>
          Number(a.otherKind) - Number(b.otherKind) || compareAnnotationOrder(a.times, b.times)
      )
      .map(({ el }) => el);
  }

  // --- Selection (UI state, kept by the owner: never an attribute) ---

  /** The selected annotation's id. A set to an id the store does not hold
   *  warns and is ignored; `daw-annotation-select` fires on a change. */
  get activeAnnotationId(): string | null {
    return this._owner.selectedId;
  }

  set activeAnnotationId(value: string | null) {
    this._owner.selectedId = value;
  }

  // --- Navigation methods (spec API) ---

  selectNext(): void {
    this._selectByOffset(1, 0);
  }

  selectPrevious(): void {
    this._selectByOffset(-1, -1);
  }

  selectFirst(): void {
    const list = this._owner.list();
    if (list.length > 0) this.activeAnnotationId = list[0].id;
  }

  selectLast(): void {
    const list = this._owner.list();
    if (list.length > 0) this.activeAnnotationId = list[list.length - 1].id;
  }

  clearSelection(): void {
    this.activeAnnotationId = null;
  }

  /** offset: +1 next / -1 previous; noSelectionIndex: 0 → first, -1 → last. */
  private _selectByOffset(offset: number, noSelectionIndex: number): void {
    const list = this._owner.list();
    if (list.length === 0) return;
    const selected = this._owner.selectedId;
    const currentIndex = list.findIndex((a) => a.id === selected);
    const nextIndex =
      currentIndex === -1
        ? (noSelectionIndex + list.length) % list.length
        : (currentIndex + offset + list.length) % list.length;
    this.activeAnnotationId = list[nextIndex].id;
  }

  // --- Playback (spec API) ---

  playActive(): void {
    const active = this._activeAnnotation();
    if (!active) return;
    const editor = this._hostEditor('_playAnnotation');
    if (!editor) {
      console.warn(
        '[dawcore] <daw-annotation-track> playActive: ' +
          missingEditorText(this) +
          ' — call ignored'
      );
      return;
    }
    void editor._playAnnotation(this, active);
  }

  /**
   * @internal A click on an annotation (its box, its list row) or Enter on it:
   * select it and play it, as the React editor's `playAnnotation` (#1272).
   * Before the editor's first ready, and while a take runs (#1294), it does
   * nothing, the selection included.
   */
  _selectAndPlay(id: string): void {
    const editor = this._hostEditor('_refusePlayBeforeReady');
    if (editor?._refusePlayBeforeReady() || editor?._playheadHeld) return;
    this.activeAnnotationId = id;
    this.playActive();
  }

  // --- Boundary editing (spec API) ---

  moveStartBoundary(deltaMs: number): void {
    this._moveBoundary(deltaMs, true);
  }

  moveEndBoundary(deltaMs: number): void {
    this._moveBoundary(deltaMs, false);
  }

  /** One store write, computed from the list as it is now. */
  private _moveBoundary(deltaMs: number, isStart: boolean): void {
    if (!this.editable) {
      console.warn(
        '[dawcore] daw-annotation-track: boundary editing requires the editable attribute'
      );
      return;
    }
    const id = this._owner.selectedId;
    if (id === null) return;
    // The tempo a tick-based edit needs of the editor.
    const editor = this._hostEditor('_annotationTicksToSeconds');
    const move: AnnotationEdgeMove = {
      id,
      edge: isStart ? 'start' : 'end',
      by: deltaMs / 1000,
      linkEndpoints: this.linkEndpoints,
      tempo: editorTempo(editor),
    };
    let hasNoTempo = false;
    this._owner.write((current) => {
      const next = moveAnnotationEdge(current, move);
      hasNoTempo = next === null;
      return next ?? current;
    });
    if (hasNoTempo) {
      console.warn(
        '[dawcore] daw-annotation-track: tick-based boundary edits need a parent <daw-editor> for tempo conversion' +
          (editorNotDefinedYet(this) ? ' (it is not defined yet)' : '') +
          (editor ? ' (its engine is gone, and the next one is not there yet)' : '') +
          ' — call ignored'
      );
    }
  }

  private _activeAnnotation(): AnnotationData | null {
    const id = this.activeAnnotationId;
    if (id === null) return null;
    const active = this._owner.list().find((a) => a.id === id);
    return active ? copyAnnotation(active) : null;
  }

  /** The editor around this track, if it has `method`; null when there is
   *  none, or it is not defined yet (#981). */
  private _hostEditor(method: keyof AnnotationHostEditor & string): AnnotationHostEditor | null {
    return hostEditorOf<AnnotationHostEditor>(this, method);
  }

  // --- Keyboard remapping (accessor pair: cache invalidation on set) ---

  private _annotationShortcuts: AnnotationShortcutMap | null = null;
  private _bindings: ShortcutBindings<AnnotationShortcutAction> | null = null;

  /** The remap of the annotation keys, read by both widgets (the editor's
   *  lane and `<daw-annotation-list>`): an action given here keeps only the
   *  binding given; `null` is core's defaults. */
  get annotationShortcuts(): AnnotationShortcutMap | null {
    return this._annotationShortcuts;
  }
  set annotationShortcuts(value: AnnotationShortcutMap | null) {
    this._annotationShortcuts = value;
    this._bindings = null;
  }

  private _shortcutBindings(): ShortcutBindings<AnnotationShortcutAction> {
    if (!this._bindings) {
      this._bindings = remapBindings(DEFAULT_ANNOTATION_SHORTCUTS, this._annotationShortcuts);
    }
    return this._bindings;
  }

  /**
   * @internal The index of the annotation the widgets' Tab stop is on: the
   * selected annotation, else the last one selected (a deselect leaves the
   * Tab stop where focus is, the roving-tabindex rule), else the first; -1
   * with no annotations. The React hook's rule.
   */
  _tabStopIndex(): number {
    const list = this._owner.list();
    if (list.length === 0) return -1;
    const last = this._owner.lastSelectedId;
    const at = last === null ? -1 : list.findIndex((a) => a.id === last);
    return at === -1 ? 0 : at;
  }

  /**
   * @internal A key press in one of this track's widgets (the editor's lane,
   * a `<daw-annotation-list>`): the annotation keys act only while focus is
   * in a widget (#723). `id` is the annotation whose box or row has focus
   * (the widget's Tab stop). Returns the action it ran, or null when the key is
   * not an annotation key there; an action it ran has its default prevented
   * and its propagation stopped. The page's own shortcuts and Stop while
   * playing come first, those of the editor around this track only
   * (`takenByShortcutsFirst`, #1170), and an Escape that a drag cancel
   * already prevented does nothing else (#848).
   */
  _handleWidgetKey(e: KeyboardEvent, id: string): AnnotationShortcutAction | null {
    if (e.key === 'Escape' && e.defaultPrevented) return null;
    if (takenByShortcutsFirst(this.closest('daw-editor'), e)) return null;
    const list = this._owner.list();
    const index = list.findIndex((a) => a.id === id);
    const selected = index >= 0 && list[index].id === this._owner.selectedId;
    const action = annotationWidgetAction(e, this._shortcutBindings(), {
      count: list.length,
      index,
      selected,
      editable: this.editable,
    });
    if (action === null) return null;
    e.preventDefault();
    e.stopPropagation();
    try {
      this._runWidgetAction(action, list, index, selected);
    } catch (err) {
      console.warn('[dawcore] Annotation shortcut failed (key=' + e.key + '): ' + String(err));
      this.dispatchEvent(
        new CustomEvent('daw-error', {
          bubbles: true,
          composed: true,
          detail: { operation: 'annotation-shortcut', key: e.key, error: err },
        })
      );
    }
    return action;
  }

  private _runWidgetAction(
    action: AnnotationShortcutAction,
    list: readonly AnnotationData[],
    index: number,
    selected: boolean
  ): void {
    const next = annotationIndexAfter(action, list.length, index, selected);
    if (next !== null) {
      this.activeAnnotationId = list[next].id;
      return;
    }
    switch (action) {
      case 'clearSelection':
        this.clearSelection();
        break;
      case 'moveStartEarlier':
        this.moveStartBoundary(-10);
        break;
      case 'moveStartLater':
        this.moveStartBoundary(10);
        break;
      case 'moveEndEarlier':
        this.moveEndBoundary(-10);
        break;
      case 'moveEndLater':
        this.moveEndBoundary(10);
        break;
      case 'playActive':
        this._selectAndPlay(list[index].id);
        break;
    }
  }

  // --- Lifecycle ---

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    // The editor draws the lane from these properties; it does not observe
    // them, so a change after the track entered would show only at the
    // editor's next unrelated render. On the first update the editor may not
    // have registered the track yet (daw-annotation-track-connected is
    // deferred); the extra request then is harmless.
    if (DRAWN_PROPERTIES.some((name) => changed.has(name))) {
      // A <daw-editor> not defined yet is no editor here (#981); it reads
      // this track when it connects.
      this._hostEditor('requestUpdate')?.requestUpdate();
    }
    // Internal (not in DawEventMap): the <daw-annotation-list> views of this
    // track listen for it on the track to redraw their edit controls and
    // their name (the grid's label).
    if (changed.has('editable') || changed.has('name')) {
      this.dispatchEvent(new Event('daw-annotation-track-drawn-change'));
    }
  }

  /** Warned in the setter, not in `updated()`: only the setter sees the
   *  given value; the update sees the drawn one. */
  private _warnIfInvalidHeight(given: unknown): void {
    if (this._warnedInvalidHeight || isValidAnnotationLaneHeight(given)) return;
    this._warnedInvalidHeight = true;
    console.warn(
      '[dawcore] daw-annotation-track: height "' +
        (Object.is(given, -0) ? '-0' : String(given)) +
        '" is not a whole number of pixels from 1 to 2147483647; the lane is drawn ' +
        DEFAULT_ANNOTATION_LANE_HEIGHT +
        ' px high'
    );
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
    // Upgrade-property dance: a remap assigned before element definition
    // created an own property shadowing the accessor — re-route it.
    if (Object.prototype.hasOwnProperty.call(this, 'annotationShortcuts')) {
      const value = (this as Record<string, unknown>)['annotationShortcuts'];
      delete (this as Record<string, unknown>)['annotationShortcuts'];
      this.annotationShortcuts = value as AnnotationShortcutMap | null;
    }
    this._isConnectedAnew = true;
    this._announceConnected();
    // On connect the track reads its children (an upgrade of this
    // track gives its observer no record of the children it already has).
    this._owner.flush();
  }

  /**
   * A move with `Node.moveBefore()`: the browser calls this instead of
   * `disconnectedCallback` and `connectedCallback`. The track announces its
   * new place, which can be in another editor.
   */
  connectedMoveCallback(): void {
    this._announceConnected();
  }

  /** Tells the editor this element is here (a connect or a `moveBefore()`), once its listener is there. */
  private _announceConnected(): void {
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-annotation-track-connected', {
          bubbles: true,
          composed: true,
          detail: { element: this },
        })
      );
    }, 0);
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation-track': DawAnnotationTrackElement;
  }
}
