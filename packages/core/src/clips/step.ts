import type { ClipLargeStepAction, ClipShortcutAction, ClipStepAction } from './shortcuts';

/** How many steps the larger step is. */
const LARGE_STEP_COUNT = 10;

/** What a step does: which part of the clip it moves, which way, and how many times. */
export interface ClipStep {
  /** `'move'`: the whole clip; `'left'` and `'right'`: that edge of it. */
  readonly part: 'move' | 'left' | 'right';
  readonly direction: -1 | 1;
  /** 1, or 10 for the larger step. */
  readonly count: number;
}

const step = (part: ClipStep['part'], direction: ClipStep['direction'], count = 1): ClipStep =>
  Object.freeze({ part, direction, count });

const STEPS: Readonly<Record<ClipStepAction | ClipLargeStepAction, ClipStep>> &
  Partial<Record<ClipShortcutAction, ClipStep>> = {
  moveEarlier: step('move', -1),
  moveLater: step('move', 1),
  trimStartEarlier: step('left', -1),
  trimStartLater: step('left', 1),
  trimEndEarlier: step('right', -1),
  trimEndLater: step('right', 1),
  moveFarEarlier: step('move', -1, LARGE_STEP_COUNT),
  moveFarLater: step('move', 1, LARGE_STEP_COUNT),
  trimStartFarEarlier: step('left', -1, LARGE_STEP_COUNT),
  trimStartFarLater: step('left', 1, LARGE_STEP_COUNT),
  trimEndFarEarlier: step('right', -1, LARGE_STEP_COUNT),
  trimEndFarLater: step('right', 1, LARGE_STEP_COUNT),
};

/** The step a clip key takes, or `null` for a key that moves nothing. */
export function clipStepOf(action: ClipShortcutAction): ClipStep | null {
  return STEPS[action] ?? null;
}

/** Doublings of the search: from one pixel past any time a clip can have. */
const MAX_DOUBLINGS = 60;

/**
 * Where one step takes a position, in the unit of the arguments (seconds, or
 * samples of a view): the next position `snap` gives that way, or without one
 * a `pixel` further. Never below 0.
 *
 * `snap` is any function that takes a position to the nearest place it may
 * have, an app's own too. A place less than half a pixel away is where the
 * position is already: the step goes to the one after it, so each press can be
 * seen, and a grid finer than a pixel is stepped by about a pixel. `position`
 * comes back when `snap` has no place that way.
 */
export function nextSnapPosition(
  position: number,
  direction: -1 | 1,
  pixel: number,
  snap?: (position: number) => number
): number {
  if (!snap) return Math.max(0, position + direction * pixel);
  let distance = pixel;
  for (let i = 0; i < MAX_DOUBLINGS; i++, distance *= 2) {
    const asked = Math.max(0, position + direction * distance);
    const snapped = snap(asked);
    if ((snapped - position) * direction >= pixel / 2) return Math.max(0, snapped);
    if (asked === 0) return 0;
  }
  return position;
}
