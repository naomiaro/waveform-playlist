/**
 * loadFiles() and addClip() while the playout adapter throws as a track
 * leaves: the call settles as it does with a working adapter (#997), and each
 * change the adapter threw on sends one `daw-error` (#1225, #1237).
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  document.body.innerHTML = '';
  restoreFetch();
  vi.restoreAllMocks();
});

interface Outcome {
  loaded: string[];
  failed: Array<{ file: File; error: Error }>;
}

/** Files `one.wav` and `two.wav` dropped, entered, each decode held. */
async function dropTwo(options: { transaction?: boolean; downAtEntry?: boolean } = {}) {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok' });
  const fake = makeFakeAdapter();
  const editor: any = await mountEditor({
    adapter: fake.adapter,
    before: (e) => stubPeakPipeline(e),
  });
  editors.push(editor);
  const one = fake.holdDecode('one.wav');
  const two = fake.holdDecode('two.wav');
  const caller = new AbortController();
  const events: string[] = [];
  const thrown: Error[] = [];
  const reported: Error[] = [];
  editor.addEventListener('daw-files-load-error', (e: CustomEvent) =>
    events.push(e.detail.file.name)
  );
  editor.addEventListener('daw-error', (e: CustomEvent) => {
    if (e.detail.operation === 'adapter') reported.push(e.detail.error);
  });
  /** Every track call of the adapter throws, an error of its own each time. */
  const adapterDown = () => {
    for (const method of ['setTracks', 'addTrack', 'removeTrack', 'updateTrack']) {
      (fake.adapter[method] as Mock).mockImplementation(() => {
        thrown.push(new Error('down ' + String(thrown.length + 1)));
        throw thrown[thrown.length - 1];
      });
    }
  };
  if (options.transaction) editor.arrangement.beginTransaction();
  if (options.downAtEntry) adapterDown();
  const settled: { result?: Outcome; error?: unknown } = {};
  const load = () =>
    editor
      .loadFiles([makeAudioFile('one.wav'), makeAudioFile('two.wav')], { signal: caller.signal })
      .then(
        (result: Outcome) => (settled.result = result),
        (error: unknown) => (settled.error = error)
      );
  if (!options.downAtEntry) {
    load();
    await tick(3);
    expect(names(editor)).toEqual(['one', 'two']);
  }
  return { editor, one, two, caller, events, thrown, reported, settled, adapterDown, load };
}

const tracks = (editor: any): Array<{ id: string; name: string }> => editor.arrangement.getTracks();
const names = (editor: any): string[] => tracks(editor).map((t) => t.name);
const failedNames = (result?: Outcome) => result?.failed.map((f) => f.file.name);

describe('loadFiles(): a file’s track leaves while the adapter throws on the removal', () => {
  it.each([
    ['editor.removeTrack()', (e: any) => e.removeTrack(tracks(e)[0].id), 1, (e: any) => e.undo()],
    [
      'a removal on the arrangement, which throws',
      (e: any) => expect(() => e.arrangement.removeTrack(tracks(e)[0].id)).toThrow('down 1'),
      1,
      (e: any) => e.undo(),
    ],
    ['an Undo of the drop', (e: any) => e.undo(), 2, (e: any) => e.redo()],
  ])(
    '%s: the file is in `failed`, reported once, and the history keeps its track',
    async (_, act, gone, back) => {
      const { editor, two, events, thrown, reported, settled, adapterDown } = await dropTwo();
      adapterDown();

      act(editor);
      await tick(3);

      // One change, one report, and no second removal of the file's track.
      expect(thrown).toHaveLength(1);
      expect(reported).toEqual(thrown);
      expect(events).toEqual(['one.wav', 'two.wav'].slice(0, gone));
      two.resolve();
      await tick(5);
      expect(settled.result?.loaded).toHaveLength(2 - gone);
      expect(failedNames(settled.result)).toEqual(['one.wav', 'two.wav'].slice(0, gone));
      expect(settled.result?.failed[0].error.message).toMatch(/was removed before its audio/);
      back(editor);
      expect(names(editor)).toEqual(['one', 'two']);
    }
  );

  it('abortTransaction(): both files are in `failed`, one daw-error', async () => {
    const { editor, events, thrown, reported, settled, adapterDown } = await dropTwo({
      transaction: true,
    });
    adapterDown();

    expect(() => editor.arrangement.abortTransaction()).toThrow('down 1');
    await tick(3);

    expect(reported).toEqual(thrown);
    expect(thrown).toHaveLength(1);
    expect(failedNames(settled.result)).toEqual(['one.wav', 'two.wav']);
    expect(events).toEqual(['one.wav', 'two.wav']);
  });

  it('an addClip() waiting on that track rejects with the removal, not the adapter’s error', async () => {
    const { editor, thrown, reported, adapterDown } = await dropTwo();
    const clip = editor.addClip(tracks(editor)[0].id, { src: '/a.wav', start: 10, duration: 1 });
    const rejected = expect(clip).rejects.toThrow(/was removed before the clip loaded/);
    adapterDown();

    editor.removeTrack(tracks(editor)[0].id);

    await rejected;
    expect(thrown).toHaveLength(1);
    expect(reported).toEqual(thrown);
  });
});

