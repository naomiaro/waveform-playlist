import { describe, it, expect } from 'vitest';
import {
  updateAnnotationBoundaries,
  LINK_THRESHOLD,
  MIN_ANNOTATION_DURATION,
  ANNOTATION_LINK_THRESHOLD_TICKS,
  annotationMinDurationTicks,
} from '../annotations/boundaries';
import type { AnnotationData } from '../types/annotations';

const ann = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});

describe('updateAnnotationBoundaries', () => {
  it('exports the shared constants', () => {
    expect(LINK_THRESHOLD).toBe(0.01);
    expect(MIN_ANNOTATION_DURATION).toBe(0.1);
  });

  it('does not mutate the input array or its objects', () => {
    const input = [ann('a', 0, 2), ann('b', 2, 4)];
    const snapshot = JSON.parse(JSON.stringify(input));
    updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.5,
      isDraggingStart: true,
      annotations: input,
      duration: 10,
      linkEndpoints: true,
    });
    expect(input).toEqual(snapshot);
  });

  it('clamps start to [0, end - 0.1]', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: -5,
      isDraggingStart: true,
      annotations: [ann('a', 1, 2)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[0].start).toBe(0);

    const result2 = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 5,
      isDraggingStart: true,
      annotations: [ann('a', 1, 2)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result2[0].start).toBeCloseTo(1.9); // end - MIN_ANNOTATION_DURATION
  });

  it('keeps an annotation shorter than the minimum inside the timeline (#748)', () => {
    // 0.05 s long at 0: the minimum would put its start at -0.05.
    const start = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 0.01,
      isDraggingStart: true,
      annotations: [ann('a', 0, 0.05)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(start[0].start).toBe(0);
  });

  it('keeps the end of an annotation past the timeline after its start (#748)', () => {
    // Annotations can lie past the audio (dawcore widens the timeline for
    // them; the React keys get the audio's length, 0 before any loads).
    for (const linkEndpoints of [false, true]) {
      const result = updateAnnotationBoundaries({
        annotationIndex: 0,
        newTime: 12.5,
        isDraggingStart: false,
        annotations: [ann('a', 11, 12)],
        duration: 10,
        linkEndpoints,
      });
      expect(result[0].start).toBe(11);
      expect(result[0].end).toBeCloseTo(11.1);
    }
  });

  it('clamps end to [start + 0.1, duration]', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 99,
      isDraggingStart: false,
      annotations: [ann('a', 1, 2)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[0].end).toBe(10);
  });

  it('linked mode: moving a start moves the linked previous end with it', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.5,
      isDraggingStart: true,
      annotations: [ann('a', 0, 2), ann('b', 2, 4)], // linked at 2 (within 10ms)
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[1].start).toBeCloseTo(1.5);
    expect(result[0].end).toBeCloseTo(1.5);
  });

  it('linked mode: dragging start past an unlinked previous end snaps to it', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.0,
      isDraggingStart: true,
      annotations: [ann('a', 0, 1.5), ann('b', 2, 4)], // gap 1.5→2, not linked
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[1].start).toBeCloseTo(1.5); // snapped to prev.end
  });

  it('linked mode: an end within the link threshold of the next start closes the gap', () => {
    // 5 ms apart: counted as linked. The two edges must end up at the same
    // time, not 5 ms apart for the rest of the drag.
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 2.6,
      isDraggingStart: false,
      annotations: [ann('a', 0, 1.995), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[0].end).toBe(2.6);
    expect(result[1].start).toBe(2.6);
  });

  it('linked mode: a start within the link threshold of the previous end closes the gap', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.4,
      isDraggingStart: true,
      annotations: [ann('a', 0, 1.995), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[1].start).toBe(1.4);
    expect(result[0].end).toBe(1.4);
  });

  it('linked mode: dragging an end into a separated neighbour pixel by pixel leaves no gap', () => {
    // One pixel at 1024 samples per pixel and 44100 Hz. Whether a move lands
    // inside the threshold before reaching the neighbour depends on where the
    // drag started, so try many starting points.
    const pixel = 1024 / 44100;
    for (let offset = 0; offset < 40; offset++) {
      let annotations = [ann('a', 0, 5 + offset * 0.001), ann('b', 5.5, 8)];
      const originalEnd = annotations[0].end;
      for (let move = 1; move <= 40; move++) {
        annotations = updateAnnotationBoundaries({
          annotationIndex: 0,
          newTime: originalEnd + move * pixel,
          isDraggingStart: false,
          annotations,
          duration: 60,
          linkEndpoints: true,
        });
      }
      expect(annotations[1].start).toBe(annotations[0].end);
      expect(annotations[0].end).toBeGreaterThan(5.5);
    }
  });

  it('linked mode: a dragged end stops where the linked neighbour reaches its minimum (#748)', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 3.98,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[1].start).toBeCloseTo(3.9);
    expect(result[1].end).toBe(4);
    // The dragged edge stops with the neighbour's start: no overlap.
    expect(result[0].end).toBe(result[1].start);
  });

  it('linked mode: a dragged end never passes the neighbour, however far it goes (#748)', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 4), ann('c', 4, 6)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[0].end).toBeCloseTo(3.9);
    expect(result[1]).toMatchObject({ start: result[0].end, end: 4 });
    expect(result[2]).toEqual(ann('c', 4, 6));
  });

  it('linked mode: a dragged start stops where the linked previous annotation reaches its minimum (#748)', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 0,
      isDraggingStart: true,
      annotations: [ann('a', 1, 2), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[0].start).toBe(1);
    expect(result[0].end).toBeCloseTo(1.1);
    expect(result[1].start).toBe(result[0].end);
  });

  it('linked mode: a neighbour already shorter than the minimum holds the shared edge where it is (#748)', () => {
    // b is 0.05 s long (loaded that way). Dragging a's end right cannot
    // shorten b, and must not pull the edge back either.
    const right = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 2.5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 2.05)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(right[0].end).toBe(2);
    expect(right[1]).toEqual(ann('b', 2, 2.05));

    const left = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 1.5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 2.05)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(left[0].end).toBe(1.5);
    expect(left[1].start).toBe(1.5);

    const start = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.5,
      isDraggingStart: true,
      annotations: [ann('a', 1.95, 2), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(start[1].start).toBe(2);
    expect(start[0]).toEqual(ann('a', 1.95, 2));
  });

  it('linked mode: an annotation further along that is shorter than the minimum is left alone (#748)', () => {
    // The loop removed in #748 pulled c's start back to 3.95, into b.
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 2.5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 4), ann('c', 4, 4.05), ann('d', 4.05, 6)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[1]).toMatchObject({ start: 2.5, end: 4 });
    expect(result[2]).toEqual(ann('c', 4, 4.05));
    expect(result[3]).toEqual(ann('d', 4.05, 6));
  });

  it('linked mode: on a list that overlaps, the shared edge does not go back past where it was (#748)', () => {
    // b is short and already overlaps a by 5 ms: a's end dragged right must
    // not go back to b's start.
    const end = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 1.2,
      isDraggingStart: false,
      annotations: [ann('a', 0, 1.005), ann('b', 1, 1.05)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(end[0].end).toBe(1.005);
    expect(end[1].start).toBe(1.005);
    // a is 8 ms long and overlaps b by 3 ms: b's start dragged left must not
    // go past where it was, which left b's start after a's end inverted.
    const start = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 0.5,
      isDraggingStart: true,
      annotations: [ann('a', 1, 1.008), ann('b', 1.005, 2)],
      duration: 10,
      linkEndpoints: true,
    });
    expect(start[1].start).toBe(1.005);
    expect(start[0]).toMatchObject({ start: 1, end: 1.005 });
  });

  it('linked mode: on lists that overlap within the threshold, the shared edge stays between the old edge and its target (#748)', () => {
    // [list, dragged index, edge, newTime]
    const cases: Array<[AnnotationData[], number, boolean, number]> = [
      [[ann('a', 0, 1.006), ann('b', 1, 1.09)], 0, false, 1.5], // short b, drag right
      [[ann('a', 0, 1.006), ann('b', 1, 1.09)], 0, false, 1.003], // short b, small step right
      [[ann('a', 0, 1.009), ann('b', 1, 3)], 0, false, 0.5], // control: long b, drag left
      [[ann('a', 0.95, 1.004), ann('b', 1, 2)], 1, true, 0.2], // short a, drag left
      [[ann('a', 0.95, 1.004), ann('b', 1, 2)], 1, true, 0.999], // short a, small step left
      [[ann('a', 0, 1.007), ann('b', 1, 2)], 1, true, 1.5], // control: long a, drag right
    ];
    for (const [annotations, annotationIndex, isDraggingStart, newTime] of cases) {
      const result = updateAnnotationBoundaries({
        annotationIndex,
        newTime,
        isDraggingStart,
        annotations,
        duration: 10,
        linkEndpoints: true,
      });
      const old = isDraggingStart ? annotations[1].start : annotations[0].end;
      const moved = isDraggingStart ? result[1].start : result[0].end;
      expect(moved).toBeGreaterThanOrEqual(Math.min(old, newTime));
      expect(moved).toBeLessThanOrEqual(Math.max(old, newTime));
      expect(result[1].start).toBe(result[0].end);
      for (const a of result) expect(a.end).toBeGreaterThanOrEqual(a.start);
    }
  });

  it('unlinked mode: colliding start pushes previous end back', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 1,
      newTime: 1.0,
      isDraggingStart: true,
      annotations: [ann('a', 0, 1.5), ann('b', 2, 4)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[1].start).toBeCloseTo(1.0);
    expect(result[0].end).toBeCloseTo(1.0);
  });

  it('linked mode: moving an end moves only the touching start; the rest of the chain stays', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 2.5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 2, 4), ann('c', 4, 6)], // all linked
      duration: 10,
      linkEndpoints: true,
    });
    expect(result[0].end).toBeCloseTo(2.5);
    expect(result[1].start).toBeCloseTo(2.5);
    // b's end does not move, so c is untouched.
    expect(result[2]).toEqual(ann('c', 4, 6));
  });

  it('unlinked mode: a colliding end pushes the next start, and not the start after it', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 4.5,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 4, 4.2), ann('c', 4.2, 6)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[0].end).toBeCloseTo(4.5);
    expect(result[1].start).toBeCloseTo(4.5); // pushed
    // b is left as (4.5, 4.2): only starts are pushed, and b's end (4.2) does
    // not pass c's start, so c is not pushed.
    expect(result[1].end).toBe(4.2);
    expect(result[2].start).toBeCloseTo(4.2);
  });

  it('unlinked mode: a start that already overlapped the end before it is moved to that end', () => {
    // b (3–4) and c (3.5–6) overlap before the drag.
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 3.2,
      isDraggingStart: false,
      annotations: [ann('a', 0, 2), ann('b', 3, 4), ann('c', 3.5, 6)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[1].start).toBe(3.2);
    expect(result[2].start).toBe(4);
  });
});

