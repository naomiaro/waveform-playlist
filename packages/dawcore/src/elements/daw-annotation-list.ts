import { LitElement, html, css, nothing, unsafeCSS } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import {
  annotationIdAfterChange,
  annotationRowKey,
  createAnnotationLookup,
  formatAnnotationTime,
  isComposingKey,
  isContextMenuClick,
  readableText,
  takenByShortcutsFirst,
  ticksToBarBeat,
  DEFAULT_ANNOTATION_WIDGET_LABEL,
  FOCUS_RING_WIDTH,
  FORCED_COLORS_QUERY,
  FORCED_SYSTEM_COLORS,
  scrollInNearestContainer,
} from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from './daw-annotation-track';
import type { IdsChange } from '../annotations/track-flush';
import { INSET_RING_OFFSET } from '../styles/track-button-look';
import { ownerForHost } from '../annotations/track-annotations';
import { beginFocusBatch, decideFocus, NO_ID_CHANGE } from '../annotations/focus-after-removal';
import type { FocusBatch } from '../annotations/focus-after-removal';
import { textToLines } from '../annotations/track-patch';
import {
  BEAT_UNITS_PER_QUARTER,
  beatUnits,
  isBeatBasedAnnotation,
  meterUnits,
} from '@waveform-playlist/core';
import type { MusicalTime, SongTempo } from '@waveform-playlist/core';
import type { DawAnnotationSelectDetail, DawTimeUpdateDetail } from '../events';
import { editorNotDefinedYet, hostEditorOf, whenEditorDefined } from '../utils/host-editor';

/** Structural view of the host editor — only what bars-mode formatting touches. */
interface AnnotationListHostEditor extends HTMLElement {
  _songTempo(): SongTempo;
  readonly _musicalTime: MusicalTime;
}

/** What the playing mark reads of the host editor. */
interface PlaybackHost extends HTMLElement {
  readonly isPlaying: boolean;
  readonly isPaused: boolean;
  readonly currentTime: number;
  _committedAnnotations(
    track: DawAnnotationTrackElement,
    list: readonly AnnotationData[]
  ): readonly AnnotationData[];
}

/**
 * Scrollable text panel over a <daw-annotation-track>'s annotations — the same
 * store the editor lane draws from (#983). It subscribes to it; a text edit
 * writes the store and leaves the <daw-annotation> element's text as the page
 * wrote it.
 * Linked via the `for` attribute (id of the track element).
 */
@customElement('daw-annotation-list')
export class DawAnnotationListElement extends LitElement {
  @property() for = '';

  /** `'time'` (default): clock times by core's `formatAnnotationTime`,
   *  m:ss.mmm below an hour and h:mm:ss.mmm from one. `'bars'`: B.b – B.b
   *  bar.beat ranges resolved via the host editor's meter map — falls back
   *  to time display (and warns once) when no `<daw-editor>` ancestor is
   *  found via `this.track?.closest('daw-editor')`. */
  @property({ type: String, attribute: 'time-display', reflect: true, useDefault: true })
  timeDisplay: 'time' | 'bars' = 'time';

  /** Suppress re-render while a row's text is being edited. */
  @state() private _editingId: string | null = null;

  /** The row whose text field is in the Tab order (#723, the grid pattern):
   *  F2 on a row's cell enters it, Escape or Enter in the field and focus
   *  leaving the row exit it. */
  @state() private _enteredId: string | null = null;

