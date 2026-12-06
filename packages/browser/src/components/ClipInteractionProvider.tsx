import React, { useCallback, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers } from '@dnd-kit/abstract';
import {
  samplesToTicks,
  ticksToSamples,
  snapToGrid,
  ticksPerBeat,
  ticksPerBar,
  timeRulerSteps,
} from '@waveform-playlist/core';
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
import { rulerStepSamples, snapToRulerStep } from '../utils/rulerStepSnap';
import { SnapToGridModifier } from '../modifiers/SnapToGridModifier';
import { ClipInteractionOptions, useClipInteraction } from '../contexts/ClipInteractionContext';

export interface ClipInteractionProviderProps {
  /** Enable snap-to-grid for clip moves and boundary trims. When true,
   *  auto-detects beats snapping from BeatsAndBarsProvider context
   *  (if present with scaleMode="beats" and snapTo!="off"), otherwise
   *  falls back to timescale-based snapping. Default: false. */
  snap?: boolean;
  /** Touch-friendly interaction: drag sensors that wait 250ms on touch (so a
   *  swipe still scrolls) and wider clip trim handles. Left out: inherited from
   *  a `ClipInteractionOptions` or `ClipInteractionProvider` above (false at
   *  the top). */
  touchOptimized?: boolean;
  children: React.ReactNode;
}

export const ClipInteractionProvider: React.FC<ClipInteractionProviderProps> = ({
  snap = false,
  touchOptimized: touchOptimizedProp,
  children,
}) => {
  // One value for the sensors and for the handles (which `ClipInteractionOptions`
  // below resolves the same way): the prop, else what is set above.
  const inherited = useClipInteraction();
  const touchOptimized = touchOptimizedProp ?? inherited.touchOptimized;
  const { sampleRate } = useAudioSettings();
  const { samplesPerPixel } = useZoom();
  const { tracks } = useTimeline();
  const { setSelectedTrackId, reorderTrack, setTrackDragPreview } = useEditorControls();
  const beatsAndBars = useBeatsAndBars();

  // Derive snap mode from context: beats if provider is in beats mode with snap enabled,
  // timescale otherwise, off when snap prop is false.
  const useBeatsSnap =
    snap &&
    beatsAndBars != null &&
    beatsAndBars.scaleMode === 'beats' &&
    beatsAndBars.snapTo !== 'off';
  // The timescale grid is the ruler's smallest drawn step, from core's time
  // table. Where the ruler draws no step (`null`: a zoom past its last row), or
  // the step is under one sample, there is no grid and the snap behaves as if
  // it were off.
  const timescaleStep = useMemo(() => {
    const step = timeRulerSteps(sampleRate / samplesPerPixel)?.minorMinor ?? null;
    return step && rulerStepSamples(step, sampleRate) !== null ? step : null;
  }, [sampleRate, samplesPerPixel]);
  const useTimescaleSnap = snap && !useBeatsSnap && timescaleStep != null;

  // Build snapSamplePosition for boundary trim snapping
  const snapSamplePosition = useMemo(() => {
    if (useBeatsSnap && beatsAndBars) {
      const { bpm, timeSignature, snapTo } = beatsAndBars;
      const gridTicks = snapTo === 'bar' ? ticksPerBar(timeSignature) : ticksPerBeat(timeSignature);
      return (samplePos: number) => {
        const ticks = samplesToTicks(samplePos, bpm, sampleRate);
        const snapped = snapToGrid(ticks, gridTicks);
        return ticksToSamples(snapped, bpm, sampleRate);
      };
    }
    if (useTimescaleSnap && timescaleStep != null) {
      return (samplePos: number) => snapToRulerStep(samplePos, timescaleStep, sampleRate);
    }
    return undefined;
  }, [useBeatsSnap, useTimescaleSnap, timescaleStep, beatsAndBars, sampleRate]);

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

    if (useBeatsSnap && beatsAndBars) {
      mods.push(
        SnapToGridModifier.configure({
          mode: 'beats',
          snapTo: beatsAndBars.snapTo,
          bpm: beatsAndBars.bpm,
          timeSignature: beatsAndBars.timeSignature,
          samplesPerPixel,
          sampleRate,
        })
      );
    } else if (useTimescaleSnap && timescaleStep != null) {
      mods.push(
        SnapToGridModifier.configure({
          mode: 'timescale',
          step: timescaleStep,
          sampleRate,
          samplesPerPixel,
        })
      );
    }

    mods.push(ClipCollisionModifier.configure({ tracks: getTracks, samplesPerPixel, sampleRate }));
    return mods;
  }, [
    useBeatsSnap,
    useTimescaleSnap,
    timescaleStep,
    beatsAndBars,
    getTracks,
    samplesPerPixel,
    sampleRate,
  ]);

  return (
    <ClipInteractionOptions enabled touchOptimized={touchOptimized}>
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
