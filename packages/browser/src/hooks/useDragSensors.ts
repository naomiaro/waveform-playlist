/**
 * Hook for configuring @dnd-kit sensors for clip dragging
 *
 * Provides consistent drag activation behavior across all examples.
 * Always overrides PointerSensor defaults with custom activation constraints:
 * - Default mode: distance-based activation (core's `DRAG_THRESHOLD`) for all pointer types
 * - Touch-optimized mode: delay-based activation for touch (250ms), after which
 *   the item follows the finger past `DRAG_THRESHOLD`; distance-based for mouse/pen
 */

import { useMemo, useRef } from 'react';
import { PointerActivationConstraints, type PointerSensor } from '@dnd-kit/dom';
import type { PluginDescriptor } from '@dnd-kit/abstract';
import { useScrollHoldOptional } from '../contexts/providerContexts';
import { followDragPress } from '../utils/dragPressEnd';
import { holdScrollWhilePressed, isEdge, scrollAtBorderUnlessEdge } from '../utils/heldEdge';
import { HoldPointerSensor, isAlongTimeline } from '../utils/holdPointerSensor';
import { DRAG_THRESHOLD, TOUCH_HOLD_DELAY, TOUCH_HOLD_TOLERANCE } from '@waveform-playlist/core';

export interface DragSensorOptions {
  /**
   * Enable mobile-optimized touch handling with delay-based activation.
   * When true, touch events get delay-based activation while mouse/pen get distance-based:
   * a finger picks the item up after `touchDelay`, and the item follows it once it has
   * moved more than core's `DRAG_THRESHOLD` (3px), as with a mouse.
   * When false (default), all pointer types use distance-based activation (`mouseDistance`).
   */
  touchOptimized?: boolean;
  /**
   * Delay in milliseconds before a finger picks the item up (only when touchOptimized is true).
   * Default: core's `TOUCH_HOLD_DELAY` (250ms), as in `<daw-editor>` - long enough to distinguish from scroll intent
   */
  touchDelay?: number;
  /**
   * Distance tolerance during touch delay (only when touchOptimized is true).
   * If finger moves more than this during delay, drag is cancelled.
   * Default: core's `TOUCH_HOLD_TOLERANCE` (5px) - allows slight finger movement
   */
  touchTolerance?: number;
  /**
   * Distance in pixels the pointer moves before a drag starts (it starts past
   * it, not at it). A drag along the timeline, of a clip, a trim handle or an
   * annotation's edge, counts the horizontal distance only.
   * Default: core's `DRAG_THRESHOLD` (3px), as in `<daw-editor>`
   */
  mouseDistance?: number;
}

/**
 * Returns configured sensors for @dnd-kit drag operations. The list keeps its
 * identity; an option that changes applies from the next press.
 *
 * While a trim handle or an annotation's edge is held, the view does not scroll:
 * dnd-kit's scrolling at the border is off, and automatic scroll waits when the
 * hook is called below the provider. dnd-kit's own `PointerSensor` does neither.
 *
 * @param options - Configuration options for drag sensors
 * @returns Array of sensor constructors/descriptors for DragDropProvider's sensors prop
 *
 * @example
 * // Desktop-optimized (default: distance activation for all pointer types)
 * const sensors = useDragSensors();
 *
 * @example
 * // Mobile-optimized with custom touch delay
 * const sensors = useDragSensors({ touchOptimized: true, touchDelay: 300 });
 */
export function useDragSensors(
  options: DragSensorOptions = {}
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): (typeof PointerSensor | PluginDescriptor<any, any, any>)[] {
  const {
    touchOptimized = false,
    touchDelay = TOUCH_HOLD_DELAY,
    touchTolerance = TOUCH_HOLD_TOLERANCE,
    mouseDistance = DRAG_THRESHOLD,
  } = options;

  // Read at each press: dnd-kit binds a mounted draggable to the sensor's
  // options once, and a new `sensors` list does not reach it.
  const scrollHold = useScrollHoldOptional();
  const latest = useRef({ touchOptimized, touchDelay, touchTolerance, mouseDistance, scrollHold });
  latest.current = { touchOptimized, touchDelay, touchTolerance, mouseDistance, scrollHold };

  return useMemo(
    () => [
      HoldPointerSensor.configure({
        activationConstraints(event, source) {
          const now = latest.current;
          // Asked once per press, before anything drags.
          followDragPress(event, () => source.manager?.dragOperation.status.initialized === true);
          if (now.scrollHold && isEdge(source.data)) {
            holdScrollWhilePressed(event, source, now.scrollHold);
          }
          scrollAtBorderUnlessEdge(source);
          // A finger holds first, so that a swipe scrolls.
          if (now.touchOptimized && event.pointerType === 'touch') {
            return [
              new PointerActivationConstraints.Delay({
                value: now.touchDelay,
                tolerance: now.touchTolerance,
              }),
            ];
          }
          return [
            new PointerActivationConstraints.Distance({
              // dnd-kit measures `value` with its `exceedsDistance`, which takes one
              // axis too; only the option's type says number.
              value: isAlongTimeline(source.data)
                ? ({ x: now.mouseDistance } as unknown as number)
                : now.mouseDistance,
            }),
          ];
        },
      }),
    ],
    []
  );
}
