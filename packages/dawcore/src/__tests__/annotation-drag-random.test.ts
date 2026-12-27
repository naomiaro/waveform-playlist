// #1099: random edge drags with what a page changes during them, the ones the
// React editor's test runs (`annotationDragRandom.test.tsx`), on the drag of
// `<daw-annotation-track>` and on core's functions beside it.
import { afterEach, expect, it, vi } from 'vitest';
import * as core from '@waveform-playlist/core';
import '../elements/daw-editor';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import { AnnotationDragHandler } from '../interactions/annotation-drag';
import type { AnnotationDragHost } from '../interactions/annotation-drag';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import {
  createEdgeTempoMap,
  EDGE_DRAG_EVENTS,
  EDGE_ENGINE_EVENTS,
  EDGE_LIST,
  EDGE_TICK_LIST,
  EDGE_VIEW,
  edgeDragOf,
  runEdgeDrag,
  withEngineSteps,
} from '../../../../scripts/testing/annotation-edge-steps.mjs';
import type {
  AppStep,
  EdgeDrag,
  EdgeDragEditor,
  EngineEdgeDrag,
} from '../../../../scripts/testing/annotation-edge-steps.mjs';

const SEEDS = 150;

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const host: AnnotationDragHost = {
  effectiveSampleRate: EDGE_VIEW.sampleRate,
  renderSamplesPerPixel: EDGE_VIEW.samplesPerPixel,
  samplesPerPixel: EDGE_VIEW.samplesPerPixel,
  scaleMode: 'temporal',
  ticksPerPixel: 10,
  snapTo: 'off',
  touchOptimized: false,
  _meterEntries: [{ tick: 0, numerator: 4, denominator: 4 }],
  ppqn: 960,
  _secondsToTicks: (s) => Math.round(s * 960),
  _ticksToSeconds: (t) => t / 960,
  _annotationSecondsToTicks: (s) => Math.round(s * 960),
  _annotationTicksToSeconds: (t) => t / 960,
  _hasAnnotationTempo: true,
  _annotationDragEnded: () => {},
};

const annotationElement = (a: core.AnnotationData) => {
  const el = document.createElement('daw-annotation');
  el.id = a.id;
  el.setAttribute('start', String(a.start));
  el.setAttribute('end', String(a.end));
  if (a.startTick != null) el.setAttribute('start-tick', String(a.startTick));
  if (a.endTick != null) el.setAttribute('end-tick', String(a.endTick));
  el.textContent = a.lines[0];
  return el;
};

function annotationTrack(drag: EdgeDrag, list: readonly core.AnnotationData[]) {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.editable = true;
  track.linkEndpoints = drag.linkEndpoints;
  track.append(...list.map(annotationElement));
  return track;
}

function startDrag(drag: EdgeDrag, list: readonly core.AnnotationData[]) {
  const track = annotationTrack(drag, list);
  document.body.append(track);
  return pressOn(new AnnotationDragHandler(host), track, drag);
}

/** The press on an edge of `track`, and what a run does then. */
function pressOn(handler: AnnotationDragHandler, track: DawAnnotationTrackElement, drag: EdgeDrag) {
  const box = document.createElement('div');
  box.className = 'annotation-box';
  box.dataset.annotationId = drag.id;
  box.innerHTML = `<div class="annotation-boundary" data-edge="${drag.edge}"></div>`;
  document.body.append(box);
  const edge = box.firstElementChild as HTMLElement;
  edge.setPointerCapture = vi.fn();
  edge.releasePointerCapture = vi.fn();

  const PRESS = 1000;
  const at = (px: number) =>
    ({
      target: edge,
      clientX: PRESS + px,
      pointerId: 1,
      button: 0,
      isPrimary: true,
      stopPropagation: () => {},
      preventDefault: () => {},
    }) as unknown as PointerEvent;
  handler.onPointerDown(at(0), track);
  // The press is a drag from here on: a step may move the pointer by one pixel.
  handler._onPointerMove(at(core.DRAG_THRESHOLD + 1));
  handler._onPointerMove(at(0));
  const element = (id: string) =>
    track.querySelector('#' + id) as HTMLElement & Record<string, unknown>;

  return {
    move: (px: number) => handler._onPointerMove(at(px)),
    app(step: AppStep, next: readonly core.AnnotationData[]) {
      const { id } = step;
      if (step.do === 'add') track.append(annotationElement(next.find((a) => a.id === id)!));
      else if (step.do === 'remove') element(id).remove();
      else if (step.do === 'rename') element(id).id = step.to!;
      else if (step.do === 'text') element(id).textContent = step.text!;
      else {
        for (const a of step.do === 'ticks' ? next : next.filter((n) => n.id === id)) {
          const { start, end, startTick, endTick } = a;
          const isInTicks = startTick != null;
          Object.assign(element(a.id), isInTicks ? { startTick, endTick } : { start, end });
          if (isInTicks) Object.assign(element(a.id), { start, end });
        }
      }
      void track.annotations; // the read lands it
    },
    end: (isCancelled: boolean) => (isCancelled ? handler.cancel() : handler._onPointerUp(at(0))),
    stored: () => track.annotations,
    shown: () => track.annotations,
    isDragging: () => handler.isActive,
  };
}

