// @vitest-environment happy-dom
/**
 * `scrollNearEdge()`. Nothing is laid out here: each scroller is given its box.
 * What a page does is in e2e (`dawcore-track-reorder-scroll.spec.ts`); that the
 * rule is dnd-kit's is in @dawcore/react (`edgeScrollRule.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EDGE_SCROLL_MAX_STEP, scrollNearEdge } from '../index';

const BOTH = { start: true, end: true };
const PAGE_HEIGHT = 1000;

interface Scroller {
  top?: number;
  height: number;
  content: number;
  at?: number;
}

function giveLayout(el: Element, { top = 0, height, content, at = 0 }: Scroller) {
  el.getBoundingClientRect = () => ({ top, bottom: top + height, height }) as DOMRect;
  for (const [name, value] of [
    ['clientHeight', height],
    ['scrollHeight', content],
  ] as const) {
    Object.defineProperty(el, name, { value, configurable: true });
  }
  Object.defineProperty(el, 'scrollTop', { value: at, configurable: true, writable: true });
}

/** A box from y 200 to 700 with 2000 px of content, scrolled by 300. */
const BOX = { top: 200, height: 500, content: 2000, at: 300 };

function makeBox(parent: Element | ShadowRoot, layout: Scroller = BOX, overflowY = 'auto') {
  const box = document.createElement('div');
  box.style.overflowY = overflowY;
  giveLayout(box, layout);
  parent.append(box);
  return box;
}

const page = () => document.scrollingElement!;

beforeEach(() => {
  giveLayout(document.documentElement, { height: PAGE_HEIGHT, content: 5000, at: 1000 });
  // The page's box moves with its scroll; what is shown of it does not.
  page().getBoundingClientRect = () => ({ top: -1000, bottom: 4000, height: 5000 }) as DOMRect;
});
afterEach(() => document.body.replaceChildren());

describe('scrollNearEdge: how far', () => {
  it.each([
    ['in the middle', 450, 0],
    ['where the lower zone starts', 600, 0],
    ['half way into the lower zone', 650, EDGE_SCROLL_MAX_STEP / 2],
    ['at the lower edge', 700, EDGE_SCROLL_MAX_STEP],
    ['below it', 750, EDGE_SCROLL_MAX_STEP * 1.5],
    ['where the upper zone starts', 300, 0],
    ['half way into the upper zone', 250, -EDGE_SCROLL_MAX_STEP / 2],
    ['at the upper edge', 200, -EDGE_SCROLL_MAX_STEP],
  ])('%s', (_, pointerY, by) => {
    const box = makeBox(document.body);
    expect(scrollNearEdge(box, pointerY, BOTH)).toBe(by !== 0);
    expect(box.scrollTop - BOX.at).toBeCloseTo(by);
    expect(page().scrollTop).toBe(1000);
  });

  it('scrolls only the way the pointer has moved', () => {
    const box = makeBox(document.body);
    expect(scrollNearEdge(box, 700, { start: true, end: false })).toBe(false);
    expect(scrollNearEdge(box, 200, { start: false, end: true })).toBe(false);
    expect(box.scrollTop).toBe(BOX.at);
  });

  it('a box with no height scrolls nothing', () => {
    const box = makeBox(document.body, { ...BOX, height: 0 });
    page().scrollTop = 0;
    expect(scrollNearEdge(box, 150, BOTH)).toBe(false);
    expect(box.scrollTop).toBe(BOX.at);
  });
});

describe('scrollNearEdge: what', () => {
  it('the page, by the part of it that is shown', () => {
    const el = document.createElement('div');
    document.body.append(el);
    expect(scrollNearEdge(el, 790, BOTH)).toBe(false);
    scrollNearEdge(el, PAGE_HEIGHT, BOTH);
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it('what is around a box that is at its end', () => {
    const box = makeBox(document.body, { ...BOX, top: 500, at: 1500 });
    scrollNearEdge(box, 1000, BOTH);
    expect(box.scrollTop).toBe(1500);
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it('a fraction of a pixel left is the end', () => {
    const box = makeBox(document.body, { ...BOX, top: 500, at: 1499.5 });
    scrollNearEdge(box, 1000, BOTH);
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it('what is around a box the pointer is in the middle of', () => {
    const outer = makeBox(document.body, { ...BOX, height: 400 });
    const box = makeBox(outer, { ...BOX, height: 780 });
    scrollNearEdge(box, 600, BOTH);
    expect(box.scrollTop).toBe(BOX.at);
    expect(outer.scrollTop).toBe(BOX.at + EDGE_SCROLL_MAX_STEP);
  });

  it.each(['visible', 'hidden', 'clip'])('not a box with overflow %s', (overflow) => {
    const box = makeBox(document.body, { ...BOX, top: 500 }, overflow);
    scrollNearEdge(box, 1000, BOTH);
    expect(box.scrollTop).toBe(BOX.at);
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it('a box around the host of a shadow root, and around a slot', () => {
    const outer = makeBox(document.body);
    const host = document.createElement('div');
    outer.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const inner = document.createElement('div');
    root.append(inner);
    scrollNearEdge(inner, 700, BOTH);
    expect(outer.scrollTop).toBe(BOX.at + EDGE_SCROLL_MAX_STEP);
  });

  it.each(['fixed', 'sticky'])('the page, not what is around a box that is %s', (position) => {
    const outer = makeBox(document.body, { ...BOX, top: 500 });
    const fixed = document.createElement('div');
    fixed.style.position = position;
    outer.append(fixed);
    scrollNearEdge(fixed, 1000, BOTH);
    expect(outer.scrollTop).toBe(BOX.at);
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it("the page once, when the body's overflow is given to it", () => {
    document.body.style.overflowY = 'auto';
    giveLayout(document.body, { height: PAGE_HEIGHT, content: 5000, at: 0 });
    scrollNearEdge(document.body, PAGE_HEIGHT, BOTH);
    document.body.style.overflowY = '';
    expect(page().scrollTop).toBe(1000 + EDGE_SCROLL_MAX_STEP);
  });

  it('at the ends of the page, nothing', () => {
    page().scrollTop = 4000;
    expect(scrollNearEdge(document.body, 1000, BOTH)).toBe(false);
    page().scrollTop = 0;
    expect(scrollNearEdge(document.body, 0, BOTH)).toBe(false);
  });
});
