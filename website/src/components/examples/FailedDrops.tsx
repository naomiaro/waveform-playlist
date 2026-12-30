/**
 * Failed Drops
 *
 * For the example pages that take dropped audio files: a dropped file whose
 * audio could not be loaded is taken out of the arrangement again (not an
 * undo step, so no undo brings it back) and listed by name with its error.
 * Only dropped files (a File or Blob source) are removed; a file the page
 * declares (a URL) stays, and <SourceLoadError> offers a Retry for it.
 */

import React, { useEffect, useState } from 'react';
import { useArrangementSources, useArrangementTracks } from '@waveform-playlist/browser/web-audio';
import { isLoadingClip } from '@waveform-playlist/core';
import type {
  AnnouncementText,
  ArrangementTrack,
  ClipSource,
  LoadingClip,
} from '@waveform-playlist/core';
import type { Arrangement, ArrangementSourceState } from '@waveform-playlist/engine';

export interface FailedDrop {
  name: string;
  message: string;
}

const FALLBACK_MESSAGE = 'The audio could not be loaded';

const ALERT_STYLE = {
  padding: '0.75rem 1rem',
  marginBottom: '1rem',
  background: 'var(--ifm-color-danger-contrast-background, #fdf0ef)',
  border: '1px solid var(--ifm-color-danger-dark, #c0392b)',
  borderRadius: '0.5rem',
  color: 'var(--ifm-color-danger-contrast-foreground, #7f1d1d)',
  fontSize: '0.875rem',
} as const;

const isDroppedFile = (src: ClipSource): boolean => typeof src !== 'string';

/** The clip of `track` that waits for a source in `failed`, if any. */
const clipWaitingFor = (
  track: ArrangementTrack,
  failed: ReadonlyMap<ClipSource, ArrangementSourceState>
): LoadingClip | undefined =>
  track.clips.find((c): c is LoadingClip => isLoadingClip(c) && failed.has(c.src));

/**
 * Removes every track of `arrangement` that waits for a dropped file whose
 * load failed, from an effect over the arrangement's sources and tracks (never
 * from a subscribe listener), and returns the files removed so far. The tracks
 * count: a redo brings back a track whose source failed while it was undone,
 * and the sources do not change then.
 */
export function useFailedDrops(arrangement: Arrangement): readonly FailedDrop[] {
  const sources = useArrangementSources(arrangement);
  const tracks = useArrangementTracks(arrangement);
  const [drops, setDrops] = useState<readonly FailedDrop[]>([]);

  useEffect(() => {
    const failed = new Map(
      Array.from(sources.sources).filter(
        ([src, state]) => state.status === 'failed' && isDroppedFile(src)
      )
    );
    if (failed.size === 0) return;
    const removed = arrangement.getTracks().flatMap((track) => {
      const clip = clipWaitingFor(track, failed);
      return clip ? [{ track, clip }] : [];
    });
    if (removed.length === 0) return;
    const newDrops = removed.map(({ track, clip }) => ({
      name: track.name,
      message: failed.get(clip.src)?.error?.message ?? FALLBACK_MESSAGE,
    }));
    removed.forEach(({ track }) => arrangement.removeTrack(track.id, { undoable: false }));
    setDrops((prev) => [...prev, ...newDrops]);
  }, [arrangement, sources, tracks]);

  return drops;
}

interface FailedDropsAlertProps {
  drops: readonly FailedDrop[];
  /**
   * `alert` on a page whose provider goes with its last track, and the failure
   * it would announce with it; such a page gives its provider
   * `ALERT_SAYS_FAILED_DROPS`. Left out, the provider announces the failures.
   */
  role?: 'alert';
}

/** For the provider of a page whose `FailedDropsAlert` has the role `alert`: said once. */
export const ALERT_SAYS_FAILED_DROPS: Partial<AnnouncementText> = { loadFailed: () => '' };

/** The list of dropped files that could not be loaded; nothing while there are none. */
export const FailedDropsAlert: React.FC<FailedDropsAlertProps> = ({ drops, role }) => {
  if (drops.length === 0) return null;
  return (
    <div role={role} style={ALERT_STYLE}>
      {drops.map((drop, i) => (
        <div key={i}>
          Failed to load &quot;{drop.name}&quot;: {drop.message}
        </div>
      ))}
    </div>
  );
};
