import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { appendTrackElement, mountEditor, stubTrackRowRects, tick } from './helpers/editor-harness';
import { trackControlHostOf, type TrackControlHost } from '../interactions/track-control-host';

// The internal channel the track-control elements follow: the editor calls
// its listeners from the owners (every arrangement delivery, a swap, a
// waiting track's declaration), also when it is out of the page.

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

const cleanups: (() => void)[] = [];
afterEach(() => {
  cleanups.splice(0).forEach((stop) => stop());
  document.body.querySelectorAll('daw-editor').forEach((el) => el.remove());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

function hostOf(editor: Editor): TrackControlHost {
  const host = trackControlHostOf(editor);
  if (!host || host === 'undefined-yet') throw new Error('no host');
  return host;
}

function listen(editor: Editor, listener = vi.fn()) {
  cleanups.push(hostOf(editor)._subscribeTrackControls(listener));
  return listener;
}

async function editorWithTrack(name = 'Kick'): Promise<{ editor: Editor; id: string }> {
  const editor: Editor = await mountEditor();
  const trackEl = await appendTrackElement(editor, { name, midi: { notes: NOTES } });
  editor.engine.clearHistory();
  return { editor, id: trackEl.trackId };
}

describe('trackControlHostOf', () => {
  it('the host for a defined <daw-editor>, null for another element', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    expect(trackControlHostOf(editor)).toBe(editor);
    expect(trackControlHostOf(document.createElement('div'))).toBeNull();
    expect(trackControlHostOf(null)).toBeNull();
  });
});

describe('the track-control channel', () => {
  it('notifies on a mixer change and on its undo', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    editor.updateTrack(id, { volume: 0.4 });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(0.4);
    listener.mockClear();
    editor.engine.undo();
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(1);
  });

  it('notifies on a rename', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    editor.updateTrack(id, { name: 'Snare' });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.name).toBe('Snare');
  });

  it('notifies when a take starts on the track', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    editor._arrangement.setTrackRecording(id, true);
    expect(listener).toHaveBeenCalled();
    const state = hostOf(editor)._trackControlState(id);
    expect(state?.recording).toBe(true);
    expect(state?.mix.muted).toBe(true);
  });

  it("notifies when a waiting track's declaration changes", async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const trackEl = document.createElement('daw-track') as Editor;
    trackEl.setAttribute('name', 'W');
    trackEl.setAttribute('kind', 'midi');
    editor.appendChild(trackEl);
    await tick(2);
    const id: string = trackEl.trackId;
    const listener = listen(editor);

    editor.updateTrack(id, { pan: -0.5 });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.pan).toBe(-0.5);

    listener.mockClear();
    trackEl.volume = 0.2;
    await trackEl.updateComplete;
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(0.2);
  });

  it('notifies on an arrangement swap', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    const own = editor.arrangement;
    editor.arrangement = createArrangement({
      tracks: [{ ...createTrack({ name: 'O', kind: 'midi', clips: [] }), id: 'other-1' }],
    });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)).toBeNull();
    expect(hostOf(editor)._trackControlState('other-1')?.name).toBe('O');

    listener.mockClear();
    editor.arrangement = own;
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.name).toBe('Kick');
  });

  it('after a swap, a change on the arrangement now played notifies', async () => {
    const { editor } = await editorWithTrack();
    const listener = listen(editor);
    const handed = createArrangement({
      tracks: [{ ...createTrack({ name: 'O', kind: 'midi', clips: [] }), id: 'other-1' }],
    });
    editor.arrangement = handed;
    listener.mockClear();
    handed.setTrackVolume('other-1', 0.3);
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState('other-1')?.mix.volume).toBe(0.3);
  });

  it('notifies when a waiting track with no element changes', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    const added = editor.addTrack({ name: 'Late', midi: { notes: NOTES } });
    added.catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    const listener = listen(editor);
    editor.updateTrack(id, { volume: 0.4 });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(0.4);
  });

  it('a handed-in arrangement that holds a page track id: the state is the track played', async () => {
    const { editor, id } = await editorWithTrack();
    const handed = createArrangement({ tracks: editor.arrangement.getTracks() });
    handed.setTrackVolume(id, 0.2);
    editor.arrangement = handed;
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(0.2);
  });

  it('notifies on a detached editor', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    editor.remove();
    listener.mockClear();
    editor.updateTrack(id, { volume: 0.25 });
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.mix.volume).toBe(0.25);
  });

  it('null for a removed track, back after undo', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = listen(editor);
    editor.removeTrack(id);
    await vi.waitFor(() => expect(hostOf(editor)._trackControlState(id)).toBeNull());
    expect(listener).toHaveBeenCalled();
    listener.mockClear();
    editor.engine.undo();
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)?.name).toBe('Kick');
  });

  it('notifies when a waiting track is removed', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    editor.addTrack({ name: 'Late', midi: { notes: NOTES } }).catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    const listener = listen(editor);
    editor.removeTrack(id);
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)).toBeNull();
  });

  it('notifies when a disconnect drops a waiting addTrack', async () => {
    const editor: Editor = await mountEditor({ adapter: null });
    editor.addTrack({ name: 'Late', midi: { notes: NOTES } }).catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    const listener = listen(editor);
    editor.remove();
    expect(listener).toHaveBeenCalled();
    expect(hostOf(editor)._trackControlState(id)).toBeNull();
  });

  it('null for an id the editor neither holds nor waits for', async () => {
    const { editor } = await editorWithTrack();
    expect(hostOf(editor)._trackControlState('nope')).toBeNull();
  });

  it('unsubscribe stops the calls', async () => {
    const { editor, id } = await editorWithTrack();
    const listener = vi.fn();
    const stop = hostOf(editor)._subscribeTrackControls(listener);
    stop();
    editor.updateTrack(id, { volume: 0.4 });
    expect(listener).not.toHaveBeenCalled();
  });

  it('a throwing listener is warned once and the others still run', async () => {
    const { editor, id } = await editorWithTrack();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    listen(
      editor,
      vi.fn(() => {
        throw new Error('boom');
      })
    );
    const other = listen(editor);
    editor.updateTrack(id, { volume: 0.4 });
    editor.updateTrack(id, { volume: 0.3 });
    expect(other).toHaveBeenCalledTimes(2);
    const warnings = warn.mock.calls.filter((c) => /boom/.test(String(c[0])));
    expect(warnings).toHaveLength(1);
  });
});

