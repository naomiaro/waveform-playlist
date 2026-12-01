import { LitElement, css } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  updateAnnotationBoundaries,
  resolveAnnotationShortcuts,
  matchesKeyBinding,
  keyBelongsToFocusedControl,
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationShortcutMap,
  AnnotationShortcutAction,
  KeyBinding,
} from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import type { DawAnnotationElement } from './daw-annotation';
import {
  ANNOTATION_LANE_HEIGHT,
  annotationLaneHeight,
  isValidAnnotationLaneHeight,
} from '../utils/annotation-lane-height';

/** The properties the editor draws in this track's lane and spacer row: a
 *  change to one after the track connected asks the editor to redraw. */
const DRAWN_PROPERTIES = ['height', 'name', 'boxLabel', 'editable'] as const;

/** Structural view of the host editor — only what this element touches. */
interface AnnotationHostEditor extends HTMLElement {
  requestUpdate(): void;
  play(startTime?: number, endTime?: number): Promise<void>;
  seekTo(time: number): void;
  _annotationClampDuration: number;
  _secondsToTicks(seconds: number): number;
  _ticksToSeconds(ticks: number): number;
  ppqn: number;
}

/**
 * Write boundary-math results back to the <daw-annotation> elements — only
 * edges that actually differ from the element's CURRENT values, so no
 * spurious daw-annotation-update events fire. Targets are resolved by
 * annotation id and diffed against the live element (#609): the math's input
 * snapshot can be ordered differently than the live sorted children mid-drag,
 * so index-paired comparisons are never trustworthy.
 */
export function applyBoundaryResults(
  elements: DawAnnotationElement[],
  after: AnnotationData[]
): void {
  const byId = new Map(elements.map((el) => [el.annotationId, el]));
  for (const next of after) {
    const el = byId.get(next.id);
    if (!el) continue;
    if (el.start !== next.start) el.start = next.start;
    if (el.end !== next.end) el.end = next.end;
  }
}

/**
 * Tick-space sibling of applyBoundaryResults: `after` carries TICK values in
 * start/end. Id-resolved targets diffed against the element's CURRENT values
 * (#609). A tick-based element gets rounded integer ticks PLUS a re-derived
 * seconds cache in the same write pass; a seconds-based element (converted in
 * for mixed-track link math) gets seconds back in ITS authoritative unit and
 * never gains tick attributes.
 */
export function applyTickBoundaryResults(
  elements: DawAnnotationElement[],
  after: AnnotationData[],
  ticksToSeconds: (ticks: number) => number
): void {
  const byId = new Map(elements.map((el) => [el.annotationId, el]));
  for (const next of after) {
    const el = byId.get(next.id);
    if (!el) continue;
    if (el.isTickBased) {
      const startTick = Math.round(next.start);
      const endTick = Math.round(next.end);
      if (el.startTick !== startTick) {
        el.startTick = startTick;
        el.start = ticksToSeconds(startTick);
      }
      if (el.endTick !== endTick) {
        el.endTick = endTick;
        el.end = ticksToSeconds(endTick);
      }
    } else {
      const start = ticksToSeconds(next.start);
      const end = ticksToSeconds(next.end);
      if (el.start !== start) el.start = start;
      if (el.end !== end) el.end = end;
    }
  }
}

/** Map an annotation element into tick-space AnnotationData: tick-based
 * elements use their authoritative ticks; seconds-based neighbors are
 * converted so mixed-track link/collision math runs in one unit space. */
export function tickSpaceData(
  el: DawAnnotationElement,
  editor: { _secondsToTicks(seconds: number): number }
): AnnotationData {
  const base = el.toAnnotationData();
  if (el.isTickBased) {
    return { ...base, start: base.startTick as number, end: base.endTick as number };
  }
  return {
    ...base,
    start: editor._secondsToTicks(base.start),
    end: editor._secondsToTicks(base.end),
  };
}

/**
 * Declarative annotation track. Its children stay light-DOM children; a
 * shadow root with no slot draws nothing (#976). Children are <daw-annotation>
 * elements — their attributes are the single source of truth. This element
 * owns the ephemeral selection state and the programmatic API; the host
 * <daw-editor> renders the timeline lane, <daw-annotation-list> renders the
 * text panel.
 */