  /** Playback-following highlight, separate from the track's selection so
   *  playback never disturbs selection/keyboard editing. Driven by
   *  daw-timeupdate while the editor plays or is paused (#1084), cleared on daw-stop. */
  private _playingId: string | null = null;
  /** Core's per-frame lookup of the annotation the playhead is in. */
  private _lookup = createAnnotationLookup<AnnotationData>();
  /** The track an edit started on (an edit commits there even after a disconnect). */
  private _editTrack: DawAnnotationTrackElement | null = null;
  /** The edit's own subscription to its track's id changes, held from focus to commit
   *  or cancel: a rename while the list is out of the page still moves the edit. */
  private _stopEditIds: (() => void) | null = null;
  /** The track this list is subscribed to, and the way back out of it. */
  private _watchedTrack: DawAnnotationTrackElement | null = null;
  private _unwatch: (() => void) | null = null;
  private _warnedMissing = false;
  /** Warn once per resolved `for` target when bars mode can't find a host
   *  editor — reset alongside `_warnedMissing` on `for` change so a
   *  retargeted list can warn again for its new target. */
  private _warnedNoEditorForBars = false;
  /** A wait for <daw-editor> to be defined is registered (#981): one per connection. */
  private _awaitingEditor = false;
  /** Set around `_cancelEdit`'s `span.blur()` so the resulting synchronous
   *  blur event doesn't re-enter `_commitEdit` (cancel already restores the
   *  text and clears `_editingId` itself). */
  private _cancelling = false;

  static styles = css`
    /* The hidden attribute hides the element: :host sets display (modern-web-guidance custom-elements). */
    :host([hidden]) {
      display: none;
    }
    :host {
      display: block;
      max-height: var(--daw-annotation-list-max-height, 240px);
      overflow-y: auto;
      background: var(--daw-annotation-list-background, #16213e);
      color: var(--daw-annotation-text-color, #e0d4c8);
      font-family: system-ui, sans-serif;
      font-size: 13px;
    }
    .annotation-row {
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      cursor: pointer;
    }
    /* The row's one cell, its Tab stop (#723): the ring is an outline in the
       text's colour, as in React, but inset: the list is a scroll box, which
       would clip a ring drawn outside a full-width cell. */
    .annotation-cell {
      display: flex;
      gap: 10px;
      align-items: baseline;
      padding: 6px 10px;
    }
    .annotation-cell:focus-visible {
      outline: ${unsafeCSS(FOCUS_RING_WIDTH)}px solid var(--daw-annotation-text-color, #e0d4c8);
      outline-offset: ${INSET_RING_OFFSET};
    }
    .annotation-row.playing {
      background: var(--daw-annotation-playing-background, rgba(196, 154, 108, 0.12));
      box-shadow: inset 2px 0 0 var(--daw-annotation-box-border, #c49a6c);
    }
    .annotation-row.active {
      background: var(--daw-annotation-active-background, rgba(196, 154, 108, 0.25));
    }
    .annotation-row-times {
      font-variant-numeric: tabular-nums;
      font-size: 11px;
      opacity: 0.7;
      white-space: nowrap;
    }
    .annotation-row-text {
      flex: 1;
      min-width: 0;
    }
    .annotation-row-text[contenteditable='true'] {
      cursor: text;
    }
    .annotation-row-text[contenteditable='true']:focus-visible {
      outline: ${unsafeCSS(FOCUS_RING_WIDTH)}px solid var(--daw-annotation-text-color, #e0d4c8);
      outline-offset: 2px;
    }
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      .annotation-cell:focus-visible,
      .annotation-row-text[contenteditable='true']:focus-visible {
        outline-color: ${unsafeCSS(FORCED_SYSTEM_COLORS.focusRing)};
      }
    }
    .annotation-row-text:empty::before {
      content: '—';
      opacity: 0.4;
    }
  `;

  get track(): DawAnnotationTrackElement | null {
    if (!this.for) return null;
    const el = document.getElementById(this.for);
    if (!el || el.tagName !== 'DAW-ANNOTATION-TRACK') {
      if (!this._warnedMissing) {
        console.warn(
          el
            ? '[dawcore] <daw-annotation-list for="' +
                this.for +
                '"> target is not a <daw-annotation-track>'
            : '[dawcore] <daw-annotation-list for="' + this.for + '"> target not found'
        );
        this._warnedMissing = true;
      }
      return null;
    }
    return el as DawAnnotationTrackElement;
  }

