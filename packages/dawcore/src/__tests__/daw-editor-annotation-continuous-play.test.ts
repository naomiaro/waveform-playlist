// #1271: switching `continuous-play` on during a play of an annotation
// (`playActive()`, or Enter on a box or list row) drops the annotation's end
// and ends the annotation play, matching React's WebAudioProvider. Switching
// `continuous-play` off leaves playback untouched.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import '../elements/daw-annotation-list';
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

/** A press and a release on the timeline, as the pointer handler gets them. */
function clickTimeline(editor: Setup['editor']): void {
  const timeline = editor.shadowRoot!.querySelector('.timeline')!;
  const init = { bubbles: true, composed: true, isPrimary: true, pointerId: 1, clientX: 100 };
  timeline.dispatchEvent(new PointerEvent('pointerdown', init));
  timeline.dispatchEvent(new PointerEvent('pointerup', init));
}

/** Selects a track with a clip from 0 to 10, which a split at 4 cuts. */
async function addSplittableClip(editor: Setup['editor']): Promise<void> {
  editor.selectedTrackId = await editor.addTrack({
    name: 'S',
    midi: { notes: [{ midi: 60, name: 'C4', time: 0, duration: 10, velocity: 1 }] },
  });
}

/** Starts playing annotation `a` (2 to 6) via playActive and advances adapter clock to 4. */
async function playingInAnnotation(html = DEFAULT_HTML): Promise<Setup> {
  const s = await setup(html);
  s.track.activeAnnotationId = 'a';
  s.track.playActive();
  await tick(2);
  expect(lastPlay(s.adapter)).toEqual([2, 6]);
  (s.adapter.seek as (time: number) => void)(4);
  return s;
}

describe('daw-editor: switching continuous-play on during a play of an annotation (#1271)', () => {
  it('property set reschedules playback without an end and clears _activePlayEndTime', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    const stopEvents: Event[] = [];
    const playEvents: Event[] = [];
    editor.addEventListener('daw-stop', (e) => stopEvents.push(e));
    editor.addEventListener('daw-play', (e) => playEvents.push(e));
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(adapter.stop).toHaveBeenCalledTimes(1);
    expect(playCalls(adapter)).toEqual([[4, undefined]]);
    expect(editor.isPlaying).toBe(true);
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
    // Reschedule is transparent to consumers: no spurious daw-stop / daw-play.
    expect(stopEvents).toHaveLength(0);
    expect(playEvents).toHaveLength(0);

    // The playhead still moves.
    const times: Event[] = [];
    editor.addEventListener('daw-timeupdate', (e) => times.push(e));
    await tick(3);
    expect(times.length).toBeGreaterThan(0);

    // Advance past the annotation's old end (6 s) — playback stays running.
    (adapter.seek as (time: number) => void)(7);
    await tick(3);
    expect(editor.isPlaying).toBe(true);
  });

  it('setting the continuous-play attribute also drops the end synchronously', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.setAttribute('continuous-play', '');

    expect(track.continuousPlay).toBe(true);
    expect(playCalls(adapter)).toEqual([[4, undefined]]);
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
  });

  it('continuous-play on, Pause, continuous-play off, Play: resume is plain (#1271 / #1269)', async () => {
    const { editor, track, adapter } = await playingInAnnotation();

    track.continuousPlay = true;
    editor.pause();
    track.continuousPlay = false;
    await editor.play();

    expect(lastPlay(adapter)).toEqual([4, undefined]);
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
  });

  it('continuous-play on then off while still playing: the end does not come back', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;
    expect(playCalls(adapter)).toEqual([[4, undefined]]);
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = false;
    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
    (adapter.seek as (time: number) => void)(7);
    await tick(3);
    expect(editor.isPlaying).toBe(true);
  });

  it('Stop after continuous-play dropped the end returns the cursor to where the play began', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;
    expect(playCalls(adapter)).toEqual([[4, undefined]]);
    (adapter.seek as (time: number) => void)(7);
    editor.stop();

    expect(editor.currentTime).toBe(2);
    expect(editor.engine!.getCurrentTime()).toBe(2);
  });

  it('a seekTo after continuous-play dropped the end resets the Stop target to the seeked time', async () => {
    const { editor, track, adapter } = await playingInAnnotation();

    track.continuousPlay = true;
    editor.seekTo(7);
    (adapter.seek as (time: number) => void)(9);
    editor.stop();

    expect(editor.currentTime).toBe(7);
  });

  it('continuousPlay still reflects to and from the continuous-play attribute', async () => {
    const { track } = await setup();
    expect(track.hasAttribute('continuous-play')).toBe(false);

    track.continuousPlay = true;
    await track.updateComplete;
    expect(track.hasAttribute('continuous-play')).toBe(true);

    track.continuousPlay = false;
    await track.updateComplete;
    expect(track.hasAttribute('continuous-play')).toBe(false);
  });

  it('continuous-play on during a resumed play of an annotation drops its end and Stop returns to original start', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 6]);
    (adapter.seek as (time: number) => void)(5);
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(playCalls(adapter)).toEqual([[5, undefined]]);
    (adapter.seek as (time: number) => void)(7);
    editor.stop();
    expect(editor.currentTime).toBe(2);
  });

  it('drops the end even if the annotation was modified or removed since playback started', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    editor.querySelector('daw-annotation#a')!.remove();
    await tick(2);
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(playCalls(adapter)).toEqual([[4, undefined]]);
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
  });
});

