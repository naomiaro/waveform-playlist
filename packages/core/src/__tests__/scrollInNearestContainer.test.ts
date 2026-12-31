// @vitest-environment happy-dom
/**
 * `scrollInNearestContainer()`. Nothing is laid out here: each element is given
 * its box. What the page does is in e2e (`annotation-list-scroll.spec.ts`).
 */
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { scrollInNearestContainer } from '../index';

/** The list: its border box from y 100 to 304, a 2 px border, 200 px of content shown. */
const LIST = { top: 100, border: 2, clientHeight: 200, scrollTop: 500 };

let page: Mock<Element['scrollIntoView']>;

function place(element: Element, top: number, height: number) {
  element.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
}

function makeList(overflowY = 'auto') {
  const list = document.createElement('div');
  list.style.overflowY = overflowY;
  place(list, LIST.top, LIST.clientHeight + 2 * LIST.border);
  Object.defineProperty(list, 'offsetHeight', {
    value: LIST.clientHeight + 2 * LIST.border,
    configurable: true,
  });
  Object.defineProperty(list, 'clientTop', { value: LIST.border });
  Object.defineProperty(list, 'clientHeight', { value: LIST.clientHeight });
  Object.defineProperty(list, 'scrollTop', { value: LIST.scrollTop });
  const scrollTo = vi.fn();
  list.scrollTo = scrollTo;
  document.body.append(list);
  return { list, scrollTo };
}

/** A row of `height`, `top` pixels below the top of what the list shows. */
function addRow(parent: Element | ShadowRoot, top: number, height = 40) {
  const row = document.createElement('div');
  place(row, LIST.top + LIST.border + top, height);
  row.scrollIntoView = page;
  parent.append(row);
  return row;
}

beforeEach(() => {
  page = vi.fn();
});
afterEach(() => document.body.replaceChildren());

