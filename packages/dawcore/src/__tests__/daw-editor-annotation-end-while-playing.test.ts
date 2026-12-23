// #1295: a play of an annotation ends at the end the annotation has now (core's
// `annotationPlayEnd`, the React providers' rule too): an end edited while it
// plays moves the end of the play, the audio's included.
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

const HTML = `<daw-annotation-track id="s" editable>
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      <daw-annotation id="b" start="10" end="12">B</daw-annotation>
    </daw-annotation-track>`;

type Adapter = ReturnType<typeof makeFakeAdapter>['adapter'];
interface Setup {
  editor: DawEditorElement;
  track: DawAnnotationTrackElement;
  adapter: Adapter;
  /** The events of the editor since the last clear. */
  events: string[];
}
type AnnotationElement = HTMLElement & { start: number; end: number; startTick: number };

const plays = (adapter: Adapter) => (adapter.play as ReturnType<typeof vi.fn>).mock.calls;
const setTime = (adapter: Adapter, time: number) => (adapter.seek as (t: number) => void)(time);
const annotation = ({ editor }: Setup, id = 'a') =>
  editor.querySelector('daw-annotation#' + id) as AnnotationElement;

async function setup(html = HTML): Promise<Setup> {
  const fake = makeFakeAdapter();
  (fake.adapter.play as ReturnType<typeof vi.fn>).mockImplementation((start: number) =>
    setTime(fake.adapter, start)
  );
  const editor = await mountEditor({ adapter: fake.adapter, html });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track#s') as DawAnnotationTrackElement;
  const events: string[] = [];
  for (const type of ['daw-play', 'daw-stop', 'daw-pause', 'daw-error']) {
    editor.addEventListener(type, () => events.push(type));
  }
  return { editor, track, adapter: fake.adapter, events };
}

/** Plays annotation `a` (2 to 6), and is at 4. */
async function playing(html = HTML): Promise<Setup> {
  const s = await setup(html);
  s.track.activeAnnotationId = 'a';
  s.track.playActive();
  await tick(2);
  expect(plays(s.adapter)).toEqual([[2, 6]]);
  setTime(s.adapter, 4);
  await tick(1);
  s.events.length = 0;
  return s;
}

/** The first of the times (every 0.5 s to 14) playback has stopped at, or null. */
async function stopsAt({ editor, adapter }: Setup, from = 4): Promise<number | null> {
  for (let time = from; time <= 14; time += 0.5) {
    setTime(adapter, time);
    await tick(2);
    if (!editor.isPlaying) return time;
  }
  return null;
}

