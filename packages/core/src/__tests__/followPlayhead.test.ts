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

/** A scroll container that keeps whole pixels up to `max`, as Chromium and WebKit do. */
function makeView({ width = 300, max = 10_000, ratio = 2, isMarked = true } = {}) {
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
    scrollLeft: {
      get: () => scrollLeft,
      set: (x: number) => {
        scrollLeft = Math.min(max, x);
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
  it.each([1, 1.25, 2, 3])('the line stands still at %d device pixels to a pixel', (ratio) => {
    const { container, seenAt, shiftOf, content } = makeView({ width: 301, ratio });
    for (let px = 1000; px < 1010; px += 0.0977) {
      centrePlayhead(container, px);
      expect(Number.isInteger(container.scrollLeft)).toBe(true);
      expect(shiftOf(content)).toBeLessThanOrEqual(0);
      expect(shiftOf(content)).toBeGreaterThan(-1);
      expect(seenAt(px)).toBeCloseTo(150, 5);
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
    centrePlayhead(container, 1000.5);
    expect(container.scrollLeft).toBe(800);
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

  it('scrolls a container of the app in whole pixels and leaves its child alone', () => {
    const { container, content } = makeView({ isMarked: false });
    centrePlayhead(container, 1000.5);
    expect(container.scrollLeft).toBe(851);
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
