// @vitest-environment jsdom
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropManager, Draggable, Scroller } from '@dnd-kit/dom';
import { InstantScroll } from '../utils/instantScroll';

let manager: DragDropManager;
let smooth: HTMLElement;
let plain: HTMLElement;

function makeScroller(scrollBehavior: string): HTMLElement {
  const el = document.createElement('div');
  el.style.scrollBehavior = scrollBehavior;
  document.body.append(el);
  return el;
}

beforeEach(() => {
  smooth = makeScroller('smooth');
  plain = makeScroller('');
  manager = new DragDropManager({ plugins: [Scroller, InstantScroll], sensors: [] });
  // jsdom has no layout to find them by.
  manager.registry.plugins.get(Scroller)!.getScrollableElements = () => new Set([smooth, plain]);
  const element = document.createElement('div');
  document.body.append(element);
  new Draggable({ id: 'dragged', element }, manager);
});
afterEach(() => {
  manager.destroy();
  document.body.replaceChildren();
});

const styles = () => [smooth.style.scrollBehavior, plain.style.scrollBehavior];

async function startDrag() {
  manager.actions.start({ source: 'dragged', coordinates: { x: 0, y: 0 } });
  await vi.waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
}

describe('InstantScroll', () => {
  it('a smooth scroller scrolls at once during a drag, and is smooth again after it', async () => {
    expect(styles()).toEqual(['smooth', '']);
    await startDrag();
    expect(styles()).toEqual(['auto', '']);
    manager.actions.stop({ canceled: true });
    await vi.waitFor(() => expect(styles()).toEqual(['smooth', '']));
  });

  it('a provider that goes away during a drag leaves the page as it was', async () => {
    await startDrag();
    manager.registry.plugins.get(InstantScroll)!.destroy();
    expect(styles()).toEqual(['smooth', '']);
  });
});
