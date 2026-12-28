import { html, nothing } from 'lit';
import type { ReactiveController, ReactiveControllerHost } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import {
  annotationBoxName,
  createAnnotationLookup,
  createAnnotationSecondsSweep,
  readableText,
  DEFAULT_ANNOTATION_WIDGET_LABEL,
} from '@waveform-playlist/core';
import type { AnnotationData, AnnotationLookup } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawTimeUpdateDetail } from '../events';
import { annotationLaneHeight } from '../utils/annotation-lane-height';
import { isGeneratedAnnotationId } from '../annotations/generated-id';
import { trackOwner } from '../annotations/track-annotations';
import { CANCELABLE_TOUCH } from '../interactions/touch-hold';
import type { IdsChange } from '../annotations/track-flush';
import { beginFocusBatch, decideFocus, NO_ID_CHANGE } from '../annotations/focus-after-removal';
import type { FocusBatch } from '../annotations/focus-after-removal';
import { isTickBasedAnnotation as isTickBased } from '@waveform-playlist/core';

/** Given ticks only: the element's `end` is then 0, which no tempo gives an end after beat zero. */
const hasNoSeconds = (a: AnnotationData) => a.end === 0;

/** A box's label: the text, nothing, or the id (the 1-based position for a generated id). */
function boxLabelText(mode: string, a: AnnotationData, index: number): string {
  if (mode === 'none') return '';
  if (mode === 'id') return isGeneratedAnnotationId(a.id) ? String(index + 1) : a.id;
  return a.lines.join(' ');
}

export interface AnnotationControllerHost extends ReactiveControllerHost, HTMLElement {
  readonly isPlaying: boolean;
  readonly isPaused: boolean;
  readonly currentTime: number;
  effectiveSampleRate: number;
  /** The seconds of an annotation's tick, by the tempos that place the clips. */
  _annotationTicksToSeconds(ticks: number): number;
  /** False between two engines: the seconds an annotation has stay. */
  readonly _hasAnnotationTempo: boolean;
  /** A registered track left the editor: the editor cancels a drag on it. */
  _annotationTrackDropped(track: DawAnnotationTrackElement): void;
  /** From the press on an edge of an annotation to its release or its cancel. */
  readonly _isAnnotationEdgeHeld: boolean;
  /** `list`, the annotations of `track`, without the moves of an edge drag in
   *  progress: the playing mark counts them from the release. */
  _committedAnnotations(
    track: DawAnnotationTrackElement,
    list: readonly AnnotationData[]
  ): readonly AnnotationData[];
  /** A registered track's annotations changed (also: it was just registered);
   *  `renamed` when ids did. The play of one of them follows it (#1295). */
  _annotationsChanged(
    track: DawAnnotationTrackElement,
    renamed?: ReadonlyMap<string, string>
  ): void;
}

/** The annotation tracks a removed node takes with it: itself, or tracks inside a wrapper. */
function removedTracks(node: Node): DawAnnotationTrackElement[] {
  if (!(node instanceof HTMLElement)) return [];
  const nested = Array.from(
    node.querySelectorAll<DawAnnotationTrackElement>('daw-annotation-track')
  );
  return node.localName === 'daw-annotation-track'
    ? [node as DawAnnotationTrackElement, ...nested]
    : nested;
}

/** What the lanes do with the pointer (`AnnotationDragHandler`). */
export interface AnnotationLanePointer {
  onPointerDown(e: PointerEvent, track: DawAnnotationTrackElement): void;
  onClick(e: MouseEvent, track: DawAnnotationTrackElement): void;
}

/**
 * Registers <daw-annotation-track> light-DOM children, subscribes to each
 * track's store (#983) and renders their timeline lanes inside the editor's
 * shadow DOM. It owns the tempo sweep that derives the seconds of tick-based
 * annotations. Drag interactions live in interactions/annotation-drag.ts.
 */
