/**
 * The clips of `<daw-editor>` as one keyboard list (#1113), as React's
 * `clipList.tsx` and `useClipEditing.ts`: core's rules for the keys, engine's
 * `createClipEditing` for a move or a trim without a drag, and the focus when
 * the focused clip leaves. The editor owns the selected clip and draws.
 */
import {
  clipAfter,
  clipFocusAfterChange,
  clipStepOf,
  clipWidgetAction,
  holdClipInView,
  isElementShown,
  isLoadingClip,
  takenByShortcutsFirst,
} from '@waveform-playlist/core';
import type {
  Announcer,
  ClipId,
  ClipListRow,
  ClipShortcutAction,
  ShortcutBindings,
} from '@waveform-playlist/core';
import { clipFacts, clipRows, createClipEditing } from '@waveform-playlist/engine';
import type { Arrangement, ClipEdit, ClipStepView } from '@waveform-playlist/engine';
import type { DawClipMoveDetail, DawClipTrimDetail } from '../events';
import type { ClipControlsHost } from './clip-controls-host';
import { watchClipBox, type ClipBoxHost } from './drag-watch';
import { pixelAtSeconds, secondsAtPixel } from '../utils/beat-view';
import { isSnapping, snapSecondsAt, type SnapHost } from './snap-position';

export interface ClipListHost extends SnapHost, ClipBoxHost {
  readonly arrangement: Arrangement;
  readonly shadowRoot: ShadowRoot | null;
  readonly _announcements: Announcer;
  readonly _clipBindings: ShortcutBindings<ClipShortcutAction>;
  /** The clips are a list: they can be moved, and the editor draws them. */
  readonly _hasClipList: boolean;
  /** A clip or a track is dragged: one edit at a time. */
  readonly _isPointerDragging: boolean;
  selectedClipId: ClipId | null;
  /** Selects the clip, and returns what tells the page. */
  _chooseClip(clipId: ClipId): () => void;
  /** The clips with no box: those that are loading and have not said their length. */
  _clipsNotDrawn(): ReadonlySet<ClipId>;
  removeClip(clipId: ClipId): void;
  _editPastAdapter(during: string, edit: () => void): void;
  dispatchEvent(event: Event): boolean;
  requestUpdate(): void;
}

/** The clip whose box `target` is in. */
const clipIdAt = (target: EventTarget | null): ClipId | null =>
  (target instanceof Element &&
    target.closest<HTMLElement>('[data-clip-option]')?.dataset.clipOption) ||
  null;

export class ClipList {
  private readonly _host: ClipListHost;
  private _rows: readonly ClipListRow[] = [];
  private _edit: ClipEdit | null = null;
  /** Whether the clip of the held key has another box than when the key went down. */
  private _isOutdated: () => boolean = () => false;
  /** Scrolls to what a held key moved, once it is drawn. */
  private _follow: (() => void) | null = null;
  /** From `beforeDraw` to `drawn`. */
  private _isDrawing = false;
  private readonly _editing: ReturnType<typeof createClipEditing>;

  constructor(host: ClipListHost) {
    this._host = host;
    this._editing = createClipEditing({
      arrangement: () => host.arrangement,
      view: (at) => this._view(at),
      preview: (edit) => {
        this._edit = edit;
        host.requestUpdate();
      },
      follow: ({ clipId, part }) => {
        const timeline = host.shadowRoot?.querySelector<HTMLElement>('.scroll-area');
        const box = this._boxOf(clipId);
        // The focus went to another clip: the view is that one's now.
        if (!timeline || !box || this._focusedClipId() !== clipId) return;
        this._follow = holdClipInView(timeline, box, part);
        host.requestUpdate();
      },
      commit: (edit, run) => this._commit(edit, run),
      announcer: () => host._announcements,
    });
  }

  /** The clips drawn, in the order of the list; empty while they are no list. */
  get rows(): readonly ClipListRow[] {
    return this._rows;
  }