describe('loadFiles(): a file that failed is taken out while the adapter throws', () => {
  it('it is in `failed` with its own error; one daw-error; the other file goes on', async () => {
    const { editor, one, two, events, thrown, reported, settled, adapterDown } = await dropTwo();
    adapterDown();

    one.reject(new Error('bad audio'));
    await tick(5);

    expect(names(editor)).toEqual(['two']);
    expect(events).toEqual(['one.wav']);
    expect(thrown).toHaveLength(1);
    expect(reported).toEqual(thrown);
    two.resolve();
    await tick(5);
    expect(settled.result?.loaded).toEqual([tracks(editor)[0].id]);
    expect(settled.result?.failed[0].error.message).toBe('bad audio');
  });

  it('the caller aborts from that daw-error: the call rejects, the file is not reported', async () => {
    const { editor, one, caller, events, thrown, reported, settled, adapterDown } = await dropTwo();
    const reason = new Error('page abort');
    editor.addEventListener('daw-error', () => caller.abort(reason));
    adapterDown();

    one.reject(new Error('bad audio'));
    await tick(5);

    expect(settled.error).toBe(reason);
    expect(events).toEqual([]);
    expect(names(editor)).toEqual([]);
    expect(reported).toEqual(thrown);
    expect(thrown).toHaveLength(2);
  });

  it('a swap from that daw-error: the call settles, and the new arrangement keeps its tracks', async () => {
    const { editor, one, thrown, settled, adapterDown } = await dropTwo();
    const own = editor.arrangement;
    // The app's new arrangement holds tracks of the same ids.
    const next = createArrangement({ tracks: own.getTracks() });
    editor.addEventListener('daw-error', () => (editor.arrangement = next), { once: true });
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    adapterDown();

    one.reject(new Error('bad audio'));
    await tick(5);

    expect(thrown.length).toBeGreaterThan(0);
    expect(own.getTracks()).toHaveLength(1);
    expect(next.getTracks()).toHaveLength(2);
    expect(removed).not.toHaveBeenCalled();
    expect(failedNames(settled.result)).toEqual(['one.wav']);
    expect(settled.result?.loaded).toEqual([own.getTracks()[0].id]);
  });
});

describe('loadFiles(): the caller’s abort while the adapter throws', () => {
  it('rejects with the reason; every track goes for good, one daw-error each', async () => {
    const { editor, one, caller, events, thrown, reported, settled, adapterDown } = await dropTwo();
    one.resolve();
    await tick(5);
    adapterDown();
    const reason = new Error('page abort');

    caller.abort(reason);
    await tick(5);

    expect(settled.error).toBe(reason);
    expect(events).toEqual([]);
    expect(names(editor)).toEqual([]);
    expect(editor.canUndo).toBe(false);
    expect(editor.canRedo).toBe(false);
    expect(thrown).toHaveLength(2);
    expect(reported).toEqual(thrown);
  });

  it('from the daw-error of the entry: rejects, and the tracks go once they have entered', async () => {
    const { editor, caller, events, thrown, reported, settled, load } = await dropTwo({
      downAtEntry: true,
    });
    const reason = new Error('page abort');
    editor.addEventListener('daw-error', () => caller.abort(reason), { once: true });

    load();
    await tick(5);

    expect(settled.error).toBe(reason);
    expect(events).toEqual([]);
    expect(names(editor)).toEqual([]);
    expect(editor.canUndo).toBe(false);
    // Two entries, two removals.
    expect(thrown).toHaveLength(4);
    expect(reported).toEqual(thrown);
  });
});
