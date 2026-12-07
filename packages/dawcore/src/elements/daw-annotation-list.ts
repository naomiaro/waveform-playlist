import { LitElement, html, css, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { createAnnotationLookup, ticksToBarBeat } from '@waveform-playlist/core';
import type { AnnotationData, MeterEntry } from '@waveform-playlist/core';
import type { DawAnnotationTrackElement } from './daw-annotation-track';
import type { IdsChange } from '../annotations/track-flush';
import { ownerForHost } from '../annotations/track-annotations';
import { textToLines } from '../annotations/track-patch';
import { isTickBasedAnnotation as isTickBased } from '@waveform-playlist/core';
import type { DawAnnotationSelectDetail, DawTimeUpdateDetail } from '../events';
import { editorNotDefinedYet, hostEditorOf, whenEditorDefined } from '../utils/host-editor';

/**
 * m:ss.mmm for annotation timestamps (finer than the ruler's m:ss). Milliseconds
 * that round up to 1000 carry into the seconds, so 59.9996 s is `1:00.000`,
 * never `0:59.1000`. A negative, `NaN` or infinite time is 0.
 */
function formatAnnotationTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0;
  const floor = Math.floor(safe);
  const rounded = Math.round((safe - floor) * 1000);
  const whole = rounded === 1000 ? floor + 1 : floor;
  const ms = rounded === 1000 ? 0 : rounded;
  const s = whole % 60;
  const m = (whole - s) / 60;
  return m + ':' + String(s).padStart(2, '0') + '.' + String(ms).padStart(3, '0');
}

/** Structural view of the host editor — only what bars-mode formatting touches. */
interface AnnotationListHostEditor extends HTMLElement {
  _secondsToTicks(seconds: number): number;
  _meterEntries: readonly MeterEntry[];
  ppqn: number;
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

  /** `'time'` (default): m:ss.mmm clock times, unchanged. `'bars'`: B.b – B.b
   *  bar.beat ranges resolved via the host editor's meter map — falls back
   *  to time display (and warns once) when no `<daw-editor>` ancestor is
   *  found via `this.track?.closest('daw-editor')`. */
  @property({ type: String, attribute: 'time-display', reflect: true, useDefault: true })
  timeDisplay: 'time' | 'bars' = 'time';

  /** Suppress re-render while a row's text is being edited. */
  @state() private _editingId: string | null = null;

  /** Playback-following highlight, separate from the track's selection so
   *  playback never disturbs selection/keyboard editing. Driven by
   *  daw-timeupdate, cleared on daw-stop, retained on pause. */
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
      display: flex;
      gap: 10px;
      align-items: baseline;
      padding: 6px 10px;
      border-bottom: 1px solid rgba(255, 255, 255, 0.06);
      cursor: pointer;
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
      outline-offset: 2px;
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
    const stopStore = owner.subscribe(redraw);
    track.addEventListener('daw-annotation-track-drawn-change', redraw);
    this._unwatch = () => {
      stopStore();
      track.removeEventListener('daw-annotation-track-drawn-change', redraw);
    };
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

  /** A row being edited keeps its id through a rename and is dropped with its annotation
   *  (the edit ends then: its subscription goes at once, not at the next blur). */
  private _followEdit(change: IdsChange): void {
    const id = this._editingId;
    if (id === null) return;
    if (change.removed.has(id)) {
      this._endEdit();
    } else this._editingId = change.renamed.get(id) ?? id;
  }

