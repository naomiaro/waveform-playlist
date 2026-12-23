// What a new selection (#1270) and a click on an annotation (#1272) do in
// <daw-editor>, at the adapter: the React editor's behaviour.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement, type PlayoutAdapter } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, stubTimelineWidth, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

beforeEach(() => stubTimelineWidth());

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const PLAYBACK_EVENTS = ['daw-play', 'daw-pause', 'daw-stop', 'daw-seek', 'daw-error'];

async function setup() {
  const { adapter } = makeFakeAdapter();
  const editor = await mountEditor({
    adapter,
    html: `<daw-annotation-track id="s">
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      <daw-annotation id="b" start="8" end="10">B</daw-annotation>
    </daw-annotation-track>`,
  });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track#s') as DawAnnotationTrackElement;
  const plays = () =>
    (adapter.play as ReturnType<typeof vi.fn>).mock.calls as [number, number | undefined][];
  const selections: { start: number; end: number }[] = [];
  editor.addEventListener('daw-selection', (e) => selections.push((e as CustomEvent).detail));
  const events: string[] = [];
  const recordEvents = () =>
    PLAYBACK_EVENTS.forEach((type) => editor.addEventListener(type, () => events.push(type)));
  return {
    editor,
    track,
    adapter,
    plays,
    lastPlay: () => plays()[plays().length - 1],
    /** The playhead has reached `time`. */
    at: (time: number) => (adapter.seek as (t: number) => void)(time),
    selections,
    events,
    recordEvents,
  };
}

const pointer = { bubbles: true, composed: true, isPrimary: true, pointerId: 1 };
const clickTimeline = (editor: DawEditorElement, clientX: number) => {
  const timeline = editor.shadowRoot!.querySelector('.timeline')!;
  timeline.dispatchEvent(new PointerEvent('pointerdown', { ...pointer, clientX }));
  timeline.dispatchEvent(new PointerEvent('pointerup', { ...pointer, clientX }));
};

const engineOf = (editor: DawEditorElement) =>
  (
    editor as unknown as {
      _engine: { setLoopRegion(a: number, b: number): void; setLoopEnabled(on: boolean): void };
    }
  )._engine;

describe('daw-editor: a new selection while nothing plays (#1270)', () => {
  it.each([
    ['a range', 5, 3, { start: 3, end: 5 }],
    ['a collapsed one', 4, 4, { start: 4, end: 4 }],
    ['times before 0', -2, 3, { start: 0, end: 3 }],
  ])('%s moves the cursor to its start and plays nothing', async (_name, a, b, stored) => {
    const { editor, plays, selections, events, recordEvents } = await setup();
    editor.seekTo(9);
    recordEvents();

    editor.setSelection(a, b);

    expect(editor.currentTime).toBe(stored.start);
    expect(selections).toEqual([stored]);
    expect(plays()).toEqual([]);
    expect(events).toEqual([]);
    await editor.play();
    expect(plays()).toEqual([[stored.start, undefined]]);
  });

  it('a paused play is at the selection: still paused, Stop stays there, Play is plain', async () => {
    const { editor, track, at, lastPlay } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    at(4);
    editor.pause();

    editor.setSelection(3, 5);

    expect(editor.isPaused).toBe(true);
    expect(editor.currentTime).toBe(3);
    await editor.play();
    expect(lastPlay()).toEqual([3, undefined]);
    editor.pause();
    editor.setSelection(1, 5);
    editor.stop();
    expect(editor.currentTime).toBe(1);
  });

  it('a time that is none is refused and changes nothing', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, selections } = await setup();
    editor.setSelection(1, 3);
    warn.mockClear();

    editor.setSelection(NaN, 8);
    editor.setSelection(8, 'x' as unknown as number);
    editor.setSelection(2, Infinity);
    editor.setSelection(-Infinity, 2);

    expect(editor.selection).toEqual({ start: 1, end: 3 });
    expect(editor.currentTime).toBe(1);
    expect(selections).toHaveLength(1);
    expect(warn.mock.calls.map(([text]) => text)).toEqual([
      '[dawcore] setSelection: ignoring a start or an end that is not a finite number: NaN, 8',
      '[dawcore] setSelection: ignoring a start or an end that is not a finite number: 8, the string "x"',
      '[dawcore] setSelection: ignoring a start or an end that is not a finite number: 2, Infinity',
      '[dawcore] setSelection: ignoring a start or an end that is not a finite number: -Infinity, 2',
    ]);
  });

  it('set before there is an adapter, it is where the first play starts', async () => {
    const { adapter } = makeFakeAdapter();
    const editor = document.createElement('daw-editor') as DawEditorElement;
    document.body.appendChild(editor);
    editor.setSelection(3, 5);
    expect(editor.currentTime).toBe(3);

    editor.adapter = adapter as never;
    editor.addTrack({ name: 'T', midi: { notes: [] } });
    await editor.ready();
    await editor.play();

    expect((adapter.play as ReturnType<typeof vi.fn>).mock.calls).toEqual([[3, undefined]]);
  });
});