export class AnnotationController implements ReactiveController {
  private _host: AnnotationControllerHost;
  private _tracks: DawAnnotationTrackElement[] = [];
  private _removalObserver: MutationObserver | null = null;
  /** The store subscription of each registered track. */
  private _unsubscribers: ReadonlyMap<DawAnnotationTrackElement, () => void> = new Map();
  /** The tempo sweep of each track (core's rule, the React editor's too). */
  private _sweeps = new WeakMap<DawAnnotationTrackElement, () => void>();
  /** Playback-following highlight per track, separate from each track's
   *  `activeAnnotationId` (selection) so playback never disturbs selection.
   *  Driven by daw-timeupdate while the editor plays or is paused (#1084),
   *  cleared on daw-stop. Replaced immutably (a fresh Map) on every change. */
  private _playingIds: Map<DawAnnotationTrackElement, string | null> = new Map();
  /** Core's per-frame lookup, one per track: each caches against its track's list. */
  private _lookups = new WeakMap<DawAnnotationTrackElement, AnnotationLookup<AnnotationData>>();
  /** The track of each lane that has had focus (lanes are keyed by track). */
  private _laneTracks = new WeakMap<Element, DawAnnotationTrackElement>();
  /** Per track, the id changes since the lanes were last drawn while focus was
   *  on one of its boxes, and the box to focus once they are drawn. Ended by
   *  the editor's next update (`hostUpdated`). */
  private _focusBatches: ReadonlyMap<
    DawAnnotationTrackElement,
    { lane: HTMLElement; batch: FocusBatch; focus: string | null }
  > = new Map();

  /** The box that had the focus when the editor began to draw. */
  private _focusedBox: HTMLElement | null = null;

  constructor(host: AnnotationControllerHost) {
    this._host = host;
    host.addController(this);
  }

  get tracks(): readonly DawAnnotationTrackElement[] {
    return this._tracks;
  }

  /** Current playback-following highlight id for a track, or `null` when the
   *  playhead isn't inside any of the track's annotations. */
  getPlayingAnnotationId(track: DawAnnotationTrackElement): string | null {
    return this._playingIds.get(track) ?? null;
  }

  /** The height a track's lane is drawn at (its `height`, or the default when
   *  that gives no whole pixels from 1 to 2147483647). Read by the lane, the controls-column
   *  spacer and `totalLaneHeight`, so the three agree. */
  laneHeight(track: DawAnnotationTrackElement): number {
    return annotationLaneHeight(track.height);
  }

  /** Sum of the lane heights: the beats grid starts below the lanes. */
  get totalLaneHeight(): number {
    return this._tracks.reduce((sum, track) => sum + this.laneHeight(track), 0);
  }

  /** Max annotation end (seconds) across registered tracks — 0 when none.
   * Lets the editor extend the timeline so annotations past the audio stay
   * reachable/scrollable. */
  get maxAnnotationEndSeconds(): number {
    return this._tracks.reduce(
      (max, track) =>
        trackOwner(track)
          .list()
          .reduce((m, a) => Math.max(m, a.end), max),
      0
    );
  }

  /** The host listeners of this connection, aborted in hostDisconnected. */
  private _listeners: AbortController | null = null;