  protected willUpdate(changed: Map<string, unknown>): void {
    // Allow a retargeted list to warn again for its new `for` value.
    if (changed.has('for')) {
      this._warnedMissing = false;
      this._warnedNoEditorForBars = false;
    }
  }

  /** The listeners of this connection, aborted in disconnectedCallback. */
  private _listeners: AbortController | null = null;

  connectedCallback() {
    super.connectedCallback();
    // Subscriptions are released on disconnect; a reconnect redraws, which resubscribes.
    this.requestUpdate();
    this._listeners?.abort();
    this._listeners = new AbortController();
    const { signal } = this._listeners;
    document.addEventListener('daw-annotation-select', this._onSelect as EventListener, { signal });
    document.addEventListener('daw-timeupdate', this._onTimeUpdate as EventListener, { signal });
    document.addEventListener('daw-stop', this._onStop as EventListener, { signal });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._listeners?.abort();
    this._listeners = null;
    this._awaitingEditor = false;
    this._unwatchTrack();
  }

  protected shouldUpdate(): boolean {
    // Never clobber an in-progress text edit with a re-render.
    return this._editingId === null;
  }

  protected updated(): void {
    this._ensureWatching();
    this._syncRowText();
    // The rows are drawn: the focus batch gives its focus, and ends.
    const focusBatch = this._focusBatch;
    this._focusBatch = null;
    if (focusBatch?.focus) this._cellOf(focusBatch.focus)?.focus();
  }

  /**
   * Text content is set imperatively, NOT bound as a Lit expression.
   * contenteditable mutates the span's DOM directly as the user types —
   * that ejects lit-html's ChildPart marker comments for any binding at
   * that position, so a later Lit-driven re-render of the same row throws
   * "ChildPart has no parentNode". Keeping the span's children entirely
   * outside Lit's diffing sidesteps the crash; the (soon-to-commit) edited
   * row is skipped via the _editingId check.
   */
  private _syncRowText(): void {
    const annotations = this._listOf(this.track);
    const spans = this.shadowRoot?.querySelectorAll<HTMLElement>('.annotation-row-text') ?? [];
    spans.forEach((span) => {
      const id = span.dataset.id;
      if (id === undefined || id === this._editingId) return;
      const a = annotations.find((x) => x.id === id);
      if (!a) return;
      const text = a.lines.join(' ');
      if (span.textContent !== text) span.textContent = text;
    });
  }

  /**
   * (Re)subscribe when the resolved track changes: the owner's store (the data) and the
   * track's own redraw event (`editable`). The track's attributes and the page's elements
   * are not watched. An edit in progress follows its id on its own (`_beginEdit`).
   */
  private _ensureWatching(): void {
    const track = this.track;
    if (track === this._watchedTrack) return;
    this._unwatchTrack();
    // A track not upgraded yet has no owner: retried at the next update.
    const owner = track ? ownerForHost(track) : undefined;
    if (!track || !owner) return;
    this._watchedTrack = track;
    const redraw = () => this.requestUpdate();
    const stopStore = owner.subscribe(() => {
      // A change with no id change (an annotation put back) decides again too.
      if (this._focusBatch) this._moveFocusAfter(NO_ID_CHANGE);
      this._markWhilePaused();
      redraw();
    });
    const stopIds = owner.onIdsChanged((change) => this._moveFocusAfter(change));
    track.addEventListener('daw-annotation-track-drawn-change', redraw);
    const dragEnded = () => this._markWhilePaused();
    track.addEventListener('daw-annotation-track-drag-end', dragEnded);
    this._unwatch = () => {
      stopStore();
      stopIds();
      track.removeEventListener('daw-annotation-track-drawn-change', redraw);
      track.removeEventListener('daw-annotation-track-drag-end', dragEnded);
    };
    this._markWhilePaused();
  }

