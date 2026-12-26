import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { appendTrackElement, makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

// The editor owns the selected track (maintainer, 2026-11-29): a writable
// `selectedTrackId`, handed to each engine, cleared by the engine's rule
// (a remove, restore or update delivery that leaves it unlisted; never
// setTracks), with or without an engine.

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-piano-roll');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.querySelectorAll('daw-editor').forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
const midi = (name: string) => ({ name, midi: { notes: NOTES } });

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

async function editorWithTracks(...names: string[]): Promise<{ editor: Editor; ids: string[] }> {
  const editor: Editor = await mountEditor();
  const ids: string[] = [];
  for (const name of names) ids.push((await appendTrackElement(editor, midi(name))).trackId);
  editor.engine.clearHistory();
  return { editor, ids };
}

/** A `<daw-track>` waiting for the adapter (an editor without one). */
async function waitingTrack(editor: Editor, name = 'W'): Promise<Editor> {
  const trackEl = document.createElement('daw-track') as Editor;
  trackEl.setAttribute('name', name);
  trackEl.setAttribute('kind', 'midi');
  editor.appendChild(trackEl);
  await tick(2);
  return trackEl;
}

function selectEvents(editor: Editor): string[] {
  const seen: string[] = [];
  editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
  return seen;
}

const engineSelection = (editor: Editor) => editor.engine.getState().selectedTrackId;

describe('editor.selectedTrackId (the setter)', () => {
  it('setting selectedTrackId selects and fires one daw-track-select', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    const seen = selectEvents(editor);
    editor.selectedTrackId = ids[1];
    expect(editor.selectedTrackId).toBe(ids[1]);
    expect(engineSelection(editor)).toBe(ids[1]);
    expect(seen).toEqual([ids[1]]);
  });

  it('the same id again fires nothing', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    const seen = selectEvents(editor);
    editor.selectedTrackId = ids[0];
    expect(seen).toEqual([]);
  });

  it('null clears without an event', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    const seen = selectEvents(editor);
    editor.selectedTrackId = null;
    expect(editor.selectedTrackId).toBeNull();
    expect(engineSelection(editor)).toBeNull();
    expect(seen).toEqual([]);
  });

  it('an unknown id is refused with one warning', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const seen = selectEvents(editor);
    editor.selectedTrackId = 'nope';
    expect(editor.selectedTrackId).toBe(ids[0]);
    expect(seen).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/selectedTrackId.*"nope"/);
  });

  it('not an undo step', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[1];
    expect(editor.engine.canUndo).toBe(false);
  });
});

