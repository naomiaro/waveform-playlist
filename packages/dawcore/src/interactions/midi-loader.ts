/**
 * MIDI files in `<daw-editor>`, through a narrow host interface: `parseMidi` and
 * `enterMidi`, which `editor.loadMidi()` runs in one go and `<daw-midi-file>` in two
 * (`midi-files.ts`).
 */

import type { MidiClip, MusicalTime, TrackId } from '@waveform-playlist/core';
import type { LoadedMidi, MidiLoadOptions, MidiLoadResult } from '@dawcore/midi';
import type { EditorCallOptions, TrackConfig } from '../types';
import type { Arrangement, LoadMidiSource } from '@waveform-playlist/engine';
import { assertTimeLimit, refuseSignalAsOptions, shownValue } from '@waveform-playlist/core';
import { installCommand } from '../utils/install-command';
import { reasonOf } from './abort';
import type { EntryGroup } from './entry-group';

export type { MidiLoadOptions, MidiLoadResult };

/**
 * Minimal host surface needed by `loadMidiImpl`. `<daw-editor>` satisfies this
 * structurally. A track `addTrack` added is taken out for good on a failure
 * or an abort; a track whose entry was refused never entered, so there is
 * nothing to remove (#848: `addTrack` makes no element).
 */
export interface MidiLoaderHost {
  /**
   * Resolves with the track id once the track has entered (#848). The tracks
   * of one `group` enter together (#994).
   */
  _addTrack(config: TrackConfig, options?: EditorCallOptions, group?: EntryGroup): Promise<TrackId>;
  /**
   * The playout adapter's error, when it threw as the track entered: a
   * failure of the call, like a rejection (every track of the call is taken
   * out). Once per track.
   */
  _takeEntryAdapterError(trackId: TrackId): { error: unknown } | undefined;
  /** Take a track out for good: no undo step, and no undo brings it back. */
  _discardTrack(trackId: TrackId, from?: Arrangement): void;
  /** Tracks are on their way into the arrangement played: they enter before those of a load made now. */
  readonly _hasWaitingTracks: boolean;
  /** The arrangement played (the tracks enter it). */
  readonly arrangement: Arrangement;
  /** The caller's signal combined with the arrangement played (D6). */
  _operationSignal(signal?: AbortSignal): AbortSignal;
}

/**
 * The optional peer, imported when a MIDI file is first loaded. Rejects with the
 * install hint for `caller`. The original error is logged: the failure can be
 * something other than "not installed" (a broken exports map, a 404 chunk, CSP).
 */
async function importMidi(caller: string): Promise<typeof import('@dawcore/midi')> {
  try {
    return await import('@dawcore/midi');
  } catch (originalErr) {
    console.warn('[dawcore] @dawcore/midi dynamic import failed: ' + String(originalErr));
    throw new Error(
      '@dawcore/midi is required for ' +
        caller +
        '. Install with: ' +
        installCommand('@dawcore/midi')
    );
  }
}

/** The notes of a file that a MIDI clip names, for the arrangement the editor makes. */
export const loadMidiSource: LoadMidiSource = async (src, context) => {
  const midi = await importMidi('a MIDI clip with a src');
  return midi.loadMidiSource(src, context);
};

/**
 * Loads a `.mid` file (URL or `File`) and adds N tracks, one per note-bearing
 * MIDI track, and gives the song the tempos of the file as `options.musicalTime`
 * says (`takeMidiTempos`). On any per-track failure or an abort, every track
 * added during this call is removed for good and the tempos go back (no undo
 * step), so the editor is as before the call.
 *
 * `options.signal` reaches the fetch and the parse and, combined with the
 * arrangement played (a swap aborts it too), the `addTrack` waits (#848, D6).
 * `options.stallTimeout` reaches the fetch of a URL (#1074): no data for that
 * long (30 seconds by default) rejects with a `TimeoutError`.
 */