describe('daw-editor: continuous-play switched on while a play is starting (#1271)', () => {
  it('in the task of playActive(): the play starts with no end', async () => {
    const { editor, track, adapter } = await setup();
    track.activeAnnotationId = 'a';

    track.playActive();
    track.continuousPlay = true;
    await tick(3);

    expect(playCalls(adapter)).toEqual([[2, undefined]]);
    // A plain play: Pause inside the annotation, continuous play off, Play
    // keeps no end.
    (adapter.seek as (time: number) => void)(4);
    editor.pause();
    track.continuousPlay = false;
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, undefined]);
    (adapter.seek as (time: number) => void)(7);
    await tick(3);
    expect(editor.isPlaying).toBe(true);
  });

  it('on a track that has left the editor: the play keeps its end, as during the play', async () => {
    const { track, adapter } = await setup();
    track.activeAnnotationId = 'a';

    track.playActive();
    track.remove();
    track.continuousPlay = true;
    await tick(3);

    expect(playCalls(adapter)).toEqual([[2, 6]]);
  });

  it('in the task of a Play that carries on a paused play: no end, and Stop returns to its start', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    editor.pause();

    const resumed = editor.play();
    track.continuousPlay = true;
    await resumed;

    expect(lastPlay(adapter)).toEqual([4, undefined]);
    (adapter.seek as (time: number) => void)(7);
    editor.stop();
    expect(editor.currentTime).toBe(2);
  });

  it('a bounded play(start, end) that is starting keeps its end', async () => {
    const { editor, track, adapter } = await setup();

    const started = editor.play(2, 6);
    track.continuousPlay = true;
    await started;

    expect(playCalls(adapter)).toEqual([[2, 6]]);
  });
});

describe('daw-editor: a new selection during a play of an annotation keeps where Stop returns', () => {
  it.each([
    ['after continuous-play went on', true],
    ['after a Pause and a Play', false],
  ])('%s', async (_name, switchOn) => {
    const { editor, track, adapter } = await playingInAnnotation();
    if (switchOn) track.continuousPlay = true;
    else {
      editor.pause();
      await editor.play();
    }
    (adapter.seek as (time: number) => void)(5);

    editor.setSelection(0, 1);
    editor.stop();

    expect(editor.currentTime).toBe(2);
  });

  it('a plain play after a Pause and a new selection forgets it', async () => {
    const { editor } = await playingInAnnotation();
    editor.pause();
    editor.setSelection(0, 1);

    await editor.play();
    editor.stop();

    expect(editor.currentTime).toBe(4);
  });

  it('a seek after the switch is where the next Stop returns', async () => {
    const { editor, track } = await playingInAnnotation();
    track.continuousPlay = true;

    editor.seekTo(8);
    editor.stop();

    expect(editor.currentTime).toBe(8);
  });
});