describe('scrollInNearestContainer', () => {
  it.each([
    ['start', 300, 800],
    ['center', 300, 720],
    ['end', 300, 640],
    ['center', -100, 320],
  ] as const)('puts the element at the %s of the list (row at %i)', (block, top, expected) => {
    const { list, scrollTo } = makeList();
    scrollInNearestContainer(addRow(list, top), { block });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: expected, behavior: undefined });
    expect(page).not.toHaveBeenCalled();
  });

  it.each([
    ['above: to the start', -30, 40, 470],
    ['below: to the end', 180, 40, 520],
    ['higher than the list, below: to the start', 50, 300, 550],
    ['higher than the list, above: to the end', -150, 300, 450],
  ])('nearest, %s', (_name, top, height, expected) => {
    const { list, scrollTo } = makeList();
    scrollInNearestContainer(addRow(list, top, height), { block: 'nearest' });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: expected, behavior: undefined });
  });

  it.each([
    ['whole in the list', 0, 40],
    ['whole at its end', 160, 40],
    ['over both ends', -50, 300],
  ])('nearest does not scroll for an element %s', (_name, top, height) => {
    const { list, scrollTo } = makeList();
    scrollInNearestContainer(addRow(list, top, height), { block: 'nearest' });
    expect(scrollTo).not.toHaveBeenCalled();
    expect(page).not.toHaveBeenCalled();
  });

  it.each([0.5, 1.5])('counts in the lengths of a list drawn %s times as large', (scale) => {
    const { list, scrollTo } = makeList();
    const row = addRow(list, 0);
    place(list, LIST.top, (LIST.clientHeight + 2 * LIST.border) * scale);
    place(row, LIST.top + (LIST.border + 300) * scale, 40 * scale);
    scrollInNearestContainer(row, { block: 'center' });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 720, behavior: undefined });
  });

  it('counts one to one in a list that says no height, as in the DOM of a test', () => {
    const { list, scrollTo } = makeList();
    const row = addRow(list, 0);
    Object.defineProperty(list, 'offsetHeight', { value: 0 });
    place(list, LIST.top, 0);
    place(row, LIST.top + LIST.border + 300, 40);
    scrollInNearestContainer(row, { block: 'center' });
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 720, behavior: undefined });
  });

  it.each([200.4, 199.5])(
    'counts one to one in a list %s px high, which rounds to 200',
    (height) => {
      const { list, scrollTo } = makeList();
      const row = addRow(list, 0);
      Object.defineProperty(list, 'offsetHeight', { value: 200 });
      place(list, LIST.top, height);
      place(row, LIST.top + LIST.border + 20000, 40);
      scrollInNearestContainer(row, { block: 'start' });
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
        top: LIST.scrollTop + 20000,
        behavior: undefined,
      });
    }
  );

  describe('keepFocusInView', () => {
    const FOLLOW = { block: 'center', behavior: 'smooth', keepFocusInView: true } as const;

    it('shows an element that has or holds the focus, after the list and at once', () => {
      const { list, scrollTo } = makeList();
      const row = addRow(list, 300);
      const cell = document.createElement('div');
      cell.tabIndex = -1;
      row.append(cell);
      row.tabIndex = -1;
      for (const focused of [cell, row]) {
        focused.focus();
        scrollInNearestContainer(row, FOLLOW);
        expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 720, behavior: 'instant' });
        expect(page).toHaveBeenCalledExactlyOnceWith({ block: 'nearest', behavior: 'instant' });
        expect(page.mock.invocationCallOrder[0]).toBeGreaterThan(
          scrollTo.mock.invocationCallOrder[0]
        );
        page.mockClear();
        scrollTo.mockClear();
      }
    });

    it('is not on by itself: playback leaves the page alone, wherever the focus is', () => {
      const { list, scrollTo } = makeList();
      const row = addRow(list, 300);
      row.tabIndex = -1;
      row.focus();
      scrollInNearestContainer(row, { block: 'center', behavior: 'smooth' });
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 720, behavior: 'smooth' });
      expect(page).not.toHaveBeenCalled();
    });

    it('finds the focus in a shadow root, and leaves the page for a row beside it', () => {
      const { list } = makeList();
      const root = list.attachShadow({ mode: 'open' });
      const row = addRow(root, 300);
      const other = addRow(root, 340);
      row.tabIndex = -1;
      row.focus();
      scrollInNearestContainer(other, FOLLOW);
      expect(page).not.toHaveBeenCalled();
      scrollInNearestContainer(row, FOLLOW);
      expect(page).toHaveBeenCalledOnce();
    });
  });

  it('passes the behavior on', () => {
    const { list, scrollTo } = makeList();
    scrollInNearestContainer(addRow(list, 300), { block: 'start', behavior: 'smooth' });
    expect(scrollTo).toHaveBeenCalledWith({ top: 800, behavior: 'smooth' });
  });

  it('takes the nearest of two lists, past elements that do not scroll', () => {
    const outer = makeList();
    const inner = makeList('scroll');
    const group = document.createElement('div');
    outer.list.append(inner.list);
    inner.list.append(group);
    scrollInNearestContainer(addRow(group, 300), { block: 'start' });
    expect(inner.scrollTo).toHaveBeenCalledOnce();
    expect(outer.scrollTo).not.toHaveBeenCalled();
  });

  it('finds a list that is the host of the shadow root the element is in', () => {
    const { list, scrollTo } = makeList();
    scrollInNearestContainer(addRow(list.attachShadow({ mode: 'open' }), 300), { block: 'start' });
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  it('finds a list in the shadow root the element is slotted into', () => {
    const { list, scrollTo } = makeList();
    const host = document.createElement('div');
    document.body.append(host);
    host.attachShadow({ mode: 'open' }).append(list);
    const slot = document.createElement('slot');
    list.append(slot);
    const row = addRow(host, 300);
    // happy-dom assigns no slots.
    Object.defineProperty(row, 'assignedSlot', { value: slot });
    scrollInNearestContainer(row, { block: 'start' });
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  it('scrolls the page when the element is in no list, as the page is its container', () => {
    scrollInNearestContainer(addRow(document.body, 300), { block: 'center', behavior: 'smooth' });
    expect(page).toHaveBeenCalledExactlyOnceWith({ block: 'center', behavior: 'smooth' });
  });

  it('scrolls the page when the body is what scrolls: its overflow is the page’s', () => {
    document.body.style.overflowY = 'auto';
    const body = vi.spyOn(document.body, 'scrollTo');
    scrollInNearestContainer(addRow(document.body, 300), { block: 'start' });
    document.body.style.overflowY = '';
    expect(page).toHaveBeenCalledOnce();
    expect(body).not.toHaveBeenCalled();
  });

  it('scrolls the body when the root has an overflow of its own, and the page when the body has none', () => {
    document.documentElement.style.overflowY = 'hidden';
    const body = vi.spyOn(document.body, 'scrollTo');
    const root = vi.spyOn(document.documentElement, 'scrollTo');
    try {
      scrollInNearestContainer(addRow(document.body, 300), { block: 'start' });
      expect(page).toHaveBeenCalledOnce();
      expect(root).not.toHaveBeenCalled();
      document.body.style.overflowY = 'auto';
      scrollInNearestContainer(addRow(document.body, 300), { block: 'start' });
      expect(body).toHaveBeenCalledOnce();
      expect(page).toHaveBeenCalledOnce();
    } finally {
      document.body.removeAttribute('style');
      document.documentElement.removeAttribute('style');
    }
  });

  it('counts a box that hides its overflow, as scrollIntoView() does', () => {
    const { list, scrollTo } = makeList('hidden');
    scrollInNearestContainer(addRow(list, 300), { block: 'start' });
    expect(scrollTo).toHaveBeenCalledOnce();
  });

  it('does nothing in a DOM that cannot scroll', () => {
    const { list } = makeList();
    Object.defineProperty(list, 'scrollTo', { value: undefined });
    const row = addRow(list, 300);
    expect(() => scrollInNearestContainer(row, { block: 'start' })).not.toThrow();
    const alone = addRow(document.body, 300);
    Object.defineProperty(alone, 'scrollIntoView', { value: undefined });
    expect(() => scrollInNearestContainer(alone, { block: 'start' })).not.toThrow();
  });
});
