import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { callPastAdapter, createClipEditing } from '@waveform-playlist/engine';
import type { Announcer, ClipId } from '@waveform-playlist/core';
import type { Arrangement, ClipEdit, ClipEditing } from '@waveform-playlist/engine';
import type { SnapFunction } from '../contexts/ClipInteractionContext';
import type { DragGuard } from './dragGuard';
import type { TrimPreviewHandle } from './useTrimPreview';

export interface ClipEditingOptions {
  arrangement: Arrangement;
  preview: TrimPreviewHandle;
  dragGuard: DragGuard;
  announcer: Announcer;
  samplesPerPixel: number;
  sampleRate: number;
}

/**
 * The provider's clip editing without a drag (#1113): one for the list's keys
 * and the panel, so a press in the panel ends a held key. The same object for
 * the life of the provider.
 */
export interface ClipEditingHandle {
  /** The clip whose move or trim is held by a key, or `null`. */
  readonly heldClipId: ClipId | null;
  /**
   * The editing with the caller's snap, for the steps it asks for: the snap
   * is an option of the tree the caller is in (`ClipInteractionOptions`), not of
   * the provider. `null` while a clip or a track is dragged: one edit at a time.
   */
  begin(snap: SnapFunction | undefined): ClipEditing | null;
  keyUp: ClipEditing['keyUp'];
  release(): void;
  cancel(): void;
  /**
   * Tells what a held key is about to draw (engine's `ClipEditingHost.follow`),
   * so that a view can keep the clip in view. Returns the unsubscribe.
   */
  onFollow(listener: (edit: ClipEdit) => void): () => void;
  /** Removes the clip as an edit that Undo takes back. */
  remove(clipId: ClipId): void;
}

export function useClipEditing(options: ClipEditingOptions): ClipEditingHandle {
  const { arrangement, preview, dragGuard, announcer } = options;
  // Read when a step is made: a zoom between two repeats counts for the next.
  const viewRef = useRef(options);
  useLayoutEffect(() => {
    viewRef.current = options;
  });
  const snapRef = useRef<SnapFunction | undefined>(undefined);
  const view = useCallback(() => {
    const { samplesPerPixel, sampleRate } = viewRef.current;
    const snap = snapRef.current;
    return {
      pixel: samplesPerPixel / sampleRate,
      // The view's snap works in its samples, as a drag gives them to it.
      ...(snap && {
        snap: (seconds: number) => snap(Math.round(seconds * sampleRate)) / sampleRate,
      }),
    };
  }, []);

  const [followers] = useState(() => new Set<(edit: ClipEdit) => void>());

  // Made once: none of the four changes for a mount (another arrangement is
  // another mount).
  const [editing] = useState(() =>
    createClipEditing({
      arrangement: () => arrangement,
      view,
      preview: (edit) => preview.publish(edit),
      follow: (edit) => followers.forEach((follow) => follow(edit)),
      commit: (_edit, run) => callPastAdapter(arrangement, run),
      begin: () => dragGuard.begin(),
      announcer: () => announcer,
    })
  );
  // In the commit that draws the new zoom: the held clip is not painted at it.
  const { samplesPerPixel } = options;
  const drawnZoomRef = useRef(samplesPerPixel);
  useLayoutEffect(() => {
    if (drawnZoomRef.current === samplesPerPixel) return;
    drawnZoomRef.current = samplesPerPixel;
    editing.cancel();
  }, [samplesPerPixel, editing]);
  // Unmounted or hidden while a key is held: nothing hears it come up.
  useEffect(() => () => editing.cancel(), [editing]);

  // A zoom that is asked for and not drawn: the held clip was measured at the old one.
  const cancelIfZooming = useCallback(() => {
    if (dragGuard.isZooming(viewRef.current.samplesPerPixel)) editing.cancel();
  }, [dragGuard, editing]);

  return useMemo<ClipEditingHandle>(
    () => ({
      get heldClipId() {
        return editing.heldClipId;
      },
      begin: (snap) => {
        if (dragGuard.active && editing.heldClipId === null) return null;
        snapRef.current = snap;
        return editing;
      },
      keyUp: (event) => {
        cancelIfZooming();
        editing.keyUp(event);
      },
      release: () => {
        cancelIfZooming();
        editing.release();
      },
      cancel: () => editing.cancel(),
      onFollow: (listener) => {
        followers.add(listener);
        return () => {
          followers.delete(listener);
        };
      },
      remove: (clipId) => {
        editing.cancel();
        if (dragGuard.active) return;
        callPastAdapter(arrangement, () => arrangement.removeClip(clipId));
      },
    }),
    [editing, followers, dragGuard, arrangement, cancelIfZooming]
  );
}
