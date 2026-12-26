import type * as Core from '@waveform-playlist/core';
import type { AnnotationData } from '@waveform-playlist/core';

type List = readonly AnnotationData[];

/** A change the app makes during a drag. */
export interface AppStep {
  readonly do: 'set' | 'ticks' | 'text' | 'add' | 'remove' | 'rename';
  readonly id: string;
  readonly start?: number;
  readonly end?: number;
  readonly text?: string;
  /** The new id of a rename. */
  readonly to?: string;
}

export interface EdgeDrag {
  readonly seed: number;
  readonly id: string;
  readonly edge: 'start' | 'end';
  readonly linkEndpoints: boolean;
  readonly isCancelled: boolean;
}

/** The editor under test, with the drag begun on it. */
export interface EdgeDragEditor {
  move(px: number): void;
  /** `next` is the list the step leaves. Awaited: an editor may put edges back just after it. */
  app(step: AppStep, next: List): void | Promise<void>;
  end(isCancelled: boolean): void;
  stored(): List;
  shown(): List;
  isDragging?(): boolean;
}

/** What a step of the app did in a drag, and how the drag ended. */
export type EdgeDragEvent =
  | 'neighbour'
  | 'other'
  | 'dragged'
  | 'ticks'
  | 'text'
  | 'add'
  | 'removed'
  | 'renamed'
  | 'dragged renamed'
  | 'dragged removed'
  | 'cancel'
  | 'release';

export const EDGE_DRAG_EVENTS: readonly EdgeDragEvent[];
export const EDGE_LIST: List;
export const EDGE_TICK_LIST: List;
export const EDGE_VIEW: { readonly sampleRate: number; readonly samplesPerPixel: number };
export function edgeDragOf(seed: number): EdgeDrag;
export function applyAppStep(list: List, step: AppStep): List;
export function runEdgeDrag(
  core: typeof Core,
  drag: EdgeDrag,
  editor: EdgeDragEditor,
  options: { showsOnly: boolean; isInTicks?: boolean }
): Promise<{ difference: string | null; met: EdgeDragEvent[] }>;
