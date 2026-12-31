// @vitest-environment jsdom
//
// `<daw-editor>` scrolls near an edge by core's `scrollNearEdge`, the React editor
// by dnd-kit's AutoScroller with core's numbers: the same step for the same place.
// An upgrade of @dnd-kit that changes its rule fails here.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it } from 'vitest';
import { Accessibility, AutoScroller, defaultPreset } from '@dnd-kit/dom';
import { detectScrollIntent } from '@dnd-kit/dom/utilities';
import { EDGE_SCROLL_MAX_STEP, EDGE_SCROLL_ZONE, scrollNearEdge } from '@waveform-playlist/core';
import { dragPlugins } from '../utils/dragPlugins';

const BOX = { left: 0, top: 100, width: 800, height: 400 };
const CONTENT = 1500;

function makeScroller(scrollTop: number): Element {
  const el = document.createElement('div');
  el.style.overflowY = 'auto';
  const rect = { ...BOX, x: 0, y: BOX.top, right: BOX.width, bottom: BOX.top + BOX.height };
  el.getBoundingClientRect = () => ({ ...rect, toJSON: () => rect }) as DOMRect;
  const layout = {
    clientHeight: BOX.height,
    clientWidth: BOX.width,
    offsetHeight: BOX.height,
    offsetWidth: BOX.width,
    scrollHeight: CONTENT,
    scrollWidth: BOX.width,
  };
  for (const [name, value] of Object.entries(layout)) Object.defineProperty(el, name, { value });
  Object.defineProperty(el, 'scrollTop', { value: scrollTop, writable: true });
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
      acceleration: EDGE_SCROLL_MAX_STEP,
      threshold: EDGE_SCROLL_ZONE,
    });
    const plugins = dragPlugins(defaultPreset.plugins);
    expect(plugins).toHaveLength(defaultPreset.plugins.length - 1);
    expect(plugins).not.toContain(Accessibility);
    expect(plugins).not.toContain(AutoScroller);
  });

  it.each([
    ['at the top', 0],
    ['in the middle', 500],
    ['at the end', CONTENT - BOX.height],
  ])('a box %s: every place of the pointer gives the step dnd-kit gives', (_, scrollTop) => {
    const { acceleration, threshold } = autoScrollOptions();
    const steps = [];
    for (let y = BOX.top - 40; y <= BOX.top + BOX.height + 40; y += 7) {
      const el = makeScroller(scrollTop);
      const { speed, direction } = detectScrollIntent(el, { x: 400, y }, undefined, acceleration, {
        x: threshold,
        y: threshold,
      });
      scrollNearEdge(el, y, { start: true, end: true });
      expect([y, el.scrollTop - scrollTop]).toEqual([y, expect.closeTo(speed.y * direction.y, 6)]);
      steps.push(el.scrollTop - scrollTop);
    }
    expect(steps.some((step) => step !== 0)).toBe(true);
  });
});
