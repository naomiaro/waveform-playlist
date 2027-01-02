import { configurator } from '@dnd-kit/abstract';
import { PointerActivationConstraints, PointerSensor, type Draggable } from '@dnd-kit/dom';
import { getEventCoordinates, getFrameTransform } from '@dnd-kit/dom/utilities';
import { movesHeldItem } from '@waveform-playlist/core';
import { rowPlace } from '../ui/utils/dragOnTimeline';
import { isEdge } from './heldEdge';
import { pointerEventLike } from './pointerEventLike';
import { viewOfPress } from './viewOfPress';

/** A clip, a trim handle or an annotation's edge: what the pointer drags sideways only. */
export function isAlongTimeline(data: unknown): boolean {
  return typeof data === 'object' && data !== null && ('clipId' in data || 'annotationId' in data);
}

/**
 * An app's own sortable (`useSortable`, with the sensors of `useDragSensors`): dnd-kit
 * knows its new place a few turns after a move. A track of ours is a plain draggable.
 */
const isSortable = (source: Draggable) => 'sortable' in source;

/** dnd-kit's plugins answer a move in a chain of promises, each behind the render before it. */
const RENDERS_PER_TURN = 3;
/** More than a drag can need: a release ends it, whatever dnd-kit waits for. */
const MAX_TURNS = 5;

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
 *
 * **A drag ends where the pointer is let go.** dnd-kit (read in 0.5.3) hands the moves
 * over once per frame, drops the one that waits when the button is released, and
 * never reads the release's own position. Here a release is one last move, with all
 * that a move does (the distance that starts a drag, the held finger's), and
 * then the end.
 */
export class HoldPointerSensor extends PointerSensor {
  static configure = configurator(HoldPointerSensor);

  /** The press whose item still stays; null for any other. */
  private held: HeldPress | null = null;

  protected activationConstraints(...args: Parameters<PointerSensor['activationConstraints']>) {
    const constraints = super.activationConstraints(...args);
    const [press, source] = args;
    const { pointerId, clientX: x, clientY: y } = press;
    const waits = constraints?.some((c) => c instanceof PointerActivationConstraints.Delay);
    this.held = waits ? { pointerId, press: { x, y }, hold: { x, y } } : null;
    this.followRelease(press, source);
    this.pressedRow = rowPlace(source);
    return constraints;
  }

  /** Where the row of what is pressed was at the press. */
  private pressedRow: ReturnType<typeof rowPlace> = null;

  /**
   * The timeline can scroll between the press and the start of the drag (playback, while
   * a finger holds): the clip is then dragged by the point that was pressed, which is
   * somewhere else on the screen by now. An edge counts the pointer's own way only.
   */
  protected handleStart(source: Draggable, event: PointerEvent): void {
    const { pressedRow, initialCoordinates } = this;
    const row = isAlongTimeline(source.data) && !isEdge(source.data) ? rowPlace(source) : null;
    if (pressedRow && row && initialCoordinates) {
      const { x, y } = initialCoordinates;
      this.initialCoordinates = { x: x + row.x - pressedRow.x, y };
    }
    super.handleStart(source, event);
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

  /** What dnd-kit does in the next frame after a move. */
  private readonly moveNow: () => void;
  /** The button is up and the end waits: the last move is made here, not in a frame of dnd-kit's. */
  private isReleased = false;

  constructor(...args: ConstructorParameters<typeof PointerSensor>) {
    super(...args);
    this.moveNow = this.handleMove;
    this.handleMove = () => {
      if (!this.isReleased) this.moveNow();
    };
  }

  /** Ends the wait for the release of the press before this one. */
  private stopFollowing: (() => void) | null = null;

  /** Hears the release of `press` on the window: before dnd-kit, which listens on the document. */
  private followRelease(press: PointerEvent, source: Draggable): void {
    this.stopFollowing?.();
    this.isReleased = false;
    const view = viewOfPress(press);
    if (!view) return;
    const listeners = new AbortController();
    this.stopFollowing = () => listeners.abort();
    let isSettled = false;
    const onUp = (event: PointerEvent) => {
      if (event.pointerId !== press.pointerId) return;
      if (isSettled || !this.moveToRelease(event, source)) {
        listeners.abort();
        return;
      }
      // dnd-kit gets the release once it has worked the last move out.
      isSettled = true;
      this.isReleased = true;
      event.stopPropagation();
      void (async () => {
        // The start, the move, a track's new place: each takes a turn.
        let turns = 0;
        do await this.settled();
        while (this.moveToRelease(event, source) && ++turns < MAX_TURNS);
        if (listeners.signal.aborted) return;
        event.target?.dispatchEvent(pointerEventLike(event, 'pointerup', view));
      })();
    };
    view.addEventListener('pointerup', onUp, { capture: true, signal: listeners.signal });
  }

  /**
   * The last move of the press, to where it is released, at once. Returns whether
   * dnd-kit needs time before the end: the drag has not begun yet, or a sortable
   * looks for its new place.
   */
  private moveToRelease(event: PointerEvent, source: Draggable): boolean {
    const { dragOperation, monitor, collisionObserver } = this.manager;
    const { status, position, canceled } = dragOperation;
    // Cancelled by Escape or a zoom, and not over yet. While dnd-kit is idle `canceled` is
    // still the drag's before this press: only the start of the next one resets it.
    if (canceled && !status.idle) return false;

    if (status.dragging) {
      // dnd-kit looks at no move of a sortable until its last change of places is drawn.
      if (isSortable(source) && collisionObserver.isDisabled()) return true;
      const { x, y } = getEventCoordinates(event);
      const frame = getFrameTransform(source.element);
      const to = { x: x * frame.scaleX + frame.x, y: y * frame.scaleY + frame.y };
      if (position.current.x === to.x && position.current.y === to.y) return false;
    }
    const view = event.view ?? window;
    event.target?.dispatchEvent(pointerEventLike(event, 'pointermove', view));
    if (!status.dragging) return !status.idle;

    let moved: { x: number; y: number } | undefined;
    const unsubscribe = monitor.addEventListener('dragmove', (move) => {
      if (!move.defaultPrevented) moved = move.to;
    });
    this.moveNow();
    unsubscribe();
    if (!moved) return false;
    // dnd-kit sets it a microtask later; the end of the drag reads it now.
    position.current = moved;
    return isSortable(source);
  }

  /** dnd-kit has started the drag, or given a sortable its new place: it does each after a render. */
  private async settled(): Promise<void> {
    for (let i = 0; i < RENDERS_PER_TURN; i++) await this.manager.renderer.rendering;
  }

  destroy(): void {
    this.stopFollowing?.();
    super.destroy();
  }
}
