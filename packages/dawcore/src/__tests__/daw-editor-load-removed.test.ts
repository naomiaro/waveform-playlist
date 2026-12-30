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

  it('an editor taken out in the task the track enters in keeps the file as loaded', async () => {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    fake.holdDecode('one.wav');
    const stop = editor.arrangement.subscribe((info: { type: string }) => {
      if (info.type !== 'history') return;
      stop();
      editor.remove();
    });
    const result: Outcome = await editor.loadFiles([makeAudioFile('one.wav')]);
    expect(result.loaded).toHaveLength(1);
    expect(names(editor)).toEqual(['one']);
  });

  it.each([
    ['the track has loaded', (_: any, held: { resolve(): void }) => held.resolve()],
    ['the track has left', (e: any) => e.undo()],
  ])('stops watching the arrangement once %s', async (_, act) => {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    const held = fake.holdDecode('one.wav');
    let watching = 0;
    const subscribe = editor.arrangement.subscribe.bind(editor.arrangement);
    vi.spyOn(editor.arrangement, 'subscribe').mockImplementation((listener: unknown) => {
      const stop = subscribe(listener);
      watching++;
      return () => {
        watching--;
        stop();
      };
    });
    // The editor's own subscription, made again as a file enters.
    await editor.loadFiles([makeAudioFile('zero.wav')]);
    await tick(3);
    const own = watching;
    const call = editor.loadFiles([makeAudioFile('one.wav')]);
    await tick(3);
    expect(watching).toBe(own + 1);
    act(editor, held);
    await call;
    await tick(3);
    expect(watching).toBe(own);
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

describe('loadFiles(): what the history keeps of a file reported failed (#997)', () => {
  it('an Undo and a Redo in one task: the file is in `failed`, and its track is back and loads', async () => {
    const { editor, held, settled } = await dropHeld();
    const errors = vi.fn();
    const ready = vi.fn();
    editor.addEventListener('daw-files-load-error', errors);
    editor.addEventListener('daw-track-ready', ready);
    editor.undo();
    editor.redo();
    await tick();
    expect(settled.result?.loaded).toEqual([]);
    expect(settled.result?.failed).toHaveLength(1);
    expect(errors).toHaveBeenCalledTimes(1);
    expect(names(editor)).toEqual(['one']);
    held.resolve();
    await tick(5);
    expect(ready).toHaveBeenCalledTimes(1);
  });

  it('after removeTrack(id, { undoable: false }) on the arrangement no Undo brings it back', async () => {
    const { editor, settled } = await dropHeld();
    editor.arrangement.removeTrack(editor.arrangement.getTracks()[0].id, { undoable: false });
    await tick();
    expect(settled.result?.failed).toHaveLength(1);
    expect(editor.canUndo).toBe(false);
    expect(editor.canRedo).toBe(false);
  });
});

describe('loadFiles(): each file is reported when its own result is known (#997)', () => {
  async function dropTwo(signal?: AbortSignal) {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    const one = fake.holdDecode('one.wav');
    const two = fake.holdDecode('two.wav');
    const events: string[] = [];
    editor.addEventListener('daw-files-load-error', (e: CustomEvent) =>
      events.push(e.detail.file.name)
    );
    const settled: { result?: Outcome; error?: unknown } = {};
    editor
      .loadFiles([makeAudioFile('one.wav'), makeAudioFile('two.wav')], signal && { signal })
      .then(
        (result: Outcome) => (settled.result = result),
        (error: unknown) => (settled.error = error)
      );
    await tick(3);
    return { editor, one, two, events, settled };
  }

  it('a removed file sends its event while the file before it still loads, and no second one', async () => {
    const { editor, one, events, settled } = await dropTwo();
    editor.removeTrack(editor.arrangement.getTracks()[1].id);
    await tick();
    expect(events).toEqual(['two.wav']);
    expect(settled.result).toBeUndefined();
    one.resolve();
    await tick(5);
    expect(settled.result?.loaded).toHaveLength(1);
    expect(settled.result?.failed.map((f) => f.file.name)).toEqual(['two.wav']);
    expect(events).toEqual(['two.wav']);
  });

  it('a file that cannot be decoded is reported and taken out while the file before it still loads', async () => {
    const { editor, one, two, events, settled } = await dropTwo();
    two.reject(new Error('bad audio'));
    await tick(5);
    expect(events).toEqual(['two.wav']);
    expect(names(editor)).toEqual(['one']);
    expect(settled.result).toBeUndefined();
    one.resolve();
    await tick(5);
    expect(settled.result?.failed[0].error.message).toBe('bad audio');
    expect(events).toEqual(['two.wav']);
  });

  it('`loaded` and `failed` are in drop order, whatever settled first', async () => {
    const fake = makeFakeAdapter();
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => stubPeakPipeline(e),
    });
    const held = ['a.wav', 'b.wav', 'c.wav', 'd.wav'].map((name) => fake.holdDecode(name));
    const call = editor.loadFiles([
      makeAudioFile('a.wav'),
      makeAudioFile('b.wav'),
      new File(['x'], 'notes.txt', { type: 'text/plain' }),
      makeAudioFile('c.wav'),
      makeAudioFile('d.wav'),
    ]);
    await tick(3);
    const ids = editor.arrangement.getTracks().map((t: { id: string }) => t.id);
    held[3].reject(new Error('bad d'));
    await tick(3);
    held[2].resolve();
    await tick(3);
    held[1].reject(new Error('bad b'));
    await tick(3);
    held[0].resolve();
    const result: Outcome = await call;
    expect(result.loaded).toEqual([ids[0], ids[2]]);
    expect(result.failed.map((f) => f.file.name)).toEqual(['b.wav', 'notes.txt', 'd.wav']);
  });

  it('an abort from the last file’s event rejects and takes the loaded tracks out', async () => {
    const caller = new AbortController();
    const { editor, one, two, events, settled } = await dropTwo(caller.signal);
    editor.addEventListener('daw-files-load-error', () => caller.abort());
    one.resolve();
    await tick(5);
    two.reject(new Error('bad audio'));
    await tick(5);
    expect((settled.error as Error | undefined)?.name).toBe('AbortError');
    expect(events).toEqual(['two.wav']);
    expect(names(editor)).toEqual([]);
    expect(editor.canUndo).toBe(false);
  });

  it('a swap and the caller’s abort in one task: the tracks leave the arrangement they entered', async () => {
    const caller = new AbortController();
    const { editor, settled } = await dropTwo(caller.signal);
    const own = editor.arrangement;
    editor.arrangement = createArrangement({ tracks: [] });
    caller.abort();
    await tick(3);
    expect((settled.error as Error | undefined)?.name).toBe('AbortError');
    expect(own.getTracks()).toEqual([]);
    expect(own.canUndo).toBe(false);
  });

  it('a removal that throws as a failed file is taken out rejects the call with that error', async () => {
    const { editor, one, settled } = await dropTwo();
    const refusal = new Error('cannot remove');
    vi.spyOn(editor.arrangement, 'removeTrack').mockImplementation(() => {
      throw refusal;
    });
    one.reject(new Error('bad audio'));
    await tick(5);
    expect(settled.error).toBe(refusal);
  });

  it('an abort from a `daw-track-error` listener: the file that failed is not reported either', async () => {
    const caller = new AbortController();
    const { editor, one, events, settled } = await dropTwo(caller.signal);
    editor.addEventListener('daw-track-error', () => caller.abort());
    one.reject(new Error('bad audio'));
    await tick(5);
    expect((settled.error as Error).name).toBe('AbortError');
    expect(events).toEqual([]);
    expect(names(editor)).toEqual([]);
    expect(editor.canUndo).toBe(false);
  });

  it('the caller’s abort sends no event and takes every track out, whatever had settled', async () => {
    const caller = new AbortController();
    const { editor, one, two, events, settled } = await dropTwo(caller.signal);
    two.resolve();
    await tick(5);
    expect(settled.result).toBeUndefined();
    caller.abort();
    one.reject(new Error('late'));
    await tick(5);
    expect((settled.error as Error).name).toBe('AbortError');
    expect(events).toEqual([]);
    expect(names(editor)).toEqual([]);
    expect(editor.canUndo).toBe(false);
    expect(editor.canRedo).toBe(false);
  });
});

