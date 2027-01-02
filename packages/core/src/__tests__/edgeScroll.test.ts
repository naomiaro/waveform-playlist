// @vitest-environment happy-dom
/**
 * `createEdgeScroll()`. Nothing is laid out here: each scroller is given its box.
 * What a page does is in e2e (`dawcore-track-reorder-scroll.spec.ts`); that the
 * rule is dnd-kit's is in @dawcore/react (`edgeScrollRule.test.ts`).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEdgeScroll, EDGE_SCROLL_STEP } from '../index';

const PAGE = { width: 800, height: 1000, at: 1000 };

interface Scroller {
  top?: number;
  left?: number;
  width?: number;
  height: number;
  content: number;
  at?: number;
}

function giveLayout(
  el: Element,
  { top = 0, left = 0, width = 400, height, content, at = 0 }: Scroller
) {
  el.getBoundingClientRect = () =>
    ({ top, bottom: top + height, height, left, right: left + width, width }) as DOMRect;
  for (const [name, value] of [
    ['clientWidth', width],
    ['clientHeight', height],
    ['scrollHeight', content],
  ] as const) {
    Object.defineProperty(el, name, { value, configurable: true });
  }
  Object.defineProperty(el, 'scrollTop', { value: at, configurable: true, writable: true });
}

/** A box from y 200 to 700, x 100 to 500, with 2000 px of content, scrolled by 300. */
const BOX = { top: 200, left: 100, height: 500, content: 2000, at: 300 };
const IN_BOX = 300;

function makeBox(parent: Element | ShadowRoot, layout: Scroller = BOX, overflowY = 'auto') {
  const box = document.createElement('div');
  box.style.overflowY = overflowY;
  giveLayout(box, layout);
  parent.append(box);
  return box;
}

const page = () => document.scrollingElement!;

/** A drag that has moved up and down and is now at `y`. */
function dragTo(el: Element, y: number, x = IN_BOX) {
  const drag = createEdgeScroll(el, { x, y });
  drag.move({ x, y: y - 1 });
  drag.move({ x, y });
  return drag;
}

beforeEach(() => {
  giveLayout(document.documentElement, { ...PAGE, content: 5000 });
  // The page's box moves with its scroll; what is shown of it does not.
  page().getBoundingClientRect = () =>
    ({ top: -1000, bottom: 4000, height: 5000, left: 0, right: 800, width: 800 }) as DOMRect;
});
afterEach(() => {
  document.body.replaceChildren();
  document.body.removeAttribute('style');
  document.documentElement.removeAttribute('style');
});

describe('createEdgeScroll: how far a step is', () => {
  it.each([
    ['in the middle', 450, 0],
    ['where the lower zone starts', 600, 0],
    ['half way into the lower zone', 650, EDGE_SCROLL_STEP / 2],
    ['at the lower edge', 700, EDGE_SCROLL_STEP],
    ['where the upper zone starts', 300, 0],
    ['half way into the upper zone', 250, -EDGE_SCROLL_STEP / 2],
    ['at the upper edge', 200, -EDGE_SCROLL_STEP],
  ])('%s', (_, y, by) => {
    const box = makeBox(document.body);
    expect(dragTo(box, y).step()).toBe(by !== 0);
    expect(box.scrollTop - BOX.at).toBeCloseTo(by);
    expect(page().scrollTop).toBe(PAGE.at);
  });

  it('it goes on growing past the edge, while the box is being scrolled', () => {
    const box = makeBox(document.body);
    const drag = dragTo(box, 700);
    drag.step();
    drag.move({ x: IN_BOX, y: 750 });
    drag.step();
    expect(box.scrollTop).toBeCloseTo(BOX.at + EDGE_SCROLL_STEP * 2.5);
  });

  it('at once, also where the page asks for smooth scrolls', () => {
    const box = makeBox(document.body);
    box.style.scrollBehavior = 'smooth';
    const asked: unknown[] = [];
    box.scrollTo = ((options: unknown) => asked.push(options)) as typeof box.scrollTo;
    dragTo(box, 700).step();
    expect(asked).toEqual([{ top: BOX.at + EDGE_SCROLL_STEP, behavior: 'instant' }]);
  });

  it('a box that loses its height while it is being scrolled scrolls no more', () => {
    const box = makeBox(document.body);
    const drag = dragTo(box, 690);
    drag.step();
    giveLayout(box, { ...BOX, height: 0 });
    page().scrollTop = 4000;
    expect(drag.step()).toBe(false);
    expect(box.scrollTop).toBe(BOX.at);
  });
});

