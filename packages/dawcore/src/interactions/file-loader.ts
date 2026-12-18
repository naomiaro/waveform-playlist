/**
 * File loading (#848): each dropped file enters the editor's arrangement as a
 * track with one loading clip whose source is the `File` itself (a File
 * cannot be an attribute, so a dropped track has no `<daw-track>` element).
 * The arrangement reads and decodes it. A file that cannot be loaded is
 * removed again without an undo step: it was never a declaration. One whose
 * track leaves the arrangement while it loads (an Undo, an
 * `abortTransaction()`, a removal) is reported failed and left to the
 * arrangement's history (#997): the file did not fail, and a Redo brings it
 * back and loads it.
 *
 * The files of one call (one drop) are one undo step together (#994): they
 * are queued at once, enter together and load side by side.
 */

import type { DawFilesLoadErrorDetail, LoadFilesResult } from '../events';
import { reasonOf, untilAborted } from './abort';
import { refuseSignalAsOptions } from '@waveform-playlist/core';
import type { EditorCallOptions } from '../types';
import type { Arrangement } from '@waveform-playlist/engine';

export interface FileLoaderHost {
  readonly isConnected: boolean;
  /** Connected and not inside another `<daw-editor>` (#1226). */
  readonly _inPage: boolean;
  /**
   * Add the file as a track; resolves with its id once it has entered. The
   * files of one `group` enter as one undo step; without a group, no step.
   */
  _addDroppedFile(file: File, group?: object): Promise<string>;
  /**
   * The playout adapter's error, when it threw as the track entered: the
   * track is in, and the file is reported failed and taken out like a file
   * whose audio failed. Once per track.
   */
  _takeEntryAdapterError(trackId: string): { error: unknown } | undefined;
  /**
   * `'loaded'` when the track has loaded, or the editor was disconnected or
   * `from` swapped out; `'removed'` when the track left `from` first; rejects
   * when its audio failed.
   */
  _whenTrackLoaded(trackId: string, from: Arrangement): Promise<'loaded' | 'removed'>;
  /** Take a track out for good: no undo step, and no undo brings it back. */
  _discardTrack(trackId: string, from?: Arrangement): void;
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
  const loaded: string[] = [];
  const failed: Array<{ file: File; error: unknown }> = [];
  // Every track of the call still held, a removed one by the undo history:
  // what the caller's abort takes out for good.
  const added: string[] = [];

  const dispatchLoadError = (file: File, error: unknown) => {
    failed.push({ file, error });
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
  const queued: Array<{
    file: File;
    adding: Promise<string>;
    loading: Promise<'loaded' | 'removed'>;
  }> = [];
  for (const file of fileArray) {
    // An editor inside another editor (#1226) takes no file, whatever its
    // type, and says nothing: its tracks would wait for an engine it never
    // builds.
    if (host.isConnected && !host._inPage) {
      dispatchLoadError(file, new Error('<daw-editor> is inside another <daw-editor>'));
      continue;
    }
    // file.type can be '' for valid audio (.opus on some browsers) — only
    // reject explicitly non-audio MIME types.
    if (file.type && !file.type.startsWith('audio/')) {
      const error = new Error('Non-audio MIME type: ' + file.type);
      console.warn('[dawcore] Skipping non-audio file: ' + file.name + ' (' + file.type + ')');
      dispatchLoadError(file, error);
      continue;
    }
    // A disconnected editor adds nothing (#917).
    if (!host.isConnected) {
      dispatchLoadError(file, new Error('<daw-editor> was disconnected'));
      continue;
    }
    const adding = host._addDroppedFile(file, group);
    // The wait for its audio starts when the track enters, not when the loop
    // below reaches it: a swap in between must end every wait of the call,
    // and a wait started after it would watch the new arrangement (#994).
    const loading = adding.then((id) => {
      const adapterFailure = host._takeEntryAdapterError(id);
      if (adapterFailure) throw adapterFailure.error;
      return host._whenTrackLoaded(id, target);
    });
    loading.catch(() => {}); // read below, in order
    queued.push({ file, adding, loading });
  }

  for (const [at, { file, adding, loading }] of queued.entries()) {
    let trackId: string | null = null;
    try {
      trackId = await untilAborted(adding, signal).catch((err: unknown) => {
        // Aborted while it entered: it is taken out once it has.
        if (signal?.aborted)
          void adding.then(
            (id) => host._discardTrack(id, target),
            () => {}
          );
        throw err;
      });
      const outcome = await untilAborted(loading, signal);
      added.push(trackId);
      if (outcome === 'loaded') loaded.push(trackId);
      else {
        dispatchLoadError(
          file,
          new Error('track "' + trackId + '" was removed before its audio loaded')
        );
      }
    } catch (err) {
      if (signal?.aborted) {
        // The caller's abort: everything this call added goes, and it rejects.
        for (const id of [...added, ...(trackId !== null ? [trackId] : [])])
          host._discardTrack(id, target);
        // The files after this one were queued with it: each goes once it has entered.
        for (const later of queued.slice(at + 1)) {
          void later.adding.then(
            (id) => host._discardTrack(id, target),
            () => {}
          );
        }
        throw reasonOf(signal);
      }
      console.warn('[dawcore] Failed to load file: ' + file.name + ' — ' + String(err));
      if (trackId !== null) host._discardTrack(trackId, target);
      dispatchLoadError(file, err);
    }
  }

  return { loaded, failed };
}
