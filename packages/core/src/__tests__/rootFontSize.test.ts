// @vitest-environment happy-dom
//
// happy-dom lays nothing out, so a ResizeObserver never fires on its own: this
// one records what is observed and lets a test fire it, as the browser does
// when the 1rem-wide probe changes width with the root font size.
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { observeRootFontSize, rootFontSizePx } from '../rootFontSize';

const observers: Array<{ callback: () => void; targets: Element[] }> = [];
class RecordingResizeObserver {
  private entry: { callback: () => void; targets: Element[] };
  constructor(callback: () => void) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    if (!this.entry.targets.includes(target)) this.entry.targets.push(target);
  }
  disconnect() {
    this.entry.targets = [];
  }
  unobserve() {}
}

function fireResize() {
  for (const { callback, targets } of observers) if (targets.length > 0) callback();
}

function probes(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('div[aria-hidden="true"]')].filter(
    (el) => el.style.width === '1rem'
  );
}

const unsubscribes: Array<() => void> = [];
function observe(callback: (px: number) => void = () => {}) {
  const off = observeRootFontSize(callback);
  unsubscribes.push(off);
  return off;
}

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
});

afterEach(() => {
  for (const off of unsubscribes.splice(0)) off();
  document.body.innerHTML = '';
  document.documentElement.style.fontSize = '';
  observers.length = 0;
  vi.unstubAllGlobals();
});

describe('rootFontSizePx', () => {
  it('reads the root font size, and 16 when it is not a size', () => {
    document.documentElement.style.fontSize = '24px';
    expect(rootFontSizePx()).toBe(24);
    document.documentElement.style.fontSize = '';
    expect(rootFontSizePx()).toBe(16);
  });

  it.each(['Infinity', '0px', '-4px', 'NaN'])('is 16 for a computed size of %s', (fontSize) => {
    const spy = vi
      .spyOn(window, 'getComputedStyle')
      .mockReturnValue({ fontSize } as CSSStyleDeclaration);
    expect(rootFontSizePx()).toBe(16);
    spy.mockRestore();
  });
});

describe('observeRootFontSize', () => {
  it('observes one hidden 1rem probe for every callback, and removes it after the last', () => {
    const offA = observe();
    const offB = observe();
    expect(probes()).toHaveLength(1);
    const probe = probes()[0];
    expect(probe.style.visibility).toBe('hidden');
    expect(probe.style.position).toBe('absolute');
    expect(probe.style.height).toBe('0px');
    expect(observers.flatMap((o) => o.targets)).toEqual([probe]);
    offA();
    expect(probes()).toHaveLength(1);
    offB();
    expect(probes()).toHaveLength(0);
    expect(observers.flatMap((o) => o.targets)).toEqual([]);
  });

  it('calls every callback with the size when the probe resizes', () => {
    const seenA: number[] = [];
    const seenB: number[] = [];
    observe((px) => seenA.push(px));
    observe((px) => seenB.push(px));
    document.documentElement.style.fontSize = '32px';
    fireResize();
    expect(seenA).toEqual([32]);
    expect(seenB).toEqual([32]);
  });

  it('stops calling a callback after its unsubscribe, and an unsubscribe twice does nothing', () => {
    const seen: number[] = [];
    const off = observe((px) => seen.push(px));
    observe();
    off();
    off();
    expect(probes()).toHaveLength(1);
    fireResize();
    expect(seen).toEqual([]);
  });

  it('puts the probe back when a callback subscribes after the page replaced its body', () => {
    const seen: number[] = [];
    observe((px) => seen.push(px));
    document.body.innerHTML = '';
    expect(probes()).toHaveLength(0);
    observe();
    expect(probes()).toHaveLength(1);
    expect(observers.flatMap((o) => o.targets)).toEqual(probes());
    document.documentElement.style.fontSize = '20px';
    fireResize();
    expect(seen).toEqual([20]);
  });

  it('does nothing, and returns an unsubscribe that does nothing, without a ResizeObserver', () => {
    vi.stubGlobal('ResizeObserver', undefined);
    const off = observeRootFontSize(() => {});
    expect(probes()).toHaveLength(0);
    expect(() => off()).not.toThrow();
  });

  it('does nothing without a document', () => {
    vi.stubGlobal('document', undefined);
    const off = observeRootFontSize(() => {});
    expect(rootFontSizePx()).toBe(16);
    vi.unstubAllGlobals();
    expect(probes()).toHaveLength(0);
    expect(() => off()).not.toThrow();
  });
});