// The rule of both editors (core's `isSelectionPlay`): while the highlighted
// selection is what plays, continuous play has no effect.
describe('daw-editor: a play of the highlighted selection', () => {
  it('an annotation whose range is the selection keeps its end, switched on during the play', async () => {
    const { editor, track, adapter } = await setup();
    editor.setSelection(2, 6);
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    (adapter.seek as (time: number) => void)(4);

    track.continuousPlay = true;

    expect(playCalls(adapter)).toEqual([[2, 6]]);
  });

  it('and switched on while the play is starting', async () => {
    const { editor, track, adapter } = await setup();
    editor.setSelection(2, 6);
    track.activeAnnotationId = 'a';

    track.playActive();
    track.continuousPlay = true;
    await tick(3);

    expect(playCalls(adapter)).toEqual([[2, 6]]);
  });

  it('resumed after a Pause it is a play of the annotation again, and follows the toggle', async () => {
    const { editor, track, adapter } = await setup();
    editor.setSelection(2, 6);
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    (adapter.seek as (time: number) => void)(4);
    editor.pause();
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 6]);

    track.continuousPlay = true;

    expect(lastPlay(adapter)).toEqual([4, undefined]);
  });

  it('Stop returns to the start of the selection, for an annotation and for a range', async () => {
    const { editor, track } = await setup();
    editor.setSelection(1, 6);
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    editor.stop();
    expect(editor.currentTime).toBe(1);

    await editor.play(4, 6);
    editor.stop();
    expect(editor.currentTime).toBe(1);

    // Not to its end: a play of its own.
    await editor.play(4, 5);
    editor.stop();
    expect(editor.currentTime).toBe(4);
  });
});