@customElement('daw-annotation-track')
export class DawAnnotationTrackElement extends LitElement {
  @property({ type: Boolean, reflect: true }) editable = false;
  @property({ type: Boolean, reflect: true, attribute: 'link-endpoints' }) linkEndpoints = false;
  @property({ type: Boolean, reflect: true, attribute: 'continuous-play' }) continuousPlay = false;
  @property({ type: Boolean, reflect: true, attribute: 'keyboard-controls' })
  keyboardControls = false;
  /** Lane box label mode: 'text' (default) | 'id' (sonnet-style: explicit id
   * attribute, else 1-based position) | 'none' (pure region bars). The list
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
      ? ANNOTATION_LANE_HEIGHT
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

  // --- Selection (ephemeral UI state — deliberately NOT DOM data) ---

  private _activeAnnotationId: string | null = null;

  get activeAnnotationId(): string | null {
    return this._activeAnnotationId;
  }

  set activeAnnotationId(value: string | null) {
    if (value !== null && !this.annotationElements.some((el) => el.annotationId === value)) {
      console.warn(
        '[dawcore] daw-annotation-track: unknown annotation id "' + value + '" — selection ignored'
      );
      return;
    }
    if (value === this._activeAnnotationId) return;
    this._activeAnnotationId = value;
    const active = this._activeElement();
    this.dispatchEvent(
      new CustomEvent('daw-annotation-select', {
        bubbles: true,
        composed: true,
        detail: { annotation: active ? active.toAnnotationData() : null },
      })
    );
  }

  // --- Child access ---

  /** Child annotation elements, sorted by start time. */
  get annotationElements(): DawAnnotationElement[] {
    return Array.from(this.querySelectorAll<DawAnnotationElement>(':scope > daw-annotation')).sort(
      (a, b) => a.start - b.start
    );
  }

  get annotations(): AnnotationData[] {
    return this.annotationElements.map((el) => el.toAnnotationData());
  }

  // --- Navigation methods (spec API) ---

  selectNext(): void {
    this._selectByOffset(1, 0);
  }

  selectPrevious(): void {
    this._selectByOffset(-1, -1);
  }

  selectFirst(): void {
    const list = this.annotationElements;
    if (list.length > 0) this.activeAnnotationId = list[0].annotationId;
  }

  selectLast(): void {
    const list = this.annotationElements;
    if (list.length > 0) this.activeAnnotationId = list[list.length - 1].annotationId;
  }

  clearSelection(): void {
    this.activeAnnotationId = null;
  }

  /** offset: +1 next / -1 previous; noSelectionIndex: 0 → first, -1 → last. */
  private _selectByOffset(offset: number, noSelectionIndex: number): void {
    const list = this.annotationElements;
    if (list.length === 0) return;
    const currentIndex = list.findIndex((el) => el.annotationId === this._activeAnnotationId);
    const nextIndex =
      currentIndex === -1
        ? (noSelectionIndex + list.length) % list.length
        : (currentIndex + offset + list.length) % list.length;
    this.activeAnnotationId = list[nextIndex].annotationId;
  }

  // --- Playback (spec API) ---

  playActive(): void {
    const active = this._activeElement();
    if (!active) return;
    const editor = this._hostEditor();
    if (!editor) {
      console.warn(
        '[dawcore] <daw-annotation-track> playActive: no parent <daw-editor> — call ignored'
      );
      return;
    }
    const data = active.toAnnotationData();
    void editor.play(data.start, this.continuousPlay ? undefined : data.end);
  }

  // --- Boundary editing (spec API) ---

  moveStartBoundary(deltaMs: number): void {
    this._moveBoundary(deltaMs, true);
  }

  moveEndBoundary(deltaMs: number): void {
    this._moveBoundary(deltaMs, false);
  }