  hostConnected(): void {
    this._listeners?.abort();
    this._listeners = new AbortController();
    const { signal } = this._listeners;
    // The selection is not in the store: a select asks for a redraw of the
    // active box. Values come from each track's store subscription.
    this._host.addEventListener('daw-annotation-select', this._onSelect, { signal });
    // The host IS the editor and daw-timeupdate/daw-stop are dispatched on
    // it directly (see playback-animation-controller.ts) — no document-level
    // listening or target filtering needed, unlike <daw-annotation-list>.
    this._host.addEventListener('daw-timeupdate', this._onTimeUpdate as EventListener, { signal });
    this._host.addEventListener('daw-stop', this._onStop, { signal });
    // Track removals can't bubble — observe childList like the editor's
    // track observer. (A <daw-annotation> removal is a change of its track's
    // store, which the subscription sees.)
    this._removalObserver = new MutationObserver((mutations) => {
      const removed = mutations.flatMap((m) => Array.from(m.removedNodes, removedTracks).flat());
      // A track no record names left too: taken out of a removed wrapper
      // before this callback, which reads the wrapper only now (#991).
      // One moved into a nested editor belongs to that editor (#1226).
      const left = this._tracks.filter((track) => {
        const owner = track.closest('daw-editor');
        return !this._host.contains(track) || (owner !== null && owner !== this._host);
      });
      const gone = this._tracks.filter((track) => left.includes(track) || removed.includes(track));
      // An edge drag on one of them ends, however it was moved.
      for (const track of gone) this._host._annotationTrackDropped(track);
      // Moved with moveBefore(): the lane stays, with the focus in it. Not while
      // an edge is held in another lane: Lit can move that one to draw the new
      // order, which takes the pointer from it. A lane drawn anew moves no other.
      const staysDrawn = (track: DawAnnotationTrackElement) =>
        !left.includes(track) && !track._isConnectedAnew && !this._host._isAnnotationEdgeHeld;
      for (const track of gone) if (!staysDrawn(track)) this._dropTrack(track);
      this._tracks = this._inPageOrder(this._tracks);
      if (gone.length > 0) this._host.requestUpdate();
    });
    this._removalObserver.observe(this._host, { childList: true, subtree: true });
  }

  hostDisconnected(): void {
    this._listeners?.abort();
    this._listeners = null;
    this._removalObserver?.disconnect();
    this._removalObserver = null;
    for (const track of this._tracks) this._release(track);
    this._unsubscribers = new Map();
    this._tracks = [];
    this._playingIds = new Map();
  }

  private _onSelect = (): void => {
    this._host.requestUpdate();
  };

  /**
   * Update only on annotation-boundary crossings, not per animation frame.
   */
  private _onTimeUpdate = (e: CustomEvent<DawTimeUpdateDetail>): void => {
    // Stopped, the cursor moves too (a seek, a play being asked for), and
    // nothing is marked.
    if (this._host.isPlaying || this._host.isPaused) this._markAt(e.detail.time);
  };

  /** While paused no frame follows an edit of the annotations, or the release of
   *  an edge drag: mark again. */
  markWhilePaused(): void {
    if (this._host.isPaused) this._markAt(this._host.currentTime);
  }

  /** The playing mark of each track: the annotation `time` is in, or none. */
  private _markAt(time: number): void {
    let changed = false;
    const next = new Map(this._playingIds);
    for (const track of this._tracks) {
      const list = this._host._committedAnnotations(track, trackOwner(track).list());
      const playingId = this._lookupOf(track).atTime(list, time)?.id ?? null;
      if (playingId !== (this._playingIds.get(track) ?? null)) {
        next.set(track, playingId);
        changed = true;
      }
    }
    if (!changed) return;
    this._playingIds = next;
    this._host.requestUpdate();
  }

  private _lookupOf(track: DawAnnotationTrackElement): AnnotationLookup<AnnotationData> {
    const held = this._lookups.get(track);
    if (held) return held;
    const created = createAnnotationLookup<AnnotationData>();
    this._lookups.set(track, created);
    return created;
  }

  private _onStop = (): void => {
    if (this._playingIds.size === 0) return;
    this._playingIds = new Map();
    this._host.requestUpdate();
  };

