/**
 * A change to the arrangement made elsewhere while a clip is dragged
 * cancels the drag when it changed what is dragged (#848 PR 3, P2), as
 * `<daw-editor>` does. The React drags write nothing until their release
 * (a clip move is one `moveClip`, a trim previews and is one `trimClip`), so a
 * change during a drag came from outside: an app's or an agent's
 * `arrangement.undo()`, `moveClip`, `removeTrack`. The change goes through; a
 * mix change, another clip loading or an edit elsewhere let the drag go on. The
 * drag is also cancelled by a zoom, and on even bars by a tempo change under it:
 * its preview was measured in pixels of the old one.
 *
 * Not the drag of a track: its handle watches the order itself, under any
 * provider (`useTrackReorderDrag`).
 *
 * Render-less, inside `ClipInteractionProvider`'s `DragDropProvider`
 * (`useDragDropManager` and `useDragDropMonitor` must be below it). It cancels
 * through the manager (`actions.stop({ canceled: true })`), which ends the
 * operation and dispatches `dragend` with `canceled`, which every handler
 * already treats as a cancel.
 */
import type { ClipId, TrackId } from '@waveform-playlist/core';
import React from 'react';
import { useDragDropManager, useDragDropMonitor } from '@dnd-kit/react';
import type { DragStartEvent } from '@dnd-kit/abstract';
import { isLoadingClip } from '@waveform-playlist/core';
import { isClipInPlace } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import { useArrangement, useTimelineAxis } from '../contexts/providerContexts';
import { trackOfDragData } from '../utils/clipDragData';
import { useAxisChange } from './dragOutdated';

/** What a drag holds of the arrangement when it starts. */
export interface DragSnapshot {
  trackId: TrackId;
  clipId: ClipId;
  start: number;
  duration: number;
  offset: number;
}

interface DragData {
  trackId?: TrackId;
  trackIndex?: number;
  clipId?: ClipId;
}

/** The snapshot of a drag that starts with this source data; null when it drags no clip of the arrangement. */
export function dragSnapshot(
  arrangement: Arrangement,
  data: DragData | undefined
): DragSnapshot | null {
  if (!data?.clipId) return null;
  const track = trackOfDragData(arrangement.getTracks(), data);
  const clip = track?.clips.find((c) => c.id === data.clipId);
  if (!track || !clip || isLoadingClip(clip)) return null;
  return {
    trackId: track.id,
    clipId: clip.id,
    start: clip.start,
    duration: clip.duration,
    offset: clip.offset,
  };
}

/**
 * True when the arrangement no longer holds what the drag started from: the
 * clip is not in its place (engine's `isClipInPlace`, a held key's rule too).
 */
export function dragChanged(arrangement: Arrangement, snapshot: DragSnapshot): boolean {
  return !isClipInPlace(arrangement.getTracks(), snapshot);
}

/** Cancels the drag in progress when a change to the arrangement or the zoom touched it. */
export const DragWatch: React.FC = () => {
  const arrangement = useArrangement();
  const manager = useDragDropManager();
  // The drag in progress, read inside the arrangement listener: no state, no
  // render per change (skill react-patterns).
  const snapshotRef = React.useRef<DragSnapshot | null>(null);

  // One handlers object for the component's lifetime: dnd-kit re-subscribes
  // the monitor whenever the object changes, and a re-subscription would put
  // this dragend listener after the provider's, so the release's own commit
  // would reach the arrangement listener with the snapshot still set (review
  // of #919). Subscribed once on mount, it runs before the provider's.
  const arrangementRef = React.useRef(arrangement);
  React.useLayoutEffect(() => {
    arrangementRef.current = arrangement;
  }, [arrangement]);
  const handlers = React.useMemo(
    () => ({
      onDragStart: (event: DragStartEvent) => {
        const data = event.operation.source?.data as DragData | undefined;
        snapshotRef.current = dragSnapshot(arrangementRef.current, data);
      },
      onDragEnd: () => {
        snapshotRef.current = null;
      },
    }),
    []
  );
  useDragDropMonitor(handlers);

  const cancelIf = React.useCallback(
    (changed: (snapshot: DragSnapshot) => boolean) => {
      const snapshot = snapshotRef.current;
      // Without a manager there is no drag to cancel.
      if (!manager || !snapshot || !changed(snapshot)) return;
      snapshotRef.current = null;
      manager.actions.stop({ canceled: true });
    },
    [manager]
  );

  React.useEffect(
    () => arrangement.subscribe(() => cancelIf((snapshot) => dragChanged(arrangement, snapshot))),
    [arrangement, cancelIf]
  );

  useAxisChange(useTimelineAxis(), cancelIf);

  return null;
};
