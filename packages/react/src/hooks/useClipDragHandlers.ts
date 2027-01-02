import React from 'react';
import type { DragStartEvent, DragMoveEvent, DragEndEvent } from '@dnd-kit/abstract';
import { clipEndUnits, clipTimeSeconds, clipTimeUnits, isMidiClip } from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  SongTempo,
  TimelineAxis,
  TrackClip,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import {
  callPastAdapter,
  constrainClipDrag,
  songTempoOf,
  timesAfterMove,
  timesAfterTrim,
  trackClipSpans,
} from '@waveform-playlist/engine';
import { calculateBoundaryTrim } from '../utils/boundaryTrim';
import { loadedClipsOf } from '../utils/loadedTracks';
import { moveDeltaSeconds } from '../utils/moveDelta';
import { drawsOwnMove, viewSample } from '../utils/axisSamples';
import { trackOfDragData } from '../utils/clipDragData';
import {
  constrainAgain,
  onTimelineScale,
  onTimelineWay,
  releasedWay,
  timelineWay,
  type TimelineDrag,
} from '../ui/utils/dragOnTimeline';
import {
  useArrangement,
  useDragGuardOptional,
  useTimelineAxis,
  useTrimPreviewOptional,
} from '../contexts/providerContexts';
import { elementOfDrag, isCanceledRelease } from '../providerInternals/dragOutdated';
import { createDragEnds, isDragOver } from '../providerInternals/dragOver';
import type { TrimPreview } from '../providerInternals/useTrimPreview';

interface UseClipDragHandlersOptions {
  /** Optional function that snaps a sample position (samples at the provider's
   *  rate, `useAudioSettings().sampleRate`) to the nearest grid position.
   *  Used for boundary trim snapping (move snapping is handled by the SnapToGridModifier). */
  snapSamplePosition?: (samplePosition: number) => number;
}

type Boundary = 'left' | 'right';

/** The fields of a clip's dnd-kit source data that these handlers read (see `Clip` in `@dawcore/react/ui`). */
interface ClipDragData {
  kind?: string;
  clipId: ClipId;
  /** The clip's track. Absent for a `Clip` drawn without a `trackId`. */
  trackId?: TrackId;
  boundary?: Boundary;
  trackIndex: number;
}

/** A boundary trim in progress: which edge of which clip. */
interface TrimDrag {
  trackId: TrackId;
  clipId: ClipId;
  boundary: Boundary;
}

/** A clip move in progress: the track it was picked up on, by id. */
interface MoveDrag {
  trackId: TrackId;
  clipId: ClipId;
  /** The last preview; `null`: none was published. */
  previewed: TrimPreview | null;
  /** The drag as dnd-kit has it now; none for an event that was made up. */
  drag: TimelineDrag | undefined;
  /** The clip's way (px of the timeline) at the last preview. */
  way: number;
}

/** Whether two previews draw the same: the same times of the same clip. */
const isSamePreview = (a: TrimPreview | null, b: TrimPreview): boolean =>
  a !== null &&
  [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => a[key as keyof TrimPreview] === b[key as keyof TrimPreview]
  );

/** What dnd-kit passes its handlers beside the event: the drag as it is, not a snapshot. */
interface DragSource {
  readonly dragOperation: TimelineDrag;
}

/**
 * What a trim of `clip` collides with, in timeline order (loaded clips and
 * the spans of loading ones, as `trimClip` sees them: #859), and where the
 * clip sits in it. `clips` is the array it was computed from.
 */
function trimOrderFor(track: ArrangementTrack, clip: TrackClip) {
  const sortedClips = trackClipSpans(track.clips);
  return { clips: track.clips, sortedClips, sortedIndex: sortedClips.indexOf(clip) };
}

type TrimOrder = ReturnType<typeof trimOrderFor>;

interface ProposedTrim {
  boundary: Boundary;
  clip: TrackClip;
  pixelDelta: number;
  axis: TimelineAxis;
  order: TrimOrder;
  snap: ((samplePosition: number) => number) | undefined;
  tempo: SongTempo;
}

/**
 * The trim delta, in seconds (a whole number of clip-time units), for a
 * pointer `pixelDelta` from where the drag started: constrained by the clip's
 * neighbours and source, then with the moved boundary's absolute position
 * snapped to the grid. The snap function works in samples of the view.
 */
