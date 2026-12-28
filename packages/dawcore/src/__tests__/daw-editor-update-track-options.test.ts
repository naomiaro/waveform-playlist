import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { appendTrackElement, makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

// editor.updateTrack(id, partial, { gesture }): the mixer fields of the calls
// that share a gesture are one undo step (the arrangement's
// MixerChangeOptions.gesture, #843). A slider element passes its gesture.

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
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

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function editorWithTrack(): Promise<{ editor: any; id: string }> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor = (await mountEditor()) as any;
  const trackEl = await appendTrackElement(editor, { name: 'A', midi: { notes: NOTES } });
  editor.engine.clearHistory();
  return { editor, id: trackEl.trackId };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function mixOf(editor: any, id: string) {
  return editor._arrangement.getMixer().get(id);
}

describe('editor.updateTrack options', () => {
  it('updateTrack calls sharing a gesture are one undo step', async () => {
    const { editor, id } = await editorWithTrack();
    editor.updateTrack(id, { volume: 0.8 }, { gesture: 'g1' });
    editor.updateTrack(id, { volume: 0.6 }, { gesture: 'g1' });
    editor.updateTrack(id, { volume: 0.4 }, { gesture: 'g1' });
    expect(mixOf(editor, id).volume).toBe(0.4);

    editor.engine.undo();
    expect(mixOf(editor, id).volume).toBe(1);
    expect(editor.engine.canUndo).toBe(false);
  });

  it('updateTrack without a gesture is a step per call', async () => {
    const { editor, id } = await editorWithTrack();
    editor.updateTrack(id, { volume: 0.8 });
    editor.updateTrack(id, { volume: 0.6 });

    editor.engine.undo();
    expect(mixOf(editor, id).volume).toBe(0.8);
    editor.engine.undo();
    expect(mixOf(editor, id).volume).toBe(1);
  });

  it('a rename in a gesture call is its own step, undone first', async () => {
    const { editor, id } = await editorWithTrack();
    editor.updateTrack(id, { volume: 0.5, name: 'B' }, { gesture: 'g' });
    expect(editor._arrangement.getTracks()[0].name).toBe('B');

    editor.engine.undo();
    expect(editor._arrangement.getTracks()[0].name).toBe('A');
    expect(mixOf(editor, id).volume).toBe(0.5);

    editor.engine.undo();
    expect(mixOf(editor, id).volume).toBe(1);
  });

  it('an empty name is stored as empty', async () => {
    const { editor, id } = await editorWithTrack();
    editor.updateTrack(id, { name: '' });
    expect(editor._arrangement.getTracks()[0].name).toBe('');
  });

  it('an empty name given to a waiting track with no element enters empty', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = (await mountEditor({ adapter: null })) as any;
    editor.addTrack({ name: 'Late', midi: { notes: NOTES } }).catch(() => {});
    await tick(2);
    const id: string = editor.tracks[0].trackId;
    editor.updateTrack(id, { name: '' });
    expect(editor.tracks[0].name).toBe('');
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(editor._arrangement.getTracks()[0].name).toBe('');
  });

  it('a gesture on a waiting track changes its declaration', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor = (await mountEditor({ adapter: null })) as any;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const trackEl = document.createElement('daw-track') as any;
    trackEl.setAttribute('name', 'W');
    trackEl.setAttribute('kind', 'midi');
    editor.appendChild(trackEl);
    await tick(2);
    const id: string = trackEl.trackId;

    editor.updateTrack(id, { volume: 0.3 }, { gesture: 'g' });
    editor.updateTrack(id, { volume: 0.2 }, { gesture: 'g' });
    expect(trackEl.volume).toBe(0.2);
    expect(editor.tracks.find((t: { trackId: string }) => t.trackId === id).volume).toBe(0.2);

    // It enters with the declared value, and the waiting changes are no step.
    editor.adapter = makeFakeAdapter().adapter;
    await tick(2);
    expect(mixOf(editor, id).volume).toBe(0.2);
    expect(editor.engine.canUndo).toBe(false);
  });
});
