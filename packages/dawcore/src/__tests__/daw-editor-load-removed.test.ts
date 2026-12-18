/**
 * #997: a load call settles when the track it waits for leaves the
 * arrangement before its audio loaded (an Undo, an abortTransaction(), a
 * removal). The file is reported failed; the undo history keeps the track.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  restoreFetch();
  vi.restoreAllMocks();
});

interface Outcome {
  loaded: string[];
  failed: Array<{ file: File; error: Error }>;
}

/** An editor with one dropped file whose decode is held, and what its call settled with. */
async function dropHeld(
  options: { transaction?: boolean; files?: string[]; signal?: AbortSignal } = {}
) {
  const fake = makeFakeAdapter();
  const editor: any = await mountEditor({
    adapter: fake.adapter,
    before: (e) => stubPeakPipeline(e),
  });
  const held = fake.holdDecode('one.wav');
  if (options.transaction) editor.arrangement.beginTransaction();
  const events: Error[] = [];
  editor.addEventListener('daw-files-load-error', (e: CustomEvent) => events.push(e.detail.error));
  const settled: { result?: Outcome; error?: unknown } = {};
  editor
    .loadFiles(
      (options.files ?? ['one.wav']).map((name) => makeAudioFile(name)),
      options.signal && { signal: options.signal }
    )
    .then(
      (result: Outcome) => (settled.result = result),
      (error: unknown) => (settled.error = error)
    );
  await tick(3);
  return { fake, editor, held, events, settled };
}

const names = (editor: any): string[] =>
  editor.arrangement.getTracks().map((t: { name: string }) => t.name);
const isLoaded = (editor: any): boolean =>
  !!editor.arrangement.getTracks()[0]?.clips[0]?.audioBuffer;