export async function loadMidiImpl(
  host: MidiLoaderHost,
  source: string | File,
  passed: MidiLoadOptions = {}
): Promise<MidiLoadResult> {
  refuseSignalAsOptions(passed, 'loadMidi', 'loadMidi(source, { signal })');
  // null options are options not given (#1074), as in every loader.
  const options = passed ?? {};
  // Reject NaN / Infinity / negative startTime up front. Without this, every
  // clip silently inherits the bogus value and the timeline corrupts.
  const startTime = options.startTime ?? 0;
  if (!Number.isFinite(startTime) || startTime < 0) {
    throw new RangeError(
      'loadMidi: startTime must be a non-negative finite number (got ' +
        shownValue(options.startTime) +
        ')'
    );
  }
  // Checked for a File too, as for a URL (whose fetch would check it).
  if (options.stallTimeout != null) assertTimeLimit(options.stallTimeout, 'stallTimeout');

  // (1) The optional peer.
  const signal = host._operationSignal(options.signal);
  // The arrangement the tracks enter: a cleanup after a swap removes them there.
  const target = host.arrangement;
  if (signal.aborted) throw reasonOf(signal);
  // (2) Fetch or read, and parse.
  const parsed = await parseMidi('loadMidi()', source, {
    start: startTime,
    signal,
    stallTimeout: options.stallTimeout,
  });
  return enterMidi(host, parsed, {
    caller: 'loadMidi',
    undoable: options.undoable !== false,
    musicalTime: options.musicalTime,
    signal,
    target,
  });
}

/** A parsed file, with the function that gives a song its tempos: both of the optional peer. */
export interface ParsedMidi {
  readonly loaded: LoadedMidi;
  readonly takeMidiTempos: typeof import('@dawcore/midi').takeMidiTempos;
}

/** A MIDI file fetched (or read) and parsed, for `caller`. Rejects with the signal's reason once it is aborted. */
export async function parseMidi(
  caller: string,
  source: string | File,
  options: { start: number; signal: AbortSignal; stallTimeout?: number }
): Promise<ParsedMidi> {
  const { loadMidiTracks, takeMidiTempos } = await importMidi(caller);
  const loaded = await loadMidiTracks(source, options);
  if (options.signal.aborted) throw reasonOf(options.signal);
  return { loaded, takeMidiTempos };
}

/** The song as it will be, when tracks still wait to enter: one that has a track keeps its tempos. */
const withATrack = (arrangement: Arrangement): Parameters<ParsedMidi['takeMidiTempos']>[0] => ({
  musicalTime: arrangement.musicalTime,
  getTracks: () => [{ id: 'waiting' }],
  setMusicalTime: (time, options) => arrangement.setMusicalTime(time, options),
});

/** How a parsed file enters the song. */
export interface MidiEntryOptions {
  /** For messages. */
  readonly caller: string;
  /** `false` is the page's own content: no undo step (#994). */
  readonly undoable: boolean;
  readonly musicalTime?: MidiLoadOptions['musicalTime'];
  /** Whether tracks that are not in the arrangement yet count as tracks of the song. */
  readonly isPartOfSong?: boolean;
  readonly signal: AbortSignal;
  /** The arrangement the call was made for: a cleanup after a swap removes the tracks there. */
  readonly target?: Arrangement;
  /** Called with the ids of the tracks before the first of them enters. */
  readonly onEntry?: (trackIds: readonly TrackId[]) => void;
}

/**
 * Add the tracks of a parsed file and give the song its tempos: all of it, or
 * nothing. The tracks are queued before this first waits.
 */