  /**
   * The id changes of the watched track since the rows were last drawn, while
   * focus was in one of them, and the row to focus once they are drawn (#723).
   * Ended by the next update (`updated()`); an update an edit holds back
   * (`shouldUpdate`) leaves the rows, and the batch, as they were.
   */
  private _focusBatch: { batch: FocusBatch; focus: string | null } | null = null;

  /**
   * The watched track's ids changed while focus may be in one of its rows:
   * the changes until the rows are drawn again are one batch, begun with the
   * row focused and the order drawn, and each decides again from it
   * (`decideFocus`): a removed annotation passes focus and the Tab stop
   * memory to its neighbour (core's `annotationFocusAfterChange`), a renamed
   * one whose old id is gone keeps focus (an id still listed keeps it), otherwise nothing moves and the memory is the batch's.
   */
  private _moveFocusAfter(change: IdsChange): void {
    const track = this._watchedTrack;
    const owner = track ? ownerForHost(track) : undefined;
    if (!owner) return;
    const batch =
      this._focusBatch?.batch ??
      this._beginBatch(owner.tabStopMemory, owner.tabStopMemoryBeforeChange);
    if (!batch) return;
    const decided = decideFocus(
      batch,
      change,
      owner.list().map((a) => a.id)
    );
    owner.rememberTabStop(decided.memory);
    this._focusBatch = { batch: decided.batch, focus: decided.focus };
  }

  /** A batch from the rows as drawn, with focus in one of them; null otherwise. */
  private _beginBatch(memory: string | null, startMemory: string | null): FocusBatch | null {
    const focused = this.shadowRoot?.activeElement;
    const row = focused instanceof HTMLElement ? focused.closest('.annotation-row') : null;
    const id = row?.querySelector<HTMLElement>('.annotation-row-text')?.dataset.id;
    if (id === undefined) return null;
    const drawn = Array.from(
      this.shadowRoot?.querySelectorAll<HTMLElement>('.annotation-row-text') ?? [],
      (el) => el.dataset.id ?? ''
    );
    return beginFocusBatch(drawn, id, memory, startMemory);
  }

  /** The track's annotations; empty for no track or one not upgraded yet. */
  private _listOf(track: DawAnnotationTrackElement | null): readonly AnnotationData[] {
    return (track ? ownerForHost(track)?.list() : undefined) ?? [];
  }

  private _unwatchTrack(): void {
    this._unwatch?.();
    this._unwatch = null;
    this._watchedTrack = null;
  }

  /** An edit of `id` on the watched track starts; it follows the track's id changes
   *  until it commits or is cancelled, also after the list leaves the page. */
  private _beginEdit(id: string): void {
    this._endEdit();
    const track = this._watchedTrack;
    this._editingId = id;
    this._editTrack = track;
    const owner = track ? ownerForHost(track) : undefined;
    this._stopEditIds = owner?.onIdsChanged((change) => this._followEdit(change)) ?? null;
  }

  /** The edit ends (committed, cancelled or dropped): its id subscription goes. */
  private _endEdit(): void {
    this._stopEditIds?.();
    this._stopEditIds = null;
    this._editingId = null;
    this._editTrack = null;
  }

  /** A row being edited follows a rename of its id when the id is gone, as focus does
   *  (core's `annotationIdAfterChange`: a swap keeps the id), and is dropped with its
   *  annotation (the edit ends then: its subscription goes at once, not at the next blur). */
  private _followEdit(change: IdsChange): void {
    const id = this._editingId;
    if (id === null) return;
    if (change.removed.has(id)) {
      this._endEdit();
      return;
    }
    const after = this._listOf(this._editTrack).map((a) => a.id);
    this._editingId = annotationIdAfterChange(id, after, change.renamed) ?? id;
  }