describe('daw-editor: a play that is still starting', () => {
  it.each(['stop', 'pause'] as const)('%s() cancels it', async (method) => {
    const { editor, track, adapter } = await setup();
    const plays: Event[] = [];
    editor.addEventListener('daw-play', (e) => plays.push(e));
    track.activeAnnotationId = 'a';

    track.playActive();
    editor[method]();
    await tick(3);

    expect(playCalls(adapter)).toEqual([]);
    expect(editor.isPlaying).toBe(false);
    expect(plays).toHaveLength(0);
    // The cursor rests where it was to start, and the next Play goes on there.
    expect(editor.currentTime).toBe(2);
    await editor.play();
    expect(playCalls(adapter)).toEqual([[2, undefined]]);
  });

  it('a Play with no start, pressed while it waits, goes on from its start', async () => {
    const { editor, track, adapter } = await setup();
    track.activeAnnotationId = 'a';

    track.playActive();
    await editor.play();
    expect(playCalls(adapter)).toEqual([[2, undefined]]);
  });

  it('a resume cancelled by a Stop: the cursor returns to where the play began', async () => {
    const { editor, adapter } = await playingInAnnotation();
    editor.pause();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    void editor.play();
    editor.stop();
    await tick(3);

    expect(playCalls(adapter)).toEqual([]);
    expect(editor.currentTime).toBe(2);
  });

  it('a plain play from a paused place, cancelled by a Stop, stays there', async () => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.seek as (time: number) => void)(3);
    editor.pause();

    void editor.play();
    editor.stop();

    expect(editor.currentTime).toBe(3);
  });

  it('a play from elsewhere ends a paused play of an annotation when it is asked for', async () => {
    const { editor } = await playingInAnnotation();
    editor.pause();

    void editor.play(8);
    editor.stop();

    expect(editor.currentTime).toBe(8);
  });

  it('a play inside the selection, cancelled by a Stop, returns to the start of the selection', async () => {
    const { editor } = await setup();
    editor.setSelection(2, 6);

    void editor.play(4, 6);
    expect(editor.currentTime).toBe(4);
    editor.stop();

    expect(editor.currentTime).toBe(2);
  });

  it('the drawn cursor and `daw-timeupdate` move when the play is asked for', async () => {
    const { editor } = await setup();
    const times: number[] = [];
    editor.addEventListener('daw-timeupdate', (event) =>
      times.push((event as CustomEvent<{ time: number }>).detail.time)
    );

    void editor.play(3);

    expect(times).toEqual([3]);
  });

  it('asked for during another play, it leaves that play where it is until it starts', async () => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.seek as (time: number) => void)(3);

    void editor.play(8);
    expect(editor.currentTime).toBe(3);
    editor.pause();

    expect(editor.currentTime).toBe(3);
  });

  it('refused during another play: nothing plays, and the cursor rests at its start', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });

    await editor.play(8);

    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(8);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });

  it('refused by the audio context during another play: that play ends too', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.init as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no context'));
    const stops = vi.fn();
    editor.addEventListener('daw-stop', stops);

    await editor.play(8);

    expect(editor.isPlaying).toBe(false);
    expect(stops).toHaveBeenCalledTimes(1);
    expect(editor.currentTime).toBe(8);
  });

  it('an adapter that refuses the seek too: play() resolves, and `daw-error` has its error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    (adapter.seek as unknown) = () => {
      throw new Error('no seek');
    };
    const errors: unknown[] = [];
    editor.addEventListener('daw-error', (event) =>
      errors.push((event as CustomEvent<{ operation: string; error: Error }>).detail)
    );

    await expect(editor.play(3)).resolves.toBeUndefined();

    expect(errors).toEqual([{ operation: 'play', error: new Error('no seek') }]);
    expect(editor.currentTime).toBe(3);
  });

  it.each([
    [NaN, undefined],
    [Infinity, undefined],
    [8, NaN],
  ])('play(%s, %s) plays nothing and changes nothing (#954)', async (start, end) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await playingInAnnotation();
    editor.pause();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    await editor.play(start, end);

    expect(playCalls(adapter)).toEqual([]);
    expect(editor.currentTime).toBe(4);
    expect(warn).toHaveBeenCalledTimes(1);
    // The paused play of the annotation is still there to carry on.
    await editor.play();
    expect(lastPlay(adapter)).toEqual([4, 6]);
  });

  it('an adapter that refuses to stop and to seek as well: nothing plays for the editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.init as ReturnType<typeof vi.fn>).mockRejectedValueOnce(new Error('no context'));
    const stop = adapter.stop as ReturnType<typeof vi.fn>;
    stop.mockImplementationOnce(() => {
      throw new Error('no stop');
    });
    (adapter.seek as unknown) = () => {
      throw new Error('no seek');
    };
    const stops = vi.fn();
    editor.addEventListener('daw-stop', stops);

    await editor.play(9);

    expect(stop).toHaveBeenCalled();
    expect(stops).toHaveBeenCalledTimes(1);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(9);
  });

  it('a refused resume leaves the editor stopped, not paused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await playingInAnnotation();
    editor.pause();
    expect(editor.isPaused).toBe(true);
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });
    const stops = vi.fn();
    editor.addEventListener('daw-stop', stops);

    await editor.play();

    expect(editor.isPaused).toBe(false);
    expect(stops).toHaveBeenCalledTimes(1);
    // The frame loop has ended, also though the cursor did not move.
    const frames = vi.fn();
    editor.addEventListener('daw-timeupdate', frames);
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(frames).not.toHaveBeenCalled();
  });

  it('refused during another play: a daw-stop listener acts on the settled editor', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    await editor.play(1);
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });
    const events: string[] = [];
    editor.addEventListener('daw-stop', () => {
      events.push('daw-stop');
      expect(editor.isPlaying).toBe(false);
      editor.seekTo(7);
    });
    editor.addEventListener('daw-error', () => events.push('daw-error'));

    await editor.play(8);

    expect(events).toEqual(['daw-stop', 'daw-error']);
    expect(editor.currentTime).toBe(7);
  });

  it.each([
    ['seekTo()', (editor: Setup['editor']) => editor.seekTo(4)],
    ['a click on the timeline', clickTimeline],
  ] as const)('during a play, %s cancels a newer play that is starting', async (_name, seek) => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    const starting = editor.play(8);
    seek(editor);
    await starting;
    expect(editor.isPlaying).toBe(true);
    expect(playCalls(adapter).some(([start]) => start === 8)).toBe(false);
  });

  it('splitAtPlayhead() whose stop is refused: the split is made, playback ends there', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    await addSplittableClip(editor);
    await editor.play(4);
    const plays = playCalls(adapter).length;
    (adapter.stop as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no stop');
    });
    const events: string[] = [];
    for (const type of ['daw-clip-split', 'daw-stop', 'daw-error']) {
      editor.addEventListener(type, () => events.push(type));
    }

    expect(editor.splitAtPlayhead()).toBe(true);

    expect(events).toEqual(['daw-clip-split', 'daw-stop', 'daw-error']);
    // Stopped again: the first stop threw, and the adapter was still playing.
    expect(adapter.stop).toHaveBeenCalledTimes(2);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(4);
    expect(playCalls(adapter)).toHaveLength(plays);
  });

  it('refused from a standstill: no daw-stop, only daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    const events: string[] = [];
    for (const type of ['daw-stop', 'daw-error']) {
      editor.addEventListener(type, () => events.push(type));
    }
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });
    await editor.play(3);
    expect(events).toEqual(['daw-error']);
  });

  it('play(null) from plain JavaScript plays from the cursor', async () => {
    const { editor, adapter } = await setup();
    editor.seekTo(5);
    await editor.play(null as unknown as undefined);
    expect(playCalls(adapter)).toEqual([[5, undefined]]);
  });

  it('with no adapter the cursor stays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = document.createElement('daw-editor') as Setup['editor'];
    document.body.appendChild(editor);

    await editor.play(3);

    expect(editor.currentTime).toBe(0);
    editor.remove();
  });

  describe('the mark of the annotation the playhead is in', () => {
    async function withList(made: Setup) {
      const list = document.createElement('daw-annotation-list') as HTMLElement & {
        updateComplete: Promise<boolean>;
      };
      list.setAttribute('for', made.track.id);
      document.body.appendChild(list);
      const marked = async () => {
        await made.editor.updateComplete;
        await list.updateComplete;
        // Not a selected track's controls row, which has aria-current too.
        const current = '[aria-current="true"]:not(.controls-row)';
        return [made.editor, list].map(
          (element) => element.shadowRoot!.querySelectorAll(current).length
        );
      };
      return { ...made, list, marked };
    }
    const mark = (editor: HTMLElement, time: number) =>
      editor.dispatchEvent(
        new CustomEvent('daw-timeupdate', { detail: { time }, bubbles: true, composed: true })
      );

    it('is not drawn while a play waits, after its Pause, or after a seek', async () => {
      const { editor, track, marked, list } = await withList(await setup());
      track.activeAnnotationId = 'a';

      track.playActive();
      expect(editor.currentTime).toBe(2);
      expect(await marked()).toEqual([0, 0]);
      editor.pause();
      editor.seekTo(3);
      expect(await marked()).toEqual([0, 0]);
      list.remove();
    });

    it('stays through a Pause, and goes when the next play is refused', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { editor, adapter, marked, list } = await withList(await playingInAnnotation());
      mark(editor, 4);
      expect(await marked()).toEqual([1, 1]);
      editor.pause();
      expect(await marked()).toEqual([1, 1]);

      (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
        throw new Error('no audio');
      });
      await editor.play();

      expect(await marked()).toEqual([0, 0]);
      list.remove();
    });

    it.each([
      ['seekTo()', 'seek', 9, (editor: Setup['editor']) => editor.seekTo(9)],
      ['a click on the timeline', 'seek', null, clickTimeline],
      ['splitAtPlayhead()', 'play', 4, (editor: Setup['editor']) => editor.splitAtPlayhead()],
    ] as const)(
      '%s whose restart is refused ends playback: no mark, daw-stop, daw-error',
      async (_name, operation, cursor, restart) => {
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        const made = await withList(await playingInAnnotation());
        const { editor, adapter, marked, list } = made;
        if (operation === 'play') await addSplittableClip(editor);
        mark(editor, 4);
        expect(await marked()).toEqual([1, 1]);
        const events: string[] = [];
        editor.addEventListener('daw-stop', () => events.push('stop'));
        editor.addEventListener('daw-error', (event) =>
          events.push((event as CustomEvent<{ operation: string }>).detail.operation)
        );
        (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
          throw new Error('no audio');
        });

        restart(editor);

        expect(events).toEqual(['stop', operation]);
        expect(editor.isPlaying).toBe(false);
        expect(await marked()).toEqual([0, 0]);
        const rest = editor.currentTime;
        if (cursor !== null) expect(rest).toBe(cursor);
        editor.stop();
        expect(editor.currentTime).toBe(rest);
        list.remove();
      }
    );
  });

  it('the editor leaving the page cancels it', async () => {
    const { editor, track, adapter } = await setup();
    track.activeAnnotationId = 'a';

    track.playActive();
    editor.remove();
    await tick(3);

    expect(playCalls(adapter)).toEqual([]);
  });

  it('refused, a Stop leaves the cursor where it was to start (a resume too)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await playingInAnnotation();
    editor.pause();
    const refuse = () => {
      throw new Error('no audio');
    };
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(refuse);
    await editor.play();
    editor.stop();
    expect(editor.currentTime).toBe(4);

    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(refuse);
    await editor.play(8);
    expect(editor.currentTime).toBe(8);
    editor.stop();
    expect(editor.currentTime).toBe(8);
  });

  it('a newer play replaces it', async () => {
    const { editor, adapter } = await setup();

    const first = editor.play(1);
    await editor.play(3);
    await first;

    expect(playCalls(adapter)).toEqual([[3, undefined]]);
  });

  it('refused after a Stop: a warning, and no daw-error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await setup();
    const errors: Event[] = [];
    editor.addEventListener('daw-error', (e) => errors.push(e));
    adapter.init = vi.fn().mockRejectedValue(new Error('no audio'));

    const started = editor.play(1);
    editor.stop();
    await started;

    expect(errors).toHaveLength(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('on a replaced request'));
  });
});