describe('the editor owns the selection across engines', () => {
  it('a selection made before the adapter is kept when the engine is built', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const trackEl = await waitingTrack(editor);
    const id: string = trackEl.trackId;
    const seen = selectEvents(editor);
    editor.selectedTrackId = id;
    expect(seen).toEqual([id]);

    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(editor._arrangement.getTracks().map((t: { id: string }) => t.id)).toEqual([id]);
    expect(editor.selectedTrackId).toBe(id);
    expect(engineSelection(editor)).toBe(id);
  });

  it('kept across a reparent and a fresh adapter', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[1];
    editor.remove();
    expect(editor.selectedTrackId).toBe(ids[1]);
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(editor.selectedTrackId).toBe(ids[1]);
    expect(engineSelection(editor)).toBe(ids[1]);
  });

  it('cleared on an arrangement swap to one without the track, with an adapter and without one', async () => {
    const other = () =>
      createArrangement({
        tracks: [{ ...createTrack({ name: 'O', kind: 'midi', clips: [] }), id: 'other-1' }],
      });
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    editor.arrangement = other();
    expect(editor.selectedTrackId).toBeNull();
    expect(engineSelection(editor)).toBeNull();

    const bare: Editor = await mountEditor({ adapter: null });
    const own = createArrangement({
      tracks: [{ ...createTrack({ name: 'S', kind: 'midi', clips: [] }), id: 'sel-1' }],
    });
    bare.arrangement = own;
    bare.selectedTrackId = 'sel-1';
    bare.arrangement = other();
    expect(bare.selectedTrackId).toBeNull();
  });

  it('cleared without an engine when its track is removed', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const handed = createArrangement({
      tracks: [{ ...createTrack({ name: 'S', kind: 'midi', clips: [] }), id: 'sel-1' }],
    });
    editor.arrangement = handed;
    editor.selectedTrackId = 'sel-1';
    expect(editor.engine).toBeFalsy();
    handed.removeTrack('sel-1');
    expect(editor.selectedTrackId).toBeNull();
  });

  it("cleared with an engine when its track is removed, and the engine's copy agrees", async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[1];
    editor.removeTrack(ids[1]);
    await vi.waitFor(() => expect(editor.selectedTrackId).toBeNull());
    expect(engineSelection(editor)).toBeNull();
    // An undo that brings the track back does not select it again.
    editor.engine.undo();
    expect(editor.selectedTrackId).toBeNull();
  });

  it('a waiting track removed by the page clears it', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const trackEl = await waitingTrack(editor);
    editor.selectedTrackId = trackEl.trackId;
    trackEl.remove();
    await vi.waitFor(() => expect(editor.selectedTrackId).toBeNull());
  });

  it('setTracks that drops the track keeps the id, and it is drawn selected again when the track is back', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[1];
    const tracks = editor._arrangement.getTracks();
    editor._arrangement.setTracks([tracks[0]]);
    expect(editor.selectedTrackId).toBe(ids[1]);
    editor._arrangement.setTracks(tracks);
    await editor.updateComplete;
    const row = editor.shadowRoot.querySelector(`.track-row[data-track-id="${ids[1]}"]`);
    expect(row.classList.contains('selected')).toBe(true);
    expect(engineSelection(editor)).toBe(ids[1]);
  });

  it('a waiting track selected while an engine exists is selected in the engine when it enters', async () => {
    const { editor, ids } = await editorWithTracks('A');
    const trackEl = document.createElement('daw-track') as Editor;
    trackEl.setAttribute('name', 'W');
    trackEl.setAttribute('kind', 'midi');
    // After the editor's own listener has queued the entry, before the flush:
    // select it, then make a delivery that clears the engine's copy (its id
    // is not in the arrangement yet).
    editor.addEventListener(
      'daw-track-connected',
      () => {
        editor.selectedTrackId = trackEl.trackId;
        editor.updateTrack(ids[0], { name: 'A2' });
      },
      { once: true }
    );
    editor.appendChild(trackEl);
    await vi.waitFor(() =>
      expect(
        editor._arrangement.getTracks().some((t: { id: string }) => t.id === trackEl.trackId)
      ).toBe(true)
    );
    expect(editor.selectedTrackId).toBe(trackEl.trackId);
    expect(engineSelection(editor)).toBe(trackEl.trackId);
  });

  it('a waiting addTrack dropped by a disconnect takes its selection with it', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    editor.addTrack(midi('Late')).catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    editor.selectedTrackId = id;
    editor.remove();
    expect(editor.tracks).toHaveLength(0);
    expect(editor.selectedTrackId).toBeNull();
  });

  it('the engine holds no other track while the selected one waits to enter', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    editor.addTrack(midi('B')).catch(() => {});
    const waiting: string = editor.tracks[1].trackId;
    editor.selectedTrackId = waiting;
    // The engine's copy (an app may read it) must not still name A.
    expect(engineSelection(editor)).toBeNull();
    await vi.waitFor(() => expect(engineSelection(editor)).toBe(waiting));
  });

  it('a track setTracks brings back is selected in the engine again, after another entry', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    const tracks = editor._arrangement.getTracks();
    editor._arrangement.setTracks([]);
    await editor.addTrack(midi('B'));
    editor._arrangement.setTracks(tracks);
    expect(editor.selectedTrackId).toBe(ids[0]);
    expect(engineSelection(editor)).toBe(ids[0]);
  });

  it('a timeline click selection survives an engine rebuild', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    const seen = selectEvents(editor);
    editor._pointer._selectTrack(ids[1]);
    expect(seen).toEqual([ids[1]]);
    expect(editor.selectedTrackId).toBe(ids[1]);
    editor.remove();
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(editor.selectedTrackId).toBe(ids[1]);
    expect(engineSelection(editor)).toBe(ids[1]);
  });
});

