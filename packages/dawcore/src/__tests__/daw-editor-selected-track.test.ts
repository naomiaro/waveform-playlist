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
    editor._currentTime = 0.25;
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
    editor._currentTime = 0.25;

    expect(editor.selectedTrackId).toBeNull();
    expect(editor.splitAtPlayhead()).toBe(false);
    expect(clipIds(editor, ids[0])).toHaveLength(1);
  });
});
