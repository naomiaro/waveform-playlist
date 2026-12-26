// A clip that a held key moves or trims stays in view (#1113): how far the
// timeline scrolls once the step is drawn.
import { describe, expect, it } from 'vitest';
import { holdClipInView } from '../clips/inView';

type Part = Parameters<typeof holdClipInView>[2];
type Pixels = readonly [start: number, end: number];

/** A view of 500 px, scrolled to `scrollLeft`, 40 px from the edge of the page and with a border. */
function page(scrollLeft: number, drawn: Pixels) {
  const box = { isConnected: true, drawn };
  const container = {
    scrollLeft,
    clientWidth: 500,
    clientLeft: 2,
    getBoundingClientRect: () => ({ left: 40 }),
  };
  const toPage = (pixel: number) => 42 + pixel - container.scrollLeft;
  const element = Object.assign(box, {
    getBoundingClientRect: () => ({ left: toPage(box.drawn[0]), right: toPage(box.drawn[1]) }),
  });
  return { container, box: element };
}

/** Where the view is after a step drew the clip from `before` to `after`. */
function scrolled(part: Part, scrollLeft: number, before: Pixels, after: Pixels): number {
  const { container, box } = page(scrollLeft, before);
  const drawn = holdClipInView(container as never, box as never, part);
  expect(container.scrollLeft).toBe(scrollLeft);
  box.drawn = after;
  drawn();
  return container.scrollLeft;
}

describe('holdClipInView', () => {
  it.each<[string, Part, number, Pixels, Pixels, number]>([
    ['a move in view scrolls nothing', 'move', 1000, [1100, 1200], [1110, 1210], 1000],
    [
      'a move past the right scrolls as far as it takes',
      'move',
      1000,
      [1400, 1500],
      [1410, 1510],
      1010,
    ],
    ['a move past the left does too', 'move', 1000, [1000, 1100], [990, 1090], 990],
    ['a clip far out of view comes back whole', 'move', 0, [2000, 2100], [2010, 2110], 1610],
    ['parts of a pixel are shown whole', 'move', 1000, [1400, 1500], [1400.5, 1500.5], 1001],
    ['and to the left', 'move', 1000, [1000, 1100], [999.5, 1099.5], 999],
    ['a wide clip keeps the start that is in view', 'move', 1000, [1200, 2200], [1210, 2210], 1000],
    ['also when it would leave', 'move', 1000, [1495, 2495], [1505, 2505], 1013],
    ['a wide clip keeps the end that is in view', 'move', 1000, [300, 1100], [290, 1090], 1000],
    ['also when it would leave', 'move', 1000, [100, 1002], [90, 992], 984],
    [
      'also when a large step then has it fill the view',
      'move',
      1000,
      [700, 1400],
      [900, 1600],
      1100,
    ],
    ['one that fills the view scrolls nothing', 'move', 1000, [500, 2500], [510, 2510], 1000],
    [
      'one that filled it is not lost to a large step',
      'move',
      1000,
      [900, 1600],
      [1900, 2600],
      1408,
    ],
    ['nor the other way', 'move', 1000, [900, 1600], [100, 800], 792],
    [
      'a trimmed start is in view, whatever its end is',
      'left',
      1000,
      [1200, 2200],
      [990, 2200],
      990,
    ],
    ['a trimmed end past the right', 'right', 1000, [900, 1500], [900, 1530], 1030],
    ['a trimmed end past the left, with its handle', 'right', 1000, [100, 1005], [100, 995], 987],
    ['a trimmed end that was out of view', 'right', 1000, [1200, 2200], [1200, 2210], 1710],
    ['a clip narrower than a handle', 'right', 1000, [997, 1001], [997, 999], 997],
  ])('%s', (_name, part, scrollLeft, before, after, expected) => {
    expect(scrolled(part, scrollLeft, before, after)).toBe(expected);
  });

  it('leaves the view alone when the clip is gone, and where nothing has a size', () => {
    const { container, box } = page(100, [700, 900]);
    const drawn = holdClipInView(container as never, box as never, 'move');
    box.isConnected = false;
    drawn();
    expect(container.scrollLeft).toBe(100);
    const hidden = page(100, [0, 0]);
    hidden.container.clientWidth = 0;
    holdClipInView(hidden.container as never, hidden.box as never, 'move')();
    expect(hidden.container.scrollLeft).toBe(100);
  });
});
