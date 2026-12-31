import { Plugin } from '@dnd-kit/abstract';
import { Scroller } from '@dnd-kit/dom';
import type { DragDropManager } from '@dnd-kit/dom';

const PROPERTY = 'scroll-behavior';

interface Hold {
  /** How many drags hold it: two providers of a page can each have one. */
  readonly drags: number;
  /** The inline value from before, and its priority. */
  readonly value: string;
  readonly priority: string;
}
const holds = new WeakMap<HTMLElement, Hold>();

function hold(element: HTMLElement): boolean {
  const { style } = element;
  const held = holds.get(element);
  if (!held && getComputedStyle(element).scrollBehavior !== 'smooth') return false;
  const { drags, value, priority } = held ?? {
    drags: 0,
    value: style.getPropertyValue(PROPERTY),
    priority: style.getPropertyPriority(PROPERTY),
  };
  holds.set(element, { drags: drags + 1, value, priority });
  if (!held) style.setProperty(PROPERTY, 'auto', 'important');
  return true;
}

function letGo(element: HTMLElement): void {
  const held = holds.get(element);
  if (!held) return;
  if (held.drags > 1) {
    holds.set(element, { ...held, drags: held.drags - 1 });
    return;
  }
  holds.delete(element);
  const { style } = element;
  // Not over what the app has set since.
  if (style.getPropertyValue(PROPERTY) !== 'auto' || !style.getPropertyPriority(PROPERTY)) return;
  style.setProperty(PROPERTY, held.value, held.priority);
}

/**
 * Lets dnd-kit's `AutoScroller` scroll at full speed on a page with
 * `scroll-behavior: smooth`. It adds to `scrollTop` every 10 ms, and each time
 * the smooth scroll starts anew: it creeps (clauderic/dnd-kit#2266; this plugin
 * can go once the lowest @dnd-kit/dom we take has a fix). What it may scroll
 * scrolls at once during a drag, by an inline style that is put back at its end.
 */
export class InstantScroll extends Plugin<DragDropManager> {
  private readonly _held = new Set<HTMLElement>();

  constructor(manager: DragDropManager) {
    super(manager);
    this.registerEffect(this._follow);
  }

  private _follow(): void {
    if (!this.manager.dragOperation.status.dragging) {
      this._letGo();
      return;
    }
    const scroller = this.manager.registry.plugins.get(Scroller);
    // More of them as the pointer gets over more.
    for (const element of (scroller?.getScrollableElements() ?? []) as Iterable<HTMLElement>) {
      if (!this._held.has(element) && hold(element)) this._held.add(element);
    }
  }

  private _letGo(): void {
    this._held.forEach(letGo);
    this._held.clear();
  }

  override destroy(): void {
    super.destroy();
    this._letGo();
  }
}