  private _onSelect = (e: CustomEvent<DawAnnotationSelectDetail>): void => {
    if (e.target !== this.track) return;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const row = this.shadowRoot?.querySelector('.annotation-row.active');
      // happy-dom lacks scrollIntoView — guard.
      (row as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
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
    if (e.target !== this.track?.closest('daw-editor')) return;
    const playingId = this._lookup.atTime(this._listOf(this.track), e.detail.time)?.id ?? null;
    if (playingId === this._playingId) return;
    this._playingId = playingId;
    this.requestUpdate();
    void this.updateComplete.then(() => {
      const row = this.shadowRoot?.querySelector('.annotation-row.playing');
      // happy-dom lacks scrollIntoView — guard.
      (row as HTMLElement | null)?.scrollIntoView?.({ block: 'center' });
    });
  };

  private _onStop = (e: Event): void => {
    if (e.target !== this.track?.closest('daw-editor')) return;
    if (this._playingId === null) return;
    this._playingId = null;
    this.requestUpdate();
  };

  private _onRowClick(a: AnnotationData): void {
    const track = this.track;
    if (!track) return;
    track.activeAnnotationId = a.id;
    const editor = track.closest('daw-editor') as { seekTo?: (t: number) => void } | null;
    editor?.seekTo?.(a.start);
  }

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
        const ticks = isTickBased(a);
        const startTick = ticks ? (a.startTick as number) : editor._secondsToTicks(a.start);
        const endTick = ticks ? (a.endTick as number) : editor._secondsToTicks(a.end);
        const start = ticksToBarBeat(startTick, editor._meterEntries, editor.ppqn);
        const end = ticksToBarBeat(endTick, editor._meterEntries, editor.ppqn);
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
    const editor = hostEditorOf<AnnotationListHostEditor>(track, '_secondsToTicks');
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

  render() {
    const track = this.track;
    const annotations = this._listOf(track);
    const activeId = track?.activeAnnotationId ?? null;
    const editable = track?.editable ?? false;
    const editor = this.timeDisplay === 'bars' && track ? this._barsEditor(track) : null;
    // Its editor is not defined yet: times without the no-editor warning (#981).
    const editorPending = editor === null && track !== null && editorNotDefinedYet(track);
    const timesOf = (a: AnnotationData) => this._formatTimes(a, editor, editorPending);
    return html`
      ${repeat(
        annotations,
        (a) => a.id,
        (a) => html`
          <div
            class="annotation-row ${a.id === activeId ? 'active' : ''} ${a.id === this._playingId
              ? 'playing'
              : ''}"
            aria-current=${a.id === this._playingId ? 'true' : nothing}
            @click=${(e: Event) => {
              // Ignore clicks that land on the text span while this row is
              // ALREADY the active/selected one and mid-edit — avoids
              // re-seeking (jumping the playhead back to the row's start)
              // on every cursor-repositioning click while typing.
              //
              // Must NOT also fire on the very first click into an unselected
              // row's contenteditable text: browsers dispatch `focus` before
              // `click`, so `_editingId` is already `a.id` by the time this
              // handler runs even though `_onRowClick` (which sets it) never
              // ran yet. Gating on the active id too lets that first
              // click through. (Not reproducible via `row.click()` in tests —
              // the DOM method skips the native focus-then-click sequence.)
              if (this._editingId === a.id && activeId === a.id) return;
              e.stopPropagation();
              this._onRowClick(a);
            }}
          >
            <span class="annotation-row-times"> ${timesOf(a)} </span>
            <span
              class="annotation-row-text"
              data-id=${a.id}
              contenteditable=${editable ? 'true' : nothing}
              @focus=${() => {
                if (!editable) return;
                this._beginEdit(a.id);
              }}
              @blur=${(e: Event) => this._commitEdit(e.target as HTMLElement)}
              @keydown=${(e: KeyboardEvent) => {
                if (!editable) return;
                e.stopPropagation(); // never leak into shortcut handlers
                if (e.key === 'Enter') {
                  e.preventDefault();
                  (e.target as HTMLElement).blur(); // blur commits
                } else if (e.key === 'Escape') {
                  this._cancelEdit(a, e.target as HTMLElement);
                }
              }}
            ></span>
          </div>
        `
      )}
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-annotation-list': DawAnnotationListElement;
  }
}
