/**
 * #1243: the arrangement owns the undo history and outlives its engine
 * (engine CLAUDE.md), and React's Undo works on it with or without an engine.
 * `<daw-editor>`'s `undo()`, `redo()`, `canUndo` and `canRedo` do the same:
 * before the first adapter, and after a reparent that let the adapter go.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

type Editor = HTMLElement & {
  arrangement: Arrangement | null;
  engine: unknown;
  canUndo: boolean;
  canRedo: boolean;
  undo(): void;
  redo(): void;
  removeTrack(trackId: string): void;
};

const names = (a: Arrangement) => a.getTracks().map((t) => t.name);

describe('<daw-editor> undo and redo without an engine (#1243)', () => {
  it('undoes and redoes a handed-in arrangement before any adapter is set', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const a = createArrangement({
      tracks: [createTrack({ name: 'A', clips: [] }), createTrack({ name: 'B', clips: [] })],
    });
    a.removeTrack(a.getTracks()[1].id);
    expect(a.canUndo).toBe(true);
    const editor = (await mountEditor({
      adapter: null,
      before: (el) => {
        (el as unknown as Editor).arrangement = a;
      },
    })) as unknown as Editor;
    expect(editor.engine).toBeNull();
    expect(editor.canUndo).toBe(true);
    expect(editor.canRedo).toBe(false);

    editor.undo();
    expect(names(a)).toEqual(['A', 'B']);
    expect(editor.canUndo).toBe(false);
    expect(editor.canRedo).toBe(true);

    editor.redo();
    expect(names(a)).toEqual(['A']);
    expect(editor.canUndo).toBe(true);
    expect(editor.canRedo).toBe(false);
    expect(warn.mock.calls.filter(([m]) => /engine not ready/.test(String(m)))).toEqual([]);
  });

  it('after a reparent with no new adapter, canUndo and undo() follow the arrangement', async () => {
    const editor = (await mountEditor({
      html: '<daw-track name="Keys" kind="midi"><daw-midi-clip duration="1"></daw-midi-clip></daw-track>',
    })) as unknown as Editor;
    const a = editor.arrangement!;
    editor.removeTrack(a.getTracks()[0].id);
    await tick(3);
    expect(names(a)).toEqual([]);
    editor.remove();
    document.body.appendChild(editor);
    await tick(2);
    expect(editor.engine).toBeNull();
    expect(a.canUndo).toBe(true);
    expect(editor.canUndo).toBe(true);

    editor.undo();
    expect(names(a)).toEqual(['Keys']);
    expect(editor.canRedo).toBe(true);
  });
});
