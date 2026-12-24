import { clipEndUnits, clipTimeUnits } from '@waveform-playlist/core';
import type { AudioClip, ClipTrack, ClipId, TrackId } from '@waveform-playlist/core';
import type { DawClipSplitDetail } from '../events';

// ---------------------------------------------------------------------------
// Contracts
// ---------------------------------------------------------------------------

/** Narrow engine contract for split operations. */
export interface SplitEngineContract {
  getState(): { tracks: readonly ClipTrack[] };
  splitClip(clipId: ClipId, at: number): void;
}

/** Host interface for splitAtPlayhead. */
export interface SplitHost {
  /**
   * The track to split on: `<daw-editor>` passes its `selectedTrackId`, the
   * one owner of the selection (#971). The engine's own selection is not read.
   */
  readonly selectedTrackId: TrackId | null;
  /** Where the playhead is drawn and heard, in seconds. */
  readonly playheadTime: number;
  readonly engine: SplitEngineContract | null;
  dispatchEvent(event: Event): boolean;
  /**
   * Run the engine's split. A refused one is rethrown; one the playout adapter
   * threw on after the arrangement made it stands, and the editor reports the
   * error (`daw-error`, `operation: 'adapter'`).
   */
  editPastAdapter(edit: () => void): void;
}

// ---------------------------------------------------------------------------
// splitAtPlayhead
// ---------------------------------------------------------------------------

/**
 * Split the clip under the playhead on the selected track.
 * Playback goes on, its end included, as in the React editor: the adapter
 * plays the changed track from the position by itself.
 *
 * Returns true if the split occurred and dispatched a daw-clip-split event,
 * also when the playout adapter threw after the arrangement made the split
 * (the error is reported first, through `host.editPastAdapter`).
 * Returns false for any guard failure, engine no-op or refused split.
 */
export function splitAtPlayhead(host: SplitHost): boolean {
  const time = host.playheadTime;

  if (!canSplitAtTime(host, time)) return false;

  try {
    return performSplit(host, time);
  } catch (err) {
    console.warn('[dawcore] splitAtPlayhead failed: ' + String(err));
    return false;
  }
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

/** Pre-flight check — can a split happen at this time? */
function canSplitAtTime(host: SplitHost, time: number): boolean {
  const { engine } = host;
  if (!engine) return false;

  const { selectedTrackId } = host;
  if (!selectedTrackId) return false;

  const track = engine.getState().tracks.find((t) => t.id === selectedTrackId);
  if (!track) return false;

  const clip = findClipAt(track.clips, time);
  // A MIDI clip splits like an audio clip: both halves keep its notes, each a
  // window on them (#838).
  return clip !== undefined;
}

/** Core split logic — finds clip at position, calls engine, diffs state for the right half's new id. */
function performSplit(host: SplitHost, time: number): boolean {
  const { engine } = host;
  if (!engine) return false;

  const { selectedTrackId } = host;
  if (!selectedTrackId) return false;

  const { tracks } = engine.getState();

  const track = tracks.find((t) => t.id === selectedTrackId);
  if (!track) return false;

  const clip = findClipAt(track.clips, time);
  if (!clip) return false;

  const originalClipId = clip.id;
  const clipIdsBefore = new Set(track.clips.map((c) => c.id));

  // A refused split is rethrown; one the playout adapter threw on stands (#1227).
  host.editPastAdapter(() => engine.splitClip(originalClipId, time));

  const stateAfter = engine.getState();
  const trackAfter = stateAfter.tracks.find((t) => t.id === selectedTrackId);
  if (!trackAfter) {
    console.warn(
      '[dawcore] splitAtPlayhead: track "' + selectedTrackId + '" disappeared after split'
    );
    return false;
  }

  // The left half keeps the original's id (#848); the right half is the one new id.
  const leftClip = trackAfter.clips.find((c) => c.id === originalClipId);
  const newClips = trackAfter.clips.filter((c) => !clipIdsBefore.has(c.id));
  if (!leftClip || newClips.length !== 1) {
    if (newClips.length > 0) {
      console.warn(
        '[dawcore] splitAtPlayhead: expected the original clip and 1 new clip after split but got ' +
          newClips.length +
          ' new'
      );
    }
    return false;
  }
  const leftClipId = leftClip.id;
  const rightClipId = newClips[0].id;

  host.dispatchEvent(
    new CustomEvent<DawClipSplitDetail>('daw-clip-split', {
      bubbles: true,
      composed: true,
      detail: {
        trackId: selectedTrackId,
        originalClipId,
        leftClipId,
        rightClipId,
      },
    })
  );

  return true;
}

/**
 * Finds a clip that strictly contains the given time (seconds), compared on
 * the clip-time grid: a time at a clip's start or end is not inside it.
 */
function findClipAt(clips: readonly AudioClip[], time: number): AudioClip | undefined {
  const at = clipTimeUnits(time);
  return clips.find((c) => at > clipTimeUnits(c.start) && at < clipEndUnits(c));
}