describe('daw-editor: a new selection during playback (#1270)', () => {
  it.each([
    ['a plain play', (s: Awaited<ReturnType<typeof setup>>) => s.editor.play(1)],
    ['a bounded play', (s: Awaited<ReturnType<typeof setup>>) => s.editor.play(1, 9)],
    [
      'a play of an annotation',
      async (s: Awaited<ReturnType<typeof setup>>) => {
        s.track.activeAnnotationId = 'a';
        s.track.playActive();
        await tick(2);
      },
    ],
  ])('%s starts again over the range, with no playback event', async (_name, start) => {
    const s = await setup();
    await start(s);
    s.at(4);
    s.recordEvents();

    s.editor.setSelection(7, 3);

    expect(s.lastPlay()).toEqual([3, 7]);
    expect(s.editor.isPlaying).toBe(true);
    expect(s.selections).toEqual([{ start: 3, end: 7 }]);
    expect(s.events).toEqual([]);

    // It ends at the selection's end, and the cursor returns to its start.
    s.at(7);
    await tick(3);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.currentTime).toBe(3);
  });

  it('a collapsed selection goes on from it, past the end the play had', async () => {
    const { editor, lastPlay, at } = await setup();
    await editor.play(1, 6);
    at(4);

    editor.setSelection(5, 5);

    expect(lastPlay()).toEqual([5, undefined]);
    at(8);
    await tick(3);
    expect(editor.isPlaying).toBe(true);
    editor.stop();
    expect(editor.currentTime).toBe(5);
  });

  it('while looping the range has no end: the loop holds the bounds', async () => {
    const { editor, lastPlay } = await setup();
    engineOf(editor).setLoopRegion(2, 9);
    engineOf(editor).setLoopEnabled(true);
    await editor.play(1);

    editor.setSelection(3, 5);

    expect(lastPlay()).toEqual([3, undefined]);
  });

  it('the play after it is not of an annotation: a Pause and a Play are plain', async () => {
    const { editor, track, lastPlay, at } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);

    editor.setSelection(3, 5);
    track.continuousPlay = true;
    expect(lastPlay()).toEqual([3, 5]);
    at(4);
    editor.pause();
    await editor.play();

    expect(lastPlay()).toEqual([4, undefined]);
  });

  it('refused by the engine: playback ends at its start, with daw-stop and daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter, events, recordEvents } = await setup();
    await editor.play(1);
    recordEvents();
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });

    editor.setSelection(3, 5);

    expect(events).toEqual(['daw-stop', 'daw-error']);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(3);
    expect(editor.selection).toEqual({ start: 3, end: 5 });
  });

  it('refused, daw-error names the operation, and a daw-stop listener that selects again has the last word', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter, selections } = await setup();
    const operations: string[] = [];
    editor.addEventListener('daw-error', (e) =>
      operations.push((e as CustomEvent).detail.operation)
    );
    editor.addEventListener('daw-stop', () => editor.setSelection(7, 8), { once: true });
    await editor.play(1);
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });

    editor.setSelection(3, 5);

    expect(operations).toEqual(['play']);
    expect(editor.selection).toEqual({ start: 7, end: 8 });
    expect(selections).toEqual([{ start: 7, end: 8 }]);
  });

  it('it is drawn', async () => {
    const { editor } = await setup();
    await editor.updateComplete;
    editor.setSelection(3, 5);
    await editor.updateComplete;
    const el = editor.shadowRoot!.querySelector('daw-selection') as unknown as {
      startPx: number;
      endPx: number;
    };
    expect(el.endPx - el.startPx).toBeGreaterThan(0);
  });

  it('a plain play after one of the selection: Stop returns to where the plain one began', async () => {
    const { editor } = await setup();
    editor.setSelection(2, 6);
    await editor.play(4, 6);
    await editor.play(9);
    editor.stop();
    expect(editor.currentTime).toBe(9);
  });

  it('play() while playing goes on from the playhead, with no end, as a media element', async () => {
    const { editor, at, plays } = await setup();
    await editor.play(1, 9);
    at(4);
    await editor.play();
    expect(plays()).toEqual([
      [1, 9],
      [4, undefined],
    ]);
    editor.stop();
    expect(editor.currentTime).toBe(4);
  });
});