  /**
   * Registers a track: it is then drawn by this editor (`_isDrawnByEditor`: a
   * seconds set on a live tick-based annotation is refused), its store is
   * subscribed to (each change sweeps and redraws), and the sweep runs once.
   * The lanes are in the page's order of the elements.
   */
  handleTrackConnected(el: DawAnnotationTrackElement): void {
    el._isConnectedAnew = false;
    if (this._tracks.includes(el)) return;
    // All of them, not `el` alone: a move of another one can still be on its way here.
    this._tracks = this._inPageOrder([...this._tracks, el]);
    el._isDrawnByEditor = true;
    const owner = trackOwner(el);
    const stopStore = owner.subscribe(() => {
      // A change with no id change (an annotation put back) decides again too.
      if (this._focusBatches.has(el)) this._onIdsChanged(el, NO_ID_CHANGE);
      this._sweep(el);
      this.markWhilePaused();
      this._host._annotationsChanged(el);
      this._host.requestUpdate();
    });
    const stopIds = owner.onIdsChanged((change) => {
      this._onIdsChanged(el, change);
      this._host._annotationsChanged(el, change.renamed);
    });
    const unsubscribe = () => {
      stopStore();
      stopIds();
    };
    this._unsubscribers = new Map([...this._unsubscribers, [el, unsubscribe]]);
    this._sweep(el);
    this.markWhilePaused();
    // Edits made while no editor drew the track were not heard.
    this._host._annotationsChanged(el);
    this._host.requestUpdate();
  }

  private _inPageOrder(tracks: readonly DawAnnotationTrackElement[]): DawAnnotationTrackElement[] {
    const inPage = Array.from(this._host.querySelectorAll('daw-annotation-track'));
    return [...tracks].sort((a, b) => inPage.indexOf(a) - inPage.indexOf(b));
  }

  /** A registered track left the editor. */
  private _dropTrack(track: DawAnnotationTrackElement): void {
    this._release(track);
    this._unsubscribers = new Map([...this._unsubscribers].filter(([t]) => t !== track));
    this._tracks = this._tracks.filter((t) => t !== track);
  }

  /** The track is no longer drawn here: unsubscribed, and its seconds sets are requests again. */
  private _release(track: DawAnnotationTrackElement): void {
    this._unsubscribers.get(track)?.();
    track._isDrawnByEditor = false;
  }

  /**
   * The tempo sweep: the seconds of every tick-based annotation, derived from
   * its ticks with the host's tempo, written to the track's store in one
   * write when any differ (core's `createAnnotationSecondsSweep`). Runs on every
   * store change, on registration, and when the editor's bpm, ppqn or tempo
   * callbacks change. While there is no tempo (between two engines) only the
   * annotations that have no seconds yet get them, at the editor's bpm; the
   * others keep theirs until the next engine.
   */
  deriveSecondsCaches(): void {
    for (const track of this._tracks) this._sweep(track);
  }

  private _sweep(track: DawAnnotationTrackElement): void {
    const held = this._sweeps.get(track);
    if (held) return held();
    const owner = trackOwner(track);
    const sweep = createAnnotationSecondsSweep({
      annotations: () =>
        this._host._hasAnnotationTempo ? owner.list() : owner.list().filter(hasNoSeconds),
      // Not a user's edit: the page's waiting sets stay waiting for the end of the task.
      update: (fn) => void owner.write(fn, undefined, { userEdit: false }),
      tempo: () => (ticks) => this._host._annotationTicksToSeconds(ticks),
      warn: (message) => console.warn('[dawcore] daw-' + message),
    });
    this._sweeps.set(track, sweep);
    sweep();
  }

  /** Pixel geometry for one annotation box. Tick-based annotations in beats
   * mode use CLIP-IDENTICAL tick math (round(tick / ticksPerPixel)) so they
   * align pixel-exactly with <daw-grid>; everything else uses the floor-based
   * seconds math (temporal mode reads the always-fresh seconds cache). */
  boxGeometry(
    a: AnnotationData,
    spp: number,
    sampleRate: number,
    ticksPerPixel: number | null = null
  ): { left: number; width: number } {
    if (ticksPerPixel !== null && ticksPerPixel > 0 && isTickBased(a)) {
      const left = Math.round((a.startTick as number) / ticksPerPixel);
      const width = Math.round((a.endTick as number) / ticksPerPixel) - left;
      return { left, width };
    }
    const left = Math.floor((a.start * sampleRate) / spp);
    const width = Math.floor((a.end * sampleRate) / spp) - left;
    return { left, width };
  }