// Out of the page the editor hears nothing of its arrangement, as the React
// provider in a hidden <Activity>: the same cases are in browser's
// callsWhileEngineIsBuilt.test.tsx.
describe('a selected track that goes while the editor is out of the page (#1039)', () => {
  const plain = (id: string) => ({
    ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
    id,
  });

  async function playing(...ids: string[]) {
    const editor: Editor = await mountEditor();
    const arrangement = createArrangement({ tracks: ids.map(plain) });
    editor.arrangement = arrangement;
    await tick(2);
    return { editor, arrangement };
  }

  /** Back in the page: before a new adapter, and with the engine it builds. */
  async function selectedAfterReturn(editor: Editor): Promise<[string | null, string | null]> {
    document.body.appendChild(editor);
    const atReturn = editor.selectedTrackId;
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(editor.selectedTrackId).toBe(atReturn);
    return [atReturn, engineSelection(editor)];
  }

  type Arranged = ReturnType<typeof createArrangement>;
  const waysToTakeTheTrackAway: [string, (arrangement: Arranged) => void][] = [
    ['removed', (arrangement) => arrangement.removeTrack('c')],
    ['taken away by an undo', (arrangement) => arrangement.undo()],
    ['given a new id', (arrangement) => arrangement.updateTrack('c', plain('d'))],
    // Nobody hears that it was a `setTracks`, which keeps the id in the page.
    ['dropped by setTracks', (arrangement) => arrangement.setTracks([plain('a')])],
  ];

  it.each(waysToTakeTheTrackAway)('%s: nothing is selected at the return', async (_way, take) => {
    const { editor, arrangement } = await playing('a');
    arrangement.addTrack(plain('c'), { undoable: true });
    editor.selectedTrackId = 'c';
    const seen = selectEvents(editor);
    editor.remove();
    expect(editor.selectedTrackId).toBe('c');
    take(arrangement);
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
    // As in the page: a clear is announced by no event.
    expect(seen).toEqual([]);
  });

  it('the controls linked to the editor are told after the clear', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    editor.remove();
    arrangement.setTracks([plain('a')]);
    const told: (string | null)[] = [];
    const stop = editor._subscribeTrackControls(() => told.push(editor.selectedTrackId));
    document.body.appendChild(editor);
    stop();
    expect(told[told.length - 1]).toBeNull();
  });

  it('chosen while out of the page and then removed: nothing is selected', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.remove();
    editor.selectedTrackId = 'b';
    arrangement.removeTrack('b');
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
  });

  it('a track that is still there stays selected', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    editor.remove();
    arrangement.removeTrack('a');
    expect(await selectedAfterReturn(editor)).toEqual(['b', 'b']);
  });

  it('a track that setTracks takes and brings back before the return stays selected', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    const tracks = arrangement.getTracks();
    editor.remove();
    arrangement.setTracks([]);
    arrangement.setTracks(tracks);
    expect(await selectedAfterReturn(editor)).toEqual(['b', 'b']);
  });

  it('an id that setTracks dropped before the editor left is kept for when it comes back', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    const tracks = arrangement.getTracks();
    arrangement.setTracks([]);
    editor.remove();
    expect(editor.selectedTrackId).toBe('b');
    expect(await selectedAfterReturn(editor)).toEqual(['b', null]);
    arrangement.setTracks(tracks);
    expect([editor.selectedTrackId, engineSelection(editor)]).toEqual(['b', 'b']);
  });

  it('chosen again once it is back, then removed: nothing is selected', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    const tracks = arrangement.getTracks();
    arrangement.setTracks([]);
    editor.remove();
    arrangement.setTracks(tracks);
    editor.selectedTrackId = 'b';
    arrangement.removeTrack('b');
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
  });

  it('chosen again after its track went: no new choice, as such an id is refused', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    editor.remove();
    arrangement.removeTrack('b');
    editor.selectedTrackId = 'b';
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
  });

  it('chosen again while its track, dropped by setTracks before the editor left, is gone: kept', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    editor.selectedTrackId = 'b';
    arrangement.setTracks([plain('a')]);
    editor.remove();
    editor.selectedTrackId = 'b';
    expect(await selectedAfterReturn(editor)).toEqual(['b', null]);
  });

  describe('a choice that waits for the end of an event', () => {
    const chooseAfterEvent = (editor: Editor, trackId: string) =>
      editor._selectAfterEvent({ currentTarget: { dataset: { trackId } } });

    it('lands while the editor is out of the page, as in React', async () => {
      const { editor } = await playing('a', 'b');
      chooseAfterEvent(editor, 'b');
      editor.remove();
      await tick(2);
      expect(editor.selectedTrackId).toBe('b');
      expect(await selectedAfterReturn(editor)).toEqual(['b', 'b']);
    });

    it('is cleared at the return when its track went after that', async () => {
      const { editor, arrangement } = await playing('a', 'b');
      chooseAfterEvent(editor, 'b');
      editor.remove();
      await tick(2);
      arrangement.setTracks([plain('a')]);
      expect(await selectedAfterReturn(editor)).toEqual([null, null]);
    });

    it('selects nothing when its track went before it lands', async () => {
      const { editor, arrangement } = await playing('a', 'b');
      editor.selectedTrackId = 'a';
      chooseAfterEvent(editor, 'b');
      editor.remove();
      arrangement.removeTrack('b');
      await tick(2);
      expect(editor.selectedTrackId).toBeNull();
    });
  });

  it('a move within the page changes nothing, with its track there or dropped by setTracks', async () => {
    const { editor, arrangement } = await playing('a', 'b');
    const place = document.createElement('div');
    document.body.appendChild(place);
    editor.selectedTrackId = 'b';
    place.appendChild(editor);
    expect(editor.selectedTrackId).toBe('b');
    arrangement.setTracks([plain('a')]);
    document.body.appendChild(editor);
    expect(editor.selectedTrackId).toBe('b');
    place.remove();
  });

  it('a stay inside another editor, which refuses it, counts as out of the page', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, arrangement } = await playing('a', 'b');
    const outer: Editor = await mountEditor();
    editor.selectedTrackId = 'b';
    outer.appendChild(editor);
    arrangement.removeTrack('b');
    editor.remove();
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
  });

  it('nor does leaving that other editor clear a track that is back before the return', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, arrangement } = await playing('a', 'b');
    const outer: Editor = await mountEditor();
    editor.selectedTrackId = 'b';
    const tracks = arrangement.getTracks();
    outer.appendChild(editor);
    arrangement.setTracks([]);
    editor.remove();
    arrangement.setTracks(tracks);
    expect(await selectedAfterReturn(editor)).toEqual(['b', 'b']);
  });

  it('a selected <daw-track> the page takes out meanwhile is not selected at the return', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[1];
    editor.remove();
    editor.querySelectorAll('daw-track')[1].remove();
    expect(await selectedAfterReturn(editor)).toEqual([null, null]);
  });

  it('a waiting <daw-track> stays selected through the return', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const { trackId } = await waitingTrack(editor);
    editor.selectedTrackId = trackId;
    editor.remove();
    expect(await selectedAfterReturn(editor)).toEqual([trackId, trackId]);
  });
});