describe('daw-editor: a new selection while a play is starting (#1270)', () => {
  it('the play starts over the range, and Stop returns to its start', async () => {
    const { editor, plays } = await setup();
    const started = editor.play(8);

    editor.setSelection(3, 5);
    expect(editor.currentTime).toBe(3);
    await started;

    expect(plays()).toEqual([[3, 5]]);
    editor.stop();
    expect(editor.currentTime).toBe(3);
  });

  it('a collapsed one drops the end of a play of an annotation', async () => {
    const { editor, track, plays } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();

    editor.setSelection(4, 4);
    await tick(3);

    expect(plays()).toEqual([[4, undefined]]);
    editor.stop();
    expect(editor.currentTime).toBe(4);
  });

  it('after a Stop of that play nothing starts', async () => {
    const { editor, plays } = await setup();
    const started = editor.play(8);
    editor.stop();

    editor.setSelection(3, 5);
    await started;

    expect(plays()).toEqual([]);
    expect(editor.currentTime).toBe(3);
  });

  it('asked for during another play, it starts at once and the selection moves it', async () => {
    const { editor, plays } = await setup();
    await editor.play(1);
    const started = editor.play(8);

    editor.setSelection(3, 5);
    expect(plays()).toEqual([
      [1, undefined],
      [8, undefined],
      [3, 5],
    ]);
    await started;

    expect(plays()).toHaveLength(3);
  });

  it('refused, the cursor rests at the selection', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });
    const started = editor.play(8);
    editor.setSelection(3, 5);
    await started;
    expect(editor.currentTime).toBe(3);
  });

  it.each([
    ['seekTo()', (editor: DawEditorElement) => editor.seekTo(5), 5],
    ['a click on the timeline', (editor: DawEditorElement) => clickTimeline(editor, 500), null],
  ])('%s moves the play that is starting, and drops its end', async (_name, seek, time) => {
    for (const ask of [
      (e: DawEditorElement) => e.play(),
      (e: DawEditorElement) => e.play(8),
      (e: DawEditorElement) => e.play(1, 9),
    ]) {
      const { editor, plays, events, recordEvents } = await setup();
      recordEvents();
      const started = ask(editor);
      seek(editor);
      const at = editor.currentTime;
      if (time !== null) expect(at).toBe(time);
      else expect(at).toBeGreaterThan(4);
      await started;
      expect(plays()).toEqual([[at, undefined]]);
      expect(events).toEqual(['daw-seek', 'daw-play']);
      editor.stop();
      expect(editor.currentTime).toBe(at);
      editor.remove();
    }
  });

  it('seekTo() while a play of an annotation is starting: Pause and Play after it are plain', async () => {
    const { editor, track, plays, at } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    editor.seekTo(3);
    await tick(3);
    at(4);
    editor.pause();
    await editor.play();
    expect(plays()).toEqual([
      [3, undefined],
      [4, undefined],
    ]);
  });
});

