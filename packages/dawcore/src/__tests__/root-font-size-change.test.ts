import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { DawRulerElement } from '../elements/daw-ruler';
import type { DawGridElement } from '../elements/daw-grid';
import { drawnSong } from './helpers/even-bars';

// happy-dom lays nothing out, so a ResizeObserver never fires on its own: this
// one records what is observed and lets a test fire it, as the browser does
// when the 1rem-wide probe changes width with the root font size.
const observers: Array<{ callback: () => void; targets: Element[] }> = [];
class RecordingResizeObserver {
  private entry: { callback: () => void; targets: Element[] };
  constructor(callback: () => void) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  disconnect() {
    this.entry.targets = [];
  }
  unobserve() {}
}

function fireResize() {
  for (const { callback, targets } of observers) if (targets.length > 0) callback();
}

beforeAll(async () => {
  await import('../elements/daw-ruler');
  await import('../elements/daw-grid');
});

beforeEach(() => {
  vi.stubGlobal('ResizeObserver', RecordingResizeObserver);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () =>
      new Proxy(
        {},
        { get: (_t, key) => (key === 'canvas' ? undefined : vi.fn()) }
      ) as unknown as CanvasRenderingContext2D
  );
});

afterEach(() => {
  document.body.innerHTML = '';
  document.documentElement.style.fontSize = '';
  observers.length = 0;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** 10 hours at 128 samples per pixel, scrolled to its last two chunks. */
const TEN_HOURS_AT_THE_END = {
  duration: 36_000,
  ...drawnSong({ timebase: 'seconds', samplesPerPixel: 128 }),
  visibleStart: 13_498_000,
  visibleEnd: 13_500_000,
};

function probes(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('div[aria-hidden="true"]')].filter(
    (el) => el.style.width === '1rem'
  );
}

describe('<daw-ruler> follows a change of the root font size', () => {
  it('spaces its labels again with no other change', async () => {
    const el = document.createElement('daw-ruler') as DawRulerElement;
    Object.assign(el, TEN_HOURS_AT_THE_END);
    document.body.appendChild(el);
    await el.updateComplete;
    const texts = () =>
      [...el.shadowRoot!.querySelectorAll('span.label')].map((s) => s.textContent);
    expect(texts()).toContain('9:59:58.5');

    // At 48 px a label character is 21 px wide, too wide for the half-second
    // labels 187 px apart.
    document.documentElement.style.fontSize = '48px';
    fireResize();
    await el.updateComplete;
    expect(texts()).toContain('9:59:58.0');
    expect(texts()).not.toContain('9:59:58.5');
  });

  it('does not re-render when the probe fires without a change of size', async () => {
    const el = document.createElement('daw-ruler') as DawRulerElement;
    Object.assign(el, TEN_HOURS_AT_THE_END);
    document.body.appendChild(el);
    await el.updateComplete;
    const update = vi.spyOn(el, 'requestUpdate');
    fireResize();
    expect(update).not.toHaveBeenCalled();
  });

  it('catches a change made while it was out of the page', async () => {
    const el = document.createElement('daw-ruler') as DawRulerElement;
    Object.assign(el, TEN_HOURS_AT_THE_END);
    document.body.appendChild(el);
    await el.updateComplete;
    el.remove();
    document.documentElement.style.fontSize = '48px';
    document.body.appendChild(el);
    await el.updateComplete;
    const texts = [...el.shadowRoot!.querySelectorAll('span.label')].map((s) => s.textContent);
    expect(texts).not.toContain('9:59:58.5');
  });

  it('stops observing when the last ruler leaves the page', async () => {
    const el = document.createElement('daw-ruler') as DawRulerElement;
    Object.assign(el, TEN_HOURS_AT_THE_END);
    document.body.appendChild(el);
    await el.updateComplete;
    expect(probes()).toHaveLength(1);
    el.remove();
    expect(probes()).toHaveLength(0);
  });
});

describe('<daw-grid> follows a change of the root font size', () => {
  it('updates on a change, so it asks for the ticks with the new label width', async () => {
    const el = document.createElement('daw-grid') as DawGridElement;
    Object.assign(el, {
      scaleMode: 'beats',
      height: 100,
      ...drawnSong({ ticksPerPixel: 9.6 }),
      length: 1000,
      visibleStart: 0,
      visibleEnd: 1000,
    });
    document.body.appendChild(el);
    await el.updateComplete;
    const update = vi.spyOn(el, 'requestUpdate');
    fireResize();
    expect(update).not.toHaveBeenCalled();
    document.documentElement.style.fontSize = '32px';
    fireResize();
    expect(update).toHaveBeenCalledTimes(1);
  });

  it('keeps its lines: the label width moves no tick, so no chunk is rebuilt', async () => {
    const el = document.createElement('daw-grid') as DawGridElement;
    Object.assign(el, {
      scaleMode: 'beats',
      height: 100,
      ...drawnSong({ ticksPerPixel: 9.6 }),
      length: 1000,
      visibleStart: 0,
      visibleEnd: 1000,
    });
    document.body.appendChild(el);
    await el.updateComplete;
    const lefts = () =>
      [...el.shadowRoot!.querySelectorAll<HTMLElement>('.line')].map((l) => l.style.left);
    const before = lefts();
    expect(before.length).toBeGreaterThan(0);
    const build = vi.spyOn(el as unknown as { _renderChunk: () => unknown }, '_renderChunk');
    document.documentElement.style.fontSize = '32px';
    fireResize();
    await el.updateComplete;
    expect(build).not.toHaveBeenCalled();
    expect(lefts()).toEqual(before);
  });
});
