// What the Play button and Space play in <daw-editor>, at the adapter: the
// highlighted selection, else from the cursor (core's `selectionOrCursorPlay`,
// the React editor's too).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function setup() {
  const { adapter } = makeFakeAdapter();
  const editor = await mountEditor({
    adapter,
    html: `<daw-annotation-track>
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
    </daw-annotation-track>
    <daw-keyboard-shortcuts playback></daw-keyboard-shortcuts>`,
  });
  editor.id = 'play-selection-editor';
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const transport = document.createElement('daw-transport');
  transport.setAttribute('for', editor.id);
  transport.innerHTML = '<daw-play-pause-button></daw-play-pause-button>';
  document.body.appendChild(transport);
  const button = transport.querySelector('daw-play-pause-button')!;
  await button.updateComplete;
  const plays = () =>
    (adapter.play as ReturnType<typeof vi.fn>).mock.calls as [number, number | undefined][];
  return {
    editor,
    track: editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement,
    plays,
    lastPlay: () => plays()[plays().length - 1],
    /** The playhead has reached `time`. */
    at: (time: number) => (adapter.seek as (t: number) => void)(time),
    press: {
      'the Play button': () => button.shadowRoot!.querySelector('button')!.click(),
      Space: () =>
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', code: 'Space', bubbles: true, composed: true })
        ),
      'togglePlayPause()': () => editor.togglePlayPause(),
    } as Record<string, () => void>,
  };
}

const engineOf = (editor: DawEditorElement) =>
  (
    editor as unknown as {
      _engine: { setLoopRegion(a: number, b: number): void; setLoopEnabled(on: boolean): void };
    }
  )._engine;

const PRESSES = ['the Play button', 'Space', 'togglePlayPause()'];

describe.each(PRESSES)('daw-editor with 3 to 5 s highlighted: %s', (name) => {
  it.each([
    ['before it', 1, [3, 5]],
    ['inside it', 4, [4, 5]],
    ['at its end', 5, [3, 5]],
  ])('the cursor %s', async (_name, cursor, expected) => {
    const { editor, plays, press } = await setup();
    editor.setSelection(3, 5);
    editor.seekTo(cursor);

    press[name]();
    await tick(2);

    expect(plays()).toEqual([expected]);
    editor.stop();
    expect(editor.currentTime).toBe(3);
  });

  it('pauses while playing', async () => {
    const { editor, plays, press } = await setup();
    editor.setSelection(3, 5);
    press[name]();
    await tick(2);
    press[name]();
    await tick(2);
    expect(editor.isPaused).toBe(true);
    expect(plays()).toHaveLength(1);
  });
});

describe('daw-editor: togglePlayPause() and the highlighted selection', () => {
  it('paused inside it, plays on to its end, and a Stop returns to its start', async () => {
    const { editor, lastPlay, at } = await setup();
    editor.setSelection(3, 5);
    await editor.play(3, 5);
    at(3.5);
    editor.pause();
    const paused = editor.currentTime;
    expect(paused).toBe(3.5);

    editor.togglePlayPause();
    await tick(2);

    expect(lastPlay()).toEqual([3.5, 5]);
    editor.stop();
    expect(editor.currentTime).toBe(3);
  });

  it('plays from the cursor with no end while looping is on', async () => {
    const { editor, plays } = await setup();
    editor.setSelection(3, 5);
    engineOf(editor).setLoopRegion(3, 5);
    engineOf(editor).setLoopEnabled(true);
    editor.seekTo(1);

    editor.togglePlayPause();
    await tick(2);

    expect(plays()).toEqual([[1, undefined]]);
  });

  it('plays from the cursor with no end for a collapsed selection', async () => {
    const { editor, plays } = await setup();
    editor.setSelection(4, 4);
    editor.togglePlayPause();
    await tick(2);
    expect(plays()).toEqual([[4, undefined]]);
  });

  it('wins over a paused play of an annotation', async () => {
    const { editor, track, lastPlay, at } = await setup();
    editor.setSelection(8, 9);
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    at(3);
    editor.pause();

    editor.togglePlayPause();
    await tick(2);

    expect(lastPlay()).toEqual([8, 9]);
  });

  it('a paused play of an annotation is carried on with nothing highlighted', async () => {
    const { editor, track, lastPlay, at } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    at(3);
    editor.pause();

    editor.togglePlayPause();
    await tick(2);

    expect(lastPlay()).toEqual([3, 6]);
  });

  it('a continuous-play track changes nothing: the selection keeps its end', async () => {
    const { editor, track, plays } = await setup();
    track.continuousPlay = true;
    editor.setSelection(2, 6);
    editor.togglePlayPause();
    await tick(2);
    expect(plays()).toEqual([[2, 6]]);
  });

  it('during a take it pauses the take and does not play the selection', async () => {
    const { editor, plays } = await setup();
    editor.setSelection(3, 5);
    vi.spyOn(editor, 'isRecording', 'get').mockReturnValue(true);
    const pauseTake = vi.spyOn(editor, 'togglePauseRecording').mockImplementation(() => {});

    editor.togglePlayPause();
    await tick(2);

    expect(pauseTake).toHaveBeenCalledTimes(1);
    expect(plays()).toEqual([]);
  });

  it('before the first ready it plays nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, plays } = await setup();
    editor.setSelection(3, 5);
    editor.seekTo(1);
    vi.spyOn(editor, 'canPlay', 'get').mockReturnValue(false);

    editor.togglePlayPause();
    await tick(2);

    expect(plays()).toEqual([]);
    expect(editor.currentTime).toBe(1);
  });
});

describe('daw-editor: play() with a selection highlighted', () => {
  it('with no arguments plays from the cursor with no end', async () => {
    const { editor, plays } = await setup();
    editor.setSelection(3, 5);
    await editor.play();
    expect(plays()).toEqual([[3, undefined]]);
  });
});