describe('daw-editor: a selection drag on the timeline (#1270)', () => {
  const press = { bubbles: true, composed: true, isPrimary: true, pointerId: 1 };
  const send = (editor: DawEditorElement, type: string, clientX: number) =>
    editor
      .shadowRoot!.querySelector('.timeline')!
      .dispatchEvent(new PointerEvent(type, { ...press, clientX }));
  const drawn = (editor: DawEditorElement) => {
    const el = editor.shadowRoot!.querySelector('daw-selection') as unknown as {
      startPx: number;
      endPx: number;
    };
    return [Math.round(el.startPx), Math.round(el.endPx)];
  };

  it('during playback it draws its range, also through a render; the release plays it', async () => {
    const { editor, plays, selections } = await setup();
    await editor.play(1);

    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);

    expect(drawn(editor)).toEqual([100, 300]); // at the move, with no render
    editor.requestUpdate();
    await editor.updateComplete;
    expect(drawn(editor)).toEqual([100, 300]);
    expect(editor.selection).toBeNull();
    expect(selections).toEqual([]);
    expect(plays()).toHaveLength(1);

    send(editor, 'pointerup', 300);

    const { start, end } = editor.selection!;
    expect(selections).toEqual([{ start, end }]);
    expect(plays()[1]).toEqual([start, end]);
    await editor.updateComplete;
    expect(drawn(editor)).toEqual([100, 300]);
  });

  it('during playback a zoom draws the range of the drag, not the old selection', async () => {
    const { editor } = await setup();
    await editor.play(1);
    editor.setSelection(1, 2);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);

    editor.samplesPerPixel = editor.samplesPerPixel * 2;
    await editor.updateComplete;

    expect(drawn(editor)).toEqual([50, 150]);
  });

  it('one that is cancelled draws the selection there was, at once', async () => {
    const { editor } = await setup();
    await editor.play(1);
    editor.setSelection(1, 2);
    await editor.updateComplete;
    const before = drawn(editor);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    expect(drawn(editor)).not.toEqual(before);
    send(editor, 'pointercancel', 300);
    expect(drawn(editor)).toEqual(before);
  });

  it('while stopped the cursor follows its start, and nothing plays', async () => {
    const { editor, plays } = await setup();
    editor.seekTo(9);

    send(editor, 'pointerdown', 300);
    send(editor, 'pointermove', 100);
    expect(editor.currentTime).toBe(editor.selection!.start);
    send(editor, 'pointerup', 100);

    expect(editor.currentTime).toBe(editor.selection!.start);
    expect(plays()).toEqual([]);
  });
});