  private _moveBoundary(deltaMs: number, isStart: boolean): void {
    if (!this.editable) {
      console.warn(
        '[dawcore] daw-annotation-track: boundary editing requires the editable attribute'
      );
      return;
    }
    const elements = this.annotationElements;
    const index = elements.findIndex((el) => el.annotationId === this._activeAnnotationId);
    if (index === -1) return;
    const active = elements[index];

    if (active.isTickBased) {
      const editor = this._hostEditor();
      if (!editor) {
        console.warn(
          '[dawcore] daw-annotation-track: tick-based boundary edits need a parent <daw-editor> for tempo conversion — call ignored'
        );
        return;
      }
      // Tick space: siblings converted in; ms delta converted at the edge's
      // local tempo (correct under variable-tempo callbacks).
      const tickData = elements.map((el) => tickSpaceData(el, editor));
      const edgeTick = isStart ? tickData[index].start : tickData[index].end;
      const edgeSeconds = editor._ticksToSeconds(edgeTick);
      const deltaTicks =
        editor._secondsToTicks(edgeSeconds + deltaMs / 1000) - editor._secondsToTicks(edgeSeconds);
      const clamp = this._timelineDuration();
      const updated = updateAnnotationBoundaries(
        {
          annotationIndex: index,
          newTime: edgeTick + deltaTicks,
          isDraggingStart: isStart,
          annotations: tickData,
          duration: clamp === Infinity ? Infinity : editor._secondsToTicks(clamp),
          linkEndpoints: this.linkEndpoints,
        },
        {
          linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
          minDuration: annotationMinDurationTicks(editor.ppqn),
        }
      );
      applyTickBoundaryResults(elements, updated, (t) => editor._ticksToSeconds(t));
      return;
    }

    const data = elements.map((el) => el.toAnnotationData());
    const edge = isStart ? data[index].start : data[index].end;
    const updated = updateAnnotationBoundaries({
      annotationIndex: index,
      newTime: edge + deltaMs / 1000,
      isDraggingStart: isStart,
      annotations: data,
      duration: this._timelineDuration(),
      linkEndpoints: this.linkEndpoints,
    });
    applyBoundaryResults(elements, updated);
  }

  private _timelineDuration(): number {
    return this._hostEditor()?._annotationClampDuration ?? Infinity;
  }

  private _activeElement(): DawAnnotationElement | null {
    if (this._activeAnnotationId === null) return null;
    return (
      this.annotationElements.find((el) => el.annotationId === this._activeAnnotationId) ?? null
    );
  }

  private _hostEditor(): AnnotationHostEditor | null {
    return this.closest('daw-editor') as AnnotationHostEditor | null;
  }

  // --- Keyboard remapping (accessor pair: cache invalidation on set) ---

  private _annotationShortcuts: AnnotationShortcutMap | null = null;
  private _resolvedShortcuts: Array<{
    action: AnnotationShortcutAction;
    binding: KeyBinding;
  }> | null = null;

  get annotationShortcuts(): AnnotationShortcutMap | null {
    return this._annotationShortcuts;
  }
  set annotationShortcuts(value: AnnotationShortcutMap | null) {
    this._annotationShortcuts = value;
    this._resolvedShortcuts = null;
  }

  private _shortcutEntries(): Array<{ action: AnnotationShortcutAction; binding: KeyBinding }> {
    if (!this._resolvedShortcuts) {
      this._resolvedShortcuts = resolveAnnotationShortcuts(this._annotationShortcuts);
    }
    return this._resolvedShortcuts;
  }

  private static readonly _boundaryActions: ReadonlySet<AnnotationShortcutAction> = new Set([
    'moveStartEarlier',
    'moveStartLater',
    'moveEndEarlier',
    'moveEndLater',
  ]);

