import { configurator } from '@dnd-kit/abstract';
import { PointerActivationConstraints, PointerSensor, type Draggable } from '@dnd-kit/dom';
import { movesHeldItem } from '@waveform-playlist/core';

/** A clip, a trim handle or an annotation's edge: what the pointer drags sideways only. */
export function isAlongTimeline(data: unknown): boolean {
  return typeof data === 'object' && data !== null && ('clipId' in data || 'annotationId' in data);
}

interface HeldPress {
  readonly pointerId: number;
  readonly press: { readonly x: number; readonly y: number };
  /** Where the pointer was last seen before the hold was over. */
  hold: { readonly x: number; readonly y: number };
}

/**
 * dnd-kit's pointer sensor, for a press that waits for a hold (a `Delay`
 * constraint): the item is picked up when the hold is over, and does not move
 * before the finger has moved past core's `DRAG_THRESHOLD`, as `<daw-editor>`'s
 * does not. dnd-kit reports every pixel from the hold on. A mouse's distance
 * is the `Distance` constraint's.
 */
export class HoldPointerSensor extends PointerSensor {
  static configure = configurator(HoldPointerSensor);

  /** The press whose item still stays; null for any other. */
  private held: HeldPress | null = null;

  protected activationConstraints(...args: Parameters<PointerSensor['activationConstraints']>) {
    const constraints = super.activationConstraints(...args);
    const [{ pointerId, clientX: x, clientY: y }] = args;
    const waits = constraints?.some((c) => c instanceof PointerActivationConstraints.Delay);
    this.held = waits ? { pointerId, press: { x, y }, hold: { x, y } } : null;
    return constraints;
  }

  protected handlePointerMove(event: PointerEvent, source: Draggable): void {
    if (this.staysHeld(event, source)) {
      // The drag's own, as dnd-kit's moves are.
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    super.handlePointerMove(event, source);
  }

  /** The hold is over and this move does not move the item yet. */
  private staysHeld({ pointerId, clientX: x, clientY: y }: PointerEvent, source: Draggable) {
    const { held } = this;
    if (held?.pointerId !== pointerId) return false;
    if (this.manager.dragOperation.status.idle) {
      held.hold = { x, y };
      return false;
    }
    const from = (point: { readonly x: number; readonly y: number }) =>
      isAlongTimeline(source.data) ? x - point.x : Math.hypot(x - point.x, y - point.y);
    if (!movesHeldItem(from(held.press), from(held.hold))) return true;
    this.held = null;
    return false;
  }
}
