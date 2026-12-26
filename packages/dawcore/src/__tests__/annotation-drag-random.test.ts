// #1099: random edge drags with what a page changes during them, the ones the
// React editor's test runs (`annotationDragRandom.test.tsx`), on the drag of
// `<daw-annotation-track>` and on core's functions beside it.
import { afterEach, expect, it, vi } from 'vitest';
import * as core from '@waveform-playlist/core';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import { AnnotationDragHandler } from '../interactions/annotation-drag';
import type { AnnotationDragHost } from '../interactions/annotation-drag';
import {
  EDGE_DRAG_EVENTS,
  EDGE_LIST,
  EDGE_TICK_LIST,
  EDGE_VIEW,
  edgeDragOf,
  runEdgeDrag,
} from '../../../../scripts/testing/annotation-edge-steps.mjs';
import type { AppStep, EdgeDrag } from '../../../../scripts/testing/annotation-edge-steps.mjs';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const host: AnnotationDragHost = {
  effectiveSampleRate: EDGE_VIEW.sampleRate,
  _renderSpp: EDGE_VIEW.samplesPerPixel,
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

function startDrag(drag: EdgeDrag, list: readonly core.AnnotationData[]) {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.editable = true;
  track.linkEndpoints = drag.linkEndpoints;
  track.append(...list.map(annotationElement));
  const box = document.createElement('div');
  box.className = 'annotation-box';
  box.dataset.annotationId = drag.id;
  box.innerHTML = `<div class="annotation-boundary" data-edge="${drag.edge}"></div>`;
  document.body.append(track, box);
  const edge = box.firstElementChild as HTMLElement;
  edge.setPointerCapture = vi.fn();
  edge.releasePointerCapture = vi.fn();

  const handler = new AnnotationDragHandler(host);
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
