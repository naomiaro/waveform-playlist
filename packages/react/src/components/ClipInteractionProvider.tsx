import React, { useMemo, useRef } from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { RestrictToHorizontalAxis } from '@dnd-kit/abstract/modifiers';
import type { Modifiers } from '@dnd-kit/abstract';
import type { ClipId, ClipShortcutMap, SnapTo, TrackId } from '@waveform-playlist/core';

import {
  useArrangement,
  useTimelineAxis,
  useTimeline,
  useEditorControls,
} from '../contexts/providerContexts';
import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { useSnapFunction } from '../hooks/useSnapFunction';
import { DestroyAfterCommit } from '../providerInternals/DestroyAfterCommit';
import { DragWatch } from '../providerInternals/DragWatch';
import { isDragOver } from '../providerInternals/dragOver';
import { useDragSensors } from '../hooks/useDragSensors';
import { ClipCollisionModifier } from '../modifiers/ClipCollisionModifier';
import { trackOfDragData } from '../utils/clipDragData';
import { dragPlugins } from '../utils/dragPlugins';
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
   * snaps to the beats of the song, whichever ruler is drawn; a time value (`'second'` … `'millisecond'`, `'sample'`) snaps to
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

/** A snap that is off: every place is one it leaves alone. */
const noSnap: SnapFunction = (samplePosition) => samplePosition;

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
  const axis = useTimelineAxis();
  const { tracks } = useTimeline();
  const { setSelectedTrackId, setSelectedClipId } = useEditorControls();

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

  // Sensors
  const sensors = useDragSensors({ touchOptimized });

  // Drag handlers
  const {
    onDragStart: handleDragStart,
    onDragMove,
    onDragEnd,
  } = useClipDragHandlers({ snapSamplePosition });

  // A drag selects its clip: a finger's drag sends no press that would. Not the
  // drag of a track, which its handle carries out (`useTrackReorderHandle`).
  const onDragStart = React.useCallback(
    (event: Parameters<typeof handleDragStart>[0]) => {
      const data = event.operation?.source?.data as
        | { kind?: string; clipId?: ClipId; trackId?: TrackId; trackIndex?: number }
        | undefined;
      if (data?.kind === 'track-reorder' || isDragOver(event)) return;
      const track = data ? trackOfDragData(tracksRef.current, data) : undefined;
      const clip = track?.clips.find(({ id }) => id === data?.clipId);
      if (clip) setSelectedClipId(clip.id);
      else if (track) setSelectedTrackId(track.id);
      handleDragStart(event);
    },
    [handleDragStart, setSelectedTrackId, setSelectedClipId]
  );

  // The same modifiers at all times: dnd-kit puts one that is added later after the
  // collision, and a drag keeps the list it began with.
  const modifiers = useMemo<Modifiers>(
    () => [
      RestrictToHorizontalAxis,
      SnapToGridModifier.configure({ snap: snapFn ?? noSnap, axis }),
      ClipCollisionModifier.configure({ arrangement, axis }),
    ],
    [snapFn, arrangement, axis]
  );

  return (
    <ClipInteractionOptions
      enabled
      touchOptimized={touchOptimized}
      snap={snap}
      shortcuts={shortcuts}
    >
      <DragDropProvider
        sensors={sensors}
        plugins={dragPlugins}
        onDragStart={onDragStart}
        onDragMove={onDragMove}
        onDragEnd={onDragEnd}
        modifiers={modifiers}
      >
        {/* An outside change to what is dragged cancels the drag (#848). */}
        <DragWatch />
        <DestroyAfterCommit />
        {children}
      </DragDropProvider>
    </ClipInteractionOptions>
  );
};
