/* eslint-disable @typescript-eslint/no-explicit-any */
// Beat-based annotations are where the clips are when the timeline has several
// tempos (#1099), also without an engine: the real native adapter.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { native } from './helpers/native-adapter';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-annotation');
  await import('../elements/daw-annotation-track');
});
beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
});
const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 120 bpm for one beat, then 60: beat 4 is at 3.5 s, beat 6 at 5.5 s. `tempoAt` 0: 60 bpm all along. */
async function mount({
  before = (_editor: any) => {},
  adapter = native() as any,
  tempoAt = 1,
} = {}) {
  const editor: any = await mountEditor({
    adapter: adapter as any,
    before: (e: any) => {
      stubPeakPipeline(e);
      before(e);
    },
  });
  editors.push(editor);
  const lane: any = document.createElement('daw-annotation-track');
  lane.editable = true;
  lane.innerHTML = '<daw-annotation id="a" start-beat="4" end-beat="6"></daw-annotation>';
  editor.appendChild(lane);
  const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(9), start: 2, duration: 1 });
  editor.arrangement.setTracks([createTrack({ name: 't', timebase: 'beats', clips: [clip] })]);
  await tick(2);
  editor.engine.setTempo(60, tempoAt);
  await tick(2);
  await editor.updateComplete;
  const a = () => lane.annotations[0];
  const clipStart = () => editor.arrangement.getTracks()[0].clips[0].start;
  return { editor, lane, a, clipStart };
}

/** Drags the end of the annotation by `px`. */
function dragEnd(editor: any, lane: any, px: number) {
  const target = editor.shadowRoot.querySelector('.annotation-boundary[data-edge="end"]');
  const at = (clientX: number) => ({
    target,
    clientX,
    pointerId: 1,
    isPrimary: true,
    button: 0,
    stopPropagation() {},
    preventDefault() {},
  });
  editor._annotationDrag.onPointerDown(at(500), lane);
  editor._annotationDrag._onPointerMove(at(500 + px));
}

describe('beat-based annotations of <daw-editor> with several tempos', () => {
  it('are at the times of the clips on their beats', async () => {
    const { a, clipStart } = await mount();
    expect(clipStart()).toBe(3.5);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5, startBeat: 4, endBeat: 6 });
  });

  it('a boundary key moves an edge by its time at the tempo there', async () => {
    const { lane, a } = await mount();
    lane.activeAnnotationId = 'a';
    lane.moveEndBoundary(500);
    expect(a()).toMatchObject({ endBeat: 6.5, end: 6 });
  });

  it('a dragged edge stays under the pointer', async () => {
    const { editor, lane, a } = await mount();
    dragEnd(editor, lane, 100);
    const seconds = (100 * editor.samplesPerPixel) / 48000;
    // 60 bpm there: a beat a second.
    expect(a().end).toBeCloseTo(5.5 + seconds, 8);
    expect(a().endBeat).toBeCloseTo(6 + seconds, 5);
  });

  it('a dragged edge snaps to a time of the time ruler', async () => {
    const { editor, lane, a } = await mount();
    editor.snapTo = 'second';
    dragEnd(editor, lane, 40);
    expect(a()).toMatchObject({ endBeat: 6.5, end: 6 });
  });

  it('a dragged edge snaps to a beat, whatever the tempo there', async () => {
    const { editor, lane, a } = await mount();
    editor.snapTo = 'beat';
    dragEnd(editor, lane, 40);
    expect(a()).toMatchObject({ endBeat: 7, end: 6.5 });
  });

  // `bpm` is the tempo at the start of the timeline, and no beat after it need lie on its beats.
  it.each([
    ['a tempo set at a beat', { tempoAt: 2, bpm: 120, edge: 5, clip: 3 }],
    ['one tempo, set on the engine: bpm follows it', { tempoAt: 0, bpm: 60, edge: 6, clip: 4 }],
  ])('%s: an edge and a clip snap to its beats', async (_, at) => {
    const { editor, lane, a, clipStart } = await mount({
      tempoAt: at.tempoAt,
      before: (e) =>
        Object.assign(e, {
          samplesPerPixel: 480,
          snapTo: 'beat',
          clipHeaders: true,
          interactiveClips: true,
        }),
    });
    expect(editor.bpm).toBe(at.bpm);
    const pointer = (type: string, clientX: number) =>
      new PointerEvent(type, { clientX, pointerId: 1, isPrimary: true, bubbles: true });
    // 100 px to a second: 0.3 s later, from a beat of both.
    dragEnd(editor, lane, 30);
    expect(a().end).toBe(at.edge);
    editor._annotationDrag._onPointerUp(pointer('pointerup', 530));
    const down = pointer('pointerdown', 100);
    const header = editor.shadowRoot.querySelector('.clip-header');
    Object.defineProperty(down, 'composedPath', { value: () => [header] });
    editor._pointer.onPointerDown(down);
    const timeline = editor.shadowRoot.querySelector('.timeline');
    timeline.dispatchEvent(pointer('pointermove', 130));
    expect(editor._clipPointer.isDragging).toBe(true);
    timeline.dispatchEvent(pointer('pointerup', 130));
    expect(clipStart()).toBe(at.clip);
  });

  it('keep the tempo map of the engine when the page sets another adapter over it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, lane, a } = await mount();
    editor.adapter = native({ tempo: 30 });
    lane.activeAnnotationId = 'a';
    lane.moveEndBoundary(500);
    expect(a()).toMatchObject({ start: 3.5, end: 6 });
  });

  it('are the same with an adapter that is not told the tempo', async () => {
    const adapter = makeFakeAdapter().adapter as any;
    delete adapter.setMusicalTime;
    const { a } = await mount({ adapter });
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
  });
});