function proposedTrimDelta({
  boundary,
  clip,
  pixelDelta,
  axis,
  order,
  snap,
  tempo,
}: ProposedTrim): number {
  const trimmed = calculateBoundaryTrim({
    originalClip: clip,
    clip,
    pixelDelta,
    axis,
    boundary,
    sortedClips: order.sortedClips,
    sortedIndex: order.sortedIndex,
    tempo,
  });
  // The moved edge, in units of the clip-time grid; snapped as a sample of the view.
  const snapped = (units: number) =>
    snap
      ? clipTimeUnits(
          snap(viewSample(axis, clipTimeSeconds(units) * axis.sampleRate)) / axis.sampleRate
        )
      : units;
  if (boundary === 'left') {
    return clipTimeSeconds(snapped(clipTimeUnits(trimmed.start)) - clipTimeUnits(clip.start));
  }
  return clipTimeSeconds(snapped(clipEndUnits(trimmed)) - clipEndUnits(clip));
}

/**
 * Custom hook for handling clip drag operations (movement and trimming)
 *
 * Provides drag handlers for use with @dnd-kit/react DragDropProvider.
 * Handles both clip movement (dragging entire clips) and boundary trimming (adjusting clip edges).
 *
 * Collision detection for clip moves is handled by `ClipCollisionModifier` (passed to DragDropProvider).
 *
 * It changes the provider's arrangement (`useArrangement()`), so it works
 * whether an engine is attached or not, and throws outside
 * `WebAudioProvider`.
 *
 * **Move:** `onDragStart` notes the clip and its track by id; `onDragEnd`
 * makes one `arrangement.moveClip()` of that clip on that track, also when
 * the tracks were reordered or the row's clips changed meanwhile.
 *
 * **Trim (#812):** each `onDragMove` publishes where the clip would be to the
 * provider's trim preview, which only the dragged clip's view follows; the
 * tracks are not changed. Each move is computed from the clip as the
 * arrangement has it, constrained as the release will be
 * (`arrangement.constrainTrimDelta`), so the preview shows what the release
 * commits. `onDragEnd` makes one `arrangement.trimClip()` with the delta of
 * the last preview and clears the preview in the same render; Escape clears
 * the preview only. Each of `moveClip` and `trimClip` is one undo step.
 *
 * **The move of a MIDI clip**, and on even bars (`timelineAxis={beatsAxis}`) of every
 * clip, is shown through the same preview: over another tempo it has another length.
 * The clip view leaves dnd-kit's own movement off for it
 * (`<Clip drawsOwnMove>`). Pass `onDragMove` to `DragDropProvider` as it is, or
 * hand on both of its arguments: without the second one the preview is one
 * pointer move behind (the release is not).
 *
 * `onDragEnd` may be called later than dnd-kit does, with the same event: it commits
 * that release, once, until the next drag is released. Not called, the clip stays as it was.
 *
 * The returned handlers read the tracks from the arrangement when they run,
 * so they keep their identity and are safe to pass straight to
 * `DragDropProvider`.
 *
 * @example
 * ```tsx
 * const arrangement = useArrangement();
 * const axis = useTimelineAxis();
 * const { onDragStart, onDragMove, onDragEnd } = useClipDragHandlers();
 * // Memoized, as ClipInteractionProvider does: an array built in the JSX is a
 * // new `modifiers` prop on every render.
 * const modifiers = useMemo(
 *   () => [
 *     RestrictToHorizontalAxis,
 *     ClipCollisionModifier.configure({ arrangement, axis }),
 *   ],
 *   [arrangement, axis]
 * );
 *
 * return (
 *   <DragDropProvider
 *     onDragStart={onDragStart}
 *     onDragMove={onDragMove}
 *     onDragEnd={onDragEnd}
 *     modifiers={modifiers}
 *   >
 *     <WaveformEditor />
 *   </DragDropProvider>
 * );
 * ```
 */