export async function enterMidi(
  host: MidiLoaderHost,
  { loaded, takeMidiTempos }: ParsedMidi,
  options: MidiEntryOptions
): Promise<MidiLoadResult> {
  const { caller, undoable, signal, target = host.arrangement } = options;

  // (3) The tempos go in with the first track: only then is it known whether the
  // song is empty.
  let taken: TakenTempos | null = null;
  // A file with no notes has no track to wait with. The song is not empty when
  // others wait: a file with notes would come in after them.
  const isPartOfSong =
    options.isPartOfSong || (loaded.tracks.length === 0 && host._hasWaitingTracks);
  const group: EntryGroup = {
    undoable,
    beforeEntry: (arrangement, trackIds) => {
      options.onEntry?.(trackIds);
      const before = arrangement.musicalTime;
      if (
        takeMidiTempos(isPartOfSong ? withATrack(arrangement) : arrangement, loaded.musicalTime, {
          undoable,
          musicalTime: options.musicalTime,
        })
      ) {
        const held = new Set(arrangement.getTracks().map(({ id }) => id));
        taken = { before, after: arrangement.musicalTime, held, undoable };
      }
    },
  };

  // A file with no notes adds no track, and gives the song its tempos all the same.
  if (loaded.tracks.length === 0) group.beforeEntry?.(target, []);

  // (4) Concurrent addTrack with allSettled so we can wait for every settlement
  // before deciding. Promise.all would early-reject while other addTrack calls
  // keep running, leaving orphan tracks after cleanup.
  const settlements = await Promise.allSettled(
    loaded.tracks.map(({ name, clips }) =>
      host._addTrack(
        {
          name,
          kind: 'midi',
          clips: (clips as readonly MidiClip[]).map((clip) => ({
            name: clip.name,
            midiNotes: clip.midiNotes,
            midiChannel: clip.midiChannel,
            midiProgram: clip.midiProgram,
            start: clip.start,
          })),
        },
        { signal },
        group
      )
    )
  );

  // (5) Partition fulfilled vs rejected. Capture EVERY rejection (not just
  // the first) for diagnosability of multi-track failures.
  const succeeded: string[] = [];
  const rejections: unknown[] = [];
  for (const s of settlements) {
    if (s.status === 'fulfilled') {
      succeeded.push(s.value);
      const adapterFailure = host._takeEntryAdapterError(s.value);
      if (adapterFailure) rejections.push(adapterFailure.error);
    } else {
      rejections.push(s.reason);
    }
  }

  // (6) On any rejection: remove every track added during this call, then
  // throw a summary Error and console.warn each additional rejection so
  // multi-track failure modes stay diagnosable.
  if (rejections.length > 0) {
    for (const trackId of succeeded) {
      try {
        host._discardTrack(trackId, target);
      } catch (cleanupErr) {
        console.warn(`[dawcore] ${caller} cleanup failed for a track: ` + String(cleanupErr));
      }
    }
    putBackTempos(caller, target, taken);
    // Aborted: the abort is the outcome, not the per-track rejections it caused.
    if (signal.aborted) throw reasonOf(signal);

    // Log every rejection beyond the first so multi-track failure modes are
    // diagnosable (the thrown Error only carries the first). AggregateError
    // would be ideal here but requires ES2021+; defer until the project
    // bumps its lib target.
    const first = rejections[0];
    // The tempos were refused, and every track with them.
    const isOneRefusal = rejections.every((reason) => reason === first);
    for (let i = 1; i < rejections.length && !isOneRefusal; i++) {
      console.warn(
        `[dawcore] ${caller}: additional track failure (` +
          i +
          '): ' +
          stringifyReason(rejections[i])
      );
    }
    if (!isOneRefusal && rejections.length > 1) {
      const message =
        `${caller}: ` +
        rejections.length +
        ' of ' +
        settlements.length +
        ' tracks failed; first: ' +
        (first instanceof Error ? first.message : stringifyReason(first));
      throw new Error(message);
    }
    throw first instanceof Error ? first : new Error(stringifyReason(first));
  }

  // (7) Build the result.
  return {
    trackIds: succeeded,
    musicalTime: loaded.musicalTime,
    durationBeats: loaded.durationBeats,
    name: loaded.name,
  };
}

/** What a load gave the song, and the song from before it. */
interface TakenTempos {
  readonly before: MusicalTime;
  readonly after: MusicalTime;
  readonly held: ReadonlySet<TrackId>;
  /** They were set as a step, or as a part of the page's open transaction. */
  readonly undoable: boolean;
}

/**
 * The tempos from before a load that failed, unless others were set since, or a
 * track has come in at these (another load's). No undo step stays. In a transaction of
 * the page they go back as a part of it, so its own tempos are still its to take back.
 */
function putBackTempos(caller: string, arrangement: Arrangement, taken: TakenTempos | null): void {
  if (!taken || arrangement.musicalTime !== taken.after) return;
  if (arrangement.getTracks().some(({ id }) => !taken.held.has(id))) return;
  try {
    arrangement.setMusicalTime(taken.before, {
      undoable: taken.undoable && arrangement.inTransaction,
    });
  } catch (error) {
    console.warn(`[dawcore] ${caller}: the tempos of the file stay: ` + String(error));
  }
}

/**
 * Render a non-Error rejection reason as a useful string. Plain `String(x)`
 * gives `"[object Object]"` for object rejections, losing all structured info.
 */
function stringifyReason(reason: unknown): string {
  if (reason === null) return 'null';
  if (reason === undefined) return 'undefined';
  if (typeof reason === 'object') {
    try {
      return JSON.stringify(reason);
    } catch {
      return Object.prototype.toString.call(reason);
    }
  }
  return String(reason);
}
