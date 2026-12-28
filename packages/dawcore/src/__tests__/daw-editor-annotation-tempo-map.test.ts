/* eslint-disable @typescript-eslint/no-explicit-any */
// Tick-based annotations are where the clips are when the timeline has several
// tempos and the page gives no tick callbacks (#1099): the real native adapter.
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

/** 120 bpm for one beat, then 60: beat 4 (tick 3840) is at 3.5 s, beat 6 at 5.5 s. `tempoAt` 0: 60 bpm all along. */
async function mount({
  before = (_editor: any) => {},
  adapter = native() as any,
  tempoAt = 960,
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
  lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
  editor.appendChild(lane);
  const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(9), start: 2, duration: 1 });
  editor.arrangement.setTracks([createTrack({ name: 't', timebase: 'ticks', clips: [clip] })]);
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

describe('tick-based annotations of <daw-editor> with several tempos and no tick callbacks', () => {
  it('are at the times of the clips on their beats', async () => {
    const { a, clipStart } = await mount();
    expect(clipStart()).toBe(3.5);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5, startTick: 3840, endTick: 5760 });
  });

  it('a boundary key moves an edge by its time at the tempo there', async () => {
    const { lane, a } = await mount();
    lane.activeAnnotationId = 'a';
    lane.moveEndBoundary(500);
    expect(a()).toMatchObject({ endTick: 6240, end: 6 });
  });

  it('a dragged edge stays under the pointer', async () => {
    const { editor, lane, a } = await mount();
    dragEnd(editor, lane, 100);
    const seconds = (100 * editor.samplesPerPixel) / 48000;
    // The edge is a whole tick, 1/960 s here.
    expect(Math.abs(a().end - (5.5 + seconds))).toBeLessThan(1 / 960);
    expect(a().endTick).toBe(Math.round(5760 + seconds * 960));
  });

  it('a dragged edge snaps to a time of the time ruler', async () => {
    const { editor, lane, a } = await mount();
    editor.snapTo = 'second';
    dragEnd(editor, lane, 40);
    expect(a()).toMatchObject({ endTick: 6240, end: 6 });
  });

  it('a dragged edge snaps to a beat of its ticks, whatever the tempo there', async () => {
    const { editor, lane, a } = await mount();
    editor.snapTo = 'beat';
    dragEnd(editor, lane, 40);
    expect(a()).toMatchObject({ endTick: 6720, end: 6.5 });
  });

  // As in React (`annotationTickEdits.test.tsx`): the clips, the selection and a seek snap to
  // the beats of `bpm`, the tempo at the start of the timeline.
  it.each([
    ['a tempo set at a tick', { tempoAt: 1920, bpm: 120, edge: 5, clip: 3.5 }],
    ['one tempo, set on the engine: bpm follows it', { tempoAt: 0, bpm: 60, edge: 6, clip: 4 }],
  ])('%s: an edge snaps to the beats of the engine, a clip to those of bpm', async (_, at) => {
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

  it('follow the tick callbacks when the page gives both', async () => {
    const { a, clipStart } = await mount({
      before: (editor) => {
        editor.secondsToTicks = (s: number) => s * 960;
        editor.ticksToSeconds = (t: number) => t / 960;
      },
    });
    expect(clipStart()).toBe(3.5);
    expect(a()).toMatchObject({ start: 4, end: 6 });
  });

  it('count at one bpm when the page gives only one of the callbacks', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { a } = await mount({
      before: (editor) => (editor.secondsToTicks = (s: number) => s * 1920),
    });
    expect(a()).toMatchObject({ start: 2, end: 3 });
  });

  it('read the exact tick, also with an adapter that is not told the tempo', async () => {
    const { editor } = await mount();
    expect(editor._annotationSecondsToTicks(3.5005)).toBeCloseTo(3840.48, 6);
    const adapter = makeFakeAdapter().adapter as any;
    delete adapter.setMusicalTime;
    const { editor: other, a } = await mount({ adapter });
    expect(other._annotationSecondsToTicks(3.5005)).toBeCloseTo(3840.48, 6);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
  });
});

