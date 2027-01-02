import {
  clipTimeSeconds,
  clipTimeUnits,
  createEdgeScroll,
  drawnScaleX,
  isElementShown,
  isLoadingClip,
  isMidiClip,
  isPastDragThreshold,
  type EdgeScroll,
  type EdgeScrollBox,
  type EdgeScrollPointer,
  type MusicalTime,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  TrackClip,
  ClipSegment,
  PixelAtBeat,
  SnapTo,
  SongTempo,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import {
  constrainClipDrag,
  timesAfterMove,
  timesAfterTrim,
  trackClipSpans,
} from '@waveform-playlist/engine';
import type { Arrangement, ClipSpan, ClipTimes } from '@waveform-playlist/engine';
import { watchClipBox, type ZoomHost } from './drag-watch';
import type {} from '../elements/daw-piano-roll';
import type { DraggedClip } from './drag-watch';
import { snapSecondsAt } from './snap-position';
import { waitsForHold } from './touch-hold';
import { previewClipFades, restoreClipFades } from './clip-fade-overlay';

/** Snapshot of a clip's bounds for trim constraint computation, in seconds. */
export interface ClipBounds {
  readonly offset: number;
  readonly duration: number;
  readonly start: number;
  readonly sourceDuration: number;
}

/** Narrow engine contract for clip move/trim interactions. */
export interface ClipEngineContract {
  /** Move a clip by seconds; returns the delta actually applied. One undo step. */
  moveClip(clipId: ClipId, delta: number): number;
  trimClip(clipId: ClipId, boundary: 'left' | 'right', delta: number): void;
  /** Get a clip's full bounds for trim constraint computation. */
  getClipBounds(clipId: ClipId): ClipBounds | null;
  /** Constrain a trim delta using the engine's collision/bounds logic. */
  constrainTrimDelta(clipId: ClipId, boundary: 'left' | 'right', delta: number): number;
}

/** Peak data returned by _reextractClipPeaks for imperative waveform updates. */
export interface ClipPeakSlice {
  data: ArrayLike<number>[];
  length: number;
  lineSamplesPerPixel?: number;
  segments?: readonly ClipSegment[];
}

/** Host interface required by ClipPointerHandler. */
export interface ClipPointerHost extends ZoomHost {
  _songTempo(): SongTempo;
  readonly scaleMode: 'temporal' | 'beats';
  readonly _musicalTime: MusicalTime;
  readonly interactiveClips: boolean;
  readonly engine: ClipEngineContract | null;
  /**
   * The arrangement played: a move collides with its clips, loading ones
   * included, as `moveClip` does (#859), and a drag follows its changes.
   */
  readonly arrangement: Pick<Arrangement, 'getTracks' | 'subscribe' | 'musicalTime'>;
  readonly shadowRoot: ShadowRoot | null;
  readonly snapTo: SnapTo;
  dispatchEvent(event: Event): boolean;
  readonly touchOptimized: boolean;
  /** Focuses and selects the clip whose header or trim handle is pressed (#1113). */
  _pressClip(clipId: ClipId): void;
  /**
   * One engine edit of a drop. A refused edit is rethrown; one the playout
   * adapter threw on stands: the editor reports the error (`daw-error`,
   * `operation: 'adapter'`), and the drop's own event follows as for a drop
   * that worked (#1224).
   */
  _editPastAdapter(during: string, edit: () => void): void;
  /**
   * Re-extract peaks for a clip at new times (seconds) from cached
   * WaveformData: its end in the source is counted from all three (#1064).
   */
  _reextractClipPeaks(
    clipId: ClipId,
    times: Pick<TrackClip, 'start' | 'offset' | 'duration'>
  ): ClipPeakSlice | null;
  /** The stretches of even tempo of a clip at these times, for its spectrogram;
   *  undefined where it has one tempo. */
  _secondsSegments(
    times: Pick<TrackClip, 'start' | 'duration'>
  ): readonly ClipSegment[] | undefined;
  /** Whether the pixels of one clip can be of different lengths. */
  readonly _hasTempoSegments: boolean;
  /** Where the beats of a MIDI clip at these times are drawn. */
  _pixelAtBeat(times: ClipTimes): PixelAtBeat;
  /** The box of a clip at these times, in pixels of the timeline. */
  _drawnBox(times: ClipTimes): { readonly clipLeft: number; readonly width: number };
  /** Moves the ruler and controls column to where the scroll area has been scrolled to. */
  _syncScroll(): void;
}

type DragMode = 'move' | 'trim-left' | 'trim-right';

/**
 * Handles pointer interactions for clip move and trim drag operations.
 * Converts pixel deltas to sample deltas and delegates to the engine.
 *
 * Both show the drag in the view and change the arrangement once, on release
 * (#848): nothing is written while the pointer moves, so an arrangement change
 * during a drag always came from outside.
 *
 * Move: the clip container's `left` follows the pointer (plus any scroll of the
 *   timeline), constrained by the track's other clips, loading ones included,
 *   as `moveClip` will be; one `moveClip` on release. Near an edge of what is
 *   shown, each frame scrolls it (`createEdgeScroll`), as in React.
 * A change of the arrangement during a drag (audio arriving next to the clip)
 *   draws the drag again from the last pointer position (#859), so a release
 *   with no move after it commits what is drawn.
 * Trim: updates clip container CSS and peaks imperatively during drag, then
 *   applies the cumulative delta to the engine once on release. Trims are
 *   measured by how far the pointer moved and do not scroll near an edge.
 */
export class ClipPointerHandler {
  private _host: ClipPointerHost;
  private _mode: DragMode | null = null;
  private _clipId = '';
  private _trackId = '';
  private _startPx = 0;
  private _startY = 0;
  private _pointerX = 0;
  /** The timeline's viewport left when the press started; null when not in DOM. */
  private _startTimelineLeft: number | null = null;
  /** Null for a trim or when there is no scroll area to scroll. */
  private _edgeScroll: EdgeScroll | null = null;
  private _frame: number | null = null;
  private _isDragging = false;
  private _cumulativeDelta = 0;
  // Trim visual feedback: snapshot of original clip state
  private _clipContainer: HTMLElement | null = null;
  private _boundaryEl: HTMLElement | null = null;
  private _originalLeft = 0;
  private _originalWidth = 0;
  private _originalOffset = 0;
  private _originalDuration = 0;
  private _originalStart = 0;
  /** The dragged clip, as the arrangement has it. */
  private _clip: TrackClip | null = null;
  // Move: what the clip collides with on its track, sorted
  private _moveSorted: readonly ClipSpan[] = [];
  /** Whether the dragged clip has another box than when the drag started. */
  private _isOutdated: () => boolean = () => false;
  /** How far from its start the drag was drawn last (`_deltaPx`). */
  private _drawnDeltaPx = 0;
  /** Stops following the arrangement (set while dragging). */
  private _stopFollowing: (() => void) | null = null;

  constructor(host: ClipPointerHost) {
    this._host = host;
  }

  /**
   * Convert a pixel delta to seconds, snapped with the editor's snap value.
   *
   * The anchor is the absolute time being moved (e.g., clip start for
   * move/left-trim, clip end for right-trim). Snapping the absolute
   * position — not just the delta — ensures clips land exactly on grid lines
   * even if they started off-grid. On even bars the pointer moves in beats;
   * on even time the delta is a whole number of samples at the editor's
   * rate, as a pixel is. With no snap the delta is the pointer's. A pointer
   * at its press moves nothing, also a clip or an edge that is off the grid.
   */
  private _snapDeltaToSeconds(totalDeltaPx: number, anchor: number): number {
    if (totalDeltaPx === 0) return 0;
    const h = this._host;
    const { timebase, sampleRate, samplesPerPixel, beatAtPixel } = h._axis;
    if (timebase === 'beats') {
      const tempo = h._songTempo();
      const beat = tempo.secondsToBeat(anchor) + beatAtPixel(totalDeltaPx);
      const snapped = snapSecondsAt(h, tempo.beatToSeconds(beat), beat);
      return clipTimeSeconds(clipTimeUnits(snapped) - clipTimeUnits(anchor));
    }
    // A whole sample is a whole grid unit at every common rate (core's
    // clipTime), so with no snap the delta is the pointer's exactly.
    const delta = Math.round(totalDeltaPx * samplesPerPixel) / sampleRate;
    const snapped = snapSecondsAt(h, anchor + delta);
    return clipTimeSeconds(clipTimeUnits(snapped) - clipTimeUnits(anchor));
  }

  /** Returns true if a drag interaction is currently in progress. */
  get isActive(): boolean {
    return this._mode !== null;
  }

  /** True once the current press is a drag: its pointer has moved past the drag
   *  threshold, or its finger has held (`touch-optimized`; the clip stays until it is past
   *  the threshold). A press that has done neither is not a drag (#848). */
  get isDragging(): boolean {
    return this._isDragging;
  }

  /**
   * The clip being dragged (`isDragging`) with its bounds at the drag's
   * start, or null; null too while the release makes its one arrangement
   * call, so that call is not taken for an outside change (#848).
   */
  get draggedClip(): DraggedClip | null {
    if (!this._isDragging || this._committing) return null;
    return {
      trackId: this._trackId,
      clipId: this._clipId,
      start: this._originalStart,
      duration: this._originalDuration,
      offset: this._originalOffset,
    };
  }
  private _committing = false;

  /** Where a move or a trim shows the clip of that id now; null when it is drawn where it is. */
  heldTimes(clipId: ClipId): ClipTimes | null {
    return clipId === this._clipId ? this._heldTimes : null;
  }
  private _heldTimes: ClipTimes | null = null;

  /** True when a clip is dragged and is drawn at another place or width than when the
   *  drag measured its box: the tempo under it changed, or the zoom. */
  get isOutdated(): boolean {
    return this._isOutdated();
  }

  /**
   * Attempts to handle a pointerdown event on the given target element.
   * Returns true if the target is a recognized clip interaction element.
   */
  tryHandle(target: Element, e: PointerEvent): boolean {
    if (!this._host.interactiveClips) return false;

    // Walk up from click target to find clip interaction elements.
    // composedPath()[0] may be a child (e.g. <span> inside .clip-header).
    const boundary = (target as HTMLElement).closest?.('.clip-boundary') as HTMLElement | null;
    const header = (target as HTMLElement).closest?.('.clip-header') as HTMLElement | null;

    // Check boundary first (higher z-index, overlaps header at corners)
    if (boundary && boundary.dataset.boundaryEdge !== undefined) {
      const clipId = boundary.dataset.clipId;
      const trackId = boundary.dataset.trackId;
      const edge = boundary.dataset.boundaryEdge as 'left' | 'right';
      if (!clipId || !trackId || (edge !== 'left' && edge !== 'right')) return false;

      this._beginDrag(edge === 'left' ? 'trim-left' : 'trim-right', clipId, trackId, e);
      this._boundaryEl = boundary;
      // The press captures the pointer on the timeline, so the handle loses
      // :hover: .pressed keeps its line until the press ends.
      boundary.classList.add('pressed');
      return true;
    }

    // Check for clip header (move target)
    if (header && header.dataset.interactive !== undefined) {
      const clipId = header.dataset.clipId;
      const trackId = header.dataset.trackId;
      if (!clipId || !trackId) return false;

      this._beginDrag('move', clipId, trackId, e);
      return true;
    }

    return false;
  }

  private _beginDrag(mode: DragMode, clipId: ClipId, trackId: TrackId, e: PointerEvent): void {
    this._mode = mode;
    this._clipId = clipId;
    this._trackId = trackId;
    this._startPx = e.clientX;
    this._startY = e.clientY;
    this._pointerX = e.clientX;
    this._startTimelineLeft = this._timeline()?.getBoundingClientRect().left ?? null;
    this._isDragging = false;

    this._cumulativeDelta = 0;
    // The browser moves no focus on this press: its default is prevented.
    this._waitsForHold = waitsForHold(this._host, e);
    if (!this._waitsForHold) this._host._pressClip(clipId);
  }
  /** A finger's press that has not held yet: it may be the start of a scroll. */
  private _waitsForHold = false;

  /**
   * The press has become a drag (the pointer passed the threshold): take the
   * clip's bounds now, not at the press, so a drag after an undo made during
   * the press starts from the clip as the undo left it (#848, review of
   * #915). Returns false when the clip is gone (the undo removed it): the
   * press is dropped.
   */
  private _startDrag(): boolean {
    const engine = this._host.engine;
    const clipId = this._clipId;
    // Snapshot clip start position for snap calculations
    if (engine) {
      const bounds = engine.getClipBounds(clipId);
      if (!bounds) return false;
      this._originalStart = bounds.start;
      this._originalOffset = bounds.offset;
      this._originalDuration = bounds.duration;
      if (this._mode === 'move' && !this._readMoveNeighbours()) return false;
      if (this._mode !== 'move') this._clip = this._readClip();
      this._isOutdated = watchClipBox(this._host, this._originalTimes);
      this._stopFollowing = this._host.arrangement.subscribe(() => this._onArrangementChange());
    } else {
      console.warn('[dawcore] drag start: engine unavailable, the drag will not be applied');
    }

    // Snapshot the clip container's current position/width for the preview
    {
      const container = this._host.shadowRoot?.querySelector(
        `.clip-container[data-clip-id="${clipId}"]`
      ) as HTMLElement | null;
      if (container) {
        this._clipContainer = container;
        this._originalLeft = parseFloat(container.style.left) || 0;
        this._originalWidth = parseFloat(container.style.width) || 0;
      } else {
        console.warn('[dawcore] clip container not found for drag visual feedback: ' + clipId);
      }
    }
    return true;
  }

  /** The dragged clip and its neighbours, read from the arrangement now. False when gone. */
  private _readMoveNeighbours(): boolean {
    const track = this._host.arrangement
      .getTracks()
      .find((t: ArrangementTrack) => t.id === this._trackId);
    const clip = track?.clips.find(
      (c): c is TrackClip => c.id === this._clipId && !isLoadingClip(c)
    );
    if (!track || !clip) return false;
    this._clip = clip;
    this._moveSorted = trackClipSpans(track.clips);
    return true;
  }

  /** The dragged clip, read from the arrangement now; null when it is gone. */
  private _readClip(): TrackClip | null {
    const track = this._host.arrangement
      .getTracks()
      .find((t: ArrangementTrack) => t.id === this._trackId);
    const clip = track?.clips.find(
      (c): c is TrackClip => c.id === this._clipId && !isLoadingClip(c)
    );
    return clip ?? null;
  }

  /** The fade drawings of the trimmed clip, at the bounds the drag draws (`fades`). */
  private _previewFades(times: ClipTimes): void {
    if (this._clipContainer && this._clip) {
      const { start } = times;
      previewClipFades(this._clipContainer, this._host, this._clip, start, times.duration);
    }
  }

  /** The notes of a dragged MIDI clip: those of the part it plays, where they are at these times. */
  private _previewNotes(times: ClipTimes, width: number): void {
    const roll = this._clipContainer?.querySelector('daw-piano-roll');
    if (!roll) return;
    roll.length = width;
    roll.pixelAtBeat = this._host._pixelAtBeat(times);
  }

  /** The tracks changed under the drag: draw it again from the last pointer position. */
  private _onArrangementChange(): void {
    if (!this._isDragging || this._committing) return;
    if (this._mode === 'move') this._readMoveNeighbours();
    else this._clip = this._readClip();
    this._applyDrag();
  }

  /** Processes pointermove events during an active drag. */
  onPointerMove(e: PointerEvent): void {
    if (this._mode === null) return;

    // Activate drag after threshold is exceeded
    if (!this._isDragging && isPastDragThreshold(e.clientX - this._startPx)) this._becomeDrag();

    if (!this._isDragging) return;
    this._pointerX = e.clientX;
    this._edgeScroll?.move({ x: e.clientX, y: e.clientY });
    this._applyDrag();
  }

  /**
   * The finger of the press has held (`touch-optimized`): the press is a drag
   * from here, before any move, as in React's editor. The clip follows the
   * finger past the threshold (`TouchHold.keepsStill`).
   */
  onHeld(): void {
    if (this._mode !== null && !this._isDragging) this._becomeDrag();
  }

  private _becomeDrag(): void {
    if (!this._startDrag()) {
      this._reset();
      return;
    }
    this._isDragging = true;
    // Apply .dragging class to boundary element for active drag styling
    this._boundaryEl?.classList.add('dragging');
    // Selected as the drag starts, as a drag of a track's grip selects the
    // track (React's editor too). A listener may end the drag.
    this._host._pressClip(this._clipId);
    // Trims are measured by how far the pointer moved and do not scroll near an edge.
    if (!this._isDragging || this._mode !== 'move') return;
    this._edgeScroll = this._makeEdgeScroll({ x: this._startPx, y: this._startY });
    this._frame = requestAnimationFrame(this._onFrame);
  }

  /** Null when not in the shadow DOM (unit tests). */
  private _timeline(): HTMLElement | null {
    return this._host.shadowRoot?.querySelector<HTMLElement>('.timeline') ?? null;
  }

  /**
   * How far the drag goes, in pixels of the timeline: what the pointer moved,
   * and for a move the way the timeline has been scrolled under it. Both are
   * measured in the viewport, where a `zoom` or a scale around the editor counts.
   */
  private _deltaPx(): number {
    const timeline = this._timeline();
    const pointer = this._pointerX - this._startPx;
    if (!timeline) return pointer;
    const { left } = timeline.getBoundingClientRect();
    const scrolled = this._mode === 'move' ? (this._startTimelineLeft ?? left) - left : 0;
    return (pointer + scrolled) / drawnScaleX(timeline);
  }

  private _makeEdgeScroll(pointer: EdgeScrollPointer): EdgeScroll | null {
    const area = this._host.shadowRoot?.querySelector('.scroll-area');
    if (!area) return null;
    return createEdgeScroll(area, pointer, { shownPart: () => this._shownPart(area) });
  }

  /**
   * The ruler is above the scroll area, and part of the timeline dragged over.
   * The track names are beside it and not part of its width: the left edge of
   * the timeline is where a clip starts to scroll left.
   */
  private _shownPart(area: Element): EdgeScrollBox {
    const { top, bottom, left, right } = area.getBoundingClientRect();
    const ruler = this._host.shadowRoot?.querySelector('.ruler-viewport')?.getBoundingClientRect();
    return { top: ruler?.top ?? top, bottom, left, right };
  }

  /**
   * One update per frame while a clip is moved: a scroll, of the editor or of
   * anything around it, moves the timeline with no pointer event. Near an edge
   * the frame scrolls by itself, as the React editor does (core's `createEdgeScroll`).
   */
  private _onFrame = (): void => {
    if (!this._isDragging || this._mode !== 'move') {
      this._frame = null;
      return;
    }
    this._frame = requestAnimationFrame(this._onFrame);
    this._followScroll();
    if (!this._edgeScroll?.step()) return;
    // The ruler and controls follow the scroll event, which comes with the next frame.
    this._host._syncScroll();
    this._followScroll();
  };

  /** Draws the move again when the clip is no longer under the pointer. */
  private _followScroll(): void {
    if (this._deltaPx() !== this._drawnDeltaPx) this._applyDrag();
  }

  /** Draw the drag where the pointer is now, constrained as the release will be. */
  private _applyDrag(): void {
    const totalDeltaPx = this._deltaPx();
    this._drawnDeltaPx = totalDeltaPx;
    const engine = this._host.engine;
    if (!engine) return;

    if (this._mode === 'move') {
      // Move: snap the clip start, constrain against the track's clips as
      // moveClip will on release, and draw the clip there. Nothing is written.
      const totalSnappedDelta = this._snapDeltaToSeconds(totalDeltaPx, this._originalStart);
      const clip = this._clip;
      const index = clip ? this._moveSorted.indexOf(clip) : -1;
      const delta =
        clip && index !== -1
          ? constrainClipDrag(
              clip,
              totalSnappedDelta,
              this._moveSorted,
              index,
              this._host._songTempo()
            )
          : totalSnappedDelta;
      this._cumulativeDelta = delta;
      if (clip) this._previewMoved(clip, timesAfterMove(clip, delta, this._host._songTempo()));
    } else {
      // Trim: constrain delta using engine's full collision/bounds logic,
      // then track for visual feedback. Engine called once at pointerup.
      const boundary = this._mode === 'trim-left' ? 'left' : 'right';
      // Anchor = the boundary edge being dragged
      // Left trim: snap the left edge (start)
      // Right trim: snap the right edge (start + duration)
      const anchor =
        boundary === 'left' ? this._originalStart : this._originalStart + this._originalDuration;
      const rawDelta = this._snapDeltaToSeconds(totalDeltaPx, anchor);
      const delta = engine.constrainTrimDelta(this._clipId, boundary, rawDelta);

      this._cumulativeDelta = delta;

      // Visual feedback: the box of the drop, to the pixel, with its peaks cut again
      // from the cached WaveformData. They cover the whole box: the waveforms stay at
      // left 0.
      if (this._clipContainer) {
        const times = this._trimTimes(boundary, delta);
        const { clipLeft: left, width } = this._host._drawnBox(times);
        this._clipContainer.style.left = left + 'px';
        this._clipContainer.style.width = width + 'px';
        this._heldTimes = times;
        this._previewFades(times);
        this._showSpectrograms(times, width);
        this._previewNotes(times, width);
        // Without cached peaks the waveforms are shifted, and stay where they are.
        const shift = this._updateWaveformPeaks(times) ? 0 : this._originalLeft - left;
        for (const wf of this._clipContainer.querySelectorAll('daw-waveform')) {
          (wf as HTMLElement).style.left = shift + 'px';
        }
        this._placeDrawings(left, left + shift);
      }
    }
  }

  /** Processes pointerup events to finalize and dispatch result events. */
  onPointerUp(e: PointerEvent): void {
    if (this._mode === null) return;
    // Hidden by the page during the drag: nobody saw where the clip would go. Or a
    // zoom or a tempo that is not drawn yet.
    if ((this._clipContainer && !isElementShown(this._clipContainer)) || this.isOutdated) {
      this.onPointerCancel(e);
      return;
    }

    try {
      if (this._isDragging && this._mode === 'move') {
        // A scroll since the last frame.
        this._followScroll();
      }
      if (!this._isDragging || this._cumulativeDelta === 0) {
        // Restore original CSS if the drag didn't produce a delta
        this._restoreVisual();
        // A finger's tap.
        if (!this._isDragging && this._waitsForHold) this._host._pressClip(this._clipId);
        return;
      }

      const engine = this._host.engine;
      this._committing = true;

      if (this._mode === 'move') {
        // Back to where the clip was drawn; the re-render after the move puts it there.
        this._restoreVisual();
        if (engine) {
          // The one arrangement call of the drag: an undo step.
          const applied = this._moveClipPastAdapter(engine);
          if (applied !== 0) {
            this._host.dispatchEvent(
              new CustomEvent('daw-clip-move', {
                bubbles: true,
                composed: true,
                detail: {
                  trackId: this._trackId,
                  clipId: this._clipId,
                  delta: applied,
                },
              })
            );
          }
        } else {
          console.warn(
            '[dawcore] engine unavailable at move drop — move not applied for clip ' + this._clipId
          );
        }
      } else {
        // Restore visual before engine applies — Lit will re-render with correct values
        this._restoreVisual();

        // Trim: apply cumulative delta to engine in one shot (adapter updated internally)
        const boundary = this._mode === 'trim-left' ? 'left' : 'right';
        if (engine) {
          this._host._editPastAdapter('trimming a clip', () =>
            engine.trimClip(this._clipId, boundary, this._cumulativeDelta)
          );
          this._host.dispatchEvent(
            new CustomEvent('daw-clip-trim', {
              bubbles: true,
              composed: true,
              detail: {
                trackId: this._trackId,
                clipId: this._clipId,
                boundary,
                delta: this._cumulativeDelta,
              },
            })
          );
        } else {
          console.warn(
            '[dawcore] engine unavailable at trim drop — trim not applied for clip ' + this._clipId
          );
        }
      }
    } finally {
      this._committing = false;
      this._reset();
    }
  }

  /**
   * `engine.moveClip` for the drop; the delta it applied. A move the playout
   * adapter threw on stands (its error reported): the delta is read from the
   * clip's start before and after, on the clip-time grid.
   */
  private _moveClipPastAdapter(engine: ClipEngineContract): number {
    const startOf = () =>
      this._host.arrangement
        .getTracks()
        .find((t) => t.id === this._trackId)
        ?.clips.find((c) => c.id === this._clipId)?.start;
    const before = startOf();
    let applied = 0;
    this._host._editPastAdapter('moving a clip', () => {
      applied = engine.moveClip(this._clipId, this._cumulativeDelta);
    });
    if (applied !== 0) return applied;
    const after = startOf();
    if (before === undefined || after === undefined) return 0;
    return clipTimeSeconds(clipTimeUnits(after) - clipTimeUnits(before));
  }

  /** Processes pointercancel — reverts the in-progress drag.
   *
   * pointercancel fires INSTEAD of pointerup on touch interruption, pen
   * leaving hover range, or OS gestures. Without this handler the drag stays
   * armed (hover keeps moving the clip). The drag wrote nothing to the
   * arrangement, so reverting is putting the view back. */
  onPointerCancel(_e: PointerEvent): void {
    if (this._mode === null) return;
    try {
      this._restoreVisual();
    } finally {
      this._reset();
    }
  }

  /** The clip's times at the drag's start, as the editor draws it. */
  private get _originalTimes(): ClipTimes {
    return {
      start: this._originalStart,
      offset: this._originalOffset,
      duration: this._originalDuration,
    };
  }

  /** The times the release will give the trimmed clip. */
  private _trimTimes(edge: 'left' | 'right', delta: number): ClipTimes {
    const clip = this._clip;
    if (!clip) return this._originalTimes;
    return timesAfterTrim(clip, edge, delta, this._host._songTempo());
  }

  /**
   * Draw a moved clip for the tempo it is over: a MIDI clip keeps its beats, so it
   * has another length in seconds, and where even bars are drawn an audio clip has
   * another width. Elsewhere an audio clip needs no new peaks.
   */
  private _previewMoved(clip: TrackClip, moved: ClipTimes): void {
    if (!this._clipContainer) return;
    // The box of the drop, to the pixel.
    const { clipLeft: left, width } = this._host._drawnBox(moved);
    this._clipContainer.style.left = left + 'px';
    this._clipContainer.style.width = width + 'px';
    this._heldTimes = moved;
    this._previewFades(moved);
    this._placeDrawings(left);
    if (!isMidiClip(clip) && !this._host._hasTempoSegments) return;
    this._previewNotes(moved, width);
    this._updateWaveformPeaks(moved);
    this._showSpectrograms(moved, width);
  }

  /**
   * Tells the drawings in the clip's box where on the timeline they are (`originX`):
   * each draws only the part of it that is near the view.
   */
  private _placeDrawings(left: number, waveformLeft = left): void {
    const box = this._clipContainer;
    if (!box) return;
    for (const el of box.querySelectorAll('daw-waveform')) el.originX = waveformLeft;
    for (const el of box.querySelectorAll('daw-piano-roll')) el.originX = left;
    for (const el of box.querySelectorAll('daw-spectrogram')) el.originX = left;
  }

  /** Re-extract peaks from cache and set on waveform elements during trim drag.
   *  Returns true if peaks were successfully updated. */
  private _updateWaveformPeaks(
    times: Parameters<ClipPointerHost['_reextractClipPeaks']>[1]
  ): boolean {
    if (!this._clipContainer || !(times.duration > 0)) return false;
    const peakSlice = this._host._reextractClipPeaks(this._clipId, times);
    if (!peakSlice) return false;

    const waveforms = this._clipContainer.querySelectorAll('daw-waveform');
    for (let i = 0; i < waveforms.length; i++) {
      const wf = waveforms[i] as HTMLElement & {
        peaks: unknown;
        length: number;
        lineSamplesPerPixel?: number;
        segments?: readonly ClipSegment[];
      };
      const channelPeaks = peakSlice.data[i];
      if (channelPeaks) {
        wf.peaks = channelPeaks;
        wf.length = peakSlice.length;
        wf.lineSamplesPerPixel = peakSlice.lineSamplesPerPixel;
        wf.segments = peakSlice.segments;
      }
    }
    return true;
  }

  /** Give the spectrograms in the clip's box the part the trim shows: each draws it
   *  anew, and keeps the picture it has in its place until then. */
  private _showSpectrograms(times: ClipTimes, width: number): void {
    const segments = this._host._secondsSegments(times);
    for (const el of this._clipContainer?.querySelectorAll('daw-spectrogram') ?? []) {
      el.style.width = width + 'px';
      el.length = width;
      el.clipOffsetSeconds = times.offset;
      el.segments = segments;
    }
  }

  /** Restore clip container CSS AND waveform peaks to original values after
   * a drag's visual preview. Peaks matter: a trim wrote re-extracted peak
   * arrays imperatively onto the <daw-waveform> elements (bypassing Lit), and
   * a cancelled/zero-delta drag makes no arrangement change — so no redraw
   * of the tracks will ever repair them. */
  private _restoreVisual(): void {
    if (this._clipContainer) {
      this._clipContainer.style.left = this._originalLeft + 'px';
      this._clipContainer.style.width = this._originalWidth + 'px';
      restoreClipFades(this._clipContainer);
      if (this._heldTimes) {
        this._showSpectrograms(this._originalTimes, this._originalWidth);
        this._heldTimes = null;
      }
      this._placeDrawings(this._originalLeft);
      this._previewNotes(this._originalTimes, this._originalWidth);
      // Restore waveform positions (shifted during left trim preview)
      const waveforms = this._clipContainer.querySelectorAll('daw-waveform');
      for (const wf of waveforms) {
        (wf as HTMLElement).style.left = '0px';
      }
      // Re-extract at the original bounds (no-op when the peak cache is
      // unavailable — in that case the drag never overwrote peaks either).
      this._updateWaveformPeaks(this._originalTimes);
    }
  }

  private _reset(): void {
    if (this._frame !== null) cancelAnimationFrame(this._frame);
    this._frame = null;
    this._edgeScroll = null;
    // Remove .dragging class from boundary element
    if (this._boundaryEl) {
      this._boundaryEl.classList.remove('dragging', 'pressed');
      this._boundaryEl = null;
    }
    this._mode = null;
    this._clipId = '';
    this._trackId = '';
    this._startPx = 0;
    this._startY = 0;
    this._pointerX = 0;
    this._startTimelineLeft = null;
    this._isDragging = false;

    this._cumulativeDelta = 0;
    this._clipContainer = null;
    this._originalLeft = 0;
    this._originalWidth = 0;
    this._originalOffset = 0;
    this._originalDuration = 0;
    this._originalStart = 0;
    this._clip = null;
    this._isOutdated = () => false;
    this._heldTimes = null;
    this._moveSorted = [];
    this._drawnDeltaPx = 0;
    this._stopFollowing?.();
    this._stopFollowing = null;
  }
}