describe('a new engine in the page', () => {
  it('keeps an id that setTracks dropped, as React does', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const track = { ...createTrack({ name: 'S', kind: 'midi', clips: [] }), id: 's' };
    const arrangement = createArrangement({ tracks: [track] });
    editor.arrangement = arrangement;
    editor.selectedTrackId = 's';
    arrangement.setTracks([]);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect([editor.selectedTrackId, engineSelection(editor)]).toEqual(['s', null]);
    arrangement.setTracks([track]);
    expect(engineSelection(editor)).toBe('s');
  });

  it.each([
    ['without an engine', false],
    ['with one', true],
  ])('a selected track that is refused at its entry is not selected (%s)', async (_n, engine) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Editor = await mountEditor({ adapter: engine ? undefined : null });
    vi.spyOn(editor._arrangement, 'addTrack').mockImplementation(() => {
      throw new Error('refused');
    });
    const added = editor.addTrack(midi('W'));
    added.catch(() => {});
    editor.selectedTrackId = editor.tracks[0].trackId;
    if (!engine) editor.adapter = makeFakeAdapter().adapter;
    await expect(added).rejects.toThrow('refused');
    expect(editor.selectedTrackId).toBeNull();
  });
});

// No delivery says that such a track is gone.
describe('a selected track whose entry ends before it has entered is not selected', () => {
  async function selectedWaiting(options?: { signal?: AbortSignal }) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor: Editor = await mountEditor({ adapter: null });
    const added: Promise<string> = editor.addTrack(midi('W'), options);
    const ended = added.then(
      () => 'entered',
      () => 'ended'
    );
    const { trackId } = editor.tracks[0];
    editor.selectedTrackId = trackId;
    expect(editor.selectedTrackId).toBe(trackId);
    return { editor, ended, trackId };
  }

  it('its signal aborts', async () => {
    const controller = new AbortController();
    const { editor, ended } = await selectedWaiting({ signal: controller.signal });
    controller.abort();
    expect(editor.selectedTrackId).toBeNull();
    expect(await ended).toBe('ended');
  });

  it('the engine build throws', async () => {
    const { editor, ended } = await selectedWaiting();
    const { adapter } = makeFakeAdapter();
    Object.defineProperty(adapter, 'ppqn', {
      get() {
        throw new Error('no ppqn');
      },
    });
    let atError: string | null | undefined;
    editor.addEventListener('daw-error', () => (atError = editor.selectedTrackId));
    editor.adapter = adapter;
    expect(await ended).toBe('ended');
    expect(atError).toBeNull();
    expect(editor.selectedTrackId).toBeNull();
  });

  it('another arrangement is set', async () => {
    const { editor, ended } = await selectedWaiting();
    editor.arrangement = createArrangement();
    expect(await ended).toBe('ended');
    expect(editor.selectedTrackId).toBeNull();
  });

  it('removeTrack() takes it out', async () => {
    const { editor, ended, trackId } = await selectedWaiting();
    editor.removeTrack(trackId);
    expect(await ended).toBe('ended');
    expect(editor.selectedTrackId).toBeNull();
  });

  it('the editor leaves another editor, which refused it', async () => {
    const { editor, ended } = await selectedWaiting();
    const outer: Editor = await mountEditor();
    editor.remove();
    expect(await ended).toBe('ended');
    outer.appendChild(editor);
    const again: Promise<string> = editor.addTrack(midi('W2'));
    again.catch(() => {});
    editor.selectedTrackId = editor.tracks[0].trackId;
    expect(editor.selectedTrackId).not.toBeNull();
    editor.remove();
    await expect(again).rejects.toThrow();
    expect(editor.selectedTrackId).toBeNull();
  });

  it('but the entry of another track that ends leaves an id that setTracks dropped', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, ids } = await editorWithTracks('A');
    editor.selectedTrackId = ids[0];
    editor._arrangement.setTracks([]);
    vi.spyOn(editor._arrangement, 'addTrack').mockImplementation(() => {
      throw new Error('refused');
    });
    await expect(editor.addTrack(midi('B'))).rejects.toThrow('refused');
    expect(editor.selectedTrackId).toBe(ids[0]);
  });
});

