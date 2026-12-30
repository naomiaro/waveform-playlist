// @vitest-environment jsdom
//
// #1122: the frame's scroll area is a region named by `timelineLabel`
// (else `Timeline`), and a Tab stop (tabindex 0) only while its content
// overflows it; -1 otherwise (still focusable). The rule is core's.
import '../../__tests__/jsdom-polyfills'; // must be first
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { WaveformFrame } from '../components/WaveformFrame';

// jsdom lays nothing out: the scroll area's sizes come from here.
const sizes = { scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0 };
const isArea = (el: Element) => el.hasAttribute('data-scroll-container');
const observed: Element[] = [];
let notify: (() => void) | null = null;
/**
 * Observers that watch the scroll area's content (the frame's own: the
 * viewport's observer watches the area alone), and those disconnected.
 */
const areaObservers = new Set<object>();
const disconnected = new Set<object>();

beforeEach(() => {
  sizes.scrollWidth = 0;
  sizes.clientWidth = 0;
  sizes.scrollHeight = 0;
  sizes.clientHeight = 0;
  observed.length = 0;
  notify = null;
  areaObservers.clear();
  disconnected.clear();
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isArea(this) ? sizes.scrollWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isArea(this) ? sizes.clientWidth : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isArea(this) ? sizes.scrollHeight : 0;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    return isArea(this) ? sizes.clientHeight : 0;
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        notify = callback;
      }
      observe(el: Element) {
        observed.push(el);
        if (el.parentElement && isArea(el.parentElement)) areaObservers.add(this);
      }
      unobserve() {}
      disconnect() {
        disconnected.add(this);
      }
    }
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const area = (container: HTMLElement) =>
  container.querySelector('[data-scroll-container]') as HTMLDivElement;

describe('WaveformFrame timeline region (#1122)', () => {
  it('is a region named Timeline by default', () => {
    const { container } = render(<WaveformFrame />);
    expect(area(container).getAttribute('role')).toBe('region');
    expect(area(container).getAttribute('aria-label')).toBe('Timeline');
  });

  it('takes its name from timelineLabel, trimmed; a blank one keeps Timeline', () => {
    const { container, rerender } = render(<WaveformFrame timelineLabel="  Takes " />);
    expect(area(container).getAttribute('aria-label')).toBe('Takes');
    rerender(<WaveformFrame timelineLabel="   " />);
    expect(area(container).getAttribute('aria-label')).toBe('Timeline');
  });

  it('is a Tab stop from the first commit when its content is wider than it', () => {
    sizes.scrollWidth = 2000;
    sizes.clientWidth = 800;
    const { container } = render(<WaveformFrame tracksWidth={2000} />);
    expect(area(container).tabIndex).toBe(0);
  });

  it('is out of the Tab order, and focusable, when everything fits', () => {
    sizes.scrollWidth = 800;
    sizes.clientWidth = 800;
    const { container } = render(<WaveformFrame tracksWidth={500} />);
    expect(area(container).getAttribute('tabindex')).toBe('-1');
  });

  it('follows a resize of the area or of its content', () => {
    sizes.scrollWidth = 800;
    sizes.clientWidth = 800;
    const { container } = render(<WaveformFrame tracksWidth={800} />);
    const el = area(container);
    // Both the area (a narrower window) and its content (a zoom) are watched.
    expect(observed).toContain(el);
    expect(observed).toContain(el.firstElementChild);
    sizes.scrollWidth = 3000;
    act(() => notify?.());
    expect(el.tabIndex).toBe(0);
    sizes.scrollWidth = 600;
    act(() => notify?.());
    expect(el.getAttribute('tabindex')).toBe('-1');
  });

  it('ignores content taller than the area: it does not scroll up and down', () => {
    // The area's overflow-y is hidden (the page scrolls vertically), so
    // height alone gives the keyboard nothing to scroll.
    sizes.scrollWidth = 800;
    sizes.clientWidth = 800;
    sizes.scrollHeight = 400;
    sizes.clientHeight = 40;
    const { container } = render(<WaveformFrame tracksWidth={800} />);
    expect(area(container).getAttribute('tabindex')).toBe('-1');
  });

  it('stops watching sizes when it unmounts', () => {
    const { unmount } = render(<WaveformFrame tracksWidth={800} />);
    expect(areaObservers.size).toBe(1);
    const [observer] = areaObservers;
    expect(disconnected.has(observer)).toBe(false);
    unmount();
    expect(disconnected.has(observer)).toBe(true);
  });

  it('measures again when the tracks width changes', () => {
    sizes.scrollWidth = 800;
    sizes.clientWidth = 800;
    const { container, rerender } = render(<WaveformFrame tracksWidth={800} />);
    sizes.scrollWidth = 1600;
    rerender(<WaveformFrame tracksWidth={1600} />);
    expect(area(container).tabIndex).toBe(0);
  });
});