describe('loadFiles(): a track that leaves while its audio loads (#997)', () => {
  it.each([
    ['an Undo', (e: any) => e.undo(), false],
    ['abortTransaction()', (e: any) => e.arrangement.abortTransaction(), true],
    ['editor.removeTrack()', (e: any) => e.removeTrack(e.arrangement.getTracks()[0].id), false],
    ['setTracks([])', (e: any) => e.arrangement.setTracks([]), false],
  ])('%s: the call settles with the file in `failed`', async (_, act, transaction) => {
    const { editor, events, settled } = await dropHeld({ transaction });
    expect(settled.result).toBeUndefined();
    act(editor);
    await tick();
    expect(settled.result?.loaded).toEqual([]);
    expect(settled.result?.failed.map((f) => f.file.name)).toEqual(['one.wav']);
    expect(settled.result?.failed[0].error.message).toMatch(/was removed before its audio loaded$/);
    expect(events).toEqual([settled.result?.failed[0].error]);
    expect(names(editor)).toEqual([]);
  });

  it.each([
    ['before', false],
    ['after', true],
  ])('a Redo %s the decode finishes brings the track back, loaded', async (_, decodeFirst) => {
    const { editor, held, settled } = await dropHeld();
    const ready = vi.fn();
    editor.addEventListener('daw-track-ready', ready);
    editor.undo();
    await tick();
    if (decodeFirst) {
      held.resolve();
      await settle(editor);
    }
    editor.redo();
    expect(names(editor)).toEqual(['one']);
    held.resolve();
    await settle(editor);
    expect(isLoaded(editor)).toBe(true);
    expect(ready).toHaveBeenCalledTimes(1);
    expect(settled.result?.failed).toHaveLength(1);
    expect(editor.canUndo).toBe(true);
  });

  it('an Undo of editor.removeTrack() brings the track back', async () => {
    const { editor, held } = await dropHeld();
    editor.removeTrack(editor.arrangement.getTracks()[0].id);
    await tick();
    editor.undo();
    held.resolve();
    await settle(editor);
    expect(names(editor)).toEqual(['one']);
    expect(isLoaded(editor)).toBe(true);
  });

  it('an Undo in the task the track enters in, before the wait for its audio starts', async () => {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    fake.holdDecode('one.wav');
    const stop = editor.arrangement.subscribe((info: { type: string }) => {
      if (info.type !== 'history') return;
      stop();
      editor.undo();
    });
    const result: Outcome = await editor.loadFiles([makeAudioFile('one.wav')]);
    expect(result.failed).toHaveLength(1);
    editor.redo();
    expect(names(editor)).toEqual(['one']);
  });

  it('a file that had loaded stays in `loaded` when one Undo takes the whole drop out', async () => {
    const { editor, settled } = await dropHeld({ files: ['two.wav', 'one.wav'] });
    editor.undo();
    await tick();
    expect(settled.result?.loaded).toHaveLength(1);
    expect(settled.result?.failed.map((f) => f.file.name)).toEqual(['one.wav']);
  });

  it('a change that leaves the track in does not end the wait', async () => {
    const { editor, held, settled } = await dropHeld();
    editor.updateTrack(editor.arrangement.getTracks()[0].id, { volume: 0.5 });
    await editor.addTrack({ name: 'other' });
    await tick(2);
    expect(settled.result).toBeUndefined();
    held.resolve();
    await settle(editor);
    expect(settled.result?.loaded).toHaveLength(1);
  });

  it('the caller’s abort takes a removed track of the call out of the history too', async () => {
    const caller = new AbortController();
    const { fake, editor } = await dropHeld();
    editor.undo();
    await tick();
    fake.holdDecode('two.wav');
    fake.holdDecode('three.wav');
    const call = editor.loadFiles([makeAudioFile('two.wav'), makeAudioFile('three.wav')], {
      signal: caller.signal,
    });
    call.catch(() => {});
    await tick(3);
    expect(names(editor)).toEqual(['two', 'three']);
    editor.removeTrack(editor.arrangement.getTracks()[0].id);
    await tick();
    caller.abort();
    await expect(call).rejects.toSatisfy((e) => (e as Error).name === 'AbortError');
    const seen = [names(editor)];
    while (editor.canUndo) {
      editor.undo();
      seen.push(names(editor));
    }
    expect(seen.flat()).toEqual([]);
  });

  it('a swap in the task the track enters in keeps the file as loaded', async () => {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    fake.holdDecode('one.wav');
    const own = editor.arrangement;
    const stop = own.subscribe((info: { type: string }) => {
      if (info.type !== 'history') return;
      stop();
      editor.arrangement = createArrangement({ tracks: [] });
    });
    const result: Outcome = await editor.loadFiles([makeAudioFile('one.wav')]);
    expect(result.loaded).toHaveLength(1);
    expect(own.getTracks()).toHaveLength(1);
  });
});

describe('addClip(): the addTrack() of its track aborted before the track entered (#997)', () => {
  it('rejects', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: any = await mountEditor({ adapter: null });
    const caller = new AbortController();
    const track = editor.addTrack({ name: 'T' }, { signal: caller.signal });
    const clip = editor.addClip(editor.tracks[0].trackId, { src: '/a.wav' });
    const outcome = expect(clip).rejects.toThrow(/aborted before the track entered/);
    caller.abort();
    await expect(track).rejects.toSatisfy((e) => (e as Error).name === 'AbortError');
    await outcome;
  });

  it('an abort once the track has entered leaves its clip loading', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    const caller = new AbortController();
    const track = editor.addTrack({ name: 'T' }, { signal: caller.signal });
    const id = editor.tracks[0].trackId;
    const clip = editor.addClip(id, { src: '/a.wav' });
    // In the delivery of the entry, before addTrack() has settled.
    editor.arrangement.subscribe(() => caller.abort());
    await expect(track).resolves.toBe(id);
    await expect(clip).resolves.toBe(editor.arrangement.getTracks()[0].clips[0].id);
  });
});