export function useClipDragHandlers({ snapSamplePosition }: UseClipDragHandlersOptions = {}) {
  const arrangement = useArrangement();
  const axis = useTimelineAxis();
  // The provider's trim preview; none under another provider or outside one,
  // and then a trim is committed on release without being shown.
  const preview = useTrimPreviewOptional();
  // In a ref so onDragMove doesn't need it as a dependency; the committed one, since
  // a zoom that is still rendering (a transition) has a snap for another grid.
  const snapSamplePositionRef = React.useRef(snapSamplePosition);
  React.useLayoutEffect(() => {
    snapSamplePositionRef.current = snapSamplePosition;
  }, [snapSamplePosition]);
  // The trimmed clip's neighbours in timeline order. Collision constraints
  // keep the clip between the same two neighbours, so the order found at drag
  // start holds for the drag and is not re-sorted on every pointer move.
  // `clips` is the array it was computed from: when the track's clips have
  // been replaced since (a recording landing on the track, audio arriving for
  // it), it is recomputed. The trimmed clip itself is not changed during the
  // drag: it is a preview.
  const trimOrderRef = React.useRef<TrimOrder | null>(null);
  // The trim in progress. Each move is computed from the clip as the arrangement
  // has it, which a preview does not change, never from the previous move.
  const trimDragRef = React.useRef<TrimDrag | null>(null);
  // The delta (seconds) of the last published preview: what the release sends.
  const lastBoundaryDeltaRef = React.useRef(0);
  // The pointer's distance (px of the timeline) from where the trim started, at the last
  // move: a change of the tracks under the drag recomputes the preview from
  // it, so the release commits what is shown without another move (#859).
  const lastPixelDeltaRef = React.useRef<number | null>(null);
  // The preview this trim has published last.
  const publishedRef = React.useRef<TrimPreview | null>(null);
  // The move in progress: the clip's track by id, so a reorder before the
  // drop does not move a clip of another track.
  const moveDragRef = React.useRef<MoveDrag | null>(null);
  // Ends this hook's mark on the provider's drag guard: undo and redo do
  // nothing from a clip drag's start to its end (#848).
  const dragGuard = useDragGuardOptional();
  const endGuardRef = React.useRef<(() => void) | null>(null);
  const endGuard = React.useCallback(() => {
    endGuardRef.current?.();
    endGuardRef.current = null;
  }, []);
  /**
   * The drag under way is over: it holds neither undo nor its preview. With what it
   * commits: no frame shows the clip where it was before the drag, since the view reads
   * the arrangement and the preview with `useSyncExternalStore`, whose updates React
   * applies at once, together, even inside dnd-kit's `startTransition`. The preview goes
   * also when the edit throws (a refusal): it would otherwise stay drawn.
   */
  const letGo = React.useCallback(
    (commit?: () => void) => {
      endGuard();
      const isShown = trimDragRef.current !== null || moveDragRef.current?.previewed != null;
      trimDragRef.current = null;
      moveDragRef.current = null;
      try {
        commit?.();
      } finally {
        if (isShown) preview?.publish(null);
      }
    },
    [endGuard, preview]
  );

  // A drag whose component unmounts mid-drag may not get its dragend.
  React.useEffect(() => () => letGo(), [letGo]);

  // An app's own `onDragEnd` may call ours later, or not at all.
  // A draggable of the app's own can have a `clipId` too, of a media pool for example.
  const [dragEnds] = React.useState(() =>
    createDragEnds(({ clipId }) =>
      arrangement.getTracks().some(({ clips }) => clips.some(({ id }) => id === clipId))
    )
  );
  const commitOfRef = React.useRef<(event: DragEndEvent) => () => void>(() => () => {});
  const previewMoveRef = React.useRef<(drag: MoveDrag, way: number) => void>(() => {});

  const onDragStart = React.useCallback(
    (event: DragStartEvent) => {
      const data = event.operation.source?.data as ClipDragData | undefined;
      if (!data || data.kind === 'track-reorder' || isDragOver(event)) return;
      endGuard();
      dragEnds.watch(event, (end) => {
        const isOpen = trimDragRef.current !== null || moveDragRef.current !== null;
        const commit = end && isOpen ? commitOfRef.current(end) : null;
        letGo();
        return commit;
      });
      endGuardRef.current = dragGuard?.begin() ?? null;
      trimDragRef.current = null;
      trimOrderRef.current = null;
      moveDragRef.current = null;
      lastBoundaryDeltaRef.current = 0;
      lastPixelDeltaRef.current = null;
      publishedRef.current = null;
      const track = trackOfDragData(arrangement.getTracks(), data);
      if (!track) return;
      // A move needs nothing else until the drop.
      if (!data.boundary) {
        const drag = event.operation.source?.manager?.dragOperation;
        const move = { trackId: track.id, clipId: data.clipId, previewed: null, drag, way: 0 };
        moveDragRef.current = move;
        // A scroll takes the clip on with no pointer move. Until the end of this drag.
        if (drag) onTimelineWay(drag, () => previewMoveRef.current(move, timelineWay(drag)));
        return;
      }

      // By id: the drag data's `clipIndex` (set by `Clip`, not read here) is a
      // position in the drawn row, which can hold placeholders that are not
      // loaded clips.
      const clips = loadedClipsOf(track);
      const clip = clips.find((c) => c.id === data.clipId);
      if (!clip) return;
      trimDragRef.current = {
        trackId: track.id,
        clipId: clip.id,
        boundary: data.boundary,
      };
      trimOrderRef.current = trimOrderFor(track, clip);
    },
    [arrangement, dragGuard, dragEnds, endGuard, letGo]
  );

  /**
   * Publish the trim the pointer `pixelDelta` px from the drag's start asks
   * for, constrained as the release will be (`arrangement.constrainTrimDelta`
   * over the tracks as they are now).
   */
  const previewTrim = React.useCallback(
    (pixelDelta: number) => {
      const drag = trimDragRef.current;
      if (!drag || !trimOrderRef.current) return;
      lastPixelDeltaRef.current = pixelDelta;
      // By the id captured at drag start: the track's row can move mid-drag
      // (a reorder), and `data.trackIndex` is the row it had then. While the
      // track is gone, a move does nothing.
      const track = arrangement.getTracks().find((t) => t.id === drag.trackId);
      const clip = track ? loadedClipsOf(track).find((c) => c.id === drag.clipId) : undefined;
      if (!track || !clip) return;
      if (trimOrderRef.current.clips !== track.clips) {
        trimOrderRef.current = trimOrderFor(track, clip);
      }

      // A pointer at its press trims nothing, also an edge that is off the
      // grid and only held.
      const proposed =
        pixelDelta === 0
          ? 0
          : proposedTrimDelta({
              boundary: drag.boundary,
              clip,
              pixelDelta,
              axis,
              order: trimOrderRef.current,
              snap: snapSamplePositionRef.current,
              tempo: songTempoOf(arrangement),
            });
      // What `trimClip` will apply on release: the clip has not been
      // changed during the drag, so it constrains from the same bounds.
      const delta = arrangement.constrainTrimDelta(drag.clipId, drag.boundary, proposed);

      // The same edge publishes nothing: a change of the tracks that does not
      // move the limit (a mixer change, an edit on another track) must not
      // redraw the dragged clip. The first move always publishes.
      lastBoundaryDeltaRef.current = delta;
      const next: TrimPreview = {
        trackId: drag.trackId,
        clipId: drag.clipId,
        ...timesAfterTrim(clip, drag.boundary, delta, songTempoOf(arrangement)),
      };
      if (isSamePreview(publishedRef.current, next)) return;
      publishedRef.current = next;
      preview?.publish(next);
    },
    [axis, arrangement, preview]
  );

  /** Publish where a clip that is drawn on its way (`drawsOwnMove`) would be dropped, `way` px from its place. */
  const previewMove = React.useCallback(
    (drag: MoveDrag, way: number) => {
      // The drag can have ended since the pointer moved.
      if (!preview || moveDragRef.current !== drag) return;
      const track = arrangement.getTracks().find((t) => t.id === drag.trackId);
      const clip = track ? loadedClipsOf(track).find((c) => c.id === drag.clipId) : undefined;
      if (!track || !clip || !drawsOwnMove(isMidiClip(clip), axis)) return;
      const tempo = songTempoOf(arrangement);
      const spans = trackClipSpans(track.clips);
      // What `moveClip` will apply on release, also without the collision modifier.
      const asked = moveDeltaSeconds(way, axis, clip.start);
      const delta = constrainClipDrag(clip, asked, spans, spans.indexOf(clip), tempo);
      const { trackId, clipId } = drag;
      const next = { trackId, clipId, ...timesAfterMove(clip, delta, tempo) };
      drag.way = way;
      if (isSamePreview(drag.previewed, next)) return;
      drag.previewed = next;
      preview.publish(next);
    },
    [arrangement, preview, axis]
  );

  React.useLayoutEffect(() => {
    previewMoveRef.current = previewMove;
  }, [previewMove]);

  // Audio that arrives, another tempo, an edited neighbour: any change under an open trim
  // or move can change where it ends. What is drawn follows at once, not at the next move.
  React.useEffect(
    () =>
      arrangement.subscribe(() => {
        const pixelDelta = lastPixelDeltaRef.current;
        if (trimDragRef.current && pixelDelta !== null) previewTrim(pixelDelta);
        const move = moveDragRef.current;
        if (!move) return;
        constrainAgain(move.drag?.source);
        if (move.previewed) previewMove(move, move.drag ? timelineWay(move.drag) : move.way);
      }),
    [arrangement, previewTrim, previewMove]
  );

  const onDragMove = React.useCallback(
    (event: DragMoveEvent, manager?: DragSource) => {
      const data = event.operation.source?.data as ClipDragData | undefined;
      const move = moveDragRef.current;
      if (move && data && !data.boundary) {
        // The modifiers have not seen this move yet: dnd-kit stores the pointer's
        // place in a microtask it queues after this event, so look in the one after.
        if (manager) {
          queueMicrotask(() =>
            queueMicrotask(() => previewMove(move, timelineWay(manager.dragOperation)))
          );
        } else {
          previewMove(move, timelineWay(event.operation));
        }
        return;
      }
      if (!data?.boundary || !trimDragRef.current) return;
      // The dragmove event is dispatched BEFORE position.current is updated (happens
      // in a microtask), so the snapshot's position.current is stale. Use event.to
      // (the pointer's current coordinates from the sensor) for the correct position.
      const currentX = event.to?.x ?? event.operation.position.current.x;
      const { position, source } = event.operation;
      previewTrim((currentX - position.initial.x) / onTimelineScale(source));
    },
    [previewTrim, previewMove]
  );

  /**
   * What the release `event` commits, in seconds: called now, or by a late `onDragEnd`
   * at whatever zoom there is then.
   */
  const commitOf = React.useCallback(
    (event: DragEndEvent): (() => void) => {
      const data = event.operation.source?.data as ClipDragData | undefined;
      // Canceled (Escape, focus loss, unmount), or released where the page has
      // hidden the clip or before another zoom is drawn, as `<daw-editor>` and a
      // held key do: nothing was changed but the
      // preview. A canceled move needs nothing: the Feedback plugin puts the
      // clip back and no arrangement edit has been committed.
      if (
        !data ||
        isCanceledRelease(event, elementOfDrag(event), dragGuard, axis.samplesPerPixel)
      ) {
        return () => {};
      }

      // A trim commits the clip captured at drag start (`drag`). An adapter that fails
      // does not throw here, nor for a move: the edit stands and the provider reports
      // the error (`onAdapterError`).
      if (data.boundary) {
        const drag = trimDragRef.current;
        const delta = lastBoundaryDeltaRef.current;
        if (!drag) return () => {};
        return () =>
          callPastAdapter(arrangement, () =>
            arrangement.trimClip(drag.clipId, drag.boundary, delta)
          );
      }

      // The clip and track picked up at drag start, never the clip the drop's
      // data names: the row can have changed under the drag (a clip arriving
      // earlier in it shifts every later clip's position). From the drop's
      // data only when the drag start was not seen (a custom wiring that
      // calls onDragEnd alone).
      const move = moveDragRef.current;
      const clipId = move ? move.clipId : data.clipId;
      const find = () => {
        const tracks = arrangement.getTracks();
        const track = move
          ? tracks.find((t) => t.id === move.trackId)
          : trackOfDragData(tracks, data);
        return { track, clip: track && loadedClipsOf(track).find((c) => c.id === clipId) };
      };
      // Where the modifiers held it, with the scroll under it.
      const start = find().clip?.start ?? 0;
      const moveDelta = moveDeltaSeconds(releasedWay(event.operation), axis, start);
      return () => {
        const { track, clip } = find();
        if (!track) {
          const named = move?.trackId ?? data.trackId;
          console.warn(
            `[waveform-playlist] The move was dropped: the clip's track is not there ` +
              `(${named === undefined ? `row ${data.trackIndex}` : `track "${named}"`}). ` +
              `The clip stays where it was.`
          );
        } else if (!clip) {
          console.warn(
            `[waveform-playlist] The move was dropped: track "${track.id}" has no clip "${clipId}".`
          );
        } else {
          callPastAdapter(arrangement, () => arrangement.moveClip(clipId, moveDelta));
        }
      };
    },
    [axis, arrangement, dragGuard]
  );
  React.useLayoutEffect(() => {
    commitOfRef.current = commitOf;
  }, [commitOf]);

  const onDragEnd = React.useCallback(
    (event: DragEndEvent) => {
      const data = event.operation.source?.data as ClipDragData | undefined;
      if (data?.kind === 'track-reorder' || !dragEnds.isNow(event)) return;
      letGo(commitOf(event));
    },
    [commitOf, dragEnds, letGo]
  );

  return {
    onDragStart,
    onDragMove,
    onDragEnd,
  };
}
