// @vitest-environment happy-dom
/** `centrePlayhead()`: nothing is laid out here. What a page shows is in e2e (`automatic-scroll.spec.ts`). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  centrePlayhead,
  endCentring,
  SCROLL_CONTENT_ATTRIBUTE,
  SCROLL_PINNED_ATTRIBUTE,
  snapToDevicePixel,
} from '../index';

/** What a browser keeps of a scroll position. */
const KEEPS = {
  /** WebKit. */
  'whole pixels': (x: number) => Math.floor(x),
  /** Chromium with an emulated ratio. */
  'the nearest whole pixel': (x: number) => Math.round(x),
  /** Chromium, in floats. */
  'device pixels': (x: number, ratio: number) => Math.fround(Math.round(x * ratio) / ratio),
  /** Firefox. */
  'sixtieths of a pixel': (x: number) => Math.fround(Math.round(x * 60) / 60),
  /** A smooth scroll that has not begun to move, from 500. */
  'nothing yet': () => 500,
};

const BROWSERS = (Object.keys(KEEPS) as (keyof typeof KEEPS)[]).filter((k) => k !== 'nothing yet');

/** A scroll container that can go to `max`. */
function makeView({
  width = 300,
  max = 10_000,
  ratio = 2,
  isMarked = true,
  keeps = 'whole pixels' as keyof typeof KEEPS,
} = {}) {
  vi.stubGlobal('devicePixelRatio', ratio);
  const container = document.createElement('div');
  const content = document.createElement('div');
  const pinned = document.createElement('div');
  if (isMarked) content.setAttribute(SCROLL_CONTENT_ATTRIBUTE, '');
  pinned.setAttribute(SCROLL_PINNED_ATTRIBUTE, '');
  content.append(pinned);
  container.append(content);
  document.body.append(container);
  let scrollLeft = 0;
  Object.defineProperties(container, {
    clientWidth: { value: width },
    scrollWidth: { value: width + max },
    scrollLeft: {
      get: () => scrollLeft,
      set: (x: number) => {
        scrollLeft = Math.min(max, KEEPS[keeps](x, ratio));
      },
    },
  });
  const shiftOf = (element: HTMLElement) => parseFloat(element.style.translate);
  /** Where the line at `px` is seen, from the container's left edge. */
  const seenAt = (px: number) =>
    snapToDevicePixel(px, ratio) - container.scrollLeft + shiftOf(content);
  return { container, content, pinned, seenAt, shiftOf };
}

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe('centrePlayhead', () => {
  describe.each(BROWSERS)('a browser that keeps %s', (keeps) => {
    it.each([1, 1.1, 1.25, 1.5, 1.75, 2, 3])(
      'the line stands still, on a device pixel, at a ratio of %d',
      (ratio) => {
        for (const width of [700, 701, 702]) {
          const { container, seenAt, shiftOf, content } = makeView({ width, ratio, keeps });
          const middle = Math.floor((width / 2) * ratio) / ratio;
          for (let px = 1000; px < 1010; px += 0.0977) {
            centrePlayhead(container, px);
            expect(Math.abs(shiftOf(content))).toBeLessThanOrEqual(1);
            expect(seenAt(px)).toBeCloseTo(middle, 2);
          }
        }
      }
    );
  });

  it('shifts nothing in a browser that keeps device pixels', () => {
    const { container, content } = makeView({ ratio: 1.25, keeps: 'device pixels' });
    for (let px = 1000; px < 1010; px += 0.0977) {
      centrePlayhead(container, px);
      expect(content.style.translate).toBe('0px');
    }
  });

  it('moves in device pixels: half a pixel at a time at a ratio of 2', () => {
    const { container, content, shiftOf } = makeView();
    const places = [1000, 1000.3, 1000.8].map((px) => {
      centrePlayhead(container, px);
      return container.scrollLeft - shiftOf(content);
    });
    expect(places).toEqual([850, 850.5, 851]);
  });

  it('does not scroll before the start, nor shift anything there', () => {
    const { container, content } = makeView();
    centrePlayhead(container, 100.5);
    expect(container.scrollLeft).toBe(0);
    expect(content.style.translate).toBe('0px');
  });

  it('shifts nothing at the end of the timeline', () => {
    const { container, content } = makeView({ max: 800 });
    // 799.5 is shifted; from 800 on the timeline stays where it ends.
    const places = [949.5, 950, 950.5, 951, 1000.5].map((px) => {
      centrePlayhead(container, px);
      return [container.scrollLeft, content.style.translate];
    });
    expect(places).toEqual([
      [799, '-0.5px'],
      [800, '0px'],
      [800, '0px'],
      [800, '0px'],
      [800, '0px'],
    ]);
  });

  it('shifts back just before the end where the browser rounds up', () => {
    const { container, content } = makeView({ max: 800, keeps: 'the nearest whole pixel' });
    centrePlayhead(container, 949.5);
    expect(container.scrollLeft).toBe(800);
    expect(content.style.translate).toBe('0.5px');
  });

  it.each([
    ['ahead', 1000],
    ['behind', 200],
  ])('shifts nothing while a smooth scroll is on its way to a place %s', (_, px) => {
    const { container, content } = makeView({ keeps: 'nothing yet' });
    centrePlayhead(container, px);
    expect(content.style.translate).toBe('0px');
  });

  it('keeps a translate on whole pixels too: without one the stacking would change', () => {
    const { container, content } = makeView();
    centrePlayhead(container, 1000);
    expect(content.style.translate).toBe('0px');
  });

  it('shifts what is pinned back by as much', () => {
    const { container, pinned } = makeView();
    centrePlayhead(container, 1000.5);
    expect(pinned.style.translate).toBe('0.5px');
  });

  it('writes no style while the shift stays the same', () => {
    const { container, content } = makeView();
    centrePlayhead(container, 1000.5);
    const find = vi.spyOn(content, 'querySelectorAll');
    centrePlayhead(container, 1001.5);
    expect(container.scrollLeft).toBe(851);
    expect(find).not.toHaveBeenCalled();
  });

  it('only scrolls a container of the app, and leaves its child alone', () => {
    const { container, content } = makeView({ isMarked: false });
    centrePlayhead(container, 1000.5);
    expect(container.scrollLeft).toBe(850);
    expect(content.style.translate ?? '').toBe('');
  });
});

describe('endCentring', () => {
  it('takes the shift back, and a later frame sets it again', () => {
    const { container, content, pinned } = makeView();
    centrePlayhead(container, 1000.5);
    endCentring(container);
    expect(content.style.translate).toBe('');
    expect(pinned.style.translate).toBe('');
    expect(container.scrollLeft).toBe(850);
    centrePlayhead(container, 1000.5);
    expect(content.style.translate).toBe('-0.5px');
  });

  it('does nothing to a container that has no child', () => {
    expect(() => endCentring(document.createElement('div'))).not.toThrow();
  });
});
