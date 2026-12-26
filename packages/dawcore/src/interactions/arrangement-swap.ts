/**
 * Setting `editor.arrangement` (#848 PR 3, P5): the editor plays the
 * arrangement it is given alone, like `video.srcObject`, and goes back to its
 * own on `null`. One assignment for the app; this module is the sequence.
 */
import type { Announcer, ClipId, TrackId } from '@waveform-playlist/core';
import { isArrangement, type Arrangement } from '@waveform-playlist/engine';

/** What the swap needs from `<daw-editor>`. */
export interface ArrangementSwapHost {
  readonly _ownArrangement: Arrangement;
  readonly _handedIn: Arrangement | null;
  readonly isPlaying: boolean;
  readonly isPaused: boolean;
  readonly isStarting: boolean;
  /** The arrangement played now (handed-in ?? own). */
  readonly _arrangement: Arrangement;
  /**
   * The ids the page's elements declare or the editor keeps for them outside
   * the own arrangement's tracks: every registered `<daw-track>` (waiting,
   * live or detached), and the clips `<daw-clip>` elements declared that it
   * still keeps.
   */
  _pageHeldIds(): {
    readonly trackIds: ReadonlySet<TrackId>;
    readonly clipIds: ReadonlySet<ClipId>;
  };
  _cancelDrags(): boolean;
  readonly _announcements: Pick<Announcer, 'keepPlayback'>;
  /** While true a play that is asked for does nothing, and a stop is not announced. */
  _isSwapping: boolean;
  stop(): void;
  /** Let the engine go without disposing the adapter (`dispose({ keepAdapter: true })`). */
  _releaseEngine(): void;
  /** Dispose the effects chain of a track id. */
  _disposeTrackChain(trackId: TrackId): void;
  /** Point the editor at `next` (null: its own) and follow it (subscriptions, a fresh announcer). */
  _playArrangement(next: Arrangement | null): void;
  /** Build an engine on the arrangement played now, when connected with an adapter. */
  _buildEngineIfReady(): void;
  /** Fire `daw-arrangement-change`, once the swap is done. */
  _announceArrangementChange(): void;
}

/** What `normalizeHandedIn` reads from `<daw-editor>`. */
export type HandedInHost = Pick<
  ArrangementSwapHost,
  '_ownArrangement' | '_handedIn' | '_pageHeldIds'
>;

/**
 * The value to play: `null` for the editor's own arrangement (given `null`,
 * `undefined` or the own arrangement itself), the arrangement handed in now
 * when given it again (no check: setting it again changes nothing). Throws a
 * `TypeError` for a value that is not an arrangement, and an `Error` for one
 * that holds a track id or a clip id the page holds (maintainer,
 * 2026-12-21): the own arrangement's, or one a page element declares or the
 * editor keeps for one (`_pageHeldIds`). What the editor keeps by id would
 * otherwise belong to two tracks or two clips. Nothing has changed when it
 * throws.
 */
export function normalizeHandedIn(value: unknown, host: HandedInHost): Arrangement | null {
  const own = host._ownArrangement;
  if (value === null || value === undefined || value === own) return null;
  if (value === host._handedIn) return host._handedIn;
  if (!isArrangement(value)) {
    throw new TypeError(
      '[dawcore] editor.arrangement must be an arrangement made by createArrangement() ' +
        "(@waveform-playlist/engine), or null for the editor's own. " +
        // The engine's sentence (`attach.ts`), which it does not export.
        'One made by another installed version of @waveform-playlist/engine is refused too: ' +
        '`npm ls @waveform-playlist/engine` lists them.'
    );
  }
  const shared = sharedIdOf(value as Arrangement, own, host._pageHeldIds());
  if (shared !== null) {
    throw new Error(
      '[dawcore] editor.arrangement was not changed: the arrangement holds ' +
        shared +
        ", which the editor's own arrangement or its <daw-track> and <daw-clip> elements " +
        'hold too. Hand in a copy with new ids (COMPONENTS.md, "The Arrangement").'
    );
  }
  return value as Arrangement;
}

/** The first track id or clip id `next` shares with the page, named for the error; null when none. */
function sharedIdOf(
  next: Arrangement,
  own: Arrangement,
  page: { readonly trackIds: ReadonlySet<TrackId>; readonly clipIds: ReadonlySet<ClipId> }
): string | null {
  const ownTracks = own.getTracks();
  const trackIds = new Set([...page.trackIds, ...ownTracks.map((t) => t.id)]);
  const clipIds = new Set([...page.clipIds, ...ownTracks.flatMap((t) => t.clips.map((c) => c.id))]);
  for (const track of next.getTracks()) {
    if (trackIds.has(track.id)) return 'track id "' + track.id + '"';
    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) return 'clip id "' + clip.id + '" (in track "' + track.id + '")';
    }
  }
  return null;
}

/**
 * Play `next` (null: the editor's own arrangement). Drags are cancelled,
 * playback stops, which ends a running take (it is saved into the arrangement
 * it was started on, as in the React editor, #1294), the
 * engine is let go without its adapter and a new one is built on `next` with
 * the same adapter; effects chains of tracks `next` does not hold are
 * disposed. Then `daw-arrangement-change` fires. The editor never disposes or
 * clears an arrangement it was handed.
 */
export function swapArrangement(host: ArrangementSwapHost, next: Arrangement | null): void {
  if (next === host._handedIn) return;
  host._cancelDrags();
  // What plays, is paused or waits to play is stopped, as any other stop:
  // `daw-stop` (#726), and a play asked for here never starts on `next`. The engine released below is not stopped again.
  // A take ends with it, also one that records with no playback.
  const isTakeRunning = host._arrangement.takes.length > 0;
  const before = host._arrangement.getTracks().map((t) => t.id);
  // The stop is the swap's, not the user's: a screen reader is told of none, but
  // of one of the user's that it has not been told of yet.
  host._announcements.keepPlayback();
  host._isSwapping = true;
  try {
    if (host.isPlaying || host.isPaused || host.isStarting || isTakeRunning) host.stop();
    host._releaseEngine();
    host._playArrangement(next);
  } finally {
    host._isSwapping = false;
  }
  const kept = new Set(host._arrangement.getTracks().map((t) => t.id));
  for (const id of before) if (!kept.has(id)) host._disposeTrackChain(id);
  host._buildEngineIfReady();
  // Last: a listener finds the swap done (the new engine built when it can
  // be), and `canPlay` that of the new arrangement: false until its first
  // ready, `daw-ready`, which follows (#1203).
  host._announceArrangementChange();
}