describe('daw-editor: a selection drag that is cancelled', () => {
  const press = { bubbles: true, composed: true, isPrimary: true, pointerId: 1 };
  const send = (editor: DawEditorElement, type: string, clientX: number) =>
    editor
      .shadowRoot!.querySelector('.timeline')!
      .dispatchEvent(new PointerEvent(type, { ...press, clientX }));
  const drag = (editor: DawEditorElement) => {
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    expect(editor.currentTime).toBe(editor.selection!.start);
  };

  it('a paused play of an annotation goes on to its end, and a Stop returns to its start', async () => {
    const { editor, track, at, lastPlay } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    at(4);
    editor.pause();

    drag(editor);
    send(editor, 'pointercancel', 300);

    expect(editor.currentTime).toBe(4);
    expect(editor.selection).toBeNull();
    await editor.play();
    expect(lastPlay()).toEqual([4, 6]);
    editor.stop();
    expect(editor.currentTime).toBe(2);
  });

  it('after a paused plain play, a Stop still returns to where that began', async () => {
    const { editor, at } = await setup();
    await editor.play(1);
    at(4);
    editor.pause();

    drag(editor);
    send(editor, 'pointercancel', 300);

    expect(editor.currentTime).toBe(4);
    expect(editor.isPaused).toBe(true);
    editor.stop();
    expect(editor.currentTime).toBe(1);
  });

  it('the window losing the focus cancels it, and a later release does nothing', async () => {
    const { editor } = await setup();
    editor.setSelection(3, 5);
    editor.seekTo(9);
    const before = { ...editor.selection! };
    drag(editor);
    window.dispatchEvent(new FocusEvent('blur'));
    expect(editor.selection).toEqual(before);
    expect(editor.currentTime).toBe(9);
    send(editor, 'pointerup', 300);
    expect(editor.selection).toEqual(before);
    expect(editor.currentTime).toBe(9);
  });

  it('the window losing the focus cancels a press that has not moved, and ends with the press', async () => {
    const { editor } = await setup();
    editor.seekTo(9);
    send(editor, 'pointerdown', 100);
    window.dispatchEvent(new FocusEvent('blur'));
    send(editor, 'pointerup', 100);
    expect(editor.currentTime).toBe(9);

    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    send(editor, 'pointerup', 300);
    const set = { ...editor.selection! };
    window.dispatchEvent(new FocusEvent('blur'));
    expect(editor.selection).toEqual(set);
  });

  it('dragged to the left in several moves, the cursor goes back to where it was', async () => {
    const { editor } = await setup();
    editor.seekTo(9);
    send(editor, 'pointerdown', 300);
    send(editor, 'pointermove', 200);
    send(editor, 'pointermove', 100);
    expect(editor.currentTime).toBeLessThan(editor.selection!.end);
    send(editor, 'pointercancel', 100);
    expect(editor.currentTime).toBe(9);
  });

  it('a play that was waiting and starts during the drag is not moved by the cancel', async () => {
    const { editor, at } = await setup();
    const started = editor.play(8);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    await started;
    expect(editor.isPlaying).toBe(true);
    at(8.5);
    const before = editor.currentTime;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const stopPlayhead = vi.spyOn(editor as any, '_stopPlayhead');
    send(editor, 'pointercancel', 300);
    expect(editor.currentTime).toBe(before);
    // The playhead goes on moving.
    expect(stopPlayhead).not.toHaveBeenCalled();
  });

  it('a play that was waiting and starts during the drag: a Stop returns to where it began', async () => {
    const { editor, at } = await setup();
    const started = editor.play(8);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    await started;
    at(8.5);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });

  it('that play paused, the cancel leaves the cursor at the pause', async () => {
    const { editor, at } = await setup();
    const started = editor.play(8);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    await started;
    at(8.5);
    editor.pause();
    expect(editor.currentTime).toBe(8.5);
    send(editor, 'pointercancel', 300);
    expect(editor.currentTime).toBe(8.5);
  });

  it('a Pause during the drag, while nothing plays, leaves the cursor where it is drawn', async () => {
    const { editor } = await setup();
    editor.seekTo(9);
    drag(editor);
    const { start } = editor.selection!;
    editor.pause();
    expect(editor.currentTime).toBe(start);
    send(editor, 'pointercancel', 300);
    expect(editor.currentTime).toBe(9);
  });

  it('a Stop during the drag stays at the cursor it has drawn, and the cancel leaves it', async () => {
    const { editor, at } = await setup();
    await editor.play(1);
    at(4);
    editor.pause();

    drag(editor);
    const { start } = editor.selection!;
    editor.stop();
    expect(editor.currentTime).toBe(start);
    send(editor, 'pointercancel', 300);

    expect(editor.currentTime).toBe(start);
  });

  it('a seekTo() during the drag keeps its place', async () => {
    const { editor } = await setup();
    drag(editor);
    editor.seekTo(9);
    send(editor, 'pointercancel', 300);
    expect(editor.currentTime).toBe(9);
  });

  it.each([
    ['while stopped', false],
    ['during playback', true],
  ])('a setSelection() of the page during the drag is kept, %s', async (_name, playing) => {
    const { editor, lastPlay } = await setup();
    editor.setSelection(3, 5);
    if (playing) await editor.play(1);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 300);
    editor.setSelection(7, 9);
    send(editor, 'pointercancel', 300);
    expect(editor.selection).toEqual({ start: 7, end: 9 });
    if (playing) expect(lastPlay()).toEqual([7, 9]);
    else expect(editor.currentTime).toBe(7);
  });

  it('an arrangement swapped in during the drag starts at 0, with the selection from before it', async () => {
    const { editor, plays, lastPlay, recordEvents, events } = await setup();
    editor.setSelection(1, 2);
    editor.seekTo(9);
    recordEvents();
    const before = editor.engine;
    drag(editor);
    editor.arrangement = createArrangement({
      tracks: [createTrack({ name: 'N', kind: 'midi', clips: [] })],
    });
    expect(editor.engine).not.toBe(before);
    send(editor, 'pointercancel', 300);

    expect(editor.selection).toEqual({ start: 1, end: 2 });
    expect(editor.engine!.getState()).toMatchObject({
      selectionStart: 1,
      selectionEnd: 2,
      currentTime: 0,
    });
    expect(editor.currentTime).toBe(0);
    expect(plays()).toEqual([]);
    expect(events).toEqual([]);
    await editor.ready();
    await editor.play();
    expect(lastPlay()).toEqual([0, undefined]);
  });

  it.each([
    ['a cancel', 'pointercancel'],
    ['a release', 'pointerup'],
  ])('the last track removed during the drag, then %s', async (_name, end) => {
    const { editor } = await setup();
    editor.seekTo(9);
    drag(editor);
    const drawn = { ...editor.selection! };
    editor.removeTrack(editor.tracks[0].trackId);
    expect(editor.currentTime).toBe(0);
    send(editor, end, 300);

    const place = end === 'pointerup' ? drawn.start : 0;
    expect(editor.selection).toEqual(end === 'pointerup' ? drawn : null);
    expect(editor.currentTime).toBe(place);
    expect(editor.engine!.getCurrentTime()).toBe(place);
  });

  it('a stop of the engine itself during the drag keeps its place', async () => {
    const { editor, at } = await setup();
    await editor.play(1);
    at(4);
    editor.pause();
    drag(editor);
    editor.engine!.stop();
    expect(editor.currentTime).toBe(1);
    send(editor, 'pointercancel', 300);
    expect(editor.currentTime).toBe(1);
    expect(editor.engine!.getCurrentTime()).toBe(1);
  });

  it('the adapter arriving during the drag: its engine holds what the cancel puts back', async () => {
    const editor = await mountEditor({ adapter: null });
    editor.setSelection(9, 10);
    drag(editor);
    editor.adapter = makeFakeAdapter().adapter as unknown as PlayoutAdapter;
    expect(editor.engine).not.toBeNull();
    send(editor, 'pointercancel', 300);

    expect(editor.selection).toEqual({ start: 9, end: 10 });
    expect(editor.engine!.getState()).toMatchObject({ selectionStart: 9, selectionEnd: 10 });
    expect(editor.currentTime).toBe(9);
    expect(editor.engine!.getCurrentTime()).toBe(9);
  });

  it('a cancel after several moves puts back the selection from before the press', async () => {
    const { editor } = await setup();
    editor.setSelection(3, 5);
    drag(editor);
    send(editor, 'pointermove', 250);
    send(editor, 'pointercancel', 250);
    expect(editor.selection).toEqual({ start: 3, end: 5 });
  });

  it('a setSelection() of the page is kept also when the drag has drawn on after it', async () => {
    const { editor } = await setup();
    editor.setSelection(3, 5);
    drag(editor);
    editor.setSelection(7, 9);
    send(editor, 'pointermove', 250);
    expect(editor.selection).not.toEqual({ start: 7, end: 9 });
    send(editor, 'pointercancel', 250);
    expect(editor.selection).toEqual({ start: 7, end: 9 });
    expect(editor.currentTime).toBe(7);
  });

  it('a click clears the selection, and the next cancelled drag does not bring it back', async () => {
    const { editor } = await setup();
    editor.setSelection(3, 5);
    // Past 3 px, and under 0.1 s: drawn, and a click at its release.
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', 104);
    send(editor, 'pointerup', 104);
    expect(editor.selection).toBeNull();
    drag(editor);
    send(editor, 'pointercancel', 300);
    expect(editor.selection).toBeNull();
  });

  it.each([
    ['while stopped', false],
    ['during playback', true],
  ])('left of the start of the timeline it draws from 0, %s', async (_name, playing) => {
    const { editor } = await setup();
    if (playing) await editor.play(1);
    send(editor, 'pointerdown', 100);
    send(editor, 'pointermove', -50);
    const el = editor.shadowRoot!.querySelector('daw-selection') as unknown as { startPx: number };
    expect(el.startPx).toBe(0);
    if (!playing) {
      expect(editor.selection!.start).toBe(0);
      expect(editor.currentTime).toBe(0);
    }
    send(editor, 'pointerup', -50);
    expect(editor.selection!.start).toBe(0);
  });

  it('a Play during the drag starts at the range, with no end, also inside a paused annotation', async () => {
    const { editor, track, at, lastPlay } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    at(4);
    editor.pause();

    drag(editor);
    const { start } = editor.selection!;
    expect(start).toBeGreaterThan(2);
    expect(start).toBeLessThan(6);
    await editor.play();

    expect(lastPlay()).toEqual([start, undefined]);
    at(7);
    send(editor, 'pointercancel', 300);
    expect(editor.isPlaying).toBe(true);
    editor.stop();
    expect(editor.currentTime).toBe(start);
  });
});