describe('createEdgeScroll: only the ways the pointer has moved', () => {
  const scrolledBy = (from: number, ...to: number[]) => {
    const box = makeBox(document.body);
    const drag = createEdgeScroll(box, { x: IN_BOX, y: from });
    for (const y of to) drag.move({ x: IN_BOX, y });
    drag.step();
    return Math.sign(box.scrollTop - BOX.at);
  };

  it('a press in a zone scrolls nothing by itself, nor does a move to the side', () => {
    expect(scrolledBy(690)).toBe(0);
    expect(scrolledBy(690, 690)).toBe(0);
  });

  it('down, once the pointer has moved down, also when it then moves back up', () => {
    expect(scrolledBy(690, 680)).toBe(0);
    expect(scrolledBy(690, 691, 680)).toBe(1);
  });

  it('up, once the pointer has moved up, also when it then moves back down', () => {
    expect(scrolledBy(210, 220)).toBe(0);
    expect(scrolledBy(210, 209, 220)).toBe(-1);
  });
});

describe('createEdgeScroll: where the pointer is beside or past a box', () => {
  /** The page at its end, so that only the box can scroll. */
  function makeBoxAlone() {
    page().scrollTop = 4000;
    return makeBox(document.body);
  }

  it.each([
    ['left', 95, 85],
    ['right', 505, 515],
  ])('beside it on the %s: it goes on for 10 px, and starts over it only', (_, near, far) => {
    const box = makeBoxAlone();
    expect(dragTo(box, 690, near).step()).toBe(false);
    const drag = dragTo(box, 690);
    expect(drag.step()).toBe(true);
    drag.move({ x: near, y: 690 });
    expect(drag.step()).toBe(true);
    drag.move({ x: far, y: 690 });
    expect(drag.step()).toBe(false);
    // It has stopped, and the pointer is not over it.
    drag.move({ x: near, y: 690 });
    expect(drag.step()).toBe(false);
  });

  it.each([
    ['lower', 780],
    ['upper', 120],
  ])('straight past its %s edge: it does not start', (_, y) => {
    const box = makeBoxAlone();
    if (y < 450) page().scrollTop = 0;
    const drag = createEdgeScroll(box, { x: IN_BOX, y: 450 });
    drag.move({ x: IN_BOX, y });
    expect(drag.step()).toBe(false);
    expect(box.scrollTop).toBe(BOX.at);
  });

  it('past it while it is being scrolled: it goes on', () => {
    const box = makeBoxAlone();
    const drag = dragTo(box, 690);
    drag.step();
    drag.move({ x: IN_BOX, y: 780 });
    expect(drag.step()).toBe(true);
  });

  it('straight out of the window: what the pointer was over last', () => {
    // A box down to the window's lower edge.
    const box = makeBox(document.body, { ...BOX, top: 500 });
    const drag = createEdgeScroll(box, { x: IN_BOX, y: 750 });
    drag.move({ x: IN_BOX, y: 1040 });
    drag.step();
    expect(box.scrollTop).toBeCloseTo(BOX.at + EDGE_SCROLL_STEP * 1.4);
  });

  it('over a part of it that a box around it cuts off: it does not start', () => {
    const outer = makeBox(document.body, { ...BOX, height: 300, content: 300, at: 0 });
    const box = makeBox(outer, { ...BOX, height: 380 });
    page().scrollTop = 4000;
    // The outer box ends at 500, and the lower zone of the inner one starts at 504.
    expect(dragTo(box, 560).step()).toBe(false);
    expect(box.scrollTop).toBe(BOX.at);
  });

  it('over a part beside it that scrolls with it: the box is what `shownPart` gives', () => {
    const box = makeBoxAlone();
    // Row names 80 px wide at its left, and a ruler of 50 px above.
    const shownPart = () => ({ top: 150, bottom: 700, left: 20, right: 500 });
    const stepAt = (x: number, y: number) => {
      box.scrollTop = BOX.at;
      const drag = createEdgeScroll(box, { x, y }, { shownPart });
      drag.move({ x, y: y - 1 });
      drag.move({ x, y });
      drag.step();
      return box.scrollTop - BOX.at;
    };
    expect(stepAt(30, 700)).toBe(EDGE_SCROLL_STEP);
    // The edge is that of the ruler, and the fifth is of the whole.
    expect(stepAt(IN_BOX, 150)).toBe(-EDGE_SCROLL_STEP);
    expect(stepAt(IN_BOX, 205)).toBeCloseTo(-EDGE_SCROLL_STEP / 2, 9);
    expect(stepAt(5, 700)).toBe(0);
  });

  it('what `shownPart` gives is not the box of what is around it', () => {
    // A pane narrower than the names: the pointer is over it, and not over the box.
    const pane = makeBox(document.body, { ...BOX, left: 20, width: 60, height: 400 });
    const box = makeBox(pane, { ...BOX, content: BOX.height, at: 0 });
    const shownPart = () => ({ top: 200, bottom: 700, left: 20, right: 500 });
    const drag = createEdgeScroll(box, { x: 40, y: 500 }, { shownPart });
    drag.move({ x: 40, y: 600 });
    drag.step();
    expect(pane.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);
    expect(page().scrollTop).toBe(PAGE.at);
  });

  it('beside the window by more than 10 px: not even the page', () => {
    expect(dragTo(document.body, 1000, 809).step()).toBe(true);
    expect(dragTo(document.body, 1000, 811).step()).toBe(false);
  });
});

