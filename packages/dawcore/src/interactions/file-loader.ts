/**
 * File loading (#848): each dropped file enters the editor's arrangement as a
 * track with one loading clip whose source is the `File` itself (a File
 * cannot be an attribute, so a dropped track has no `<daw-track>` element).
 * The arrangement reads and decodes it. A file that cannot be loaded is
 * removed again without an undo step: it was never a declaration. One whose
 * track leaves the arrangement while it loads (an Undo, an
 * `abortTransaction()`, a removal) is reported failed and not discarded
 * (#997): the file did not fail, and what the arrangement's history holds of
 * it stays (after an Undo a Redo brings the track back and it loads, after a
 * removal an Undo does; after an `abortTransaction()` it is gone).
 *
 * The files of one call (one drop) are one undo step together (#994): they
 * are queued at once, enter together and load side by side. Each is reported
 * when its own result is known; the call resolves when all are.
 */

import type { TrackId } from '@waveform-playlist/core';
import type { DawFilesLoadErrorDetail, LoadFilesResult } from '../events';
import { reasonOf, untilAborted } from './abort';
import { refuseSignalAsOptions } from '@waveform-playlist/core';
import type { EditorCallOptions } from '../types';
import type { EntryGroup } from './entry-group';
import { announceFailure } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';

/** A file queued as a track: its id, and the wait for its entry (rejects when it does not enter). */
export interface DroppedFileEntry {
  readonly trackId: TrackId;
  readonly entered: Promise<TrackId>;
}

export interface FileLoaderHost {
  readonly isConnected: boolean;
  /** Connected and not inside another `<daw-editor>` (#1226). */
  readonly _inPage: boolean;
  /**
   * Queue the file as a track. The files of one `group` enter as one undo
   * step; without a group, no step.
   */
  _addDroppedFile(file: File, group?: EntryGroup): DroppedFileEntry;
  /** The signal of the arrangement played now: aborted when it is swapped out. */
  _operationSignal(): AbortSignal;
  /**
   * The playout adapter's error, when it threw as the track entered: the
   * track is in, and the file is reported failed and taken out like a file
   * whose audio failed. Once per track.
   */
  _takeEntryAdapterError(trackId: TrackId): { error: unknown } | undefined;
  /**
   * `'loaded'` when the track has loaded, or the editor was disconnected or
   * `from` swapped out; `'removed'` when the track left `from` first; rejects
   * when its audio failed.
   */
  _whenTrackLoaded(trackId: TrackId, from: Arrangement): Promise<'loaded' | 'removed'>;
  /** Take a track out for good: no undo step, and no undo brings it back. */
  _discardTrack(trackId: TrackId, from?: Arrangement): void;
  /** The arrangement played (the tracks enter it). */
  readonly arrangement: Arrangement;
  dispatchEvent(event: Event): boolean;
}

/**
 * `options.signal` (#848, D5): an abort rejects with its reason, and every
 * track this call added is removed for good (no undo step), also one that
 * enters after the abort. A signal already aborted rejects at once.
 */