describe('daw-editor: a click on an annotation box (#1272)', () => {
  const clickBox = (editor: DawEditorElement, id: string) => {
    const box = editor.shadowRoot!.querySelector(
      `.annotation-box[data-annotation-id="${id}"]`
    ) as HTMLElement;
    box.click();
  };

  it('selects and plays it to its end, and keeps the highlighted selection', async () => {
    const { editor, track, plays, events, recordEvents } = await setup();
    editor.setSelection(1, 3);
    recordEvents();

    clickBox(editor, 'a');
    await tick(2);

    expect(track.activeAnnotationId).toBe('a');
    expect(plays()).toEqual([[2, 6]]);
    expect(editor.selection).toEqual({ start: 1, end: 3 });
    expect(events).toEqual(['daw-play']);
  });

  it('with continuous play it goes on past the end', async () => {
    const { editor, track, plays } = await setup();
    track.continuousPlay = true;
    clickBox(editor, 'a');
    await tick(2);
    expect(plays()).toEqual([[2, undefined]]);
  });

  it('during playback it plays the one clicked', async () => {
    const { editor, lastPlay } = await setup();
    await editor.play(1);
    clickBox(editor, 'b');
    await tick(2);
    expect(lastPlay()).toEqual([8, 10]);
  });

  it('before the first ready it does nothing, the selection included', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, track, plays } = await setup();
    vi.spyOn(editor, 'canPlay', 'get').mockReturnValue(false);

    clickBox(editor, 'a');
    await tick(2);

    expect(track.activeAnnotationId).toBeNull();
    expect(plays()).toEqual([]);
  });
});