describe('createEdgeScroll: what is scrolled', () => {
  const PAGE_STEP = PAGE.at + EDGE_SCROLL_STEP;

  it('the page, by the part of it that is shown', () => {
    const el = document.createElement('div');
    document.body.append(el);
    expect(dragTo(el, 790).step()).toBe(false);
    dragTo(el, PAGE.height).step();
    expect(page().scrollTop).toBe(PAGE_STEP);
  });

  it('the page, by the part of it a pinch zoom shows', () => {
    const shown = { offsetTop: 100, offsetLeft: 50, width: 400, height: 500 };
    Object.defineProperty(window, 'visualViewport', { value: shown, configurable: true });
    try {
      expect(dragTo(document.body, 490).step()).toBe(false);
      expect(dragTo(document.body, 600, 465).step()).toBe(false);
      expect(dragTo(document.body, 600, 35).step()).toBe(false);
      dragTo(document.body, 600).step();
      expect(page().scrollTop).toBe(PAGE_STEP);
    } finally {
      Reflect.deleteProperty(window, 'visualViewport');
    }
  });

  it('what is around a box that is at its end', () => {
    const box = makeBox(document.body, { ...BOX, top: 500, at: 1500 });
    dragTo(box, 1000).step();
    expect(box.scrollTop).toBe(1500);
    expect(page().scrollTop).toBe(PAGE_STEP);
  });

  it('a fraction of a pixel left is the end', () => {
    const box = makeBox(document.body, { ...BOX, top: 500, at: 1499.5 });
    dragTo(box, 1000).step();
    expect(page().scrollTop).toBe(PAGE_STEP);
  });

  it('what is around a box the pointer is in the middle of', () => {
    const outer = makeBox(document.body, { ...BOX, height: 400 });
    const box = makeBox(outer, { ...BOX, height: 780 });
    dragTo(box, 600).step();
    expect(box.scrollTop).toBe(BOX.at);
    expect(outer.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);
  });

  it.each(['auto', 'scroll'])('a box with overflow %s', (overflow) => {
    const box = makeBox(document.body, BOX, overflow);
    dragTo(box, 700).step();
    expect(box.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);
  });

  it.each(['visible', 'hidden', 'clip'])('not a box with overflow %s', (overflow) => {
    const box = makeBox(document.body, { ...BOX, top: 500 }, overflow);
    dragTo(box, 1000).step();
    expect(box.scrollTop).toBe(BOX.at);
    expect(page().scrollTop).toBe(PAGE_STEP);
  });

  it('a box around the host of a shadow root, and one around a slot in it', () => {
    const outer = makeBox(document.body);
    const host = document.createElement('div');
    outer.append(host);
    const root = host.attachShadow({ mode: 'open' });
    const inner = document.createElement('div');
    root.append(inner);
    dragTo(inner, 700).step();
    expect(outer.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);

    const aroundSlot = makeBox(root);
    const slot = document.createElement('slot');
    aroundSlot.append(slot);
    const slotted = document.createElement('div');
    host.append(slotted);
    // happy-dom assigns no slots.
    Object.defineProperty(slotted, 'assignedSlot', { value: slot });
    dragTo(slotted, 700).step();
    expect(aroundSlot.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);
    expect(outer.scrollTop).toBe(BOX.at + EDGE_SCROLL_STEP);
  });

  it.each(['fixed', 'sticky'])('the page, not what is around a box that is %s', (position) => {
    const outer = makeBox(document.body, { ...BOX, top: 500 });
    const fixed = document.createElement('div');
    fixed.style.position = position;
    outer.append(fixed);
    dragTo(fixed, 1000).step();
    expect(outer.scrollTop).toBe(BOX.at);
    expect(page().scrollTop).toBe(PAGE_STEP);
  });

  describe('a body with an overflow of its own', () => {
    beforeEach(() => {
      document.body.style.overflowY = 'auto';
      giveLayout(document.body, { ...PAGE, content: 5000, at: 0 });
    });

    it('is the page when the root has none', () => {
      document.documentElement.style.overflowY = 'visible';
      dragTo(document.body, PAGE.height).step();
      expect(document.body.scrollTop).toBe(0);
      expect(page().scrollTop).toBe(PAGE_STEP);
    });

    it.each(['hidden', 'clip', 'auto', 'scroll'])(
      'scrolls itself when the root has one: %s',
      (overflow) => {
        document.documentElement.style.overflowY = overflow;
        dragTo(document.body, PAGE.height).step();
        expect(document.body.scrollTop).toBe(EDGE_SCROLL_STEP);
        expect(page().scrollTop).toBe(PAGE.at);
      }
    );

    it('scrolls itself when the root has one sideways only', () => {
      document.documentElement.style.overflowY = 'visible';
      document.documentElement.style.overflowX = 'hidden';
      dragTo(document.body, PAGE.height).step();
      expect(document.body.scrollTop).toBe(EDGE_SCROLL_STEP);
      expect(page().scrollTop).toBe(PAGE.at);
    });

    it('is passed over when it has nothing to scroll', () => {
      // What `html, body { overflow-x: hidden }` computes to.
      document.documentElement.style.overflowY = 'auto';
      giveLayout(document.body, { ...PAGE, content: PAGE.height, at: 0 });
      dragTo(document.body, PAGE.height).step();
      expect(page().scrollTop).toBe(PAGE_STEP);
    });
  });

  it('at the ends of the page, nothing', () => {
    page().scrollTop = 4000;
    expect(dragTo(document.body, 1000).step()).toBe(false);
    page().scrollTop = 0;
    expect(dragTo(document.body, 0).step()).toBe(false);
  });
});

