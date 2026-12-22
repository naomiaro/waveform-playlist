// #1084 (maintainer): while playback is paused the playing mark (the box and
// the list row, `aria-current="true"`) follows the cursor, as it follows the
// playhead during playback; none in a gap. Only a pause has a mark at rest.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawAnnotationListElement } from '../elements/daw-annotation-list';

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

interface Setup {
  editor: DawEditorElement;
  track: DawAnnotationTrackElement;
  list: DawAnnotationListElement;
  setTime(time: number): void;
}

function makeList(): DawAnnotationListElement {
  const list = document.createElement('daw-annotation-list') as DawAnnotationListElement;
  list.setAttribute('for', 's');
  document.body.append(list);
  return list;
}

async function setup(): Promise<Setup> {
  const { adapter } = makeFakeAdapter();
  const setTime = (time: number) => (adapter.seek as (t: number) => void)(time);
  (adapter.play as ReturnType<typeof vi.fn>).mockImplementation(setTime);
  const editor = await mountEditor({ adapter, html: HTML });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
  return { editor, track, list: makeList(), setTime };
}

/** The ids marked: of the boxes, and of the list's rows. The two always agree. */
async function marks({ editor, list, track }: Setup): Promise<string[]> {
  await tick(2);
  await editor.updateComplete;
  await list.updateComplete;
  const boxes = [
    ...editor.shadowRoot!.querySelectorAll<HTMLElement>('.annotation-box[aria-current="true"]'),
  ].map((box) => box.dataset.annotationId!);
  const rows = [...list.shadowRoot!.querySelectorAll('.annotation-cell')].flatMap((cell, i) =>
    cell.getAttribute('aria-current') === 'true' ? [track.annotations[i].id] : []
  );
  expect(rows).toEqual(boxes);
  return boxes;
}

async function paused(): Promise<Setup> {
  const s = await setup();
  s.track.activeAnnotationId = 'a';
  s.track.playActive();
  await tick(2);
  s.setTime(4);
  await tick(2);
  s.editor.pause();
  expect(s.editor.isPaused).toBe(true);
  expect(await marks(s)).toEqual(['a']);
  return s;
}

describe('daw-editor: the playing mark while paused (#1084)', () => {
  it('a seek moves it to the annotation the cursor is in, and to none in a gap', async () => {
    const s = await paused();
    s.editor.seekTo(11);
    expect(await marks(s)).toEqual(['b']);
    s.editor.seekTo(8);
    expect(await marks(s)).toEqual([]);
    s.editor.seekTo(2);
    expect(await marks(s)).toEqual(['a']);
    s.editor.seekTo(6);
    expect(await marks(s)).toEqual([]);
  });

  it('a selection moves the cursor, and the mark with it', async () => {
    const s = await paused();
    s.editor.setSelection(10.5, 11);
    expect(await marks(s)).toEqual(['b']);
    s.editor.setSelection(8, 8);
    expect(await marks(s)).toEqual([]);
  });

  it('an annotation moved under the cursor is marked, one moved away or removed is not', async () => {
    const s = await paused();
    s.editor.querySelector('#a')!.remove();
    expect(await marks(s)).toEqual([]);
    const added = document.createElement('daw-annotation');
    added.id = 'c';
    added.setAttribute('start', '3');
    added.setAttribute('end', '5');
    s.track.prepend(added);
    expect(await marks(s)).toEqual(['c']);
  });

  it('a track and a list that arrive while paused show it', async () => {
    const s = await paused();
    s.list.remove();
    s.track.remove();
    await tick(2);
    s.editor.seekTo(11);
    s.editor.append(s.track);
    await tick(3);
    expect(await marks({ ...s, list: makeList() })).toEqual(['b']);
  });

  describe('an edge drag counts from its release, as in the React editor', () => {
    interface DragHandler {
      onPointerDown(e: unknown, track: DawAnnotationTrackElement): void;
      _onPointerMove(e: unknown): void;
      _onPointerUp(e: unknown): void;
      cancel(): void;
    }
    /** Drags the end of `a` (at 6) back to about 3 and holds it. */
    async function dragBack(s: Setup) {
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
      drag._onPointerMove(at(360));
      await tick(2);
      expect(s.track.annotations[0].end).toBeLessThan(4);
      return { release: () => drag._onPointerUp(at(360)), cancel: () => drag.cancel() };
    }

    it('while paused', async () => {
      const s = await paused();
      const { release } = await dragBack(s);
      expect(await marks(s)).toEqual(['a']);
      release();
      expect(await marks(s)).toEqual([]);
    });

    it('while paused, cancelled: the mark never moves', async () => {
      const s = await paused();
      const { cancel } = await dragBack(s);
      s.editor.seekTo(5);
      expect(await marks(s)).toEqual(['a']);
      cancel();
      expect(await marks(s)).toEqual(['a']);
    });

    it('while playing', async () => {
      const s = await setup();
      await s.editor.play(4);
      expect(await marks(s)).toEqual(['a']);
      const { release } = await dragBack(s);
      s.setTime(5);
      expect(await marks(s)).toEqual(['a']);
      release();
      s.setTime(5.1);
      expect(await marks(s)).toEqual([]);
    });
  });

  it('a Play after the seek goes on with the mark where the cursor is', async () => {
    const s = await paused();
    s.editor.seekTo(11);
    await s.editor.play();
    expect(await marks(s)).toEqual(['b']);
    s.setTime(13);
    expect(await marks(s)).toEqual([]);
  });

  it('stopped, a seek marks nothing: before any play, and after a Stop', async () => {
    const s = await setup();
    s.editor.seekTo(11);
    expect(await marks(s)).toEqual([]);
    await s.editor.play(4);
    await tick(2);
    s.editor.pause();
    expect(await marks(s)).toEqual(['a']);
    s.editor.stop();
    expect(await marks(s)).toEqual([]);
    s.editor.seekTo(11);
    expect(await marks(s)).toEqual([]);
    s.editor.querySelector('#b')!.setAttribute('end', '13');
    expect(await marks(s)).toEqual([]);
  });
});
