// @vitest-environment jsdom
//
// When a drag starts (#1264): past core's DRAG_THRESHOLD, and along the
// timeline for what only moves along it. dnd-kit's own constraints decide, given
// a press and a move.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderHook } from '@testing-library/react';
import {
  DRAG_THRESHOLD,
  leavesTouchHold,
  TOUCH_HOLD_DELAY,
  TOUCH_HOLD_TOLERANCE,
} from '@waveform-playlist/core';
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

describe('useDragSensors({ touchOptimized: true }): the hold a finger waits for', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** Whether a finger that moved by (x, y) and stayed down for `ms` starts a drag. */
  function held(x: number, y: number, ms: number, options: DragSensorOptions = {}): boolean {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() =>
      useDragSensors({ touchOptimized: true, ...options })
    );
    const { activationConstraints } = (
      result.current[0] as unknown as {
        options: { activationConstraints: (event: unknown, source: unknown) => Constraint[] };
      }
    ).options;
    const [constraint] = activationConstraints({ pointerType: 'touch' }, { data: CLIP });
    unmount();
    const activate = vi.fn();
    constraint.controller = { signal: new AbortController().signal, activate };
    constraint.onEvent(
      new MouseEvent('pointerdown', { clientX: 100, clientY: 100 }) as PointerEvent
    );
    constraint.onEvent(
      new MouseEvent('pointermove', { clientX: 100 + x, clientY: 100 + y }) as PointerEvent
    );
    vi.advanceTimersByTime(ms);
    return activate.mock.calls.length > 0;
  }

  it("lasts core's TOUCH_HOLD_DELAY, or touchDelay", () => {
    expect(held(0, 0, TOUCH_HOLD_DELAY - 1)).toBe(false);
    expect(held(0, 0, TOUCH_HOLD_DELAY)).toBe(true);
    expect(held(0, 0, TOUCH_HOLD_DELAY, { touchDelay: 400 })).toBe(false);
    expect(held(0, 0, 400, { touchDelay: 400 })).toBe(true);
  });

  // `<daw-editor>` asks core's `leavesTouchHold`; dnd-kit measures here.
  it.each([
    [TOUCH_HOLD_TOLERANCE, 0],
    [TOUCH_HOLD_TOLERANCE + 1, 0],
    [0, -TOUCH_HOLD_TOLERANCE - 1],
    [3, 4],
    [4, 4],
  ])("a finger that moved by %s, %s: dnd-kit's answer is core's", (x, y) => {
    expect(held(x, y, TOUCH_HOLD_DELAY)).toBe(!leavesTouchHold(x, y));
  });

  it('touchTolerance replaces the distance', () => {
    expect(held(8, 0, TOUCH_HOLD_DELAY, { touchTolerance: 10 })).toBe(true);
  });
});