  /** What a held key has made so far: only drawn. */
  get edit(): ClipEdit | null {
    return this._edit;
  }

  /** A move or a trim is held by a key: no Undo or Redo until it is made. */
  get isHeld(): boolean {
    return this._editing.heldClipId !== null;
  }

  /** The edits of the panel. */
  readonly panel: ClipControlsHost['_clipEditing'] = {
    step: (clipId, action) => this._unlessDragging(() => this._editing.step(clipId, action)),
    setStart: (clipId, seconds) =>
      this._unlessDragging(() => this._editing.setStart(clipId, seconds)),
    setDuration: (clipId, seconds) =>
      this._unlessDragging(() => this._editing.setDuration(clipId, seconds)),
  };

  /** Removes a clip as an edit that Undo takes back. */
  remove(clipId: ClipId): void {
    this._editing.cancel();
    this._unlessDragging(() => this._host.removeClip(clipId));
  }

  /** The edit of a held key is taken back: nothing hears the key come up. */
  cancel(): void {
    this._editing.cancel();
  }

  /**
   * Call it before each draw, once the zoom and the tempo are the new ones: a
   * held key ends as with Escape when its clip is not where it was, as a drag
   * does, and when the clips are no list any more.
   */
  cancelOutdated(): void {
    if (this.isHeld && (!this._host._hasClipList || this._isOutdated())) this.cancel();
  }

  private _watch(clipId: ClipId): void {
    const clips = this._host.arrangement.getTracks().flatMap((track) => track.clips);
    const clip = clips.find(({ id }) => id === clipId);
    if (clip && !isLoadingClip(clip)) this._isOutdated = watchClipBox(this._host, clip);
  }

  /** The pointer pressed the clip: its box gets the focus, and it is selected. */
  press(clipId: ClipId): void {
    this._boxOf(clipId)?.focus({ preventScroll: true });
    // The box may have had the focus already.
    this._host.selectedClipId = clipId;
  }

  // For the element around the rows.
  readonly onKeyDown = (event: KeyboardEvent): void => {
    const h = this._host;
    if (event.key === 'Meta') this._editing.keyUp(event);
    const clipId = clipIdAt(event.target);
    if (clipId === null || event.defaultPrevented || takenByShortcutsFirst(h, event)) return;
    const action = clipWidgetAction(event, h._clipBindings, {
      editable: clipFacts(h.arrangement.getTracks(), clipId, '')?.editable ?? false,
      editing: this._editing.heldClipId === clipId,
    });
    if (action === null) return;
    event.preventDefault();
    event.stopPropagation();
    if (clipStepOf(action)) {
      this._unlessDragging(() => {
        this._editing.keyDown(event, clipId, action);
        if (!event.repeat) this._watch(clipId);
      });
    } else if (action === 'removeClip') this.remove(clipId);
    else if (action === 'cancelEdit') this.cancel();
    else {
      const next = clipAfter(action, this._rows, clipId);
      if (next !== null) this._focus(next);
    }
  };
  readonly onKeyUp = (event: KeyboardEvent): void => {
    this.cancelOutdated(); // A zoom or a tempo that is not drawn yet.
    if (isElementShown(event.target as Element)) this._editing.keyUp(event);
    else this.cancel();
  };
  readonly onFocusIn = (event: FocusEvent): void => {
    const clipId = clipIdAt(event.target);
    if (clipId !== null) this._host.selectedClipId = clipId;
  };
  /**
   * A held key is made where it is: its key-up goes elsewhere from now on. Not
   * for a box that a draw moves, which gets the focus back, and not for one that
   * is hidden or leaves the page: nobody let go of the key. A microtask later:
   * Chromium sends this before it removes the box, and the editor's disconnect
   * has cancelled the key by then.
   */
  readonly onFocusOut = ({ target }: FocusEvent): void => {
    if (this._isDrawing || !this.isHeld) return;
    queueMicrotask(() => {
      if (isElementShown(target as Element)) this._editing.release();
      else this.cancel();
    });
  };
  /** Before the drag that may start here reads the clip. */
  readonly onPointerDown = {
    handleEvent: (): void => this._editing.release(),
    capture: true,
  };