  /**
   * The track's ids changed while focus may be on one of its boxes (#723).
   * The changes until the lanes are drawn again are one batch, begun with the
   * box focused and the order drawn (a page that reads the annotations
   * between two changes makes two of them): each decides again from it
   * (`decideFocus`). A removed annotation passes focus and the Tab stop
   * memory to its neighbour (core's `annotationFocusAfterChange`); a renamed
   * one whose old id is gone keeps focus (an id still listed keeps it); otherwise nothing moves and the memory is the batch's.
   * Only focus on a box of this track's lane counts.
   */
  private _onIdsChanged(track: DawAnnotationTrackElement, change: IdsChange): void {
    const owner = trackOwner(track);
    const held = this._focusBatches.get(track);
    const lane = held?.lane ?? this._focusedLaneOf(track);
    const batch =
      held?.batch ??
      (lane ? this._beginBatch(lane, owner.tabStopMemory, owner.tabStopMemoryBeforeChange) : null);
    if (!lane || !batch) return;
    const decided = decideFocus(
      batch,
      change,
      owner.list().map((a) => a.id)
    );
    owner.rememberTabStop(decided.memory);
    this._focusBatches = new Map(this._focusBatches).set(track, {
      lane,
      batch: decided.batch,
      focus: decided.focus,
    });
  }

  /** The lane of `track`, when focus is on one of its boxes. */
  private _focusedLaneOf(track: DawAnnotationTrackElement): HTMLElement | null {
    const focused = this._host.shadowRoot?.activeElement;
    const box =
      focused instanceof HTMLElement ? focused.closest<HTMLElement>('.annotation-box') : null;
    const lane = box?.closest<HTMLElement>('.annotation-lane') ?? null;
    return lane && this._laneTracks.get(lane) === track ? lane : null;
  }

  /** A batch from the lane as drawn, with focus on its focused box. */
  private _beginBatch(
    lane: HTMLElement,
    memory: string | null,
    startMemory: string | null
  ): FocusBatch | null {
    const focused = this._host.shadowRoot?.activeElement as HTMLElement | null;
    const id = focused?.closest<HTMLElement>('.annotation-box')?.dataset.annotationId;
    if (id === undefined) return null;
    const drawn = Array.from(
      lane.querySelectorAll<HTMLElement>('.annotation-box'),
      (el) => el.dataset.annotationId ?? ''
    );
    return beginFocusBatch(drawn, id, memory, startMemory);
  }

  hostUpdate(): void {
    const { activeElement } = this._host.getRootNode() as Document | ShadowRoot;
    const focused = activeElement === this._host ? this._host.shadowRoot?.activeElement : null;
    this._focusedBox = focused?.closest('.annotation-lane') ? (focused as HTMLElement) : null;
  }

  /**
   * The lanes are drawn: each batch gives its focus, and ends. A batch that
   * changed nothing has no focus to give (`decideFocus`): the focused box
   * stays, as its key is the same id.
   */
  hostUpdated(): void {
    this._giveFocusBack();
    if (this._focusBatches.size === 0) return;
    const batches = this._focusBatches;
    this._focusBatches = new Map();
    for (const { lane, focus } of batches.values()) {
      if (focus !== null) this._boxIn(lane, focus)?.focus();
    }
  }

  /**
   * Lit orders the lanes with `insertBefore()`, which takes the focus from the
   * one it moves: that can be another lane than that of the track the page
   * moved. A box that was removed gets nothing back.
   */
  private _giveFocusBack(): void {
    // Lost: not while the editor has it, nor when something else in the page got
    // it. Asked of the document: a shadow root the editor is in names nothing outside it.
    if (document.activeElement === document.body) {
      this._focusedBox?.focus({ preventScroll: true });
    }
  }

