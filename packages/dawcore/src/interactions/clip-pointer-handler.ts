import {
  clipTimeSeconds,
  clipTimeUnits,
  isElementShown,
  isLoadingClip,
  isPastDragThreshold,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  AudioClip,
  ClipSegment,
  SnapTo,
  MeterEntry,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import { constrainClipDrag, trackClipSpans } from '@waveform-playlist/engine';
import type { Arrangement, ClipSpan } from '@waveform-playlist/engine';
import { tempoChanged } from './drag-watch';
import type { DraggedClip } from './drag-watch';
import type { TempoEdge } from '../workers/tempoSteps';
import { snapSecondsAt } from './snap-position';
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
export interface ClipPointerHost {
  readonly samplesPerPixel: number;
  /** In beats mode, the tick-derived SPP used for rendering. */
  readonly renderSamplesPerPixel: number;
  readonly effectiveSampleRate: number;
  readonly interactiveClips: boolean;
  readonly engine: ClipEngineContract | null;
  /**
   * The arrangement played: a move collides with its clips, loading ones
   * included, as `moveClip` does (#859), and a drag follows its changes.
   */
  readonly arrangement: Pick<Arrangement, 'getTracks' | 'subscribe'>;
  readonly shadowRoot: ShadowRoot | null;
  readonly scaleMode: 'temporal' | 'beats';
  readonly ticksPerPixel: number;
  readonly bpm: number;
  readonly ppqn: number;
  readonly _meterEntries: readonly MeterEntry[];
  readonly snapTo: SnapTo;
  readonly _secondsToTicks: (seconds: number) => number;
  readonly _ticksToSeconds: (ticks: number) => number;
  /** The times of the ticks under a clip in beats mode, from its start to its end
   *  and where the tempo can change between; none in time mode. */
  _tempoUnder(clip: Pick<AudioClip, 'start' | 'duration' | 'startTick'>): readonly TempoEdge[];
  dispatchEvent(event: Event): boolean;
  /** The editor's setter: selects the track and sends `daw-track-select` once. */
  selectedTrackId: TrackId | null;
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
   * With the clip's `startTick` where its start has not moved: the editor draws
   * a clip from there, which can be half a tick from its seconds.
   */
  _reextractClipPeaks(
    clipId: ClipId,
    times: Pick<AudioClip, 'start' | 'offset' | 'duration' | 'startTick'>
  ): ClipPeakSlice | null;
  /** The stretches of even tempo of a clip at these times, for its spectrogram;
   *  undefined where one zoom does. */
  _segmentsAt(
    times: Pick<AudioClip, 'start' | 'offset' | 'duration' | 'startTick'>
  ): readonly ClipSegment[] | undefined;
  /**
   * Returns true if the clip is a MIDI clip (has midiNotes).
   * Trim handles are inert for MIDI clips — note slicing is not yet implemented.
   */
  _isMidiClip(clipId: ClipId): boolean;
}

type TrimmedTimes = Pick<AudioClip, 'start' | 'offset' | 'duration' | 'startTick'>;

type DragMode = 'move' | 'trim-left' | 'trim-right';

/**
 * Handles pointer interactions for clip move and trim drag operations.
 * Converts pixel deltas to sample deltas and delegates to the engine.
 *
 * Both show the drag in the view and change the arrangement once, on release
 * (#848): nothing is written while the pointer moves, so an arrangement change
 * during a drag always came from outside.
 *
 * Move: the clip container's `left` follows the pointer, constrained by the
 *   track's other clips, loading ones included, as `moveClip` will be; one
 *   `moveClip` on release.
 * A change of the arrangement during a drag (audio arriving next to the clip)
 *   draws the drag again from the last pointer position (#859), so a release
 *   with no move after it commits what is drawn.
 * Trim: updates clip container CSS and peaks imperatively during drag, then
 *   applies the cumulative delta to the engine once on release.
 */
export class ClipPointerHandler {
  private _host: ClipPointerHost;
  private _mode: DragMode | null = null;
  private _clipId = '';
  private _trackId = '';
  private _startPx = 0;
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
  private _originalStartTick: number | undefined = undefined;
  // Move: the dragged clip and what it collides with on its track, sorted
  private _moveClip: AudioClip | null = null;
  /** The trimmed clip's fades, for the fade drawings of the trim preview. */
  private _trimFades: Pick<AudioClip, 'fadeIn' | 'fadeOut'> | null = null;
  private _moveSorted: readonly ClipSpan[] = [];
  /** The tempo under the dragged clip when the drag started. */
  private _dragTempo: readonly TempoEdge[] = [];
  /** The zoom when the drag started; null when there is none. */
  private _dragZoom: string | null = null;
  // The pointer's distance from the drag's start at the last move, and the
  // function that stops following the arrangement (set while dragging).
  private _lastDeltaPx = 0;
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
   * even if they started off-grid. In beats mode the pointer moves in ticks;
   * in temporal mode the delta is a whole number of samples at the editor's
   * rate, as a pixel is. With no snap the delta is the pointer's. A pointer
   * at its press moves nothing, also a clip or an edge that is off the grid.
   */
  private _snapDeltaToSeconds(totalDeltaPx: number, anchor: number): number {
    if (totalDeltaPx === 0) return 0;
    const h = this._host;
    if (h.scaleMode === 'beats') {
      const targetTick = h._secondsToTicks(anchor) + totalDeltaPx * h.ticksPerPixel;
      const snapped = snapSecondsAt(h, h._ticksToSeconds(targetTick), targetTick);
      return clipTimeSeconds(clipTimeUnits(snapped) - clipTimeUnits(anchor));
    }
    // A whole sample is a whole grid unit at every common rate (core's
    // clipTime), so with no snap the delta is the pointer's exactly.
    const delta = Math.round(totalDeltaPx * h.renderSamplesPerPixel) / h.effectiveSampleRate;
    const snapped = snapSecondsAt(h, anchor + delta);
    return clipTimeSeconds(clipTimeUnits(snapped) - clipTimeUnits(anchor));
  }

  /** A delta in seconds from `anchor` in pixels: in tick space in beats mode,
   *  so the drawn position does not drift from the seconds round-trip. */
  private _secondsToPx(anchor: number, delta: number): number {
    const h = this._host;
    if (h.scaleMode === 'beats') {
      const anchorTick = h._secondsToTicks(anchor);
      const newTick = h._secondsToTicks(anchor + delta);
      return Math.round((newTick - anchorTick) / h.ticksPerPixel);
    }
    return Math.round((delta * h.effectiveSampleRate) / h.renderSamplesPerPixel);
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

  /** Where a trim shows the clip of that id now; null when it shows none of it. */
  trimmedTimes(clipId: ClipId): TrimmedTimes | null {
    return clipId === this._clipId ? this._heldTimes : null;
  }
  private _heldTimes: TrimmedTimes | null = null;

  /** True when a clip is dragged and is drawn at another place or width than when the
   *  drag measured its box: the tempo under it changed, or the zoom. */
  get isOutdated(): boolean {
    if (this._dragZoom !== null && this._dragZoom !== this._zoom()) return true;
    return tempoChanged(this._dragTempo, (tick) => this._host._ticksToSeconds(tick));
  }

  /** What a pixel of the timeline is now. */
  private _zoom(): string {
    const { scaleMode, ticksPerPixel, renderSamplesPerPixel } = this._host;
    return `${scaleMode} ${scaleMode === 'beats' ? ticksPerPixel : renderSamplesPerPixel}`;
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

      // Trim is not supported for MIDI clips — note slicing is a follow-up PR.
      // Consume the event: no trim drag starts, but prevent the click from
      // falling through to the timeline seek handler.
      if (this._host._isMidiClip(clipId)) return true;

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
    this._isDragging = false;

    this._cumulativeDelta = 0;
  }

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
      const clip = this._readClip();
      this._originalStartTick = clip?.startTick;
      if (this._mode !== 'move') this._trimFades = clip;
      this._dragZoom = this._zoom();
      this._dragTempo = this._host._tempoUnder(this._originalTimes);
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
      (c): c is AudioClip => c.id === this._clipId && !isLoadingClip(c)
    );
    if (!track || !clip) return false;
    this._moveClip = clip;
    this._moveSorted = trackClipSpans(track.clips);
    return true;
  }

  /** The dragged clip, read from the arrangement now; null when it is gone. */
  private _readClip(): AudioClip | null {
    const track = this._host.arrangement
      .getTracks()
      .find((t: ArrangementTrack) => t.id === this._trackId);
    const clip = track?.clips.find(
      (c): c is AudioClip => c.id === this._clipId && !isLoadingClip(c)
    );
    return clip ?? null;
  }

  /** The fade drawings of the trimmed clip, at the bounds the drag draws (`fades`). */
  private _previewFades(start: number, duration: number): void {
    if (this._clipContainer && this._trimFades) {
      previewClipFades(this._clipContainer, this._host, this._trimFades, start, duration);
    }
  }

  /** The tracks changed under the drag: draw it again from the last pointer position. */
  private _onArrangementChange(): void {
    if (!this._isDragging || this._committing) return;
    if (this._mode === 'move') this._readMoveNeighbours();
    else this._trimFades = this._readClip();
    this._applyDrag(this._lastDeltaPx);
  }

  /** Processes pointermove events during an active drag. */
  onPointerMove(e: PointerEvent): void {
    if (this._mode === null) return;

    const totalDeltaPx = e.clientX - this._startPx;

    // Activate drag after threshold is exceeded
    if (!this._isDragging && isPastDragThreshold(totalDeltaPx)) this._becomeDrag();

    if (!this._isDragging) return;
    this._applyDrag(totalDeltaPx);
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
    // A drag of a clip selects its track as it starts, as a drag of the
    // track's grip does (React's editor too). A listener may end the drag.
    this._host.selectedTrackId = this._trackId;
  }

  /** Draw the drag `totalDeltaPx` from its start, constrained as the release will be. */
  private _applyDrag(totalDeltaPx: number): void {
    this._lastDeltaPx = totalDeltaPx;
    const engine = this._host.engine;
    if (!engine) return;

    if (this._mode === 'move') {
      // Move: snap the clip start, constrain against the track's clips as
      // moveClip will on release, and draw the clip there. Nothing is written.
      const totalSnappedDelta = this._snapDeltaToSeconds(totalDeltaPx, this._originalStart);
      const clip = this._moveClip;
      const index = clip ? this._moveSorted.indexOf(clip) : -1;
      const delta =
        clip && index !== -1
          ? constrainClipDrag(clip, totalSnappedDelta, this._moveSorted, index)
          : totalSnappedDelta;
      this._cumulativeDelta = delta;
      if (this._clipContainer) {
        const deltaPx = this._secondsToPx(this._originalStart, delta);
        this._clipContainer.style.left = this._originalLeft + deltaPx + 'px';
      }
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
      const deltaPx = this._secondsToPx(anchor, delta);

      this._cumulativeDelta = delta;

      // Visual feedback: update clip container CSS and re-extract peaks
      if (this._clipContainer) {
        if (this._mode === 'trim-left') {
          // Left trim: container shifts and resizes
          const newLeft = this._originalLeft + deltaPx;
          const newWidth = this._originalWidth - deltaPx;
          if (newWidth > 0) {
            this._clipContainer.style.left = newLeft + 'px';
            this._clipContainer.style.width = newWidth + 'px';
            // Re-extract peaks at new offset/duration from cached WaveformData.
            // New peaks cover the full new bounds, so waveforms stay at left:0
            // (no shift needed — the container position handles global alignment).
            const newOffset = this._originalOffset + delta;
            const newDuration = this._originalDuration - delta;
            const newStart = this._originalStart + delta;
            this._previewFades(newStart, newDuration);
            const times = { start: newStart, offset: newOffset, duration: newDuration };
            this._showSpectrograms(times, newLeft, newWidth);
            if (this._updateWaveformPeaks(times)) {
              // Peaks updated — reset waveform positions to fill container
              const waveforms = this._clipContainer.querySelectorAll('daw-waveform');
              for (const wf of waveforms) {
                (wf as HTMLElement).style.left = '0px';
              }
            } else {
              // No cached peaks — fall back to shifting waveforms for visual stability
              const waveforms = this._clipContainer.querySelectorAll('daw-waveform');
              for (const wf of waveforms) {
                (wf as HTMLElement).style.left = -deltaPx + 'px';
              }
            }
          }
        } else {
          // Right trim: extend/shrink right edge — left stays fixed
          const newWidth = this._originalWidth + deltaPx;
          if (newWidth > 0) {
            this._clipContainer.style.width = newWidth + 'px';
            // Re-extract peaks at new duration from cached WaveformData
            const newDuration = this._originalDuration + delta;
            this._previewFades(this._originalStart, newDuration);
            const times = { ...this._originalTimes, duration: newDuration };
            this._updateWaveformPeaks(times);
            this._showSpectrograms(times, this._originalLeft, newWidth);
          }
        }
      }
    }
  }

  /** Processes pointerup events to finalize and dispatch result events. */
  onPointerUp(e: PointerEvent): void {
    if (this._mode === null) return;
    // Hidden by the page during the drag: nobody saw where the clip would go.
    if (this._clipContainer && !isElementShown(this._clipContainer)) {
      this.onPointerCancel(e);
      return;
    }

    try {
      if (!this._isDragging || this._cumulativeDelta === 0) {
        // Restore original CSS if the drag didn't produce a delta
        this._restoreVisual();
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
  private get _originalTimes() {
    return {
      start: this._originalStart,
      startTick: this._originalStartTick,
      offset: this._originalOffset,
      duration: this._originalDuration,
    };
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
  private _showSpectrograms(times: TrimmedTimes, left: number, width: number): void {
    this._heldTimes = times;
    const segments = this._host._segmentsAt(times);
    for (const el of this._clipContainer?.querySelectorAll('daw-spectrogram') ?? []) {
      el.style.width = width + 'px';
      el.length = width;
      el.originX = left;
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
        this._showSpectrograms(this._originalTimes, this._originalLeft, this._originalWidth);
        this._heldTimes = null;
      }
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
    // Remove .dragging class from boundary element
    if (this._boundaryEl) {
      this._boundaryEl.classList.remove('dragging', 'pressed');
      this._boundaryEl = null;
    }
    this._mode = null;
    this._clipId = '';
    this._trackId = '';
    this._startPx = 0;
    this._isDragging = false;

    this._cumulativeDelta = 0;
    this._clipContainer = null;
    this._originalLeft = 0;
    this._originalWidth = 0;
    this._originalOffset = 0;
    this._originalDuration = 0;
    this._originalStart = 0;
    this._originalStartTick = undefined;
    this._moveClip = null;
    this._trimFades = null;
    this._dragTempo = [];
    this._dragZoom = null;
    this._heldTimes = null;
    this._moveSorted = [];
    this._lastDeltaPx = 0;
    this._stopFollowing?.();
    this._stopFollowing = null;
  }
}
