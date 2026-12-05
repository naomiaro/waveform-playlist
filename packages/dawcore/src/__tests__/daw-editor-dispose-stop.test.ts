// #726 ruling 11: an editor that disposes an engine which was playing or
// paused sends `daw-stop`, and `isPlaying` and `isPaused` become false.
import { describe, it, expect, beforeAll, afterEach, vi, type Mock } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function editorWithTrack() {
  const fake = makeFakeAdapter();
  const editor = await mountEditor({ adapter: fake.adapter });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const stops: Event[] = [];
  editor.addEventListener('daw-stop', (e) => stops.push(e));
  return { editor, adapter: fake.adapter, stops };
}

function expectStopped(editor: DawEditorElement) {
  expect(editor.isPlaying).toBe(false);
  expect(editor.isPaused).toBe(false);
}

describe('daw-editor: disposing a playing or paused engine sends daw-stop (#726)', () => {
  it('removed while playing: one daw-stop, the audio stopped before the adapter goes', async () => {
    const { editor, adapter, stops } = await editorWithTrack();
    await editor.play(1);
    expect(editor.isPlaying).toBe(true);
    editor.remove();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
    const stop = adapter.stop as Mock;
    const dispose = adapter.dispose as Mock;
    expect(stop).toHaveBeenCalled();
    const stopCalls = stop.mock.invocationCallOrder;
    expect(stopCalls[stopCalls.length - 1]).toBeLessThan(dispose.mock.invocationCallOrder[0]);
  });

  it('removed while playing with an adapter whose stop throws: still one daw-stop, isPlaying false', async () => {
    const { editor, adapter, stops } = await editorWithTrack();
    await editor.play(1);
    (adapter.stop as Mock).mockImplementation(() => {
      throw new Error('the transport refused to stop');
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.remove();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
    // The disconnect reports the throw and lets go of the engine.
    expect(warn.mock.calls.map((call) => String(call[0]))).toContainEqual(
      expect.stringContaining('the transport refused to stop')
    );
    expect(editor.engine).toBeNull();
  });

  it('moved while playing (remove, then append): one daw-stop', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.remove();
    document.body.append(editor);
    await tick(2);
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });

  it('removed while paused: one daw-stop, isPaused false', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.pause();
    expect(editor.isPaused).toBe(true);
    editor.remove();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });

  it('moved while paused: one daw-stop', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.pause();
    editor.remove();
    document.body.append(editor);
    await tick(2);
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });

  // A move of a connected element in one call (`append`, `insertBefore`,
  // `moveBefore` of an element already in the page) runs the reactions after
  // the insertion: `disconnectedCallback` runs while `isConnected` is true.
  // happy-dom runs it before the insertion, so the order is called directly.
  it.each([
    ['playing', false],
    ['paused', true],
  ])(
    'moved in one call while %s (disconnect runs while connected): one daw-stop, stopped inside it',
    async (_label, pause) => {
      const { editor, stops } = await editorWithTrack();
      const seen: Array<[boolean, boolean]> = [];
      editor.addEventListener('daw-stop', () => seen.push([editor.isPlaying, editor.isPaused]));
      await editor.play(1);
      if (pause) editor.pause();
      editor.disconnectedCallback();
      editor.connectedCallback();
      await tick(2);
      expect(stops).toHaveLength(1);
      expect(seen).toEqual([[false, false]]);
    }
  );

  it('removed after a stop: the stop announced already, the removal sends nothing', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.stop();
    expect(stops).toHaveLength(1);
    editor.remove();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });

  it('removed before any play: nothing is sent', async () => {
    const { editor, stops } = await editorWithTrack();
    editor.remove();
    expect(stops).toHaveLength(0);
    expectStopped(editor);
  });

  it('an arrangement handed in while paused: one daw-stop, isPaused false', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.pause();
    editor.arrangement = createArrangement();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });

  it('an arrangement handed in while playing: one daw-stop', async () => {
    const { editor, stops } = await editorWithTrack();
    await editor.play(1);
    editor.arrangement = createArrangement();
    expect(stops).toHaveLength(1);
    expectStopped(editor);
  });
});