describe('daw-editor: the end of an annotation edited while it plays (#1295)', () => {
  it.each([
    ['later', 8],
    ['earlier, still ahead of the playhead', 5],
  ])('moved %s: the audio goes on from where it is, to the new end', async (_name, end) => {
    const s = await playing();
    annotation(s).end = end;
    await tick(2);
    expect(plays(s.adapter)).toEqual([
      [2, 6],
      [4, end],
    ]);
    expect(s.editor.isPlaying).toBe(true);
    expect(s.events).toEqual([]); // the restart is not a stop and a play
    expect(await stopsAt(s)).toBe(end);
    expect(s.events).toEqual(['daw-stop']);
    expect(s.editor.currentTime).toBe(2);
    expect(s.editor.engine!.getCurrentTime()).toBe(2);
  });

  it('moved behind the playhead: playback stops, the cursor back at the start', async () => {
    const s = await playing();
    annotation(s).end = 3;
    await tick(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.events).toEqual(['daw-stop']);
    expect(s.editor.currentTime).toBe(2);
    expect(plays(s.adapter)).toHaveLength(1);
  });

  it('moved by a linked neighbour', async () => {
    const s = await playing(
      HTML.replace('editable', 'editable link-endpoints').replace('start="10"', 'start="6"')
    );
    s.track.activeAnnotationId = 'b';
    s.track.moveStartBoundary(1000);
    expect(annotation(s).end).toBe(7);
    expect(await stopsAt(s)).toBe(7);
  });

  it('moved and moved back: the first end counts again', async () => {
    const s = await playing();
    annotation(s).end = 8;
    await tick(2);
    annotation(s).end = 6;
    await tick(2);
    expect(plays(s.adapter)).toEqual([
      [2, 6],
      [4, 8],
      [4, 6],
    ]);
  });

  it('several edits in one task restart the audio once', async () => {
    const s = await playing();
    for (const end of [7, 8, 9]) {
      annotation(s).end = end;
      void s.track.annotations; // a read lands the edit
    }
    await tick(2);
    expect(plays(s.adapter)).toEqual([
      [2, 6],
      [4, 9],
    ]);
  });

  it('an edit that does not move the end leaves the audio alone', async () => {
    const s = await playing();
    annotation(s).start = 2.5;
    annotation(s, 'b').end = 13;
    await tick(2);
    expect(plays(s.adapter)).toHaveLength(1);
  });

  it('the annotation removed: the play keeps the last end it had', async () => {
    const s = await playing();
    annotation(s).end = 7;
    await tick(2);
    annotation(s).remove();
    await tick(2);
    expect(plays(s.adapter)).toHaveLength(2);
    expect(await stopsAt(s)).toBe(7);
  });

  it('its track removed: the play keeps the last end it had', async () => {
    const s = await playing();
    const element = annotation(s);
    s.track.remove();
    element.end = 8;
    await tick(2);
    expect(await stopsAt(s)).toBe(6);
  });

  it('its track put back after an edit made out of the page: that end counts', async () => {
    const s = await playing();
    const element = annotation(s);
    s.track.remove();
    await tick(2);
    element.end = 8;
    s.editor.append(s.track);
    await tick(3);
    expect(await stopsAt(s)).toBe(8);
  });

  it('renamed, then edited: the play follows the annotation', async () => {
    const s = await playing();
    const element = annotation(s);
    element.id = 'z';
    await tick(2);
    element.end = 8;
    await tick(2);
    expect(await stopsAt(s)).toBe(8);
  });

  it('edited while paused: the resumed play ends at the new end', async () => {
    const s = await playing();
    s.editor.pause();
    annotation(s).end = 8;
    await tick(2);
    expect(plays(s.adapter)).toHaveLength(1);
    await s.editor.play();
    expect(await stopsAt(s)).toBe(8);
    expect(s.editor.currentTime).toBe(2);
  });

  it('an edit and a pause in one task: paused, and the resume ends at the new end', async () => {
    const s = await playing();
    annotation(s).end = 8;
    void s.track.annotations;
    s.editor.pause();
    await tick(2);
    expect(plays(s.adapter)).toHaveLength(1);
    await s.editor.play();
    expect(await stopsAt(s)).toBe(8);
  });

  it('moved behind the cursor while paused: Play is a plain play', async () => {
    const s = await playing();
    s.editor.pause();
    annotation(s).end = 3;
    await tick(2);
    await s.editor.play();
    expect(await stopsAt(s)).toBeNull();
  });

  it('continuous play switched on during the play: no edit gives it an end again', async () => {
    const s = await playing();
    s.track.continuousPlay = true;
    s.track.continuousPlay = false;
    annotation(s).end = 8;
    await tick(2);
    expect(await stopsAt(s)).toBeNull();
  });

  it('a play with an end of its own does not follow the annotation it is in', async () => {
    const s = await setup();
    await s.editor.play(2, 6);
    setTime(s.adapter, 4);
    annotation(s).end = 8;
    await tick(2);
    expect(await stopsAt(s)).toBe(6);
  });

  it('with looping on it is still the bounded play, without the loop', async () => {
    const s = await setup();
    s.editor.engine!.setLoopRegion(1, 5);
    s.editor.engine!.setLoopEnabled(true);
    s.track.activeAnnotationId = 'a';
    s.track.playActive();
    await tick(2);
    setTime(s.adapter, 4);
    annotation(s).end = 8;
    await tick(2);
    expect(plays(s.adapter)[1]).toEqual([4, 8]);
    expect((s.adapter.setLoop as ReturnType<typeof vi.fn>).mock.lastCall![0]).toBe(false);
  });

  it('an annotation whose range is the selection is followed too', async () => {
    const s = await setup();
    s.editor.setSelection(2, 6);
    s.track.activeAnnotationId = 'a';
    s.track.playActive();
    await tick(2);
    setTime(s.adapter, 4);
    annotation(s).end = 8;
    await tick(2);
    expect(await stopsAt(s)).toBe(8);
    expect(s.editor.currentTime).toBe(2);
  });

  it('a tempo change moves the end of a tick-based annotation', async () => {
    // 120 BPM, 960 ticks a beat: 1 s is 1920 ticks.
    const s = await setup(
      '<daw-annotation-track id="s"><daw-annotation id="a" start-tick="3840" end-tick="11520">A</daw-annotation></daw-annotation-track>'
    );
    s.track.activeAnnotationId = 'a';
    s.track.playActive();
    await tick(2);
    expect(plays(s.adapter)).toEqual([[2, 6]]);
    setTime(s.adapter, 4);
    s.editor.bpm = 60;
    await tick(3);
    expect(plays(s.adapter)[1]).toEqual([4, 12]);
  });

  describe('an edge drag', () => {
    interface DragHandler {
      onPointerDown(e: unknown, track: DawAnnotationTrackElement): void;
      _onPointerMove(e: unknown): void;
      _onPointerUp(e: unknown): void;
      cancel(): void;
    }
    /** Drags the end of `a` by `px` (about 46.9 px a second), and holds it. */
    async function dragEnd(s: Setup, px: number) {
      await s.editor.updateComplete;
      const target = s.editor.shadowRoot!.querySelector(
        '.annotation-box[data-annotation-id="a"] .annotation-boundary[data-edge="end"]'
      );
      expect(target).not.toBeNull();
      const at = (clientX: number) => ({
        target,
        clientX,
        pointerId: 1,
        isPrimary: true,
        button: 0,
        stopPropagation() {},
        preventDefault() {},
      });
      const drag = (s.editor as unknown as { _annotationDrag: DragHandler })._annotationDrag;
      drag.onPointerDown(at(500), s.track);
      drag._onPointerMove(at(500 + px));
      await tick(2);
      return { release: () => drag._onPointerUp(at(500 + px)), cancel: () => drag.cancel() };
    }

    it('counts from its release, as in the React editor', async () => {
      const s = await playing();
      const { release } = await dragEnd(s, 94);
      const dragged = annotation(s).end;
      expect(dragged).toBeGreaterThan(7);
      expect(plays(s.adapter)).toHaveLength(1);
      release();
      await tick(2);
      expect(plays(s.adapter)[1]).toEqual([4, dragged]);
    });

    it('given up for a press on another track counts from then', async () => {
      const s = await playing(
        HTML +
          '<daw-annotation-track id="other" editable><daw-annotation id="o" start="1" end="3">O</daw-annotation></daw-annotation-track>'
      );
      await dragEnd(s, 94);
      const dragged = annotation(s).end;
      const drag = (s.editor as unknown as { _annotationDrag: DragHandler })._annotationDrag;
      const target = s.editor.shadowRoot!.querySelector(
        '.annotation-box[data-annotation-id="o"] .annotation-boundary[data-edge="end"]'
      );
      drag.onPointerDown(
        {
          target,
          clientX: 0,
          pointerId: 2,
          isPrimary: true,
          button: 0,
          stopPropagation() {},
          preventDefault() {},
        },
        s.editor.querySelector('#other') as DawAnnotationTrackElement
      );
      await tick(2);
      expect(plays(s.adapter)[1]).toEqual([4, dragged]);
    });

    it('drawn behind the playhead and cancelled: the play goes on as it was', async () => {
      const s = await playing();
      const { cancel } = await dragEnd(s, -140);
      expect(annotation(s).end).toBeLessThan(4);
      expect(s.editor.isPlaying).toBe(true);
      cancel();
      await tick(2);
      expect(plays(s.adapter)).toHaveLength(1);
      expect(await stopsAt(s)).toBe(6);
    });
  });

  describe('a play that waits for the audio context', () => {
    async function waiting() {
      const s = await setup();
      let resume = () => {};
      (s.adapter.init as ReturnType<typeof vi.fn>).mockImplementation(
        () => new Promise<void>((resolve) => (resume = resolve))
      );
      s.track.activeAnnotationId = 'a';
      s.track.playActive();
      await tick(1);
      return { ...s, resume: () => resume() };
    }

    it('starts with the end the annotation has then', async () => {
      const s = await waiting();
      annotation(s).end = 8;
      await tick(1);
      expect(plays(s.adapter)).toEqual([]);
      s.resume();
      await tick(2);
      expect(plays(s.adapter)).toEqual([[2, 8]]);
      expect(await stopsAt(s)).toBe(8);
    });

    it('does not start when the annotation was moved ahead of it', async () => {
      const s = await waiting();
      annotation(s).start = 0;
      annotation(s).end = 1;
      await tick(1);
      s.resume();
      await tick(2);
      expect(plays(s.adapter)).toEqual([]);
      expect(s.editor.isPlaying).toBe(false);
      expect(s.events).toEqual([]);
      expect(s.editor.currentTime).toBe(2);
    });

    it('does not start over another play that runs: that one is stopped', async () => {
      const s = await setup();
      await s.editor.play(10);
      let resume = () => {};
      (s.adapter.init as ReturnType<typeof vi.fn>).mockImplementation(
        () => new Promise<void>((resolve) => (resume = resolve))
      );
      s.track.activeAnnotationId = 'a';
      s.track.playActive();
      await tick(1);
      annotation(s).start = 0;
      annotation(s).end = 1;
      await tick(1);
      s.events.length = 0;
      resume();
      await tick(2);
      expect(plays(s.adapter)).toEqual([[10, undefined]]);
      expect(s.editor.isPlaying).toBe(false);
      expect(s.events).toEqual(['daw-stop']);
      expect(s.editor.currentTime).toBe(2);
    });

    it('keeps its end when its track left the page', async () => {
      const s = await waiting();
      const element = annotation(s);
      s.track.remove();
      element.end = 8;
      await tick(1);
      s.resume();
      await tick(2);
      expect(plays(s.adapter)).toEqual([[2, 6]]);
    });

    it('follows a rename', async () => {
      const s = await waiting();
      const element = annotation(s);
      element.id = 'z';
      await tick(1);
      element.end = 8;
      await tick(1);
      s.resume();
      await tick(2);
      expect(plays(s.adapter)).toEqual([[2, 8]]);
    });
  });

  it('a restart the adapter refuses ends as a refused play', async () => {
    const s = await playing();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    (s.adapter.play as ReturnType<typeof vi.fn>).mockImplementation(() => {
      throw new Error('no device');
    });
    annotation(s).end = 8;
    await tick(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.events).toEqual(['daw-stop', 'daw-error']);
    expect(s.editor.currentTime).toBe(4);
  });
});