describe('beat-based annotations of <daw-editor> while it has no engine', () => {
  async function takenOut(tempoAt = 1, adapter: any = native()) {
    const mounted = await mount({ tempoAt, adapter });
    const { editor, lane, a } = mounted;
    const events: string[] = [];
    editor.addEventListener('daw-annotation-update', () => events.push('update'));
    const before = a();
    const told = vi.fn();
    lane.annotationStore.subscribe(told);
    editor.remove();
    await tick(2);
    document.body.append(editor);
    await tick(2);
    expect(editor.engine).toBeNull();
    expect(a()).toEqual(before);
    return { ...mounted, events, told };
  }

  it('keep their seconds, and nobody is told of a change', async () => {
    const { editor, a, events, told } = await takenOut();
    editor.adapter = native();
    await tick(3);
    expect(editor.engine).not.toBeNull();
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
    expect(events).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it.each([
    ['native', () => native() as any],
    ['one that is told no tempo', () => makeFakeAdapter().adapter as any],
  ])('follow a bpm the page sets, with the clips, at once: %s', async (_, adapter) => {
    const { editor, a, clipStart } = await takenOut(0, adapter());
    expect([a().start, a().end, clipStart()]).toEqual([4, 6, 4]);
    editor.bpm = 120;
    expect([a().start, a().end, clipStart()]).toEqual([2, 3, 2]);
    editor.adapter = adapter();
    await tick(3);
    expect([a().start, a().end, clipStart()]).toEqual([2, 3, 2]);
  });

  it('get the seconds of other beats at once', async () => {
    const { lane, a } = await takenOut();
    lane.querySelector('daw-annotation').endBeat = 5;
    await tick(2);
    expect(a()).toMatchObject({ start: 3.5, end: 4.5, endBeat: 5 });
  });

  it('that are new get the seconds of the tempos, whatever seconds they came with', async () => {
    const { lane } = await takenOut();
    lane.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="n" start-beat="8" end-beat="10"></daw-annotation>' +
        '<daw-annotation id="s" start="9" end="10" start-beat="10" end-beat="12"></daw-annotation>'
    );
    await tick(2);
    expect(lane.annotations).toMatchObject([
      { id: 'a', start: 3.5, end: 5.5 },
      { id: 'n', start: 7.5, end: 9.5 },
      { id: 's', start: 9.5, end: 11.5 },
    ]);
  });

  it('are edited by key and by drag', async () => {
    const { editor, lane, a } = await takenOut();
    lane.activeAnnotationId = 'a';
    lane.moveEndBoundary(500);
    expect(a()).toMatchObject({ endBeat: 6.5, end: 6 });
    await editor.updateComplete;
    dragEnd(editor, lane, 100);
    expect(a().end).toBeCloseTo(6 + (100 * editor.samplesPerPixel) / 48000, 8);
  });

  it('a drag that the end of the engine cuts off puts its edge back', async () => {
    const { editor, lane, a } = await mount();
    const before = a();
    dragEnd(editor, lane, 100);
    expect(a()).not.toEqual(before);
    editor._disposeEngine();
    expect(a()).toEqual(before);
  });

  it('are there after an adapter that cannot be built on', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, a } = await takenOut();
    editor.adapter = Object.assign(native(), {
      setTracks: () => {
        throw new Error('no tracks');
      },
    });
    await tick(3);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
  });

  it("before the first engine, count at the page's bpm", async () => {
    const editor: any = document.createElement('daw-editor');
    stubPeakPipeline(editor);
    editors.push(editor);
    const lane: any = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-beat="4" end-beat="6"></daw-annotation>';
    editor.appendChild(lane);
    document.body.append(editor);
    await tick(2);
    expect(lane.annotations[0]).toMatchObject({ start: 2, end: 3 });
    // Taken out and put back: there was no engine to lose.
    editor.remove();
    await tick(2);
    document.body.append(editor);
    await tick(2);
    editor.bpm = 60;
    expect(lane.annotations[0]).toMatchObject({ start: 4, end: 6 });
  });
});
