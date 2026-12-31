// @vitest-environment jsdom
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { signal } from '@dnd-kit/state';
import { DragDropManager, Draggable, Scroller } from '@dnd-kit/dom';
import { InstantScroll } from '../utils/instantScroll';

let managers: DragDropManager[] = [];
/** What the drags may scroll: more of it as the pointer goes. */
const scrollable = signal<ReadonlySet<Element>>(new Set());

function makeScroller(style: string): HTMLElement {
  const el = document.createElement('div');
  el.style.cssText = style;
  document.body.append(el);
  return el;
}

async function makeManager(): Promise<DragDropManager> {
  const manager = new DragDropManager({ plugins: [Scroller, InstantScroll], sensors: [] });
  // jsdom has no layout to find them by.
  manager.registry.plugins.get(Scroller)!.getScrollableElements = () =>
    scrollable.value as Set<Element>;
  const element = document.createElement('div');
  document.body.append(element);
  new Draggable({ id: 'dragged', element }, manager);
  managers = [...managers, manager];
  await vi.waitFor(() => expect(manager.registry.draggables.has('dragged')).toBe(true));
  return manager;
}

async function start(manager: DragDropManager) {
  manager.actions.start({ source: 'dragged', coordinates: { x: 0, y: 0 } });
  await vi.waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
}
async function stop(manager: DragDropManager) {
  manager.actions.stop({ canceled: true });
  await vi.waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
}

const inlineOf = ({ style }: HTMLElement) =>
  [style.getPropertyValue('scroll-behavior'), style.getPropertyPriority('scroll-behavior')]
    .filter(Boolean)
    .join(' !');
const HELD = 'auto !important';

let smooth: HTMLElement;
beforeEach(() => {
  smooth = makeScroller('scroll-behavior: smooth');
  scrollable.value = new Set([smooth]);
});
afterEach(() => {
  managers.forEach((manager) => manager.destroy());
  managers = [];
  document.body.replaceChildren();
});

describe('InstantScroll', () => {
  it('a smooth scroller scrolls at once during a drag, and is as before after it', async () => {
    const important = makeScroller('scroll-behavior: smooth !important');
    const plain = makeScroller('');
    scrollable.value = new Set([smooth, important, plain]);
    const manager = await makeManager();
    const inline = () => [smooth, important, plain].map(inlineOf);
    expect(inline()).toEqual(['smooth', 'smooth !important', '']);
    await start(manager);
    expect(inline()).toEqual([HELD, HELD, '']);
    await stop(manager);
    expect(inline()).toEqual(['smooth', 'smooth !important', '']);
  });

  it('one the pointer gets over during the drag too, and each is put back to its own', async () => {
    const manager = await makeManager();
    await start(manager);
    const later = makeScroller('scroll-behavior: smooth');
    scrollable.value = new Set([smooth, later]);
    expect([smooth, later].map(inlineOf)).toEqual([HELD, HELD]);
    await stop(manager);
    expect([smooth, later].map(inlineOf)).toEqual(['smooth', 'smooth']);
  });

  it.each([
    ['unset', ''],
    ['auto', ''],
    ['smooth', 'important'],
  ])('what the app sets during the drag stays: %s %s', async (value, priority) => {
    const manager = await makeManager();
    await start(manager);
    smooth.style.setProperty('scroll-behavior', value, priority);
    await stop(manager);
    expect(inlineOf(smooth)).toBe([value, priority].filter(Boolean).join(' !'));
  });

  it('two drags at once: put back with the end of the last one', async () => {
    const [first, second] = [await makeManager(), await makeManager()];
    await start(first);
    await start(second);
    await stop(first);
    expect(inlineOf(smooth)).toBe(HELD);
    await stop(second);
    expect(inlineOf(smooth)).toBe('smooth');
  });

  it('what the app sets between the starts of two drags stays', async () => {
    const [first, second] = [await makeManager(), await makeManager()];
    await start(first);
    smooth.style.setProperty('scroll-behavior', 'smooth', 'important');
    await start(second);
    expect(inlineOf(smooth)).toBe('smooth !important');
    await stop(first);
    await stop(second);
    expect(inlineOf(smooth)).toBe('smooth !important');
  });

  it('a drag that has ended does not end the hold of another one', async () => {
    const [first, second] = [await makeManager(), await makeManager()];
    await start(first);
    await stop(first);
    await start(second);
    // The first one has let go already: its provider going away changes nothing.
    first.destroy();
    expect(inlineOf(smooth)).toBe(HELD);
  });

  it('a provider that goes away during a drag leaves the page as it was', async () => {
    const manager = await makeManager();
    await start(manager);
    manager.registry.plugins.get(InstantScroll)!.destroy();
    expect(inlineOf(smooth)).toBe('smooth');
    // Nor does it follow the drag any more.
    const later = makeScroller('scroll-behavior: smooth');
    scrollable.value = new Set([smooth, later]);
    expect([smooth, later].map(inlineOf)).toEqual(['smooth', 'smooth']);
  });
});
