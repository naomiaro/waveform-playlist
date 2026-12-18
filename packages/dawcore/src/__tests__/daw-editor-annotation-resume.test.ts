// #1082: a Pause and a Play from the cursor carry on a play OF an annotation
// (`playActive()` with continuous play off) to the annotation's end, as the
// React providers do (#1080). A Stop, a seek or a cursor move while paused
// ends it; any other play is plain.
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

interface Setup {
  editor: DawEditorElement;
  track: DawAnnotationTrackElement;
  adapter: ReturnType<typeof makeFakeAdapter>['adapter'];
  /** The adapter's own end of a bounded play (the engine's onPlaybackEnded hook). */
  ended: () => void;
}

const DEFAULT_HTML = `<daw-annotation-track id="s">
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      <daw-annotation id="b" start="8" end="10">B</daw-annotation>
    </daw-annotation-track>`;

async function setup(html = DEFAULT_HTML): Promise<Setup> {
  const fake = makeFakeAdapter();
  let onEnded: (() => void) | null = null;
  fake.adapter.onPlaybackEnded = vi.fn((cb: () => void) => {
    onEnded = cb;
  });
  const editor = await mountEditor({
    adapter: fake.adapter,
    html,
  });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track#s') as DawAnnotationTrackElement;
  return {
    editor,
    track,
    adapter: fake.adapter,
    ended: () => {
      if (!onEnded) throw new Error('the engine did not subscribe to onPlaybackEnded');
      onEnded();
    },
  };
}

const playCalls = (adapter: Setup['adapter']) =>
  (adapter.play as ReturnType<typeof vi.fn>).mock.calls as [number, number | undefined][];
const lastPlay = (adapter: Setup['adapter']) => {
  const calls = playCalls(adapter);
  return calls[calls.length - 1];
};

/** Plays annotation a (2 to 6) with playActive, then pauses at 4. */
async function pausedInAnnotation(): Promise<Setup> {
  const s = await setup();
  s.track.activeAnnotationId = 'a';
  s.track.playActive();
  await tick(2);
  expect(lastPlay(s.adapter)).toEqual([2, 6]);
  // The fake adapter's clock is where it was last sought.
  (s.adapter.seek as (time: number) => void)(4);
  s.editor.pause();
  expect(s.editor.isPaused).toBe(true);
  expect(s.editor.currentTime).toBe(4);
  return s;
}

describe('daw-editor: a resume after Pause carries on a play of an annotation (#1082)', () => {
  it('play() from the cursor keeps the annotation end', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 6]);
  });

  it('play(cursor), as the transport buttons and the recording resume call it, keeps it too', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play(editor.currentTime);
    expect(lastPlay(adapter)).toEqual([4, 6]);
  });

  it('a second Pause and Play keep it again', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play();
    (adapter.seek as (time: number) => void)(5);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([5, 6]);
  });

  it('a pause while paused changes nothing', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 6]);
  });

  it('the resumed play ending by itself returns the cursor to where the play of the annotation began', async () => {
    const { editor, ended } = await pausedInAnnotation();
    await editor.play();
    ended();
    await tick(2);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(2);
  });

  it('Stop during the resumed play returns the cursor to where the play of the annotation began', async () => {
    const { editor } = await pausedInAnnotation();
    await editor.play();
    editor.stop();
    expect(editor.currentTime).toBe(2);
    expect(editor.engine!.getCurrentTime()).toBe(2);
  });

  it('the annotation as it is now: a moved end is the end kept', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.querySelector('daw-annotation#a')!.setAttribute('end', '7');
    await tick(2);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 7]);
  });
});