  private _onSelect = (e: CustomEvent<DawAnnotationSelectDetail>): void => {
    if (e.target !== this.track) return;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const row = this.shadowRoot?.querySelector('.annotation-row.active');
      if (row) scrollInNearestContainer(row, { block: 'center', keepFocusInView: true });
    });
  };

  /**
   * Update only on annotation-boundary crossings, not per animation frame.
   * `shouldUpdate()` suppresses the resulting render while a row is being
   * edited (`_editingId`) — intentional, not bypassed here. A boundary
   * crossed mid-edit is caught up on the NEXT crossing after the edit ends;
   * the highlight is briefly stale in that window, which is acceptable
   * (edits are rare and short-lived relative to playback).
   */
  private _onTimeUpdate = (e: CustomEvent<DawTimeUpdateDetail>): void => {
    const editor = this._playbackOf(this.track);
    // Stopped, the cursor moves too (a seek, a play being asked for), and
    // nothing is marked.
    if (!editor || e.target !== editor || !(editor.isPlaying || editor.isPaused)) return;
    this._markAt(e.detail.time);
  };

  private _playbackOf(track: DawAnnotationTrackElement | null): PlaybackHost | null {
    return (track?.closest('daw-editor') as PlaybackHost | null | undefined) ?? null;
  }

  /** While paused no frame follows an edit of the annotations: mark again. */
  private _markWhilePaused(): void {
    const editor = this._playbackOf(this.track);
    if (editor?.isPaused) this._markAt(editor.currentTime);
  }

  private _markAt(time: number): void {
    const track = this.track;
    const list = this._listOf(track);
    // An edge drag counts from its release.
    const editor = this._playbackOf(track);
    const committed = track && editor ? editor._committedAnnotations(track, list) : list;
    const playingId = this._lookup.atTime(committed, time)?.id ?? null;
    if (playingId === this._playingId) return;
    this._playingId = playingId;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const row = this.shadowRoot?.querySelector('.annotation-row.playing');
      if (row) scrollInNearestContainer(row, { block: 'center' });
    });
  }

  private _onStop = (e: Event): void => {
    if (e.target !== this.track?.closest('daw-editor')) return;
    if (this._playingId === null) return;
    this._playingId = null;
    this.requestUpdate();
  };

  /** Formats a row's times span per `timeDisplay`. `'bars'` resolves the
   *  host editor once (shared across all rows in a render) and falls back
   *  to time display, warning once, when no editor is found; without the
   *  warning while the track's editor is not defined yet (`editorPending`). */
  private _formatTimes(
    a: AnnotationData,
    editor: AnnotationListHostEditor | null,
    editorPending: boolean
  ): string {
    if (this.timeDisplay === 'bars') {
      if (editor) {
        const { secondsToBeat } = editor._songTempo();
        const beats = isBeatBasedAnnotation(a)
          ? [a.startBeat as number, a.endBeat as number]
          : [secondsToBeat(a.start), secondsToBeat(a.end)];
        const [start, end] = beats.map((beat) =>
          ticksToBarBeat(
            beatUnits(beat),
            meterUnits(editor._musicalTime.meters),
            BEAT_UNITS_PER_QUARTER
          )
        );
        return start.bar + '.' + start.beat + ' – ' + end.bar + '.' + end.beat;
      }
      if (!this._warnedNoEditorForBars && !editorPending) {
        console.warn(
          '[dawcore] <daw-annotation-list for="' +
            this.for +
            '" time-display="bars"> found no parent <daw-editor> — falling back to time display'
        );
        this._warnedNoEditorForBars = true;
      }
    }
    return formatAnnotationTime(a.start) + ' – ' + formatAnnotationTime(a.end);
  }

  /**
   * The editor that converts to bars: the track's, when it is defined. One
   * that is not defined yet is no editor (#981): the rows draw times, without
   * the no-editor warning, and draw bars once it is defined.
   */
  private _barsEditor(track: Element): AnnotationListHostEditor | null {
    const editor = hostEditorOf<AnnotationListHostEditor>(track, '_songTempo');
    if (!editor && !this._awaitingEditor && this._listeners && editorNotDefinedYet(track)) {
      this._awaitingEditor = true;
      whenEditorDefined(this._listeners.signal, () => {
        this._awaitingEditor = false;
        this.requestUpdate();
      });
    }
    return editor;
  }

  private _commitEdit(span: HTMLElement): void {
    // A cancel-triggered blur (span.blur() in _cancelEdit) must not commit —
    // cancel already restored the text and cleared _editingId itself.
    if (this._cancelling) return;
    // Flush first: a rename or removal the page made in this task moves or
    // drops `_editingId` (`_followEdit`) before it is read.
    if (this._editTrack) ownerForHost(this._editTrack)?.list();
    const id = this._editingId;
    const track = this._editTrack;
    this._endEdit();
    if (id === null || !track) {
      this.requestUpdate();
      return;
    }
    const text = span.textContent?.trim() ?? '';
    const lines = textToLines(text);
    ownerForHost(track)?.write((current) =>
      current.some((x) => x.id === id && x.lines.join(' ') !== text)
        ? current.map((x) => (x.id === id ? { ...x, lines } : x))
        : current
    );
    this.requestUpdate();
  }

  private _cancelEdit(a: AnnotationData, span: HTMLElement): void {
    this._endEdit();
    span.textContent = a.lines.join('\n');
    this._cancelling = true;
    try {
      span.blur();
    } finally {
      this._cancelling = false;
    }
    this.requestUpdate();
  }

  /** The event started in a row's text field. */
  private _inField(e: Event): boolean {
    const origin = e.composedPath()[0];
    return origin instanceof Element && origin.closest('.annotation-row-text') !== null;
  }

  /** The cell of the annotation `id` in this list, if it is drawn. */
  private _cellOf(id: string): HTMLElement | null {
    const rows = this.shadowRoot?.querySelectorAll<HTMLElement>('.annotation-row-text') ?? [];
    const span = Array.from(rows).find((el) => el.dataset.id === id);
    return span?.closest<HTMLElement>('.annotation-cell') ?? null;
  }

  /**
   * A key on a row's cell: F2 enters the row (its text field, when the track
   * is editable); every other key goes to the track, as from the lane. After
   * a navigation the newly selected row's cell takes focus, once drawn: only
   * a key pressed in this list moves focus.
   */
  private _onCellKeyDown(e: KeyboardEvent, a: AnnotationData): void {
    // Keys of the text field are the field's (it stops them itself).
    if (e.composedPath()[0] !== e.currentTarget) return;
    const track = this.track;
    if (!track) return;
    if (annotationRowKey(e, false) === 'enter') {
      if (!track.editable) return;
      // The list's editor is its track's, wherever the list is on the page.
      if (takenByShortcutsFirst(track.closest('daw-editor'), e)) return;
      e.preventDefault();
      e.stopPropagation();
      this._enterRow(a.id);
      return;
    }
    const action = track._handleWidgetKey(e, a.id);
    if (action === null || action === 'clearSelection') return;
    void this.updateComplete.then(() => {
      const id = track.activeAnnotationId;
      if (id !== null) this._cellOf(id)?.focus();
    });
  }

  /** F2: the row's text field joins the Tab order and takes focus (an edit starts). */
  private async _enterRow(id: string): Promise<void> {
    this._enteredId = id;
    await this.updateComplete;
    const span = Array.from(
      this.shadowRoot?.querySelectorAll<HTMLElement>('.annotation-row-text') ?? []
    ).find((el) => el.dataset.id === id);
    span?.focus();
  }

  /**
   * A key in a row's text field: Enter commits the edit, Escape cancels it,
   * and both return focus to the row's cell, their default prevented, as in
   * the React list. A key of an input method's composition is the input
   * method's (#1292). Every key stays in the field.
   */
  private _onFieldKeyDown(e: KeyboardEvent, a: AnnotationData, editable: boolean): void {
    if (!editable) return;
    e.stopPropagation(); // never leak into shortcut handlers or the cell
    if (isComposingKey(e)) return;
    const span = e.target as HTMLElement;
    const cell = span.closest<HTMLElement>('.annotation-cell');
    if (e.key === 'Enter') {
      e.preventDefault();
      span.blur(); // blur commits
    } else if (annotationRowKey(e, true) === 'leave') {
      e.preventDefault();
      this._cancelEdit(a, span);
    } else return;
    // Both blur the field first, which leaves the row (the row's focusout).
    cell?.focus();
  }

  render() {
    const track = this.track;
    const annotations = this._listOf(track);
    const activeId = track?.activeAnnotationId ?? null;
    const editable = track?.editable ?? false;
    const editor = this.timeDisplay === 'bars' && track ? this._barsEditor(track) : null;
    // Its editor is not defined yet: times without the no-editor warning (#981).
    const editorPending = editor === null && track !== null && editorNotDefinedYet(track);
    const timesOf = (a: AnnotationData) => this._formatTimes(a, editor, editorPending);
    // The Tab stop (roving tabindex), the track's rule: the selected
    // annotation's cell, else the last selected one's, else the first.
    const tabStop = track ? Math.max(0, track._tabStopIndex()) : 0;
    const label = readableText(track?.name) ?? DEFAULT_ANNOTATION_WIDGET_LABEL;
    return html`<div class="annotation-grid" role="grid" aria-label=${label}>
      ${repeat(
        annotations,
        (a) => a.id,
        (a, i) => html`
          <div
            role="row"
            class="annotation-row ${a.id === activeId ? 'active' : ''} ${a.id === this._playingId
              ? 'playing'
              : ''}"
            @click=${(e: MouseEvent) => {
              // A click in a text that can be edited places the caret: it
              // neither selects nor plays the annotation, as in the React
              // list (#686, #1272). Anywhere else in the row it focuses the
              // row's cell, and selects and plays the annotation.
              if (editable && this._inField(e)) return;
              e.stopPropagation();
              if (isContextMenuClick(e)) return;
              const cell = (e.currentTarget as HTMLElement).querySelector<HTMLElement>(
                '.annotation-cell'
              );
              cell?.focus();
              track?._selectAndPlay(a.id);
            }}
            @focusout=${(e: FocusEvent) => {
              // Focus leaving the row exits it (the grid pattern).
              const row = e.currentTarget as HTMLElement;
              const next = e.relatedTarget as Node | null;
              if (this._enteredId === a.id && !(next && row.contains(next))) {
                this._enteredId = null;
              }
            }}
          >
            <div
              class="annotation-cell"
              role="gridcell"
              tabindex=${i === tabStop ? '0' : '-1'}
              aria-selected=${a.id === activeId ? 'true' : 'false'}
              aria-current=${a.id === this._playingId ? 'true' : nothing}
              @keydown=${(e: KeyboardEvent) => this._onCellKeyDown(e, a)}
            >
              <span class="annotation-row-times"> ${timesOf(a)} </span>
              <span
                class="annotation-row-text"
                data-id=${a.id}
                contenteditable=${editable ? 'true' : nothing}
                tabindex=${editable ? (this._enteredId === a.id ? '0' : '-1') : nothing}
                @focus=${() => {
                  if (!editable) return;
                  // Focus in the field (F2, or a click on the text) is in the row.
                  this._enteredId = a.id;
                  this._beginEdit(a.id);
                }}
                @blur=${(e: Event) => this._commitEdit(e.target as HTMLElement)}
                @keydown=${(e: KeyboardEvent) => this._onFieldKeyDown(e, a, editable)}
              ></span>
            </div>
          </div>
        `
      )}
    </div>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation-list': DawAnnotationListElement;
  }
}
