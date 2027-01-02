// @vitest-environment jsdom
//
// `<daw-editor>` scrolls near an edge by core's `createEdgeScroll`, the React editor
// by dnd-kit's AutoScroller with core's numbers. Compared here, so an upgrade of
// @dnd-kit that changes one of them fails here: how far a box that is being scrolled
// goes for each place of the pointer, and, along a few paths of the pointer through a
// corner, which box is scrolled and which way, by a drag of dnd-kit's own manager.
// Not compared: a pinch zoom, and boxes in shadow roots.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Accessibility,
  AutoScroller,
  defaultPreset,
  DragDropManager,
  Draggable,
  Scroller,
} from '@dnd-kit/dom';
import { detectScrollIntent } from '@dnd-kit/dom/utilities';
import { createEdgeScroll, EDGE_SCROLL_STEP, EDGE_SCROLL_ZONE } from '@waveform-playlist/core';
import { dragPlugins } from '../utils/dragPlugins';
import { InstantScroll } from '../utils/instantScroll';

const BOX = { left: 0, top: 100, width: 800, height: 400 };
const CONTENT = 1500;

function makeScroller(scrollTop: number, scrollLeft = 0, horizontal = false): Element {
  const el = document.createElement('div');
  if (horizontal) {
    el.style.overflowX = 'auto';
  } else {
    el.style.overflowY = 'auto';
  }
  const rect = { ...BOX, x: 0, y: BOX.top, right: BOX.width, bottom: BOX.top + BOX.height };
  el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  const layout = {
    clientHeight: BOX.height,
    clientWidth: BOX.width,
    offsetHeight: BOX.height,
    offsetWidth: BOX.width,
    scrollHeight: horizontal ? BOX.height : CONTENT,
    scrollWidth: horizontal ? CONTENT : BOX.width,
  };
  for (const [name, value] of Object.entries(layout)) Object.defineProperty(el, name, { value });
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, writable: true });
  Object.defineProperty(el, 'scrollLeft', { value: scrollLeft, writable: true });
  // jsdom has none.
  el.scrollTo = ((to: ScrollToOptions) => {
    if (to.top !== undefined) el.scrollTop = to.top;
    if (to.left !== undefined) el.scrollLeft = to.left;
  }) as typeof el.scrollTo;
  document.body.append(el);
  return el;
}
afterEach(() => document.body.replaceChildren());

/** The options the library's providers give dnd-kit's AutoScroller. */
function autoScrollOptions() {
  const given = dragPlugins(defaultPreset.plugins).find(
    (entry) => typeof entry === 'object' && entry.plugin === AutoScroller
  ) as { options: { acceleration: number; threshold: number } } | undefined;
  return given!.options;
}

describe('the scroll near an edge, in both editors', () => {
  it("the React editor's drags have core's numbers, and no Accessibility plugin", () => {
    expect(autoScrollOptions()).toEqual({
      acceleration: EDGE_SCROLL_STEP,
      threshold: EDGE_SCROLL_ZONE,
    });
    const plugins = dragPlugins(defaultPreset.plugins);
    expect(plugins).toContain(InstantScroll);
    // One left out, one added.
    expect(plugins).toHaveLength(defaultPreset.plugins.length);
    expect(plugins).not.toContain(Accessibility);
    expect(plugins).not.toContain(AutoScroller);
  });

  it.each([
    ['at the top', 0],
    ['in the middle', 500],
    ['at the end', CONTENT - BOX.height],
  ])('a box %s: every place of the pointer gives the step dnd-kit gives', (_, scrollTop) => {
    const { acceleration, threshold } = autoScrollOptions();
    const edge = scrollTop > 0 ? BOX.top : BOX.top + BOX.height;
    const steps = new Set<number>();
    const el = makeScroller(scrollTop);
    for (const x of [-11, -10, 0, 400, 800, 810, 811]) {
      for (let y = BOX.top - 40; y <= BOX.top + BOX.height + 40; y += 7) {
        el.scrollTop = scrollTop;
        // A drag that scrolls the box already: both go on past its edges then.
        const drag = createEdgeScroll(el, { x: 400, y: 300 });
        drag.move({ x: 400, y: BOX.top + BOX.height });
        drag.move({ x: 400, y: BOX.top });
        drag.move({ x: 400, y: edge });
        expect(drag.step()).toBe(true);
        el.scrollTop = scrollTop;

        drag.move({ x, y });
        drag.step();
        const { speed, direction } = detectScrollIntent(el, { x, y }, undefined, acceleration, {
          x: threshold,
          y: threshold,
        });
        const step = el.scrollTop - scrollTop;
        expect([x, y, step]).toEqual([x, y, expect.closeTo(speed.y * direction.y, 6)]);
        steps.add(Math.sign(step));
      }
    }
    expect(steps.size).toBeGreaterThan(1);
  });

  it.each([
    ['at the left', 0],
    ['in the middle', 350],
    ['at the right', CONTENT - BOX.width],
  ])(
    'a horizontal box %s: every place of the pointer gives the step dnd-kit gives',
    (_, scrollLeft) => {
      const { acceleration, threshold } = autoScrollOptions();
      const edge = scrollLeft > 0 ? BOX.left : BOX.left + BOX.width;
      const steps = new Set<number>();
      const el = makeScroller(0, scrollLeft, true);
      for (const y of [
        BOX.top - 11,
        BOX.top - 10,
        BOX.top,
        BOX.top + 200,
        BOX.top + BOX.height,
        BOX.top + BOX.height + 10,
        BOX.top + BOX.height + 11,
      ]) {
        for (let x = BOX.left - 40; x <= BOX.left + BOX.width + 40; x += 13) {
          el.scrollLeft = scrollLeft;
          const drag = createEdgeScroll(el, { x: 400, y: BOX.top + 200 });
          drag.move({ x: BOX.left + BOX.width, y: BOX.top + 200 });
          drag.move({ x: BOX.left, y: BOX.top + 200 });
          drag.move({ x: edge, y: BOX.top + 200 });
          expect(drag.step()).toBe(true);
          el.scrollLeft = scrollLeft;

          drag.move({ x, y });
          drag.step();
          const { speed, direction } = detectScrollIntent(el, { x, y }, undefined, acceleration, {
            x: threshold,
            y: threshold,
          });
          const step = el.scrollLeft - scrollLeft;
          expect([x, y, step]).toEqual([x, y, expect.closeTo(speed.x * direction.x, 6)]);
          steps.add(Math.sign(step));
        }
      }
      expect(steps.size).toBeGreaterThan(1);
    }
  );
});