describe('a track dropped by setTracks that comes back in another way is the engine’s selection', () => {
  const plain = (id: string) => ({
    ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
    id,
  });

  it.each([
    [
      'added',
      (arrangement: ReturnType<typeof createArrangement>) => arrangement.addTrack(plain('b')),
    ],
    [
      'another track given its id',
      (arrangement: ReturnType<typeof createArrangement>) =>
        arrangement.updateTrack('a', plain('b')),
    ],
  ])('%s', async (_way, bringBack) => {
    const editor: Editor = await mountEditor();
    const arrangement = createArrangement({ tracks: [plain('a'), plain('b')] });
    editor.arrangement = arrangement;
    editor.selectedTrackId = 'b';
    arrangement.setTracks([plain('a')]);
    expect(engineSelection(editor)).toBeNull();
    bringBack(arrangement);
    expect([editor.selectedTrackId, engineSelection(editor)]).toEqual(['b', 'b']);
  });
});

describe('an app that answers a change of the tracks with another one', () => {
  // The app subscribed before the editor, so its answer is in the arrangement
  // (and waits to be delivered) while the editor hears the first change. A
  // statechange the editor causes then would rewire the effects chains before
  // the adapter rebuilds its nodes for the answer, and not after.
  const plain = (id: string) => ({
    ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
    id,
  });
  type Arrangement = ReturnType<typeof createArrangement>;

  async function answering(start: string[], answer: (arrangement: Arrangement) => void) {
    const arrangement = createArrangement({ tracks: start.map(plain) });
    let armed = false;
    arrangement.subscribe(() => {
      if (!armed) return;
      armed = false;
      answer(arrangement);
    });
    const editor: Editor = await mountEditor();
    editor.arrangement = arrangement;
    const calls: string[] = [];
    const { adapter } = editor;
    for (const name of ['setTracks', 'addTrack', 'removeTrack', 'updateTrack'] as const) {
      adapter[name].mockImplementation(() => void calls.push(name));
    }
    editor._effectsManager = {
      rewireTrackChains: () => void calls.push('rewire'),
      disposeAll: vi.fn(),
      disposeTrackChain: vi.fn(),
    };
    const heard: Array<string | null> = [];
    editor.engine.on('statechange', (state: { selectedTrackId: string | null }) =>
      heard.push(state.selectedTrackId)
    );
    return {
      editor,
      arrangement,
      calls,
      heard,
      arm: () => {
        calls.length = 0;
        armed = true;
      },
    };
  }

  it.each<[string, (arrangement: Arrangement) => void]>([
    ['addTrack', (arrangement) => arrangement.addTrack(plain('d'))],
    ['removeTrack', (arrangement) => arrangement.removeTrack('c')],
    ['updateTrack', (arrangement) => arrangement.updateTrack('c', { ...plain('c'), name: 'C' })],
    ['setTracks', (arrangement) => arrangement.setTracks([plain('a')])],
    ['reorderTrack', (arrangement) => arrangement.reorderTrack('c', 0)],
  ])('%s, and the answer brings the selected track back', async (_name, change) => {
    const { editor, arrangement, calls, heard, arm } = await answering(['a', 'b', 'c'], (own) =>
      own.setTracks([...own.getTracks(), plain('b')])
    );
    editor.selectedTrackId = 'b';
    arrangement.setTracks([plain('a'), plain('c')]);
    expect(engineSelection(editor)).toBeNull();
    arm();
    change(arrangement);
    expect(calls).toContain('setTracks');
    expect(calls[calls.length - 1]).toBe('rewire');
    expect([editor.selectedTrackId, engineSelection(editor)]).toEqual(['b', 'b']);
    // What a page following the engine is told last is what it holds.
    expect(heard[heard.length - 1]).toBe('b');
  });

  it('removeTrack of another track, and the answer drops the selected one', async () => {
    const { editor, arrangement, calls, heard, arm } = await answering(['a', 'b', 'c'], (own) =>
      own.setTracks([plain('a')])
    );
    editor.selectedTrackId = 'b';
    arm();
    arrangement.removeTrack('c');
    expect(calls).toContain('setTracks');
    expect(calls[calls.length - 1]).toBe('rewire');
    expect(engineSelection(editor)).toBeNull();
    expect(heard[heard.length - 1]).toBeNull();
  });

  it('a change the adapter throws on: the selection reaches the engine with its next statechange', async () => {
    const { editor, arrangement } = await answering(['a', 'b'], () => {});
    editor.selectedTrackId = 'b';
    arrangement.setTracks([plain('a')]);
    editor.adapter.setTracks.mockImplementation(() => {
      throw new Error('adapter');
    });
    expect(() => arrangement.setTracks([plain('a'), plain('b')])).toThrow('adapter');
    arrangement.setTrackVolume('a', 0.5);
    expect([editor.selectedTrackId, engineSelection(editor)]).toEqual(['b', 'b']);
  });
});