describe('addClip(): its track never enters (#997)', () => {
  /** An editor with no adapter: a track added waits, and so does a clip added to it. */
  async function waiting(signal?: AbortSignal) {
    stubFetch({ '/a.wav': 'ok' });
    const editor: any = await mountEditor({ adapter: null });
    const track = editor.addTrack({ name: 'T' }, signal && { signal });
    track.catch(() => {});
    const id = editor.tracks[0].trackId;
    const clip = editor.addClip(id, { src: '/a.wav' });
    const settled: { error?: unknown } = {};
    clip.catch((error: unknown) => (settled.error = error));
    return { editor, track, id, settled };
  }

  it('the addTrack() is aborted: rejects with the same reason', async () => {
    const caller = new AbortController();
    const { track, settled } = await waiting(caller.signal);
    caller.abort();
    await tick();
    expect(settled.error).toBe(caller.signal.reason);
    await expect(track).rejects.toBe(caller.signal.reason);
  });

  it('only the clips of that track reject', async () => {
    const caller = new AbortController();
    const { editor, settled } = await waiting();
    editor.addTrack({ name: 'U' }, { signal: caller.signal }).catch(() => {});
    const other = editor.addClip(editor.tracks[1].trackId, { src: '/a.wav' });
    caller.abort();
    await expect(other).rejects.toBe(caller.signal.reason);
    await tick();
    expect(settled.error).toBeUndefined();
  });

  it.each([
    ['removed', (e: any) => e.remove()],
    ['reparented', (e: any) => document.body.appendChild(document.createElement('div')).append(e)],
  ])('the editor is %s: rejects', async (_, act) => {
    const { editor, settled } = await waiting();
    act(editor);
    await tick();
    expect((settled.error as Error | undefined)?.message).toMatch(/was disconnected before/);
  });

  it('the editor is removed while a loadFiles() file waits to enter', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const editor: any = await mountEditor({ adapter: null });
    const call = editor.loadFiles([makeAudioFile('one.wav')]);
    const clip = editor.addClip(editor.tracks[0].trackId, { src: '/a.wav' });
    const outcome = expect(clip).rejects.toThrow(/was disconnected before/);
    editor.remove();
    expect((await call).failed).toHaveLength(1);
    await outcome;
  });

  it('the track is removed: the message names the removal', async () => {
    const { editor, id, settled } = await waiting();
    editor.removeTrack(id);
    await tick();
    expect((settled.error as Error).message).toMatch(/was removed before the clip loaded/);
  });

  it('the arrangement is swapped out: an AbortError', async () => {
    const { editor, settled } = await waiting();
    editor.arrangement = createArrangement({ tracks: [] });
    await tick();
    expect((settled.error as Error).name).toBe('AbortError');
  });

  it('the engine cannot be built: rejects with that error', async () => {
    const { editor, settled } = await waiting();
    const down = new Error('no engine');
    editor._buildEngine = () => {
      throw down;
    };
    editor.adapter = makeFakeAdapter().adapter;
    await tick();
    expect(settled.error).toBe(down);
  });

  it('the arrangement refuses the track: rejects with the refusal', async () => {
    const { editor, settled } = await waiting();
    const refusal = new Error('refused');
    vi.spyOn(editor.arrangement, 'addTrack').mockImplementation(() => {
      throw refusal;
    });
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(settled.error).toBe(refusal);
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
