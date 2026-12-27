import React, { useCallback, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers } from '@dnd-kit/abstract';
import type { ClipId, ClipShortcutMap, SnapTo, TrackId } from '@waveform-playlist/core';

import {
  useArrangement,
  useAudioSettings,
  useZoom,
  useTimeline,
  useEditorControls,
  useDragGuardOptional,
} from '../contexts/providerContexts';
import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { useSnapFunction } from '../hooks/useSnapFunction';
import { DragWatch } from '../providerInternals/DragWatch';
import { useDragSensors } from '../hooks/useDragSensors';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { trackOfDragData } from '../utils/clipDragData';
import { withoutAccessibilityPlugin } from '../utils/dragPlugins';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import {
  ClipInteractionOptions,
  useClipInteraction,
  type SnapFunction,
} from '../contexts/ClipInteractionContext';

export interface ClipInteractionProviderProps {
  /**
   * Snapping of clip moves and trims, of a selection drawn on the timeline and
   * a click that seeks (both also with clips that do not drag), and of a
   * dragged annotation edge: a value of core's `SnapTo`, or a function. `'off'`: no snap. `'smart'`: the smallest step the ruler on
   * screen draws at the zoom. A musical value (`'bar'`, `'beat'`, `'1/16'` …)
   * snaps to the beats grid of the `BeatsAndBarsProvider` above, in either of
   * its scale modes (without one it does not snap, with a development
   * warning, and under one with no tempo, `hasTempo` false, it does not snap
   * either); a time value (`'second'` … `'millisecond'`, `'sample'`) snaps to
   * that step whatever the ruler shows. A function: your own snap, for all of
   * these; it receives an absolute timeline position in samples (of
   * the view's sample rate) and returns the snapped position. Keep its
   * identity stable (`useMemo`, `useCallback`): the drag modifiers are rebuilt
   * when it changes. `useSnapFunction` gives the built-in snap of a value for
   * a drag setup of your own. Left out or `null`:
   * inherited (`'off'` at the top).
   */
  snap?: SnapTo | SnapFunction | null;
  /** Touch-friendly interaction: drag sensors that wait 250ms on touch (so a
   *  swipe still scrolls), then move the item once the finger has moved more than
   *  3px, and wider clip trim handles. Left out: inherited from
   *  a `ClipInteractionOptions` or `ClipInteractionProvider` above (false at
   *  the top). */
  touchOptimized?: boolean;
  /**
   * Keys of a focused clip in place of the defaults (core's
   * `DEFAULT_CLIP_SHORTCUTS`): one binding per action, and an action left out
   * keeps its own. Left out or `null`: inherited (the defaults at the top).
   */
  shortcuts?: ClipShortcutMap | null;
  children: React.ReactNode;
}

