/* eslint-disable @typescript-eslint/no-explicit-any */
// Tick-based annotations are where the clips are when the timeline has several
// tempos and the page gives no tick callbacks (#1099): the real native adapter.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { makeAudioBuffer, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';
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

/** 120 bpm for one beat, then 60: beat 4 (tick 3840) is at 3.5 s, beat 6 at 5.5 s. */
async function mount({ before = (_editor: any) => {} } = {}) {
  const adapter = native();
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
  editor.arrangement.setTracks([createTrack({ name: 't', clips: [clip] })]);
  await tick(2);
  editor.engine.setTempo(60, 960);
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
});