  // Capture phase: runs before <daw-keyboard-shortcuts>' bubble-phase listener,
  // giving annotation shortcuts deterministic priority (spec rule).
  private _onKeyDownCapture = (e: KeyboardEvent): void => {
    if (!this.keyboardControls) return;
    if (e.repeat) return;
    // <daw-editor>'s drag cancel (a window capture listener, so it runs
    // first) prevented this Escape: it cancelled a drag and does nothing
    // else, so the selection stays (#848).
    if (e.key === 'Escape' && e.defaultPrevented) return;
    // Same rule as the editor shortcuts: a key the focused control uses itself
    // (text entry, Escape in a modal dialog, Space/Enter on a focused button)
    // is not a shortcut. Reads the composed path, so it
    // sees controls inside shadow roots that `e.target` hides at `document`.
    if (keyBelongsToFocusedControl(e)) return;
    const match = this._shortcutEntries().find((entry) => matchesKeyBinding(e, entry.binding));
    if (!match) return;

    const hasSelection = this._activeAnnotationId !== null;
    // Escape with no selection falls through so a second press reaches the
    // editor's stop shortcut (spec two-press rule).
    if (match.action === 'clearSelection' && !hasSelection) return;
    // Boundary editing requires editable + a selection; don't eat keys otherwise.
    if (DawAnnotationTrackElement._boundaryActions.has(match.action)) {
      if (!this.editable || !hasSelection) return;
    }
    if (match.action === 'playActive' && !hasSelection) return;

    e.preventDefault();
    // stopImmediatePropagation (not stopPropagation): multiple
    // <daw-annotation-track keyboard-controls> elements each register their
    // own capture listener on `document`, and stopPropagation does NOT stop
    // sibling listeners on the same node — only stopImmediatePropagation
    // does (it also implies stopPropagation). Without it, one keypress would
    // act on every annotation track at once. This makes a consumed key act
    // on exactly the first-registered track (DOM order) and also prevents
    // bubble-phase editor shortcuts from firing. Unconsumed keys (Escape
    // with no selection, gated boundary keys) still fall through everywhere
    // via the early returns above.
    e.stopImmediatePropagation();
    try {
      this._runShortcutAction(match.action);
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
  };

  private _runShortcutAction(action: AnnotationShortcutAction): void {
    switch (action) {
      case 'selectPrevious':
        this.selectPrevious();
        break;
      case 'selectNext':
        this.selectNext();
        break;
      case 'selectFirst':
        this.selectFirst();
        break;
      case 'selectLast':
        this.selectLast();
        break;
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
        this.playActive();
        break;
    }
  }

  // --- Lifecycle ---

  protected updated(changed: PropertyValues<this>): void {
    super.updated(changed);
    // The editor draws the lane from these properties; it does not observe
    // them, so a change after the track entered would show only at the
    // editor's next unrelated render. On the first update the editor has not
    // registered the track yet (daw-annotation-track-connected is deferred);
    // the extra request then is harmless.
    if (DRAWN_PROPERTIES.some((name) => changed.has(name))) {
      // A <daw-editor> not defined yet is a plain element with no
      // requestUpdate. (It does not register this track when it upgrades
      // either: the connected event was missed, #981.)
      const editor = this._hostEditor();
      if (typeof editor?.requestUpdate === 'function') editor.requestUpdate();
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
        ANNOTATION_LANE_HEIGHT +
        ' px high'
    );
  }

  private _childObserver: MutationObserver | null = null;

  // A shadow root with no slot draws none of the children (#976: until then
  // this.style.display = 'none' wrote a style attribute onto the page's
  // markup). Views (the editor's lane, <daw-annotation-list>) present the
  // data.
  static styles = css`
    :host {
      display: none;
    }
  `;

  /** The listeners of this connection, aborted in disconnectedCallback. */
  private _listeners: AbortController | null = null;

  connectedCallback() {
    super.connectedCallback();
    // Upgrade-property dance: a remap assigned before element definition
    // created an own property shadowing the accessor — re-route it.
    if (Object.prototype.hasOwnProperty.call(this, 'annotationShortcuts')) {
      const value = (this as Record<string, unknown>)['annotationShortcuts'];
      delete (this as Record<string, unknown>)['annotationShortcuts'];
      this.annotationShortcuts = value as AnnotationShortcutMap | null;
    }
    this._listeners?.abort();
    this._listeners = new AbortController();
    document.addEventListener('keydown', this._onKeyDownCapture, {
      capture: true, // capture phase
      signal: this._listeners.signal,
    });
    setTimeout(() => {
      this.dispatchEvent(
        new CustomEvent('daw-annotation-track-connected', {
          bubbles: true,
          composed: true,
          detail: { element: this },
        })
      );
    }, 0);
    // Clear selection when the active annotation element is removed.
    this._childObserver = new MutationObserver(() => {
      if (
        this._activeAnnotationId !== null &&
        !this.annotationElements.some((el) => el.annotationId === this._activeAnnotationId)
      ) {
        this.activeAnnotationId = null;
      }
    });
    this._childObserver.observe(this, { childList: true });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._listeners?.abort();
    this._listeners = null;
    this._childObserver?.disconnect();
    this._childObserver = null;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation-track': DawAnnotationTrackElement;
  }
}
