import { Plugin } from '@dnd-kit/abstract';
import { Scroller } from '@dnd-kit/dom';
import type { DragDropManager } from '@dnd-kit/dom';

/**
 * Lets dnd-kit's `AutoScroller` scroll on a page with `scroll-behavior: smooth`.
 * It writes `scrollTop` every 10 ms, and each write starts the smooth scroll
 * anew: nothing moves. What it may scroll scrolls at once during a drag, by an
 * inline style that is put back at its end. (Core's `createEdgeScroll` asks for
 * an instant scroll at each step, which dnd-kit has no option for.)
 */
export class InstantScroll extends Plugin<DragDropManager> {
  /** The inline values from before the drag. */
  private readonly _before = new Map<HTMLElement, string>();

  constructor(manager: DragDropManager) {
    super(manager);
    this.registerEffect(this._follow);
  }

  private _follow(): void {
    if (!this.manager.dragOperation.status.dragging) {
      this._putBack();
      return;
    }
    const scroller = this.manager.registry.plugins.get(Scroller);
    // More of them as the pointer gets over more.
    for (const element of (scroller?.getScrollableElements() ?? []) as Iterable<HTMLElement>) {
      if (getComputedStyle(element).scrollBehavior !== 'smooth') continue;
      this._before.set(element, element.style.scrollBehavior);
      element.style.scrollBehavior = 'auto';
    }
  }

  private _putBack(): void {
    for (const [element, value] of this._before) element.style.scrollBehavior = value;
    this._before.clear();
  }

  override destroy(): void {
    super.destroy();
    this._putBack();
  }
}