it.each([
  ['seconds', EDGE_LIST],
  ['ticks', EDGE_TICK_LIST],
] as const)(
  'random edge drags with changes by the page go as core says, and end when it changes the times or the id, or removes it (%s)',
  async (unit, list) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const met = new Map<string, number>();
    for (let seed = 1; seed <= 1000; seed++) {
      const drag = edgeDragOf(seed);
      const run = await runEdgeDrag(core, drag, startDrag(drag, list), {
        showsOnly: false,
        isInTicks: unit === 'ticks',
      });
      expect(run.difference).toBeNull();
      for (const event of run.met) met.set(event, (met.get(event) ?? 0) + 1);
      document.body.innerHTML = '';
    }
    for (const event of EDGE_DRAG_EVENTS) {
      if (event === 'ticks' && unit === 'ticks') continue;
      expect(met.get(event), event).toBeGreaterThan(20);
    }
  }
);

/** With tempos at ticks and `musicalTime`, as the native adapter; 960 ticks to a beat. */
function mapAdapter() {
  const map = createEdgeTempoMap();
  const adapter = Object.assign(makeFakeAdapter().adapter, {
    setTempo: (bpm: number, at?: number) => map.setTempo(bpm, at),
    ticksToSeconds: (ticks: number) => map.ticksToSeconds(ticks),
    secondsToTicks: (seconds: number) => Math.round(map.secondsToTicks(seconds)),
    secondsToTicksExact: (seconds: number) => map.secondsToTicks(seconds),
  });
  return Object.defineProperty(adapter, 'musicalTime', {
    get: () => map.musicalTime,
    set: (time: core.MusicalTime) => {
      map.musicalTime = time;
    },
  });
}

/** The same drags in a `<daw-editor>` whose engine goes through `withEngineSteps`. */
async function startInEditor(drag: EngineEdgeDrag, list: readonly core.AnnotationData[]) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: mapAdapter(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    before: (e: any) => stubPeakPipeline(e),
  });
  editor.samplesPerPixel = EDGE_VIEW.samplesPerPixel;
  editor.snapTo = drag.snapTo;
  const audioBuffer = makeAudioBuffer(9);
  const made = core.createClipFromSeconds({ audioBuffer, start: 2, duration: 1 });
  editor.arrangement.setTracks([core.createTrack({ name: 't', clips: [made] })]);
  await tick(2);
  for (const { bpm, tick: at } of drag.tempos) editor.engine.setTempo(bpm, at);
  const track = annotationTrack(drag, list);
  editor.append(track);
  await tick(2);
  const clip = () => editor.arrangement.getTracks()[0].clips[0];
  const at = clip().startTick;
  editor.engine.moveClip(clip().id, 1);
  const press = pressOn(editor._annotationDrag, track, drag);
  return {
    ...press,
    async app(step: AppStep, next: readonly core.AnnotationData[]) {
      press.app(step, next);
      // In an editor, seconds set beside ticks are judged at the end of the task.
      await tick(1);
    },
    async engine(step: Parameters<NonNullable<EdgeDragEditor['engine']>>[0]) {
      if (step.do === 'tempo') editor.engine.setTempo(step.bpm, step.tick);
      else if (step.do === 'swap') {
        editor.remove();
        await tick(2);
        expect(editor.engine).toBeNull();
        document.body.append(editor);
        editor.adapter = mapAdapter();
        await tick(3);
        expect(editor.engine).not.toBeNull();
      } else {
        const isMoved = clip().startTick !== at;
        if (isMoved) editor.undo();
        else editor.redo();
        expect(clip().startTick !== at).toBe(!isMoved);
      }
    },
    remove: () => editor.remove(),
  };
}

it.each([
  ['seconds', EDGE_LIST],
  ['ticks', EDGE_TICK_LIST],
] as const)(
  'random edge drags go as core says through tempo changes, engine swaps and an undo of a clip (%s)',
  async (unit, list) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const met = new Map<string, number>();
    const isInTicks = unit === 'ticks';
    for (let seed = 1; seed <= SEEDS; seed++) {
      const drag = withEngineSteps(edgeDragOf(seed), { isInTicks });
      const editor = await startInEditor(drag, list);
      const options = { showsOnly: false, isInTicks, hasEngine: true };
      const run = await runEdgeDrag(core, drag, editor, options);
      expect(run.difference).toBeNull();
      for (const event of run.met) met.set(event, (met.get(event) ?? 0) + 1);
      editor.remove();
      document.body.innerHTML = '';
    }
    for (const event of ['neighbour', 'other', 'cancel', 'release', ...EDGE_ENGINE_EVENTS]) {
      expect(met.get(event), event).toBeGreaterThan(5);
    }
  },
  60000
);