describe('position, the reorder flag and the drag (#484)', () => {
  // The editor's rows have a box (a grab on a row without one is refused).
  beforeEach(() => stubTrackRowRects());
  async function editorWithTwo(): Promise<{ editor: Editor; ids: string[] }> {
    const editor: Editor = await mountEditor();
    const a = await appendTrackElement(editor, { name: 'A', midi: { notes: NOTES } });
    const b = await appendTrackElement(editor, { name: 'B', midi: { notes: NOTES } });
    await editor.updateComplete;
    return { editor, ids: [a.trackId, b.trackId] };
  }

  const down = (clientY: number) => new PointerEvent('pointerdown', { pointerId: 1, clientY });

  function gripIn(editor: Editor): HTMLElement {
    const grip = document.createElement('button');
    editor.shadowRoot.appendChild(grip);
    return grip;
  }

  it('_trackPosition: the index in the arrangement played and its length; -1 while waiting', async () => {
    const { editor, ids } = await editorWithTwo();
    expect(hostOf(editor)._trackPosition(ids[1])).toEqual({ index: 1, count: 2 });
    const added: Promise<string> = editor.addTrack({ name: 'Late', midi: { notes: NOTES } });
    const waiting = editor.tracks.find((t: { name: string }) => t.name === 'Late').trackId;
    expect(hostOf(editor)._trackPosition(waiting)).toEqual({ index: -1, count: 2 });
    await added;
  });

  it('trackReordering notifies the controls once per change, from the property or the attribute', async () => {
    const { editor } = await editorWithTwo();
    const listener = listen(editor);
    editor.trackReordering = true;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(hostOf(editor).trackReordering).toBe(true);
    editor.setAttribute('track-reordering', '');
    expect(listener).toHaveBeenCalledTimes(1);
    editor.removeAttribute('track-reordering');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(editor.trackReordering).toBe(false);
    editor.setAttribute('track-reordering', '');
    expect(listener).toHaveBeenCalledTimes(3);
    expect(editor.trackReordering).toBe(true);
  });

  it('trackReordering coerces to a boolean: 1 and "yes" after true notify nothing and read true', async () => {
    const { editor } = await editorWithTwo();
    editor.trackReordering = true;
    const listener = listen(editor);
    const update = vi.spyOn(editor, 'requestUpdate');
    editor.trackReordering = 1;
    editor.trackReordering = 'yes';
    expect(listener).not.toHaveBeenCalled();
    expect(update).not.toHaveBeenCalled();
    expect(editor.trackReordering).toBe(true);
    editor.trackReordering = 0;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(editor.trackReordering).toBe(false);
    editor.trackReordering = '';
    editor.trackReordering = null;
    editor.trackReordering = undefined;
    expect(listener).toHaveBeenCalledTimes(1);
    expect(editor.trackReordering).toBe(false);
  });

  it('_beginTrackReorder does nothing while reordering is off', async () => {
    const { editor, ids } = await editorWithTwo();
    hostOf(editor)._beginTrackReorder(ids[0], down(10), gripIn(editor));
    expect(editor._trackReorderDrag.isActive).toBe(false);
  });

  it('_beginTrackReorder does nothing on a disconnected editor', async () => {
    const { editor, ids } = await editorWithTwo();
    editor.trackReordering = true;
    await editor.updateComplete;
    const grip = gripIn(editor);
    editor.remove();
    hostOf(editor)._beginTrackReorder(ids[0], down(10), grip);
    expect(editor._trackReorderDrag.isActive).toBe(false);
  });

  it('turning trackReordering off mid-drag cancels the drag and clears the rows', async () => {
    const { editor, ids } = await editorWithTwo();
    editor.trackReordering = true;
    await editor.updateComplete;
    const grip = gripIn(editor);
    hostOf(editor)._beginTrackReorder(ids[0], down(10), grip);
    expect(editor._trackReorderDrag.isActive).toBe(true);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 40 }));
    const rows = [...editor.shadowRoot.querySelectorAll('daw-track-controls')] as HTMLElement[];
    expect(rows[0].style.transform).not.toBe('');
    editor.trackReordering = false;
    expect(editor._trackReorderDrag.isActive).toBe(false);
    expect(rows.map((r) => r.style.transform)).toEqual(['', '']);
  });

  it('_cancelTrackReorderFrom ends only the drag that grip started', async () => {
    const { editor, ids } = await editorWithTwo();
    editor.trackReordering = true;
    await editor.updateComplete;
    const grip = gripIn(editor);
    hostOf(editor)._beginTrackReorder(ids[0], down(10), grip);
    hostOf(editor)._cancelTrackReorderFrom(gripIn(editor));
    expect(editor._trackReorderDrag.isActive).toBe(true);
    hostOf(editor)._cancelTrackReorderFrom(grip);
    expect(editor._trackReorderDrag.isActive).toBe(false);
  });
});