describe('daw-editor: what ends a paused play of an annotation (#1082)', () => {
  it('Stop while paused: the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.stop();
    expect(editor.currentTime).toBe(2);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([2, undefined]);
  });

  it('seekTo while paused, also to a time inside the annotation: the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.seekTo(3);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([3, undefined]);
  });

  it('seekTo to the cursor itself while paused ends it too', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.seekTo(4);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('a click on the timeline while paused (the pointer seek): the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    // The pointer handler's seek while paused: the engine's seek, the
    // editor's time, and the report that the cursor moved.
    const internals = editor as unknown as {
      _engine: { seek(t: number): void };
      _currentTime: number;
      _endAnnotationPlay(): void;
    };
    internals._engine.seek(4);
    internals._currentTime = 4;
    internals._endAnnotationPlay();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('setSelection while the resumed play runs ends it: Pause and Play after it are plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play();
    editor.setSelection(3, 5);
    (adapter.seek as (time: number) => void)(5);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([5, undefined]);
  });

  it('setSelection while paused: the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.setSelection(3, 5);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([3, undefined]);
  });

  it('a play from another position is plain, also inside the annotation', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play(3);
    expect(lastPlay(adapter)).toEqual([3, undefined]);
  });

  it('a play with an end of its own keeps its own end, and the one after it is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    await editor.play(4, 5);
    expect(lastPlay(adapter)).toEqual([4, 5]);
    (adapter.seek as (time: number) => void)(4.5);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4.5, undefined]);
  });

  it('continuous play switched on while paused: the next play is plain', async () => {
    const { editor, track, adapter } = await pausedInAnnotation();
    track.continuousPlay = true;
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('the annotation removed while paused: the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    editor.querySelector('daw-annotation#a')!.remove();
    await tick(2);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('the annotation track removed from the editor while paused: the next play is plain', async () => {
    const { editor, track, adapter } = await pausedInAnnotation();
    track.remove();
    await tick(2);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('the annotation moved away from the cursor while paused: the next play is plain', async () => {
    const { editor, adapter } = await pausedInAnnotation();
    const a = editor.querySelector('daw-annotation#a')!;
    a.setAttribute('start', '4.5');
    await tick(2);
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });
});

describe('daw-editor: plays that are not of an annotation (#1082)', () => {
  it('a play while a play of an annotation runs is plain', async () => {
    const { editor, track, adapter } = await setup();
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    (adapter.seek as (time: number) => void)(3);
    await editor.play(editor.currentTime);
    expect(lastPlay(adapter)).toEqual([3, undefined]);
  });

  it('a plain play after a paused one is used up: a later play of another annotation, restarted while it runs, is plain', async () => {
    const { editor, track, adapter } = await pausedInAnnotation();
    await editor.play(3);
    track.activeAnnotationId = 'b';
    track.playActive();
    await tick(2);
    expect(lastPlay(adapter)).toEqual([8, 10]);
    (adapter.seek as (time: number) => void)(9);
    await editor.play(editor.currentTime);
    expect(lastPlay(adapter)).toEqual([9, undefined]);
  });

  it('a play of an annotation that the adapter refuses rests the cursor at its start, as in React (#870), and a Stop leaves it there', async () => {
    const { editor, track, adapter } = await setup();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.seekTo(1);
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('refused');
    });
    track.activeAnnotationId = 'b';
    track.playActive();
    await tick(2);
    expect(editor.isPlaying).toBe(false);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });

  it('a plain play(start, end) paused and resumed does not keep its end', async () => {
    const { editor, adapter } = await setup();
    await editor.play(2, 6);
    (adapter.seek as (time: number) => void)(4);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('playActive with continuous play on is a plain play: a resume does not stop at the annotation', async () => {
    const { editor, track, adapter } = await setup();
    track.continuousPlay = true;
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    expect(lastPlay(adapter)).toEqual([2, undefined]);
    (adapter.seek as (time: number) => void)(4);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('a Stop of a play of an annotation that was not resumed returns to its start, as before', async () => {
    const { editor, track, adapter } = await setup();
    track.activeAnnotationId = 'b';
    track.playActive();
    await tick(2);
    (adapter.seek as (time: number) => void)(9);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });
});

describe('daw-editor: fixes from the review of #1269 (#1082)', () => {
  it('playActive on another track, with continuous play, while a play of an annotation is paused: a plain play from its start', async () => {
    const s = await setup(
      DEFAULT_HTML +
        `<daw-annotation-track id="c" continuous-play>
          <daw-annotation id="c1" start="4" end="9">C</daw-annotation>
        </daw-annotation-track>`
    );
    s.track.activeAnnotationId = 'a';
    s.track.playActive();
    await tick(2);
    (s.adapter.seek as (time: number) => void)(4);
    s.editor.pause();
    const other = s.editor.querySelector('daw-annotation-track#c') as DawAnnotationTrackElement;
    other.activeAnnotationId = 'c1';
    other.playActive();
    await tick(2);
    expect(lastPlay(s.adapter)).toEqual([4, undefined]);
  });

  it('a move of the annotation track inside the editor while paused: Play still carries the play on', async () => {
    const s = await pausedInAnnotation();
    const marker = document.createElement('span');
    s.editor.appendChild(marker);
    await tick(2);
    marker.after(s.track);
    await tick(3);
    await s.editor.play();
    expect(lastPlay(s.adapter)).toEqual([4, 6]);
  });

  it('a move inside the editor, Play before the track registers again: Play still carries the play on', async () => {
    const s = await pausedInAnnotation();
    const marker = document.createElement('span');
    s.editor.appendChild(marker);
    await tick(2);
    marker.after(s.track);
    // The observer's drop has run (microtasks); the connect timer has not.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const tracks = (s.editor as unknown as { _annotations: { tracks: readonly unknown[] } })
      ._annotations.tracks;
    expect(tracks.includes(s.track)).toBe(false);
    await s.editor.play();
    expect(lastPlay(s.adapter)).toEqual([4, 6]);
  });

  it('a move into a nested editor inside this one while paused: a plain play', async () => {
    const s = await pausedInAnnotation();
    const inner = document.createElement('daw-editor');
    s.editor.appendChild(inner);
    await tick(3);
    inner.appendChild(s.track);
    await tick(3);
    await s.editor.play();
    expect(lastPlay(s.adapter)).toEqual([4, undefined]);
  });

  it('a move to another editor, Play in the first editor in the same task: a plain play', async () => {
    const s = await pausedInAnnotation();
    const other = await mountEditor({ adapter: makeFakeAdapter().adapter, html: '' });
    other.appendChild(s.track);
    await s.editor.play();
    expect(lastPlay(s.adapter)).toEqual([4, undefined]);
  });

  it('the track removed during the resumed play: Stop still returns the cursor to where the play of the annotation began', async () => {
    const s = await pausedInAnnotation();
    await s.editor.play();
    s.track.remove();
    await tick(2);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });

  it('the last audio track removed while paused (the cursor goes to 0): the next play is plain', async () => {
    const s = await setup(`<daw-annotation-track id="s">
      <daw-annotation id="z" start="0" end="6">Z</daw-annotation>
    </daw-annotation-track>`);
    s.track.activeAnnotationId = 'z';
    s.track.playActive();
    await tick(2);
    (s.adapter.seek as (time: number) => void)(4);
    s.editor.pause();
    s.editor.removeTrack(s.editor.arrangement.getTracks()[0].id);
    await tick(2);
    expect(s.editor.currentTime).toBe(0);
    await s.editor.play();
    expect(lastPlay(s.adapter)).toEqual([0, undefined]);
  });

  it('a take that starts and plays its overdub from the cursor: a plain play (maintainer, #1082)', async () => {
    const s = await pausedInAnnotation();
    // What the recording controller does before the overdub's play: the
    // take's track plays muted, through the engine (#843).
    s.editor.engine!.setTrackRecording(s.editor.arrangement.getTracks()[0].id, true);
    await s.editor.play(s.editor.currentTime);
    expect(lastPlay(s.adapter)).toEqual([4, undefined]);
  });

  it("the recording's resume toggle plays its overdub plainly (maintainer, #1082)", async () => {
    const s = await pausedInAnnotation();
    s.editor.engine!.setTrackRecording(s.editor.arrangement.getTracks()[0].id, true);
    const internals = s.editor as unknown as {
      _recordingController: {
        resumeRecording(): void;
        readonly isRecording: boolean;
        readonly isPaused: boolean;
      };
      _wasPlayingDuringRecording: boolean;
    };
    const controller = internals._recordingController;
    controller.resumeRecording = vi.fn();
    Object.defineProperty(controller, 'isRecording', { get: () => true });
    Object.defineProperty(controller, 'isPaused', { get: () => true });
    internals._wasPlayingDuringRecording = true;
    s.editor.togglePauseRecording();
    await tick(2);
    expect(lastPlay(s.adapter)).toEqual([4, undefined]);
  });

  it('an engine disposed while paused whose stop throws: the next engine plays plainly', async () => {
    const s = await pausedInAnnotation();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    (s.adapter.stop as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('stop refused');
    });
    s.editor.remove();
    await tick(2);
    const next = makeFakeAdapter();
    (s.editor as unknown as { adapter: unknown }).adapter = next.adapter;
    document.body.appendChild(s.editor);
    await tick(3);
    // The new engine starts at the editor's cursor (#1120).
    const cursor = s.editor.currentTime;
    expect(cursor).toBeGreaterThanOrEqual(2);
    expect(cursor).toBeLessThan(6);
    await s.editor.play();
    expect(lastPlay(next.adapter)).toEqual([cursor, undefined]);
  });
});
