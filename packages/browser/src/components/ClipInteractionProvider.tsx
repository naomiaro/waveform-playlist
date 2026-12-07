import React, { useCallback, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers } from '@dnd-kit/abstract';
import { snapSampleToBeats, snapSampleToStep, timeRulerSteps } from '@waveform-playlist/core';
import { useBeatsAndBars } from '@waveform-playlist/ui-components';

import {
  useArrangement,
  useAudioSettings,
  useZoom,
  useTimeline,
  useEditorControls,
  useDragGuardOptional,
} from '../contexts/providerContexts';
import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { DragWatch } from '../providerInternals/DragWatch';
import { useDragSensors } from '../hooks/useDragSensors';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { trackOfDragData } from '../utils/clipDragData';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import {
  ClipInteractionOptions,
  useClipInteraction,
  type SnapFunction,
} from '../contexts/ClipInteractionContext';

export interface ClipInteractionProviderProps {
  /**
   * Snapping of clip moves and trims. `true`: the built-in snap. Under a
   * `BeatsAndBarsProvider` in beats mode it is the beats grid of `snapTo`, and
   * no snap when `snapTo` is `'off'` (the beats ruler draws no time grid);
   * otherwise the timescale grid (the ruler's smallest drawn step).
   * A function: your own snap, for moves and trims alike; it receives an
   * absolute timeline position in samples (of the view's sample rate) and
   * returns the snapped position. Keep its identity stable (`useMemo`,
   * `useCallback`): the drag modifiers are rebuilt when it changes. Core's
   * `snapSampleToStep` and `snapSampleToBeats` are the built-in snaps, for
   * composing. `false`: no snap. Left out: inherited (false at the top).
   */
  snap?: boolean | SnapFunction;
  /** Touch-friendly interaction: drag sensors that wait 250ms on touch (so a
   *  swipe still scrolls) and wider clip trim handles. Left out: inherited from
   *  a `ClipInteractionOptions` or `ClipInteractionProvider` above (false at
   *  the top). */
  touchOptimized?: boolean;
  children: React.ReactNode;
}

export const ClipInteractionProvider: React.FC<ClipInteractionProviderProps> = ({
  snap: snapProp,
  touchOptimized: touchOptimizedProp,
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
  const { setSelectedTrackId, reorderTrack, setTrackDragPreview } = useEditorControls();
  const beatsAndBars = useBeatsAndBars();

  // The timescale grid is the ruler's smallest drawn step, from core's time
  // table (never under one sample). Where the ruler draws no step (`null`: a
  // zoom or rate it cannot use) there is no grid, and the snap behaves as if it
  // were off.
  const timescaleStep = useMemo(
    () => timeRulerSteps(sampleRate / samplesPerPixel, sampleRate)?.minorMinor ?? null,
    [sampleRate, samplesPerPixel]
  );

  // The one snap function: the move modifier and the trim snap both use it.
  // `undefined` when the snap is off or there is no grid.
  const snapFn = useMemo((): SnapFunction | undefined => {
    if (typeof snap === 'function') return snap;
    if (!snap) return undefined;
    if (beatsAndBars != null && beatsAndBars.scaleMode === 'beats') {
      // In beats mode the ruler draws the beats grid, never the time grid:
      // `snapTo: 'off'` is no snap, not the time grid (maintainer, 2026-12-06).
      if (beatsAndBars.snapTo === 'off') return undefined;
      const { bpm, timeSignature, snapTo } = beatsAndBars;
      const meterEntries = [
        { tick: 0, numerator: timeSignature[0], denominator: timeSignature[1] },
      ];
      return (pos) => snapSampleToBeats(pos, { snapTo, bpm, sampleRate, meterEntries });
    }
    if (timescaleStep == null) return undefined;
    return (pos) => snapSampleToStep(pos, timescaleStep, sampleRate);
  }, [snap, beatsAndBars, timescaleStep, sampleRate]);
  const snapSamplePosition = snapFn;

  // The track selection on drag start reads the loaded tracks through this
  // ref, and the modifiers read the arrangement when they run, so their
  // identity does not change when tracks do: keyed on tracks, the modifiers
  // array handed to DragDropProvider would be rebuilt by any clip operation,
  // also one that lands mid-drag.
  const tracksRef = useRef(tracks);
  tracksRef.current = tracks;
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

  // Wrap onDragStart to auto-select track
  const onDragStart = React.useCallback(
    (event: Parameters<typeof handleDragStart>[0]) => {
      const data = event.operation?.source?.data as
        | { kind?: string; trackId?: string; trackIndex?: number }
        | undefined;
      if (data?.kind === 'track-reorder') {
        endReorderGuard();
        endReorderGuardRef.current = dragGuard?.begin() ?? null;
        if (data.trackId) setSelectedTrackId(data.trackId);
        return; // clip handler guards also skip this kind
      }
      const track = data ? trackOfDragData(tracksRef.current, data) : undefined;
      if (track) {
        setSelectedTrackId(track.id);
      }
      handleDragStart(event);
    },
    [handleDragStart, setSelectedTrackId, dragGuard, endReorderGuard]
  );

  // Publish the live track-reorder preview. dnd-kit fires dragover on every
  // collision change; OptimisticSortingPlugin has already updated
  // source.sortable.index by then. Functional set with an equality guard so
  // repeated dragovers at the same index don't re-render the playlist.
  const handleDragOver = React.useCallback(
    (event: { operation: { source?: { data?: unknown } | null } }) => {
      const data = event.operation.source?.data as { kind?: string; trackId?: string } | undefined;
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
      const data = event.operation.source?.data as { kind?: string; trackId?: string } | undefined;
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
    <ClipInteractionOptions enabled touchOptimized={touchOptimized} snap={snap}>
      <DragDropProvider
        sensors={sensors}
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
