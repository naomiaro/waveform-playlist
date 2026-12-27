// While nothing plays, the cursor, the place a Stop returns to and the selection
// stay on their beats when the tempo changes. While something plays, or waits
// to, `bpm` is ignored with a warning and the arrangement refuses.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  await import('../index');
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function setup() {
  const { adapter } = makeFakeAdapter();
  const seek = adapter.seek as (time: number) => void;
  const play = adapter.play as ReturnType<typeof vi.fn>;
  play.mockImplementation((start: number) => seek(start));
  const editor = await mountEditor({ adapter, html: '' });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  return { editor, seek, play };
}
const cursor = ({ currentTime, engine }: DawEditorElement) => [
  currentTime,
  engine!.getCurrentTime(),
];
const selected = ({ selection, engine }: DawEditorElement) => {
  const { selectionStart, selectionEnd } = engine!.getState();
  return [
    [selection?.start, selection?.end],
    [selectionStart, selectionEnd],
  ];
};
const single = (bpm: number) => ({ tempos: [{ tick: 0, bpm }], meters: [] });

describe('daw-editor: a tempo change at rest', () => {
  it('the stopped cursor stays on its beat, and sends no daw-seek', async () => {
    const { editor, play } = await setup();
    editor.seekTo(4);
    const seeked = vi.fn();
    editor.addEventListener('daw-seek', seeked);
    editor.bpm = 60;
    expect(cursor(editor)).toEqual([8, 8]);
    expect(seeked).not.toHaveBeenCalled();
    await editor.play();
    expect(play.mock.calls[0][0]).toBe(8);
  });

  it('a pause goes on from its beat, and Stop returns to the beat the play began on', async () => {
    const { editor, seek, play } = await setup();
    await editor.play(1);
    seek(3);
    editor.pause();
    editor.arrangement.setMusicalTime(single(60));
    expect(cursor(editor)).toEqual([6, 6]);
    editor.stop();
    expect(cursor(editor)).toEqual([2, 2]);
    await editor.play();
    expect(play.mock.lastCall![0]).toBe(2);
  });

  it.each(['stop', 'pause'] as const)(
    'a change in the engine’s own %s event: the engine is on the beat of the cursor',
    async (how) => {
      const { editor, seek, play } = await setup();
      await editor.play(1);
      seek(3);
      const change = vi.fn(() => editor.arrangement.setMusicalTime(single(60)));
      editor.engine!.on(how, change);
      editor[how]();
      expect(change).toHaveBeenCalledTimes(1);
      const place = how === 'stop' ? 2 : 6;
      expect(cursor(editor)).toEqual([place, place]);
      await editor.play();
      expect(play.mock.lastCall![0]).toBe(place);
    }
  );

  it('the engine’s own Stop after a change at a pause goes straight to that beat', async () => {
    const { editor, seek } = await setup();
    await editor.play(1);
    seek(3);
    editor.pause();
    editor.bpm = 60;
    const engine = editor.engine!;
    const at = vi.fn(() => engine.getCurrentTime());
    engine.on('stop', at);
    engine.stop();
    expect(at.mock.results.map(({ value }) => value)).toEqual([2]);
    expect(cursor(editor)).toEqual([2, 2]);
  });

  it('the selection stays on its beats, here and in the engine', async () => {
    const { editor } = await setup();
    editor.setSelection(4, 5);
    editor.bpm = 60;
    expect(selected(editor)).toEqual([
      [8, 10],
      [8, 10],
    ]);
    expect(cursor(editor)).toEqual([8, 8]);
  });

  it('it is drawn there also with no clip to draw, when the first tempo stays', async () => {
    const { editor } = await setup();
    editor.arrangement.setTracks([]);
    editor.setSelection(4, 5);
    await editor.updateComplete;
    const later = { tick: 1920, bpm: 60 };
    editor.arrangement.setMusicalTime({ tempos: [{ tick: 0, bpm: 120 }, later], meters: [] });
    expect(selected(editor)[0]).toEqual([7, 9]);
    expect(editor.isUpdatePending).toBe(true);
  });

  it('so does the one a cancelled press goes back to', async () => {
    const { editor } = await setup();
    editor.setSelection(4, 5);
    editor._selectionBeforeDrag = { start: 4, end: 5 };
    editor._selectionStartTime = 1;
    editor._selectionEndTime = 2;
    editor.bpm = 60;
    expect(editor._selectionBeforeDrag).toEqual({ start: 8, end: 10 });
    expect(selected(editor)[0]).toEqual([2, 4]);
  });
});

describe('daw-editor: a tempo change is refused', () => {
  it.each([
    ['while it plays', async () => tick(2)],
    ['while a play waits', async () => undefined],
  ])('%s: bpm keeps its value, with a warning', async (_, wait) => {
    const { editor } = await setup();
    editor.engine!.setTempo(120, 0);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const playing = editor.play();
    await wait();
    editor.bpm = 60;
    expect(editor.bpm).toBe(120);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/daw-editor: bpm 60 ignored: .*Pause or stop it first/)
    );
    expect(() => editor.arrangement.setMusicalTime(single(60))).toThrow('Pause or stop it first');
    await playing;
    editor.pause();
    editor.bpm = 60;
    expect(editor.bpm).toBe(60);
  });

  it('a new time signature is no tempo change', async () => {
    const { editor } = await setup();
    await editor.play();
    editor.timeSignature = [3, 4];
    expect(editor.arrangement.musicalTime.meters[0]).toMatchObject({ numerator: 3 });
  });

  it('a bpm that was refused is not the one of the next engine', async () => {
    const { editor } = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await editor.play();
    editor.bpm = 60;
    editor.adapter = makeFakeAdapter().adapter as never;
    await editor.ready();
    expect(editor.engine!.getState().bpm).toBe(120);
  });
});