describe('daw-editor: when continuous-play changes must leave playback alone (#1271)', () => {
  it('started with continuous-play on, then switched off: leaves audio untouched and keeps no end', async () => {
    const { editor, track, adapter } = await setup(`<daw-annotation-track id="s" continuous-play>
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
    </daw-annotation-track>`);
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    expect(lastPlay(adapter)).toEqual([2, undefined]);
    (adapter.seek as (time: number) => void)(4);
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = false;

    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
    (adapter.seek as (time: number) => void)(7);
    await tick(3);
    expect(editor.isPlaying).toBe(true);
  });

  it('a bounded play(start, end) that is not of an annotation keeps its end when continuous-play turns on', async () => {
    const { editor, track, adapter } = await setup();
    await editor.play(2, 6);
    expect(lastPlay(adapter)).toEqual([2, 6]);
    (adapter.seek as (time: number) => void)(4);
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(6);
  });

  it('switching continuous-play on on a different annotation track leaves the playing track untouched', async () => {
    const html = `<daw-annotation-track id="s">
        <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      </daw-annotation-track>
      <daw-annotation-track id="other">
        <daw-annotation id="x" start="1" end="3">X</daw-annotation>
      </daw-annotation-track>`;
    const { editor, adapter } = await playingInAnnotation(html);
    const other = editor.querySelector('daw-annotation-track#other') as DawAnnotationTrackElement;
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    other.continuousPlay = true;

    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(6);
  });

  it('switching continuous-play on while paused does not start playback', async () => {
    const { editor, track, adapter } = await playingInAnnotation();
    editor.pause();
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(editor.isPlaying).toBe(false);
    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
  });

  it('re-assigning continuousPlay = true when already true does not restart audio', async () => {
    const { track, adapter } = await playingInAnnotation();
    track.continuousPlay = true;
    (adapter.stop as ReturnType<typeof vi.fn>).mockClear();
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();

    track.continuousPlay = true;

    expect(adapter.stop).not.toHaveBeenCalled();
    expect(adapter.play).not.toHaveBeenCalled();
  });
});