describe('createEdgeScroll: sideways', () => {
  afterEach(() => {
    page().scrollLeft = 0;
  });

  interface HorizontalScroller {
    top?: number;
    left?: number;
    width: number;
    height?: number;
    contentWidth: number;
    atX?: number;
    contentHeight?: number;
    atY?: number;
  }

  /** A box from x 100 to 600, y 200 to 500, with 2000 px of width, scrolled by 300. */
  const HBOX: HorizontalScroller = {
    top: 200,
    left: 100,
    width: 500,
    height: 300,
    contentWidth: 2000,
    atX: 300,
  };
  const IN_Y = 350;

  function giveHLayout(
    el: Element,
    {
      top = 0,
      left = 0,
      width,
      height = 300,
      contentWidth,
      atX = 0,
      contentHeight = height,
      atY = 0,
    }: HorizontalScroller
  ) {
    el.getBoundingClientRect = () =>
      ({ top, bottom: top + height, height, left, right: left + width, width }) as DOMRect;
    for (const [name, value] of [
      ['clientWidth', width],
      ['clientHeight', height],
      ['scrollWidth', contentWidth],
      ['scrollHeight', contentHeight],
    ] as const) {
      Object.defineProperty(el, name, { value, configurable: true });
    }
    Object.defineProperty(el, 'scrollLeft', { value: atX, configurable: true, writable: true });
    Object.defineProperty(el, 'scrollTop', { value: atY, configurable: true, writable: true });
  }

  function makeHBox(
    parent: Element | ShadowRoot,
    layout: HorizontalScroller = HBOX,
    overflowX = 'auto',
    overflowY = 'hidden'
  ) {
    const box = document.createElement('div');
    box.style.overflowX = overflowX;
    box.style.overflowY = overflowY;
    giveHLayout(box, layout);
    parent.append(box);
    return box;
  }

  /** A drag that has moved left and right and is now at `x`. */
  function dragToX(
    el: Element,
    x: number,
    y = IN_Y,
    options?: Parameters<typeof createEdgeScroll>[2]
  ) {
    const drag = createEdgeScroll(el, { x, y }, options);
    drag.move({ x: x - 1, y });
    drag.move({ x, y });
    return drag;
  }

  it.each([
    ['in the middle', 350, 0],
    ['where the right zone starts', 500, 0],
    ['half way into the right zone', 550, EDGE_SCROLL_STEP / 2],
    ['at the right edge', 600, EDGE_SCROLL_STEP],
    ['where the left zone starts', 200, 0],
    ['half way into the left zone', 150, -EDGE_SCROLL_STEP / 2],
    ['at the left edge', 100, -EDGE_SCROLL_STEP],
  ])('%s', (_, x, by) => {
    const box = makeHBox(document.body);
    expect(dragToX(box, x).step()).toBe(by !== 0);
    expect(box.scrollLeft - HBOX.atX!).toBeCloseTo(by);
  });

  it('goes on growing past the right edge while being scrolled', () => {
    const box = makeHBox(document.body);
    const drag = dragToX(box, 600);
    drag.step();
    drag.move({ x: 650, y: IN_Y });
    drag.step();
    expect(box.scrollLeft).toBeCloseTo(HBOX.atX! + EDGE_SCROLL_STEP * 2.5);
  });

  it('scrolls sideways at once without touching top, and both axes at a corner', () => {
    const box = makeHBox(document.body, { ...HBOX, contentHeight: 1500, atY: 200 }, 'auto', 'auto');
    const asked: unknown[] = [];
    box.scrollTo = ((options: unknown) => asked.push(options)) as typeof box.scrollTo;

    dragToX(box, 600).step();
    expect(asked).toEqual([{ left: HBOX.atX! + EDGE_SCROLL_STEP, behavior: 'instant' }]);

    asked.length = 0;
    const corner = createEdgeScroll(box, { x: 350, y: 350 });
    corner.move({ x: 600, y: 500 });
    corner.step();
    expect(asked).toEqual([
      {
        left: HBOX.atX! + EDGE_SCROLL_STEP,
        top: 200 + EDGE_SCROLL_STEP,
        behavior: 'instant',
      },
    ]);
  });

  it('only the ways the pointer has moved horizontally', () => {
    const box = makeHBox(document.body);
    const pressOnly = createEdgeScroll(box, { x: 590, y: IN_Y });
    expect(pressOnly.step()).toBe(false);
    // Moving up/down does not unlock right.
    pressOnly.move({ x: 590, y: IN_Y + 5 });
    expect(pressOnly.step()).toBe(false);
    // Moving left does not unlock right.
    pressOnly.move({ x: 580, y: IN_Y + 5 });
    expect(pressOnly.step()).toBe(false);
    // Moving right unlocks right, even if it then moves slightly back left.
    pressOnly.move({ x: 581, y: IN_Y + 5 });
    pressOnly.move({ x: 580, y: IN_Y + 5 });
    expect(pressOnly.step()).toBe(true);
    expect(box.scrollLeft).toBeGreaterThan(HBOX.atX!);
  });

  it('left, once the pointer has moved left, also when it then moves back right', () => {
    const box = makeHBox(document.body);
    const drag = createEdgeScroll(box, { x: 110, y: IN_Y });
    drag.move({ x: 120, y: IN_Y });
    expect(drag.step()).toBe(false);
    drag.move({ x: 119, y: IN_Y });
    drag.move({ x: 120, y: IN_Y });
    expect(drag.step()).toBe(true);
    expect(box.scrollLeft).toBeLessThan(HBOX.atX!);
  });

  it('a sideways-only box does not scroll down, and falls through to the page', () => {
    const box = makeHBox(document.body, { ...HBOX, top: 700, contentHeight: 1500, atY: 200 });
    const drag = createEdgeScroll(box, { x: 350, y: 800 });
    drag.move({ x: 350, y: 1000 });
    drag.step();
    expect(box.scrollTop).toBe(200);
    expect(page().scrollTop).toBe(PAGE.at + EDGE_SCROLL_STEP);
  });

  it.each([
    ['above', 195, 185],
    ['below', 505, 515],
  ])('beside a horizontal box %s: goes on for 10 px, starts over it only', (_, nearY, farY) => {
    page().scrollTop = 0;
    const box = makeHBox(document.body);
    expect(dragToX(box, 590, nearY).step()).toBe(false);
    const drag = dragToX(box, 590, IN_Y);
    expect(drag.step()).toBe(true);
    drag.move({ x: 590, y: nearY });
    expect(drag.step()).toBe(true);
    drag.move({ x: 590, y: farY });
    expect(drag.step()).toBe(false);
  });

  it('at the right end of a horizontal box, falls through to an outer horizontal scroller', () => {
    const outer = makeHBox(document.body, { ...HBOX, left: 100, width: 500, atX: 100 });
    const inner = makeHBox(outer, { ...HBOX, left: 100, width: 500, atX: 1499.5 });
    dragToX(inner, 600).step();
    expect(inner.scrollLeft).toBe(1499.5);
    expect(outer.scrollLeft).toBe(100 + EDGE_SCROLL_STEP);
  });

  it('a vertical-only box does not scroll sideways, and falls through to the page', () => {
    giveHLayout(document.documentElement, {
      width: 800,
      height: 1000,
      contentWidth: 3000,
      atX: 200,
      contentHeight: 5000,
      atY: 1000,
    });
    try {
      const box = makeHBox(document.body, { ...HBOX, left: 300, width: 500 }, 'hidden', 'auto');
      dragToX(box, 800).step();
      expect(box.scrollLeft).toBe(HBOX.atX);
      expect(page().scrollLeft).toBe(200 + EDGE_SCROLL_STEP);
    } finally {
      Object.defineProperty(document.documentElement, 'scrollWidth', {
        value: PAGE.width,
        configurable: true,
      });
      page().scrollLeft = 0;
    }
  });

  it('axis: "y" never scrolls sideways, and axis: "x" never scrolls vertically', () => {
    const box = makeHBox(document.body, { ...HBOX, contentHeight: 1500, atY: 200 }, 'auto', 'auto');
    expect(dragToX(box, 600, IN_Y, { axis: 'y' }).step()).toBe(false);
    expect(box.scrollLeft).toBe(HBOX.atX);

    const dragY = createEdgeScroll(box, { x: 350, y: 350 }, { axis: 'x' });
    dragY.move({ x: 350, y: 500 });
    expect(dragY.step()).toBe(false);
    expect(box.scrollTop).toBe(200);
  });

  it('scrolls an RTL horizontal scroller with negative scrollLeft', () => {
    const box = makeHBox(document.body, { ...HBOX, atX: -300 });
    box.style.direction = 'rtl';
    dragToX(box, 600).step();
    expect(box.scrollLeft).toBeCloseTo(-300 + EDGE_SCROLL_STEP);
    dragToX(box, 100).step();
    expect(box.scrollLeft).toBeCloseTo(-300);
    // At the right end (0) cannot scroll right; at the left end (-1500) cannot scroll left.
    box.scrollLeft = 0;
    expect(dragToX(box, 600).step()).toBe(false);
    box.scrollLeft = -1500;
    expect(dragToX(box, 100).step()).toBe(false);
  });

  describe('in a corner', () => {
    /** At the lower edge of the window, which scrolls the page: the box goes sideways only. */
    const LOW: HorizontalScroller = { ...HBOX, top: 700 };
    const LOWER_EDGE = 1000;
    const RIGHT_EDGE = 600;

    it('the way that is being scrolled goes on, also where an inner box goes another way', () => {
      const box = makeHBox(document.body, LOW);
      const drag = createEdgeScroll(box, { x: 350, y: 750 });
      drag.move({ x: 350, y: LOWER_EDGE });
      drag.step();
      drag.move({ x: RIGHT_EDGE, y: LOWER_EDGE });
      drag.step();
      expect(box.scrollLeft).toBe(HBOX.atX);
      expect(page().scrollTop).toBe(PAGE.at + EDGE_SCROLL_STEP * 2);
      // At its end, in the same frame.
      page().scrollTop = 4000;
      expect(drag.step()).toBe(true);
      expect(box.scrollLeft).toBe(HBOX.atX! + EDGE_SCROLL_STEP);
      // And now sideways goes on.
      page().scrollTop = PAGE.at;
      drag.step();
      expect(box.scrollLeft).toBe(HBOX.atX! + EDGE_SCROLL_STEP * 2);
      expect(page().scrollTop).toBe(PAGE.at);
    });

    it('the same sideways: an inner box that goes down only waits', () => {
      const pane = makeHBox(document.body);
      const box = makeBox(pane, { ...BOX, width: 500, height: 300 });
      const drag = createEdgeScroll(box, { x: 350, y: IN_Y });
      drag.move({ x: RIGHT_EDGE, y: IN_Y });
      drag.step();
      drag.move({ x: RIGHT_EDGE, y: 500 });
      drag.step();
      expect(pane.scrollLeft).toBe(HBOX.atX! + EDGE_SCROLL_STEP * 2);
      expect(box.scrollTop).toBe(BOX.at);
    });

    it('a box that gets to one of its ends gives way to one that goes both ways', () => {
      const pane = makeHBox(document.body, { ...HBOX, contentHeight: 900, atY: 0 }, 'auto', 'auto');
      const box = makeHBox(pane, { ...HBOX, contentHeight: 310, atY: 0 }, 'auto', 'auto');
      const drag = createEdgeScroll(box, { x: 350, y: 350 });
      drag.move({ x: RIGHT_EDGE, y: 500 });
      drag.step();
      expect([box.scrollLeft, box.scrollTop]).toEqual([300 + EDGE_SCROLL_STEP, EDGE_SCROLL_STEP]);
      drag.step();
      expect(box.scrollLeft).toBe(300 + EDGE_SCROLL_STEP);
      expect([pane.scrollLeft, pane.scrollTop]).toEqual([300 + EDGE_SCROLL_STEP, EDGE_SCROLL_STEP]);
    });

    it.each([
      ['a move past its corner out of the lower zone: it stops', true],
      ['the lower end reached with the pointer past its corner: it goes on sideways', false],
    ])('%s', (_, hasMoved) => {
      page().scrollTop = 4000;
      const box = makeHBox(document.body, { ...HBOX, contentHeight: 900 }, 'auto', 'auto');
      const drag = createEdgeScroll(box, { x: 350, y: 350 });
      drag.move({ x: RIGHT_EDGE, y: 500 });
      drag.step();
      drag.move({ x: RIGHT_EDGE + 8, y: 508 });
      expect(drag.step()).toBe(true);
      if (hasMoved) drag.move({ x: RIGHT_EDGE + 8, y: 350 });
      else box.scrollTop = 600;
      expect(drag.step()).toBe(!hasMoved);
    });
  });
});