export async function loadFiles(
  host: FileLoaderHost,
  files: FileList | File[],
  passed: EditorCallOptions = {}
): Promise<LoadFilesResult> {
  refuseSignalAsOptions(passed, 'loadFiles', 'loadFiles(files, { signal })');
  // null options are options not given (#1074), as in every loader.
  const options = passed ?? {};
  const signal = options.signal;
  if (signal?.aborted) throw reasonOf(signal);
  if (!files) {
    console.warn('[dawcore] loadFiles called with null/undefined');
    return { loaded: [], failed: [] };
  }

  const fileArray = Array.from(files);
  // The arrangement the files enter: a swap ends the call as a disconnect
  // does (the files loading are kept; one still waiting to enter fails).
  const target = host.arrangement;
  const swapped = host._operationSignal();
  // One place per file, in drop order, filled as each result is known.
  const results: Array<{ trackId: TrackId } | { file: File; error: unknown }> = [];

  const reportFailed = (at: number, file: File, error: unknown) => {
    results[at] = { file, error };
    // No event from an editor out of the page or inside another (#1226).
    if (host._inPage) {
      host.dispatchEvent(
        new CustomEvent<DawFilesLoadErrorDetail>('daw-files-load-error', {
          bubbles: true,
          composed: true,
          detail: { file, error },
        })
      );
    }
  };

  // Every file is queued first, in drop order (the order of the tracks), so
  // that they enter together as one undo step (#994); none with
  // `undoable: false` (the page's own content).
  const group = options.undoable === false ? undefined : {};
  const queued: DroppedFileEntry[] = [];
  const settling: Promise<void>[] = [];

  /** Wait for one file's result and report it; nothing once the caller has aborted. */
  const settleFile = async (at: number, file: File, entry: DroppedFileEntry): Promise<void> => {
    const { trackId } = entry;
    let hasEntered = false;
    try {
      await entry.entered;
      hasEntered = true;
      const adapterFailure = host._takeEntryAdapterError(trackId);
      if (adapterFailure) {
        announceFailure(target, { what: 'file', name: file.name });
        throw adapterFailure.error;
      }
      const outcome = await host._whenTrackLoaded(trackId, target);
      if (signal?.aborted) return;
      if (outcome === 'loaded') results[at] = { trackId };
      else {
        reportFailed(
          at,
          file,
          new Error('track "' + trackId + '" was removed before its audio loaded')
        );
      }
    } catch (err) {
      if (signal?.aborted) return;
      console.warn('[dawcore] Failed to load file: ' + file.name + ' — ' + String(err));
      if (hasEntered) host._discardTrack(trackId, target);
      // The removal sends events (the adapter may throw on it): a listener may have aborted.
      if (signal?.aborted) return;
      reportFailed(at, file, err);
    }
  };

  for (const [at, file] of fileArray.entries()) {
    // A listener of the event of a file refused below may have aborted the
    // call: nothing more is reported or queued.
    if (signal?.aborted) break;
    // An editor inside another editor (#1226) takes no file, whatever its
    // type, and says nothing: its tracks would wait for an engine it never
    // builds.
    if (host.isConnected && !host._inPage) {
      reportFailed(at, file, new Error('<daw-editor> is inside another <daw-editor>'));
      continue;
    }
    // file.type can be '' for valid audio (.opus on some browsers) — only
    // reject explicitly non-audio MIME types.
    if (file.type && !file.type.startsWith('audio/')) {
      const error = new Error('Non-audio MIME type: ' + file.type);
      console.warn('[dawcore] Skipping non-audio file: ' + file.name + ' (' + file.type + ')');
      // No track of it ever loads or fails: the arrangement cannot say it.
      announceFailure(target, { what: 'file', name: file.name });
      reportFailed(at, file, error);
      continue;
    }
    // A disconnected editor adds nothing (#917).
    if (!host.isConnected) {
      reportFailed(at, file, new Error('<daw-editor> was disconnected'));
      continue;
    }
    // ... or have swapped the arrangement: the file fails, as one still waiting
    // to enter at a swap does.
    if (swapped.aborted) {
      reportFailed(at, file, reasonOf(swapped));
      continue;
    }
    const entry = host._addDroppedFile(file, group);
    queued.push(entry);
    settling.push(settleFile(at, file, entry));
  }

  try {
    await untilAborted(Promise.all(settling), signal);
  } catch (err) {
    if (!signal?.aborted) throw err;
    // The caller's abort: every track this call added goes for good, one an
    // Undo took out meanwhile included, and one not entered yet once it has.
    // Also one whose wait rejects: a listener may have removed it as it
    // entered, and then the undo history holds it.
    for (const { trackId, entered } of queued) {
      const discard = () => host._discardTrack(trackId, target);
      void entered.then(discard, discard);
    }
    throw reasonOf(signal);
  }

  return {
    loaded: results.flatMap((r) => ('trackId' in r ? [r.trackId] : [])),
    failed: results.flatMap((r) => ('trackId' in r ? [] : [r])),
  };
}