  /**
   * Call it before each draw. When the focused clip is gone (its Delete key, an
   * Undo, the page), the clip core's `clipFocusAfterChange` names is selected
   * for that draw. The function it returns, called after the draw, gives the
   * focus to that clip, or to the timeline when none is left, and not to
   * `<body>`; a clip that only moved in the shadow root gets its own back.
   */
  beforeDraw(): (() => void) | null {
    const h = this._host;
    this._isDrawing = true;
    const before = this._rows;
    this._rows = this._listedRows();
    const focused = this._focusedClipId();
    if (focused === null) return null;
    const next = clipFocusAfterChange(focused, before, this._rows);
    const announce = next === null || next === focused ? null : h._chooseClip(next);
    return () => {
      if (next === null) {
        const timeline = h.shadowRoot?.querySelector<HTMLElement>('.scroll-area');
        timeline?.focus({ preventScroll: true });
        // Read in this order: the focused box of a clip that is gone is in no document.
      } else if (next !== focused || this._focusedClipId() !== next) this._focus(next);
      announce?.();
    };
  }

  /** Call it after each draw: the clip a held key moves stays in view. */
  drawn(): void {
    this._isDrawing = false;
    const follow = this._follow;
    this._follow = null;
    follow?.();
  }

  private _listedRows(): readonly ClipListRow[] {
    const h = this._host;
    if (!h._hasClipList) return [];
    const notDrawn = h._clipsNotDrawn();
    return clipRows(h.arrangement.getTracks()).map(({ trackId, clips }) => ({
      trackId,
      clips: clips.filter(({ id }) => !notDrawn.has(id)),
    }));
  }

  private _unlessDragging(edit: () => void): void {
    if (!this._host._isPointerDragging) edit();
  }

  /** A step's size at `at` seconds: a pixel of the ruler that is drawn, and its snap. */
  private _view(at: number): ClipStepView {
    const h = this._host;
    const pixel =
      h.scaleMode === 'beats'
        ? secondsAtPixel(pixelAtSeconds(at, h) + 1, h) - at
        : h.renderSamplesPerPixel / h.effectiveSampleRate;
    return isSnapping(h) ? { pixel, snap: (seconds) => snapSecondsAt(h, seconds) } : { pixel };
  }

  private _commit({ trackId, clipId, part, delta }: ClipEdit, run: () => void): void {
    const h = this._host;
    const event = { bubbles: true, composed: true };
    if (part === 'move') {
      h._editPastAdapter('moving a clip', run);
      const detail: DawClipMoveDetail = { trackId, clipId, delta };
      h.dispatchEvent(new CustomEvent('daw-clip-move', { ...event, detail }));
    } else {
      h._editPastAdapter('trimming a clip', run);
      const detail: DawClipTrimDetail = { trackId, clipId, boundary: part, delta };
      h.dispatchEvent(new CustomEvent('daw-clip-trim', { ...event, detail }));
    }
  }

  private _focusedClipId(): ClipId | null {
    const root = this._host.shadowRoot;
    // Asked of the page first: happy-dom's `activeElement` of a shadow root
    // throws while the focus is in another one.
    const page = root?.host.getRootNode() as Document | ShadowRoot | undefined;
    return page?.activeElement === root?.host ? clipIdAt(root?.activeElement ?? null) : null;
  }

  private _boxOf(clipId: ClipId): HTMLElement | undefined {
    const boxes = this._host.shadowRoot?.querySelectorAll<HTMLElement>('[data-clip-option]') ?? [];
    // By the value, not in the selector: an id can hold any character.
    return [...boxes].find((box) => box.dataset.clipOption === clipId);
  }

  /** Focus a clip's box, and scroll only as far as it takes to see it. */
  private _focus(clipId: ClipId): void {
    const box = this._boxOf(clipId);
    box?.focus({ preventScroll: true });
    box?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
}
