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

const annotationElement = (id: string, start: number, end: number, text: string) => {
  const el = document.createElement('daw-annotation');
  el.id = id;
  el.setAttribute('start', String(start));
  el.setAttribute('end', String(end));
  el.textContent = text;
  return el;
};

function startDrag(drag: EdgeDrag) {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.editable = true;
  track.linkEndpoints = drag.linkEndpoints;
  track.append(...EDGE_LIST.map((a) => annotationElement(a.id, a.start, a.end, a.lines[0])));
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
      const { id, start, end } = step;
      if (step.do === 'add') track.append(annotationElement(id, start!, end!, id));
      else if (step.do === 'remove') element(id).remove();
      else if (step.do === 'rename') element(id).id = step.to!;
      else if (step.do === 'text') element(id).textContent = step.text!;
      else {
        for (const a of step.do === 'ticks' ? next : next.filter((n) => n.id === id)) {
          const { startTick, endTick } = a;
          const times = step.do === 'ticks' ? { startTick, endTick } : { start, end };
          Object.assign(element(a.id), times);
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

it('random edge drags with changes by the page go as core says, and end when it changes the times or the id, or removes it', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const met = new Map<string, number>();
  for (let seed = 1; seed <= 1000; seed++) {
    const drag = edgeDragOf(seed);
    const run = await runEdgeDrag(core, drag, startDrag(drag), { showsOnly: false });
    expect(run.difference).toBeNull();
    for (const event of run.met) met.set(event, (met.get(event) ?? 0) + 1);
    document.body.innerHTML = '';
  }
  for (const event of EDGE_DRAG_EVENTS) {
    expect(met.get(event), event).toBeGreaterThan(20);
  }
});