export const ClipInteractionProvider: React.FC<ClipInteractionProviderProps> = ({
  snap: snapProp,
  touchOptimized: touchOptimizedProp,
  shortcuts,
  children,
}) => {
  // One value for the sensors and for the handles (which `ClipInteractionOptions`
  // below resolves the same way): the prop, else what is set above.
  const inherited = useClipInteraction();
  const touchOptimized = touchOptimizedProp ?? inherited.touchOptimized;
  const snap = snapProp ?? inherited.snap;
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const { tracks } = useTimeline();
  const { setSelectedTrackId, setSelectedClipId, reorderTrack, setTrackDragPreview } =
    useEditorControls();

  // The one snap function: the move modifier and the trim snap both use it.
  // `undefined` when the snap is off or there is no grid.
  const snapFn = useSnapFunction(snap);
  const snapSamplePosition = snapFn;

  // The track selection on drag start reads the loaded tracks through this
  // ref, and the modifiers read the arrangement when they run, so their
  // identity does not change when tracks do: keyed on tracks, the modifiers
  // array handed to DragDropProvider would be rebuilt by any clip operation,
  // also one that lands mid-drag.
  const tracksRef = useRef(tracks);
  React.useLayoutEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);
  // The move modifier collides with the arrangement's tracks, clips still
  // loading included, as moveClip does on the drop (#859).
  const arrangement = useArrangement();
  const getTracks = useCallback(() => arrangement.getTracks(), [arrangement]);

  // Sensors
  const sensors = useDragSensors({ touchOptimized });

  // Drag handlers
  const {
    onDragStart: handleDragStart,
    onDragMove,
    onDragEnd,
  } = useClipDragHandlers({ snapSamplePosition });

  // Undo and redo do nothing during a track-reorder drag (#848, #906); the
  // clip drags mark the guard in useClipDragHandlers.
  const dragGuard = useDragGuardOptional();
  const endReorderGuardRef = useRef<(() => void) | null>(null);
  const endReorderGuard = useCallback(() => {
    endReorderGuardRef.current?.();
    endReorderGuardRef.current = null;
  }, []);
  // A drag cut short by unmount may not get its dragend.
  React.useEffect(() => endReorderGuard, [endReorderGuard]);

  // A drag selects its clip, or its track: a finger's drag sends no press that would.
  const onDragStart = React.useCallback(
    (event: Parameters<typeof handleDragStart>[0]) => {
      const data = event.operation?.source?.data as
        | { kind?: string; clipId?: ClipId; trackId?: TrackId; trackIndex?: number }
        | undefined;
      if (data?.kind === 'track-reorder') {
        endReorderGuard();
        endReorderGuardRef.current = dragGuard?.begin() ?? null;
        if (data.trackId) setSelectedTrackId(data.trackId);
        return; // clip handler guards also skip this kind
      }
      const track = data ? trackOfDragData(tracksRef.current, data) : undefined;
      const clip = track?.clips.find(({ id }) => id === data?.clipId);
      if (clip) setSelectedClipId(clip.id);
      else if (track) setSelectedTrackId(track.id);
      handleDragStart(event);
    },
    [handleDragStart, setSelectedTrackId, setSelectedClipId, dragGuard, endReorderGuard]
  );

  // Publish the live track-reorder preview. dnd-kit fires dragover on every
  // collision change; OptimisticSortingPlugin has already updated
  // source.sortable.index by then. Functional set with an equality guard so
  // repeated dragovers at the same index don't re-render the playlist.
  const handleDragOver = React.useCallback(
    (event: { operation: { source?: { data?: unknown } | null } }) => {
      const data = event.operation.source?.data as { kind?: string; trackId?: TrackId } | undefined;
      if (data?.kind !== 'track-reorder' || !data.trackId) return;
      const sortable = (
        event.operation.source as unknown as {
          sortable?: { index: number; initialIndex: number };
        }
      ).sortable;
      if (!sortable) return;
      const trackId = data.trackId;
      const toIndex = sortable.index;
      setTrackDragPreview((prev) =>
        prev && prev.trackId === trackId && prev.toIndex === toIndex ? prev : { trackId, toIndex }
      );
    },
    [setTrackDragPreview]
  );

  // Wrap onDragEnd: track-reorder sources commit via reorderTrack, clip sources
  // flow through to the existing move/trim handler unchanged.
  const handleDragEnd = React.useCallback(
    (event: Parameters<typeof onDragEnd>[0]) => {
      const data = event.operation.source?.data as { kind?: string; trackId?: TrackId } | undefined;
      if (data?.kind === 'track-reorder') {
        endReorderGuard();
        const sortable = (
          event.operation.source as unknown as {
            sortable?: { index: number; initialIndex: number };
          }
        ).sortable;
        const trackId = data.trackId;
        const moves =
          !event.canceled && trackId && sortable && sortable.index !== sortable.initialIndex;
        // ONE commit for the reorder and the cleared preview. dnd-kit calls
        // this inside `startTransition`, where clearing the preview would be
        // a transition update while the reorder (the arrangement, read with
        // `useSyncExternalStore`) renders at once. Nothing here remounts the
        // slots: the sortable item is the keyed slot itself, so the sorting
        // plugin's DOM moves are moves React can follow (#796; see
        // `useTrackReorderHandle`).
        flushSync(() => {
          setTrackDragPreview(null);
          if (moves) reorderTrack(trackId, sortable.index);
        });
        return;
      }
      onDragEnd(event);
    },
    [onDragEnd, reorderTrack, setTrackDragPreview, endReorderGuard]
  );

  // Build modifiers array
  const modifiers = useMemo(() => {
    const mods: Modifiers = [RestrictToHorizontalAxis];

    if (snapFn) mods.push(SnapToGridModifier.configure({ snap: snapFn, samplesPerPixel }));

    mods.push(ClipCollisionModifier.configure({ tracks: getTracks, samplesPerPixel, sampleRate }));
    return mods;
  }, [snapFn, getTracks, samplesPerPixel, sampleRate]);

  return (
    <ClipInteractionOptions
      enabled
      touchOptimized={touchOptimized}
      snap={snap}
      shortcuts={shortcuts}
    >
      <DragDropProvider
        sensors={sensors}
        plugins={withoutAccessibilityPlugin}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        modifiers={modifiers}
      >
        {/* An outside change to what is dragged cancels the drag (#848). */}
        <DragWatch />
        {children}
      </DragDropProvider>
    </ClipInteractionOptions>
  );
};