describe('tick-based annotations of <daw-editor> while it has no engine', () => {
  async function takenOut(tempoAt = 960, adapter: any = native()) {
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

  it('follow a bpm the page sets meanwhile from the next engine on', async () => {
    const { editor, a } = await takenOut(0);
    expect(a()).toMatchObject({ start: 4, end: 6 });
    editor.bpm = 120;
    await tick(2);
    expect(a()).toMatchObject({ start: 4, end: 6 });
    editor.adapter = native();
    await tick(3);
    expect(a()).toMatchObject({ start: 2, end: 3 });
  });

  it('keep their seconds with other ticks, until the next engine', async () => {
    const { editor, lane, a } = await takenOut();
    lane.querySelector('daw-annotation').endTick = 4800;
    await tick(2);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5, endTick: 4800 });
    editor.adapter = native();
    await tick(3);
    expect(a()).toMatchObject({ start: 3.5, end: 4.5 });
  });

  it('that are new and have ticks only get the seconds of the tempos; the others keep theirs', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, lane, a } = await takenOut();
    editor.bpm = 120;
    lane.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="n" start-tick="7680" end-tick="9600"></daw-annotation>' +
        '<daw-annotation id="s" start="9" end="10" start-tick="9600" end-tick="11520"></daw-annotation>'
    );
    await tick(2);
    expect(lane.annotations).toMatchObject([
      { id: 'a', start: 3.5, end: 5.5 },
      { id: 'n', start: 7.5, end: 9.5 },
      { id: 's', start: 9, end: 10 },
    ]);
    // It has seconds now, and keeps them as the others do.
    editor.bpm = 60;
    await tick(2);
    expect(lane.annotations[1]).toMatchObject({ start: 7.5, end: 9.5 });
    editor.adapter = native();
    await tick(3);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
    expect(lane.annotations[1]).toMatchObject({ start: 7.5, end: 9.5 });
  });

  it('that are new and start at 0 get their seconds once too', async () => {
    const { editor, lane, a } = await takenOut();
    editor.bpm = 120;
    lane.insertAdjacentHTML(
      'afterbegin',
      '<daw-annotation id="n" start-tick="0" end-tick="1920"></daw-annotation>'
    );
    await tick(2);
    expect(a()).toMatchObject({ id: 'n', start: 0, end: 1.5 });
    editor.bpm = 60;
    await tick(2);
    expect(a()).toMatchObject({ id: 'n', start: 0, end: 1.5 });
  });

  it('that are new get their seconds in ticks of the ppqn the page has set meanwhile', async () => {
    const { editor, lane } = await takenOut();
    editor.ppqn = 480;
    lane.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="n" start-tick="6240" end-tick="7200"></daw-annotation>'
    );
    await tick(2);
    expect(lane.annotations[1]).toMatchObject({ id: 'n', start: 12.5, end: 14.5 });
  });

  it('keep them when the page sets a ppqn, until the next engine', async () => {
    const { editor, a } = await takenOut();
    editor.ppqn = 480;
    await tick(2);
    expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
    const next = native();
    editor.adapter = next;
    await tick(3);
    expect(a()).toMatchObject({
      start: next.transport.tickToTime(3840 as never),
      end: next.transport.tickToTime(5760 as never),
    });
  });

  it.each(['ticksToSeconds', 'secondsToTicks'])(
    'keep them while the page gives one callback only: %s',
    async (name) => {
      const { editor, lane, a } = await takenOut();
      editor[name] = (x: number) => x;
      lane.querySelector('daw-annotation').endTick = 4800;
      await tick(2);
      expect(a()).toMatchObject({ start: 3.5, end: 5.5 });
    }
  );

  it('with seconds of their own are edited by drag', async () => {
    const { editor, lane, a } = await takenOut();
    lane.innerHTML = '<daw-annotation id="s" start="1" end="2"></daw-annotation>';
    await tick(2);
    await editor.updateComplete;
    dragEnd(editor, lane, 100);
    expect(a().end).toBeCloseTo(2 + (100 * editor.samplesPerPixel) / 48000, 3);
  });

  it('keep them too after an adapter that converts nothing', async () => {
    const { editor, a } = await takenOut(0, makeFakeAdapter().adapter);
    expect(a()).toMatchObject({ start: 4, end: 6 });
    editor.bpm = 120;
    await tick(2);
    expect(a()).toMatchObject({ start: 4, end: 6 });
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(a()).toMatchObject({ start: 2, end: 3 });
  });

  it('are not edited, by key or by drag, and are again with the next engine', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, lane, a } = await takenOut();
    const before = a();
    lane.activeAnnotationId = 'a';
    warn.mockClear();
    lane.moveEndBoundary(500);
    expect(warn.mock.calls).toEqual([
      [expect.stringContaining('its engine is gone, and the next one is not there yet')],
    ]);
    await editor.updateComplete;
    warn.mockClear();
    dragEnd(editor, lane, 100);
    expect(a()).toEqual(before);
    expect(warn.mock.calls).toEqual([
      [
        '[dawcore] daw-annotation-track: annotation "a" is tick-based, and the editor has no engine to say where its ticks are — its edge is not dragged',
      ],
    ]);
    editor.adapter = native();
    await tick(3);
    lane.moveEndBoundary(500);
    expect(a()).toMatchObject({ endTick: 6240, end: 6 });
  });

  it('a drag that the end of the engine cuts off puts its edge back', async () => {
    const { editor, lane, a } = await mount();
    const before = a();
    dragEnd(editor, lane, 100);
    expect(a()).not.toEqual(before);
    editor._disposeEngine();
    expect(a()).toEqual(before);
  });

  it('follow the tick callbacks the page gives meanwhile', async () => {
    const { editor, a } = await takenOut();
    editor.secondsToTicks = (s: number) => s * 960;
    editor.ticksToSeconds = (t: number) => t / 960;
    await tick(2);
    expect(a()).toMatchObject({ start: 4, end: 6 });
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
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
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
