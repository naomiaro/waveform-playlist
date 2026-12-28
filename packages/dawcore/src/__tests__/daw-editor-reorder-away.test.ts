/**
 * #992: a `<daw-track>` the page moves while the editor is out of the page,
 * or in the task that takes it out, is a reorder request as one moved in the
 * page is: placed after the track of the `<daw-track>` before it, one undo
 * step. An order the arrangement got otherwise is not the page's move.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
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

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

async function mount(names = 'ABC') {
  const editor: any = await mountEditor({ before: (e) => stubPeakPipeline(e) });
  const els: Record<string, any> = {};
  for (const name of names) {
    els[name] = await appendTrackElement(editor, { name, midi: { notes: NOTES } });
  }
  return { editor, els };
}

const order = (editor: any): string =>
  editor._arrangement
    .getTracks()
    .map((t: { name: string }) => t.name)
    .join('');

describe('<daw-editor>: a <daw-track> moved while the editor is out of the page (#992)', () => {
  it('reorders the track at once, as one undo step, and keeps it when the editor is back', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.insertBefore(els.C, els.A);
    await tick();
    expect(order(editor)).toBe('CAB');

    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('CAB');
    editor.undo();
    expect(order(editor)).toBe('ABC');
    expect(editor.canUndo).toBe(false);
    editor.redo();
    expect(order(editor)).toBe('CAB');
  });

  it('a move and the reconnect in one task: the order is the new one when the editor connects', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.insertBefore(els.C, els.A);
    document.body.append(editor);
    expect(order(editor)).toBe('CAB');
    await tick(2);
    editor.undo();
    expect(order(editor)).toBe('ABC');
    expect(editor.canUndo).toBe(false);
  });

  it('a move just before the editor is reparented in the same task', async () => {
    const { editor, els } = await mount();
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    const parent = document.body.appendChild(document.createElement('div'));
    editor.insertBefore(els.C, els.A);
    parent.append(editor);
    await tick(2);
    expect(order(editor)).toBe('CAB');
    expect(removed).not.toHaveBeenCalled();
    editor.undo();
    expect(order(editor)).toBe('ABC');
    expect(editor.canUndo).toBe(false);
  });

  it('a move just before the editor is taken out for longer', async () => {
    const { editor, els } = await mount();
    editor.insertBefore(els.C, els.A);
    editor.remove();
    await tick(2);
    expect(order(editor)).toBe('CAB');
  });

  it('the observer works as before once the editor is back, and after a second trip', async () => {
    const { editor, els } = await mount();
    for (let i = 0; i < 2; i++) {
      editor.remove();
      document.body.append(editor);
      await tick(2);
    }
    editor.insertBefore(els.C, els.A);
    await tick();
    expect(order(editor)).toBe('CAB');
    editor.undo();
    expect(editor.canUndo).toBe(false);
    els.B.remove();
    await tick();
    expect(order(editor)).toBe('AC');
  });

  it('a reorder of the arrangement and its Undo are not the page’s: the DOM order does not win', async () => {
    const { editor, els } = await mount();
    editor.reorderTrack(els.C.trackId, 0);
    editor.remove();
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('CAB');

    editor.remove();
    editor.undo();
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('ABC');
    expect(editor.canUndo).toBe(false);
    expect(editor.canRedo).toBe(true);
  });

  it('an Undo of a move made out of the page stays undone when the editor is back', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.insertBefore(els.C, els.A);
    await tick();
    editor.undo();
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('ABC');
    expect(editor.canRedo).toBe(true);
  });

  it('only the moved track is placed: tracks with no element stay where they are', async () => {
    const { editor, els } = await mount('AB');
    const x = await editor.addTrack({ name: 'X', midi: { notes: NOTES } });
    editor.reorderTrack(x, 1);
    expect(order(editor)).toBe('AXB');
    editor.remove();
    editor.insertBefore(els.B, els.A);
    document.body.append(editor);
    await tick(2);
    // Read from the DOM order alone, A could as well be the one that moved (XBA).
    expect(order(editor)).toBe('BAX');
  });

  it('an element taken out and put back elsewhere in later tasks keeps its track and moves it', async () => {
    const { editor, els } = await mount();
    editor.remove();
    els.C.remove();
    await tick();
    editor.insertBefore(els.C, els.A);
    await tick();
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('CAB');
  });

  it('a track removed, one added and one moved out of the page, all at once', async () => {
    const { editor, els } = await mount();
    editor.remove();
    els.B.remove();
    editor.insertBefore(els.C, els.A);
    const added = els.A.cloneNode(false);
    added.setAttribute('name', 'N');
    added.setAttribute('kind', 'midi');
    editor.insertBefore(added, els.A);
    document.body.append(editor);
    // A fresh adapter lets the new track enter.
    editor.adapter = makeFakeAdapter().adapter;
    await vi.waitFor(() => expect(order(editor)).toBe('CNA'));
    // The move is the one step (the removal and the new track make none).
    editor.undo();
    expect(editor.canUndo).toBe(false);
  });

  it('a track inside a moved wrapper is placed too', async () => {
    const { editor, els } = await mount();
    const wrapper = document.createElement('div');
    editor.append(wrapper);
    wrapper.append(els.B, els.C);
    await tick();
    editor.remove();
    editor.insertBefore(wrapper, els.A);
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('BCA');
  });

  it('an editor.removeTrack() the page undid in the same task, before a reparent, is no edit later', async () => {
    const { editor, els } = await mount();
    editor.removeTrack(els.C.trackId);
    editor.insertBefore(els.C, els.A);
    editor.remove();
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('CAB');
    editor._arrangement.clearHistory();
    els.C.remove(); // the page's removal: for good
    await tick();
    expect(editor.canUndo).toBe(false);
  });

  it('a track moved and then taken out by editor.removeTrack(), before a disconnect, is one undoable edit', async () => {
    const { editor, els } = await mount();
    editor.insertBefore(els.C, els.A);
    editor.removeTrack(els.C.trackId);
    editor.remove();
    await tick(2);
    document.body.append(editor);
    await tick(2);
    expect(order(editor)).toBe('AB');
    editor.undo();
    expect(order(editor)).toBe('ABC');
    expect(editor.canUndo).toBe(false);
  });

  it('a clip moved and then taken out by editor.removeClip(), before a disconnect, is one undoable edit', async () => {
    const { editor, els } = await mount();
    const clip = els.A.querySelector('daw-midi-clip');
    els.A.append(clip);
    editor.removeClip(clip.clipId);
    editor.remove();
    await tick(2);
    editor.arrangement.clearHistory();
    document.body.append(editor);
    await tick(2);
    expect(editor.arrangement.getTracks()[0].clips).toHaveLength(0);
    editor.undo();
    expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);
  });

  it('the element of a track an Undo brought back is put back without a reorder, as in the page', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.removeTrack(els.C.trackId);
    editor.undo();
    expect(order(editor)).toBe('ABC');
    editor.insertBefore(els.C, els.A);
    await tick();
    expect(order(editor)).toBe('ABC');
    expect(editor.canRedo).toBe(true);
  });

  it('joins a transaction the app has open', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.arrangement.beginTransaction();
    editor.insertBefore(els.C, els.A);
    document.body.append(editor);
    expect(order(editor)).toBe('CAB');
    expect(editor.arrangement.inTransaction).toBe(true);
    editor.arrangement.abortTransaction();
    expect(order(editor)).toBe('ABC');
  });

  it.each([
    ['its <daw-track>', false],
    ['a wrapper', true],
  ])(
    'a <daw-midi-clip> that comes back inside %s while the editor is out is the page’s',
    async (_, wrapped) => {
      const { editor, els } = await mount();
      const clip = els.A.querySelector('daw-midi-clip');
      editor.removeClip(clip.clipId);
      editor.remove();
      await tick();
      els.A.remove();
      await tick();
      els.A.append(clip);
      const wrapper = document.createElement('div');
      wrapper.append(els.A);
      editor.prepend(wrapped ? wrapper : els.A);
      await tick();
      document.body.append(editor);
      await tick(3);
      expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);
      editor.arrangement.clearHistory();
      clip.remove();
      await tick(2);
      expect(editor.arrangement.getTracks()[0].clips).toHaveLength(0);
      expect(editor.canUndo).toBe(false);
    }
  );

  it('an element with the trackId of a track that is no <daw-track> is no move', async () => {
    const { editor, els } = await mount();
    editor.remove();
    editor.reorderTrack(els.C.trackId, 0);
    const controls: any = document.createElement('daw-track-controls');
    controls.trackId = els.C.trackId;
    editor.append(controls);
    await tick();
    expect(order(editor)).toBe('CAB');
  });

  it('one child observer serves every connection', async () => {
    const { editor } = await mount();
    const observer = editor._childObserver;
    editor.remove();
    document.body.append(editor);
    await tick(2);
    expect(editor._childObserver).toBe(observer);
  });

  it('an editor inside another one is out of the page: an element put back in a later task keeps its track', async () => {
    const { editor, els } = await mount();
    const outer = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    outer.append(editor);
    await tick(2);
    els.C.remove();
    await tick();
    expect(order(editor)).toBe('ABC');
    editor.insertBefore(els.C, els.A);
    await tick();
    expect(order(editor)).toBe('CAB');
  });

  describe.each([
    ['in the same task, before a reparent', false],
    ['while the editor is out of the page', true],
  ])('a <daw-midi-clip> removeClip() took out and the page put back %s', (_, detached) => {
    it('is the page’s to remove later: no undo step', async () => {
      const { editor, els } = await mount();
      const clip = els.A.querySelector('daw-midi-clip');
      editor.removeClip(clip.clipId);
      if (detached) {
        editor.remove();
        await tick();
      }
      els.A.append(clip);
      if (!detached) editor.remove();
      document.body.append(editor);
      await tick(3);
      editor.arrangement.clearHistory();
      clip.remove();
      await tick();
      expect(editor.arrangement.getTracks()[0].clips).toHaveLength(0);
      expect(editor.canUndo).toBe(false);
    });
  });

  describe('while the app’s arrangement is played (the elements declare the own one)', () => {
    const tracksOf = (arrangement: any): string =>
      arrangement
        .getTracks()
        .map((t: { name: string }) => t.name)
        .join('');
    /** The own tracks under new ids: one sharing an id is refused. */
    const copyOf = (own: Arrangement) =>
      own.getTracks().map((t) => ({
        ...t,
        id: crypto.randomUUID(),
        clips: t.clips.map((c) => ({ ...c, id: crypto.randomUUID() })),
      }));

    it.each([
      ['with a copy of the tracks', true],
      ['with none of them', false],
    ])('%s: a move in the page reorders the own arrangement only', async (_, copied) => {
      const { editor, els } = await mount();
      const own = editor.arrangement;
      const handedIn = createArrangement({ tracks: copied ? copyOf(own) : [] });
      const before = tracksOf(handedIn);
      editor.arrangement = handedIn;
      editor.insertBefore(els.C, els.A);
      await tick();
      expect(tracksOf(handedIn)).toBe(before);
      expect(handedIn.canUndo).toBe(false);
      expect(tracksOf(own)).toBe('CAB');
      editor.arrangement = null;
      expect(order(editor)).toBe('CAB');
      editor.undo();
      expect(order(editor)).toBe('ABC');
    });

    it('a swap before the move’s record is delivered', async () => {
      const { editor, els } = await mount();
      const own = editor.arrangement;
      const handedIn = createArrangement({ tracks: copyOf(own) });
      editor.insertBefore(els.C, els.A);
      editor.arrangement = handedIn;
      await tick();
      expect(tracksOf(handedIn)).toBe('ABC');
      expect(tracksOf(own)).toBe('CAB');
    });

    it('a move while the editor is out of the page too', async () => {
      const { editor, els } = await mount();
      const own = editor.arrangement;
      const handedIn = createArrangement({ tracks: copyOf(own) });
      editor.arrangement = handedIn;
      editor.remove();
      editor.insertBefore(els.C, els.A);
      document.body.append(editor);
      await tick(2);
      expect(tracksOf(handedIn)).toBe('ABC');
      expect(tracksOf(own)).toBe('CAB');
    });
  });

  it('a handed-in arrangement without the tracks is left alone', async () => {
    const { editor, els } = await mount();
    const other = createArrangement({ tracks: [] });
    editor.arrangement = other;
    editor.remove();
    editor.insertBefore(els.C, els.A);
    document.body.append(editor);
    await tick(2);
    expect(other.canUndo).toBe(false);
    expect(other.getTracks()).toEqual([]);
  });
});
