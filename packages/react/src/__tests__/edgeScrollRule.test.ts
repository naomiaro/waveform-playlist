// @vitest-environment jsdom
//
// `<daw-editor>` scrolls near an edge by core's `createEdgeScroll`, the React editor
// by dnd-kit's AutoScroller with core's numbers. Compared here: how far a box that is
// being scrolled goes for each place of the pointer, so an upgrade of @dnd-kit that
// changes that fails here. Not compared: which box is chosen, the page's zone, and
// the ways the pointer has to have moved.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it } from 'vitest';
import { Accessibility, AutoScroller, defaultPreset } from '@dnd-kit/dom';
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
