// @vitest-environment jsdom
//
// When a drag starts (#1264): past core's DRAG_THRESHOLD, and along the
// timeline for what only moves along it. dnd-kit's own constraints decide, given
// a press and a move.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { DRAG_THRESHOLD } from '@waveform-playlist/core';
import { useDragSensors, type DragSensorOptions } from '../hooks/useDragSensors';

const CLIP = { clipId: 'c', trackId: 't' };
const EDGE = { annotationId: 'a', edge: 'end' };
const TRACK = { kind: 'track-reorder', trackId: 't' };

interface Constraint {
  controller: { signal: AbortSignal; activate: () => void };
  onEvent: (event: PointerEvent) => void;
}

/** Whether a pointer that moved by (x, y) since the press starts the drag of `data`. */
function starts(
  data: unknown,
  x: number,
  y: number,
  options: DragSensorOptions = {},
  pointerType = 'mouse'
): boolean {
  const { result, unmount } = renderHook(() => useDragSensors(options));
  const { activationConstraints } = (
    result.current[0] as unknown as {
      options: {
        activationConstraints: (event: unknown, source: unknown) => Constraint[];
      };
    }
  ).options;
  const [constraint] = activationConstraints({ pointerType }, { data });
  unmount();
  let started = false;
  constraint.controller = {
    signal: new AbortController().signal,
    activate: () => {
      started = true;
    },
  };
  constraint.onEvent(new MouseEvent('pointerdown', { clientX: 100, clientY: 100 }) as PointerEvent);
  constraint.onEvent(
    new MouseEvent('pointermove', { clientX: 100 + x, clientY: 100 + y }) as PointerEvent
  );
  return started;
}

describe('useDragSensors: the distance that starts a drag', () => {
  it.each([
    ['a clip', CLIP],
    ['an annotation edge', EDGE],
    ['a track', TRACK],
  ])('%s: past the threshold, not at it, either way', (_name, data) => {
    expect(starts(data, DRAG_THRESHOLD, 0)).toBe(false);
    expect(starts(data, DRAG_THRESHOLD + 1, 0)).toBe(true);
    expect(starts(data, -DRAG_THRESHOLD - 1, 0)).toBe(true);
  });

  it.each([false, true])(
    'a clip and an annotation edge count the way along the timeline only (touchOptimized %s)',
    (touchOptimized) => {
      expect(starts(CLIP, 1, 40, { touchOptimized })).toBe(false);
      expect(starts(EDGE, 1, 40, { touchOptimized })).toBe(false);
    }
  );

  it('a track moves up and down, so any direction counts', () => {
    expect(starts(TRACK, 0, DRAG_THRESHOLD + 1)).toBe(true);
  });

  it.each([false, true])('mouseDistance replaces it (touchOptimized %s)', (touchOptimized) => {
    const options = { mouseDistance: 10, touchOptimized };
    expect(starts(CLIP, 10, 0, options)).toBe(false);
    expect(starts(CLIP, 11, 0, options)).toBe(true);
  });
});