describe('the split reads the editor’s selection (#971)', () => {
  const clipIds = (editor: Editor, trackId: string): string[] =>
    editor._arrangement
      .getTracks()
      .find((t: { id: string }) => t.id === trackId)
      .clips.map((c: { id: string }) => c.id);

  it('a call of editor.engine.selectTrack() does not move the split to another track', async () => {
    const { editor, ids } = await editorWithTracks('A', 'B');
    editor.selectedTrackId = ids[0];
    editor.engine.selectTrack(ids[1]);
    editor.seekTo(0.25);
    const split: string[] = [];
    editor.addEventListener('daw-clip-split', (e: CustomEvent) => split.push(e.detail.trackId));

    expect(editor.splitAtPlayhead()).toBe(true);

    expect(split).toEqual([ids[0]]);
    expect(clipIds(editor, ids[0])).toHaveLength(2);
    expect(clipIds(editor, ids[1])).toHaveLength(1);
  });

  it('nothing is split while no track is selected, whatever the engine holds', async () => {
    const { editor, ids } = await editorWithTracks('A');
    editor.engine.selectTrack(ids[0]);
    editor.seekTo(0.25);

    expect(editor.selectedTrackId).toBeNull();
    expect(editor.splitAtPlayhead()).toBe(false);
    expect(clipIds(editor, ids[0])).toHaveLength(1);
  });
});