describe('updateAnnotationBoundaries — parameterized units', () => {
  it('exports tick constants', () => {
    expect(ANNOTATION_LINK_THRESHOLD_TICKS).toBe(0.5);
    expect(annotationMinDurationTicks(960)).toBe(30);
    expect(annotationMinDurationTicks(16)).toBe(1); // floor at 1 tick
  });

  it('defaults preserve existing behavior (min duration 0.1)', () => {
    const result = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: 5,
      isDraggingStart: true,
      annotations: [ann('a', 1, 2)],
      duration: 10,
      linkEndpoints: false,
    });
    expect(result[0].start).toBeCloseTo(1.9);
  });

  it('tick units: min duration and link threshold from options', () => {
    // Integer tick positions; minDuration 30 ticks (ppqn 960).
    const result = updateAnnotationBoundaries(
      {
        annotationIndex: 0,
        newTime: 99999,
        isDraggingStart: false,
        annotations: [{ id: 'a', start: 0, end: 960, lines: [''] }],
        duration: 3840,
        linkEndpoints: false,
      },
      {
        linkThreshold: ANNOTATION_LINK_THRESHOLD_TICKS,
        minDuration: annotationMinDurationTicks(960),
      }
    );
    expect(result[0].end).toBe(3840); // clamped to duration, not 0.1-seconds math

    // Linked neighbors at integer ticks: |960 - 960| < 0.5 → linked.
    const linked = updateAnnotationBoundaries(
      {
        annotationIndex: 1,
        newTime: 480,
        isDraggingStart: true,
        annotations: [
          { id: 'a', start: 0, end: 960, lines: [''] },
          { id: 'b', start: 960, end: 1920, lines: [''] },
        ],
        duration: 3840,
        linkEndpoints: true,
      },
      { linkThreshold: 0.5, minDuration: 30 }
    );
    expect(linked[1].start).toBe(480);
    expect(linked[0].end).toBe(480);
  });

  it("tick units: a linked drag stops at the neighbour's minimum in ticks (#748)", () => {
    const result = updateAnnotationBoundaries(
      {
        annotationIndex: 0,
        newTime: 3000,
        isDraggingStart: false,
        annotations: [
          { id: 'a', start: 0, end: 960, lines: [''] },
          { id: 'b', start: 960, end: 1920, lines: [''] },
        ],
        duration: 3840,
        linkEndpoints: true,
      },
      { linkThreshold: 0.5, minDuration: 30 }
    );
    expect(result[0].end).toBe(1890);
    expect(result[1].start).toBe(1890);
  });

  it('an edge exactly the link threshold away is not linked', () => {
    const drag = (gap: number) =>
      updateAnnotationBoundaries(
        {
          annotationIndex: 0,
          newTime: 1000,
          isDraggingStart: false,
          annotations: [
            { id: 'a', start: 0, end: 960, lines: [''] },
            { id: 'b', start: 960 + gap, end: 1920, lines: [''] },
          ],
          duration: 3840,
          linkEndpoints: true,
        },
        { linkThreshold: 0.5, minDuration: 30 }
      );
    // 0.5 ticks: not linked, so the end stops at b and b stays.
    expect(drag(0.5).map((a) => [a.start, a.end])).toEqual([
      [0, 960.5],
      [960.5, 1920],
    ]);
    // 0.25 ticks: linked, b's start follows.
    expect(drag(0.25)[1].start).toBe(1000);
    const startDrag = (gap: number) =>
      updateAnnotationBoundaries(
        {
          annotationIndex: 1,
          newTime: 900,
          isDraggingStart: true,
          annotations: [
            { id: 'a', start: 0, end: 960 - gap, lines: [''] },
            { id: 'b', start: 960, end: 1920, lines: [''] },
          ],
          duration: 3840,
          linkEndpoints: true,
        },
        { linkThreshold: 0.5, minDuration: 30 }
      );
    expect(startDrag(0.5)[0].end).toBe(959.5);
    expect(startDrag(0.5)[1].start).toBe(959.5);
    expect(startDrag(0.25)[0].end).toBe(900);
  });

  it('tick min duration clamps start drags', () => {
    const result = updateAnnotationBoundaries(
      {
        annotationIndex: 0,
        newTime: 950,
        isDraggingStart: true,
        annotations: [{ id: 'a', start: 0, end: 960, lines: [''] }],
        duration: 3840,
        linkEndpoints: false,
      },
      { linkThreshold: 0.5, minDuration: 30 }
    );
    expect(result[0].start).toBe(930); // end - 30 ticks
  });
});
