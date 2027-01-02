import { getFrameTransform, scheduler } from '@dnd-kit/dom/utilities';
import type { DragDropManager } from '@dnd-kit/dom';

/**
 * Where a dragged clip is on the timeline: the one place the drop, the preview, the
 * modifiers and the drawing read it from. dnd-kit counts on the screen: its `transform`
 * is how far the clip has gone from where it was lifted there, and a scroll under the
 * drag changes nothing in it. A clip is at a place of the timeline, so the way it has
 * gone is that and how far the timeline itself has moved on the screen since, by
 * whatever scrolled it: the view, a container around it, the page.
 *
 * Not for what is measured by how far the pointer moved: a trim, an annotation's edge.
 */

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Source {
  readonly element?: Element;
  readonly manager?: unknown;
}

/** What is read of a drag: an event's `operation`, or the manager's own `dragOperation`. */
export interface TimelineDrag {
  readonly transform: { readonly x: number };
  readonly source?: Source | null;
  readonly activatorEvent?: Event | null;
  readonly position?: { readonly current: Point; readonly initial: Point };
}

interface Scrolled {
  /** How far the timeline has gone left, and the row down, since the clip was lifted. */
  left: number;
  down: number;
  /** The pointer has moved the clip: one that is only held stays at its place. */
  hasMoved: boolean;
  readonly listeners: Set<() => void>;
}

/**
 * By the event that started the drag, which its snapshots and its late `dragend` have
 * too, when the manager is at another drag. One started by code alone has none: by its
 * controller, while it lasts.
 */
const drags = new WeakMap<object, Scrolled>();

/** Where the row of a clip is, in dnd-kit's pixels: those of the page it runs in. */
export function rowPlace(source: Source | null | undefined): Point | null {
  // dnd-kit lifts the clip out of the layout, not out of its row.
  const row = source?.element?.parentElement;
  if (!row?.isConnected) return null;
  const { left, top } = row.getBoundingClientRect();
  const { x, y, scaleX, scaleY } = getFrameTransform(row);
  return { x: left * scaleX + x, y: top * scaleY + y };
}

function scrolledOf(drag: TimelineDrag): Scrolled | undefined {
  const { activatorEvent, source, position } = drag;
  const key = activatorEvent ?? operationOf(source)?.controller;
  if (!key) return undefined;
  const scrolled = drags.get(key) ?? follow(key, drag);
  if (scrolled && position) scrolled.hasMoved ||= position.current.x !== position.initial.x;
  return scrolled;
}

const operationOf = (source: Source | null | undefined) =>
  (source?.manager as DragDropManager | undefined)?.dragOperation;

/** From the lift, which the first reader's question comes with: dnd-kit's own, as it draws it. */
function follow(key: object, { activatorEvent, source }: TimelineDrag): Scrolled | undefined {
  const operation = operationOf(source);
  const signal = operation?.controller?.signal;
  if (!operation?.status.dragging || operation.activatorEvent !== activatorEvent) return undefined;
  const lifted = rowPlace(source);
  if (!lifted || !signal || signal.aborted) return undefined;
  const scrolled: Scrolled = { left: 0, down: 0, hasMoved: false, listeners: new Set() };
  drags.set(key, scrolled);

  let pointerX = operation.position.current.x;
  const look = () => {
    const now = rowPlace(operation.source);
    if (!now) return;
    const left = lifted.x - now.x;
    const down = now.y - lifted.y;
    const isScrolled = left !== scrolled.left || down !== scrolled.down;
    if (!isScrolled && pointerX === operation.position.current.x) return;
    pointerX = operation.position.current.x;
    Object.assign(scrolled, { left, down });
    if (isScrolled) constrainAgain(operation.source);
    scrolled.listeners.forEach((listener) => listener());
  };
  // In every frame: what scrolls can be anything around the view. After all of dnd-kit's
  // work of the frame, its scroll at an edge included, or the clip is drawn a step behind.
  const frame = () => {};
  const next = (): void =>
    void scheduler.schedule(frame).then(() => {
      if (signal.aborted) return;
      look();
      next();
    });
  next();
  return scrolled;
}

/**
 * Has the modifiers say again where the dragged clip may be: after a scroll, or an edit of
 * the clips beside it. dnd-kit asks them for a new pointer place or new modifiers only.
 */
export function constrainAgain(source: Source | null | undefined): void {
  const operation = operationOf(source);
  if (operation?.status.dragging) operation.modifiers = [...operation.modifiers];
}

/** How far the clip has gone on the timeline, in pixels, when dnd-kit has it `x` from its lift. */
export function timelineWay(drag: TimelineDrag, x = drag.transform.x): number {
  const scrolled = scrolledOf(drag);
  if (!scrolled) return x;
  return scrolled.hasMoved ? x + scrolled.left : 0;
}

/** How far a clip is let go, for the `operation` of a `dragend`. */
export function releasedWay(drag: TimelineDrag): number {
  const operation = operationOf(drag.source);
  // The snapshot has the transform somebody asked for last, which need not be of the last
  // move. A late `onDragEnd` finds the manager done, or at another drag.
  const isNow = operation?.status.dragging && operation.activatorEvent === drag.activatorEvent;
  return timelineWay(isNow ? operation : drag);
}

/** dnd-kit's transform for a clip that has gone `way` on the timeline, in its own row. */
export function screenTransform(drag: TimelineDrag, way: number): { x: number; y: number } {
  const { left, down } = scrolledOf(drag) ?? { left: 0, down: 0 };
  return { x: way - left, y: down };
}

/** Calls `listener` while the drag lasts, when the clip may be somewhere else on the timeline. */
export function onTimelineWay(drag: TimelineDrag, listener: () => void): () => void {
  const listeners = scrolledOf(drag)?.listeners;
  listeners?.add(listener);
  return () => void listeners?.delete(listener);
}