describe('a pointer in a corner: what is scrolled, and which way, in both editors', () => {
  const WINDOW = { left: 0, top: 0, width: 1000, height: 600 };
  interface Size {
    readonly width: number;
    readonly height: number;
  }
  interface Box extends Size {
    readonly left: number;
    readonly top: number;
  }
  interface Scene {
    readonly box: Box;
    readonly content: Size;
    readonly page: Size;
  }
  interface Leg {
    readonly to: readonly [number, number];
    /** What goes which way at the end of the leg: `[x, y]`, as signs. */
    readonly box: readonly [number, number];
    readonly page: readonly [number, number];
  }
  const FRAME = 16;
  const SETTLE_FRAMES = 6;
  const STILL = [0, 0] as const;
  const MIDDLE = { x: 500, y: 300 };

  /** jsdom lays nothing out. */
  function layOut(el: Element, { width, height, left, top }: Box, content: Size) {
    const rect = { left, top, width, height, right: left + width, bottom: top + height };
    el.getBoundingClientRect = () => ({ ...rect, x: left, y: top, toJSON: () => rect }) as DOMRect;
    const values = {
      clientWidth: width,
      clientHeight: height,
      offsetWidth: width,
      offsetHeight: height,
      scrollWidth: content.width,
      scrollHeight: content.height,
    };
    for (const [name, value] of Object.entries(values)) {
      Object.defineProperty(el, name, { value, configurable: true });
    }
    for (const [name, max] of [
      ['scrollLeft', content.width - width],
      ['scrollTop', content.height - height],
    ] as const) {
      let at = 0;
      Object.defineProperty(el, name, {
        get: () => at,
        set: (to: number) => {
          at = Math.min(Math.max(to, 0), max);
        },
        configurable: true,
      });
    }
    el.scrollTo = ((to: ScrollToOptions) => {
      if (to.top !== undefined) el.scrollTop = to.top;
      if (to.left !== undefined) el.scrollLeft = to.left;
    }) as typeof el.scrollTo;
  }

  function makeScene({ box, content, page }: Scene) {
    const root = document.documentElement;
    Object.defineProperty(document, 'scrollingElement', { value: root, configurable: true });
    layOut(root, WINDOW, page);
    const el = document.createElement('div');
    // jsdom computes neither from the shorthand.
    el.style.overflowX = 'auto';
    el.style.overflowY = 'auto';
    layOut(el, box, content);
    document.body.append(el);
    const isInBox = (x: number, y: number) =>
      x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;
    document.elementFromPoint = (x, y) => (isInBox(x, y) ? el : document.body);
    return { box: el, page: root };
  }

  const placeOf = (el: Element) => [el.scrollLeft, el.scrollTop] as const;

  /** What moved between two calls of `frames`, after the scroll has settled. */
  async function waysOf({ box, page }: ReturnType<typeof makeScene>, frames: () => Promise<void>) {
    await frames();
    const before = [box, page].map(placeOf);
    await frames();
    const [boxWays, pageWays] = [box, page].map((el, i) =>
      placeOf(el).map((at, axis) => Math.sign(at - before[i][axis]))
    );
    return { box: boxWays, page: pageWays };
  }

  async function byDndKit(scene: Scene, legs: readonly Leg[]) {
    const elements = makeScene(scene);
    const manager = new DragDropManager({
      plugins: [
        Scroller,
        ...dragPlugins(defaultPreset.plugins).filter(
          (entry) => typeof entry === 'object' && entry.plugin === AutoScroller
        ),
      ],
      sensors: [],
    });
    try {
      const dragged = document.createElement('div');
      elements.box.append(dragged);
      new Draggable({ id: 'dragged', element: dragged }, manager);
      await vi.advanceTimersByTimeAsync(FRAME);
      manager.actions.start({ source: 'dragged', coordinates: MIDDLE });
      await vi.advanceTimersByTimeAsync(FRAME);
      expect(manager.dragOperation.status.dragging).toBe(true);
      const ways = [];
      for (const { to } of legs) {
        manager.actions.move({ to: { x: to[0], y: to[1] } });
        ways.push(
          await waysOf(elements, async () => {
            await vi.advanceTimersByTimeAsync(SETTLE_FRAMES * FRAME);
          })
        );
      }
      return ways;
    } finally {
      manager.destroy();
      // dnd-kit keeps one frame for all managers: it has to run before the timers go.
      await vi.advanceTimersByTimeAsync(2 * FRAME);
      elements.box.remove();
    }
  }

  async function byCore(scene: Scene, legs: readonly Leg[]) {
    const elements = makeScene(scene);
    const drag = createEdgeScroll(elements.box, MIDDLE);
    const ways = [];
    for (const { to } of legs) {
      drag.move({ x: to[0], y: to[1] });
      ways.push(
        await waysOf(elements, async () => {
          for (let i = 0; i < SETTLE_FRAMES; i++) drag.step();
        })
      );
    }
    elements.box.remove();
    return ways;
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('innerWidth', WINDOW.width);
    vi.stubGlobal('innerHeight', WINDOW.height);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const key of ['elementFromPoint', 'scrollingElement'] as const) {
      Reflect.deleteProperty(document, key);
    }
    const root = document.documentElement;
    for (const key of Object.getOwnPropertyNames(root)) Reflect.deleteProperty(root, key);
  });

  /** As wide as the window, down to its lower edge: it scrolls sideways, the page down. */
  const EDITOR: Scene = {
    box: { left: 0, top: 200, width: 1000, height: 400 },
    content: { width: 9000, height: 400 },
    page: { width: 1000, height: 9000 },
  };
  /** Away from the window's edges, and scrolled both ways. */
  const PANE: Scene = {
    box: { left: 200, top: 100, width: 600, height: 400 },
    content: { width: 9000, height: 9000 },
    page: { width: 1000, height: 600 },
  };
  const DOWN = [0, 1] as const;
  const RIGHT = [1, 0] as const;
  const BOTH = [1, 1] as const;

  it.each<[string, Scene, readonly Leg[]]>([
    [
      'down first, then into the corner: the page goes on down',
      EDITOR,
      [
        { to: [500, 595], box: STILL, page: DOWN },
        { to: [990, 595], box: STILL, page: DOWN },
      ],
    ],
    [
      'down first, and the page at its end in the corner: the box goes sideways',
      { ...EDITOR, page: { width: 1000, height: 700 } },
      [
        { to: [500, 500], box: STILL, page: DOWN },
        { to: [990, 595], box: RIGHT, page: STILL },
      ],
    ],
    [
      'down first, then out of the lower zone: the box goes sideways',
      EDITOR,
      [
        { to: [500, 595], box: STILL, page: DOWN },
        { to: [990, 595], box: STILL, page: DOWN },
        { to: [990, 400], box: RIGHT, page: STILL },
        { to: [990, 595], box: RIGHT, page: STILL },
      ],
    ],
    [
      'sideways first, then into the corner: the box goes on sideways',
      EDITOR,
      [
        { to: [990, 400], box: RIGHT, page: STILL },
        { to: [990, 595], box: RIGHT, page: STILL },
      ],
    ],
    [
      'straight into the corner: the box, which is the inner one',
      EDITOR,
      [{ to: [990, 595], box: RIGHT, page: STILL }],
    ],
    [
      'a box that goes both ways and gets to its lower end: it goes on sideways',
      { ...PANE, content: { width: 9000, height: 440 } },
      [{ to: [790, 490], box: RIGHT, page: STILL }],
    ],
    [
      'the same, where the page can go both ways: the page does',
      {
        box: { ...PANE.box, width: 800, height: 500 },
        content: { width: 9000, height: 540 },
        page: { width: 9000, height: 9000 },
      },
      [{ to: [990, 590], box: STILL, page: BOTH }],
    ],
    [
      'past the corner of a box that goes both ways, then level with it: it stops',
      PANE,
      [
        { to: [790, 490], box: BOTH, page: STILL },
        { to: [808, 508], box: BOTH, page: STILL },
        { to: [808, 300], box: STILL, page: STILL },
      ],
    ],
    [
      'past the corner of a box that gets to its lower end there: it goes on sideways',
      { ...PANE, content: { width: 9000, height: 640 } },
      [
        { to: [790, 490], box: BOTH, page: STILL },
        { to: [805, 505], box: RIGHT, page: STILL },
      ],
    ],
  ])('%s', async (_, scene, legs) => {
    const expected = legs.map(({ box, page }) => ({ box, page }));
    expect(await byDndKit(scene, legs)).toEqual(expected);
    expect(await byCore(scene, legs)).toEqual(expected);
  });
});