  /** The box of the annotation `id` in `lane`, if it is drawn. */
  private _boxIn(lane: HTMLElement, id: string): HTMLElement | undefined {
    return Array.from(lane.querySelectorAll<HTMLElement>('.annotation-box')).find(
      (el) => el.dataset.annotationId === id
    );
  }

  /**
   * A key press in a lane (the listbox): the track runs it. After a
   * navigation the newly selected box takes focus, once the editor has drawn
   * it; only a key pressed in this lane moves focus, so a selection made in
   * the list moves the lane's Tab stop and leaves focus where it is.
   */
  private _onLaneKeyDown(e: KeyboardEvent, track: DawAnnotationTrackElement): void {
    const lane = e.currentTarget as HTMLElement;
    const origin = e.composedPath()[0];
    const box = origin instanceof Element ? origin.closest<HTMLElement>('.annotation-box') : null;
    const id = box?.dataset.annotationId;
    if (id === undefined) return;
    const action = track._handleWidgetKey(e, id);
    if (action === null || action === 'clearSelection') return;
    // Focus follows the selection: a navigation key, or Enter on an
    // unselected Tab stop (it selects that annotation, which has focus).
    void this._host.updateComplete.then(() => {
      const id = track.activeAnnotationId;
      if (id === null || !lane.isConnected) return;
      this._boxIn(lane, id)?.focus();
    });
  }

  /**
   * Lane templates for the editor's .timeline. The pointer's handlers are supplied by
   * the editor and dispatches into the drag interaction. Lanes are keyed by
   * track and boxes by annotation id, so a focused box stays with its
   * annotation when others are added or removed.
   */
  renderLanes(
    spp: number,
    sampleRate: number,
    pointer: AnnotationLanePointer,
    ticksPerPixel: number | null = null,
    touchHold = false
  ): ReturnType<typeof repeat> {
    const edge = (which: 'start' | 'end') =>
      html`<div
        class="annotation-boundary"
        data-edge=${which}
        ?data-touch-hold=${touchHold}
        @touchmove=${touchHold ? CANCELABLE_TOUCH : nothing}
      ></div>`;
    return repeat(
      this._tracks,
      (track) => track,
      (track) => {
        const activeId = track.activeAnnotationId;
        const playingId = this._playingIds.get(track) ?? null;
        const annotations = trackOwner(track).list();
        const tabStop = track._tabStopIndex();
        return html`
          <div
            class="annotation-lane"
            role="listbox"
            aria-orientation="horizontal"
            aria-label=${readableText(track.name) ?? DEFAULT_ANNOTATION_WIDGET_LABEL}
            style="height: ${this.laneHeight(track)}px;"
            @pointerdown=${(e: PointerEvent) => pointer.onPointerDown(e, track)}
            @click=${(e: MouseEvent) => pointer.onClick(e, track)}
            @keydown=${(e: KeyboardEvent) => this._onLaneKeyDown(e, track)}
            @focusin=${(e: FocusEvent) => this._laneTracks.set(e.currentTarget as Element, track)}
          >
            ${repeat(
              annotations,
              (a) => a.id,
              (a, i) => {
                const geo = this.boxGeometry(a, spp, sampleRate, ticksPerPixel);
                const label = boxLabelText(track.boxLabel, a, i);
                return html`
                  <div
                    class="annotation-box ${a.id === activeId ? 'active' : ''} ${a.id === playingId
                      ? 'playing'
                      : ''}"
                    role="option"
                    aria-selected=${a.id === activeId ? 'true' : 'false'}
                    tabindex=${i === tabStop ? '0' : '-1'}
                    aria-label=${annotationBoxName(label, a.start, a.end)}
                    data-annotation-id=${a.id}
                    aria-current=${a.id === playingId ? 'true' : nothing}
                    style="left: ${geo.left}px; width: ${geo.width}px;"
                  >
                    ${track.editable ? edge('start') : ''}
                    <span class="annotation-box-text">${label}</span>
                    ${track.editable ? edge('end') : ''}
                  </div>
                `;
              }
            )}
          </div>
        `;
      }
    );
  }
}
