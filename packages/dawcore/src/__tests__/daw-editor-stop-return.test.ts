// #726 ruling 10: a cursor move while paused (a click, the rewind shortcut,
// seekTo) moves where Stop returns to; Stop then leaves the cursor there.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function pausedEditor(): Promise<{
  editor: DawEditorElement;
  adapter: ReturnType<typeof makeFakeAdapter>['adapter'];
}> {
  const fake = makeFakeAdapter();
  const editor = await mountEditor({ adapter: fake.adapter });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  await editor.play(2);
  // The fake adapter's clock is where it was last sought: 2, then 5.
  (fake.adapter.seek as (time: number) => void)(5);
  editor.pause();
  expect(editor.isPaused).toBe(true);
  expect(editor.currentTime).toBe(5);
  return { editor, adapter: fake.adapter };
}

describe('daw-editor: Stop after a cursor move while paused (#726)', () => {
  it('seekTo while paused: Stop leaves the cursor where it was moved', async () => {
    const { editor } = await pausedEditor();
    editor.seekTo(8);
    editor.stop();
    expect(editor.currentTime).toBe(8);
    expect(editor.engine!.getCurrentTime()).toBe(8);
  });

  it('the pointer seek while paused: Stop leaves the cursor at the click', async () => {
    const { editor } = await pausedEditor();
    editor._seek(7);
    editor.stop();
    expect(editor.currentTime).toBe(7);
  });

  it('without a move, Stop after a pause returns to where the play began', async () => {
    const { editor } = await pausedEditor();
    editor.stop();
    expect(editor.currentTime).toBe(2);
  });

  it('a seek while playing leaves where Stop returns to', async () => {
    const fake = makeFakeAdapter();
    const editor = await mountEditor({ adapter: fake.adapter });
    editor.addTrack({ name: 'T', midi: { notes: [] } });
    await editor.ready();
    await editor.play(2);
    editor.seekTo(6);
    // seekTo while playing restarts the play at the new position: Stop
    // returns there, the start of the play that is running.
    editor.stop();
    expect(editor.currentTime).toBe(6);
  });

  it.each([
    ['seekTo', (editor: DawEditorElement) => editor.seekTo(8)],
    ['setSelection', (editor: DawEditorElement) => editor.setSelection(8, 8)],
  ])('a cursor placed at rest with %s stays where it is on Stop (#728)', async (_name, place) => {
    const { editor } = await pausedEditor();
    editor.stop();
    expect(editor.currentTime).toBe(2);
    place(editor);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });

  it('a selection set in the task play() resolves in is what plays, to its end (#728)', async () => {
    const fake = makeFakeAdapter();
    const editor = await mountEditor({ adapter: fake.adapter });
    editor.addTrack({ name: 'T', midi: { notes: [] } });
    await editor.ready();
    await editor.play(1);
    editor.setSelection(3, 5);
    const calls = (fake.adapter.play as ReturnType<typeof vi.fn>).mock.calls;
    expect(calls[calls.length - 1]).toEqual([3, 5]);
    editor.stop();
    expect(editor.currentTime).toBe(3);
  });
});
