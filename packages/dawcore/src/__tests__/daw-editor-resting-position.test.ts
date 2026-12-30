/**
 * The engine's position while nothing plays (#1296): `<daw-editor>` keeps its
 * adapter when it is given another arrangement, and the adapter is still where
 * the last arrangement left it.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, settle } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('<daw-editor>: the position after it is given another arrangement (#1296)', () => {
  it('the engine is where the cursor is, also after a pause that pauses nothing', async () => {
    const { adapter } = makeFakeAdapter();
    const editor = await mountEditor({ adapter });
    editor.seekTo(9);
    expect(editor.engine!.getCurrentTime()).toBe(9);

    editor.arrangement = createArrangement();
    await settle(editor);
    const engine = editor.engine!;
    expect(editor.currentTime).toBe(0);
    expect(engine.getCurrentTime()).toBe(0);
    // The transport may be another editor's too, so the swap does not move it.
    expect(adapter.seek).toHaveBeenCalledTimes(1);

    engine.pause();
    expect(engine.getState().currentTime).toBe(0);
    expect(editor.currentTime).toBe(0);
  });
});