describe('daw-editor: continuous-play reschedule failures (#1271)', () => {
  it('a reschedule whose adapter.play throws stops playback, rests at currentPos, and dispatches daw-stop and daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, track, adapter } = await playingInAnnotation();
    const stops: Event[] = [];
    const errors: CustomEvent[] = [];
    editor.addEventListener('daw-stop', (e) => stops.push(e));
    editor.addEventListener('daw-error', (e) => errors.push(e as CustomEvent));
    (adapter.play as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no audio');
    });

    track.continuousPlay = true;

    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(4);
    expect((editor as unknown as { _activePlayEndTime: number | null })._activePlayEndTime).toBe(
      null
    );
    expect(stops).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].detail.operation).toBe('play');
  });

  it('a reschedule whose adapter.stop throws stops playback without calling play and dispatches daw-stop and daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, track, adapter } = await playingInAnnotation();
    const stops: Event[] = [];
    const errors: CustomEvent[] = [];
    editor.addEventListener('daw-stop', (e) => stops.push(e));
    editor.addEventListener('daw-error', (e) => errors.push(e as CustomEvent));
    (adapter.play as ReturnType<typeof vi.fn>).mockClear();
    (adapter.stop as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('stop refused');
    });

    track.continuousPlay = true;

    expect(adapter.play).not.toHaveBeenCalled();
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(4);
    expect(stops).toHaveLength(1);
    expect(errors).toHaveLength(1);
    expect(errors[0].detail.operation).toBe('play');

    // The cursor rests there for the engine too: the next Play starts there.
    await editor.play();
    expect(lastPlay(adapter)[0]).toBe(4);
  });
});
