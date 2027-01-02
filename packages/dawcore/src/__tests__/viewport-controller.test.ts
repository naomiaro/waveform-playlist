import { describe, it, expect, vi, afterEach } from 'vitest';
import { nextFrame } from './helpers/frames';
import type { ReactiveControllerHost } from 'lit';
import { ViewportController } from '../controllers/viewport-controller';
import { probeListeners } from './helpers/listener-probe';

function makeHost(): ReactiveControllerHost & HTMLElement {
  const el = document.createElement('div');
  el.attachShadow({ mode: 'open' });
  el.shadowRoot!.innerHTML = '<div class="scroll-area"></div>';
  document.body.appendChild(el);
  return Object.assign(el, {
    addController: vi.fn(),
    removeController: vi.fn(),
    requestUpdate: vi.fn(),
    updateComplete: Promise.resolve(true),
  });
}

function scrollArea(host: HTMLElement): HTMLElement {
  return host.shadowRoot!.querySelector('.scroll-area') as HTMLElement;
}

describe('ViewportController: its scroll listener (D8, #848)', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('is attached to the scroll container and removed on hostDisconnected', async () => {
    const host = makeHost();
    const container = probeListeners(scrollArea(host));
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    controller.hostConnected();
    await nextFrame();
    expect(container.live('scroll')).toBe(1);
    controller.hostDisconnected();
    expect(container.live('scroll')).toBe(0);
  });

  it('attaching to another scroll container leaves none on the first', async () => {
    const host = makeHost();
    const old = probeListeners(scrollArea(host));
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    controller.hostConnected();
    await nextFrame();
    // Attaching to another container replaces the listener on the first.
    const replacement = document.createElement('div');
    replacement.className = 'scroll-area';
    scrollArea(host).replaceWith(replacement);
    const next = probeListeners(scrollArea(host));
    controller.hostConnected();
    await nextFrame();
    expect(old.live('scroll')).toBe(0);
    expect(next.live('scroll')).toBe(1);
  });
});

describe('ViewportController: resizes of the scroll container (#975)', () => {
  let resizeCallback: (() => void) | null = null;

  class FakeResizeObserver {
    constructor(callback: () => void) {
      resizeCallback = callback;
    }
    observe() {}
    disconnect() {}
  }

  function setSize(el: HTMLElement, width: number, height: number): void {
    Object.defineProperty(el, 'clientWidth', { configurable: true, value: width });
    Object.defineProperty(el, 'clientHeight', { configurable: true, value: height });
  }

  async function attached({ heightMatters = true } = {}) {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const host = makeHost();
    const area = scrollArea(host);
    setSize(area, 800, 300);
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    controller.rendersOnHeightChange = () => heightMatters;
    controller.hostConnected();
    await nextFrame();
    (host.requestUpdate as ReturnType<typeof vi.fn>).mockClear();
    return { host, area, controller };
  }

  afterEach(() => {
    document.body.innerHTML = '';
    resizeCallback = null;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('asks for a render when only the height changes (the empty beats grid is sized from it)', async () => {
    const { host, area } = await attached();
    setSize(area, 800, 200);
    resizeCallback!();
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
    // The new height is kept: a second callback at the same size asks for nothing.
    resizeCallback!();
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('asks for no render on a height change while the host says the height is not drawn', async () => {
    const { host, area, controller } = await attached({ heightMatters: false });
    setSize(area, 800, 200);
    resizeCallback!();
    expect(host.requestUpdate).not.toHaveBeenCalled();
    expect(controller.containerHeight).toBe(200);
  });

  it('holds no height before the attach and after a disconnect', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const host = makeHost();
    setSize(scrollArea(host), 800, 300);
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    expect(controller.containerHeight).toBeNull();
    controller.hostConnected();
    await nextFrame();
    expect(controller.containerHeight).toBe(300);
    controller.hostDisconnected();
    expect(controller.containerHeight).toBeNull();
  });

  it('asks for no render on a height change by default (a host that sets no predicate)', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const host = makeHost();
    const area = scrollArea(host);
    setSize(area, 800, 300);
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    controller.hostConnected();
    await nextFrame();
    (host.requestUpdate as ReturnType<typeof vi.fn>).mockClear();
    setSize(area, 800, 200);
    resizeCallback!();
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });

  it('asks for nothing when neither size changed', async () => {
    const { host } = await attached();
    resizeCallback!();
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });

  it('updates the visible range and asks for a render when the width changes', async () => {
    const { host, area, controller } = await attached();
    setSize(area, 1000, 300);
    resizeCallback!();
    expect(controller.containerWidth).toBe(1000);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });
});

describe('ViewportController: defaults and the attached flag', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.restoreAllMocks();
  });

  it('before attach it is not attached and covers the initial range', () => {
    const controller = new ViewportController(makeHost());
    expect(controller.attached).toBe(false);
    expect(controller.visibleStart).toBe(0);
    expect(controller.visibleEnd).toBe(window.innerWidth * 2.5);
  });

  it('is attached after the scroll container is found and not after hostDisconnected', async () => {
    const controller = new ViewportController(makeHost());
    controller.scrollSelector = '.scroll-area';
    controller.hostConnected();
    expect(controller.attached).toBe(false);
    await nextFrame();
    expect(controller.attached).toBe(true);
    controller.hostDisconnected();
    expect(controller.attached).toBe(false);
  });
});

describe('ViewportController: a scroll below the step at which the host renders (#1031)', () => {
  it('is told of by `onSmallScroll`, one of the step by a render', async () => {
    const host = makeHost();
    const container = scrollArea(host);
    const controller = new ViewportController(host);
    controller.scrollSelector = '.scroll-area';
    controller.onSmallScroll = vi.fn();
    controller.hostConnected();
    await nextFrame();
    const renders = vi.mocked(host.requestUpdate);
    renders.mockClear();
    container.scrollLeft = 90;
    container.dispatchEvent(new Event('scroll'));
    expect(controller.onSmallScroll).toHaveBeenCalledTimes(1);
    expect(renders).not.toHaveBeenCalled();
    container.scrollLeft = 100;
    container.dispatchEvent(new Event('scroll'));
    expect(controller.onSmallScroll).toHaveBeenCalledTimes(1);
    expect(renders).toHaveBeenCalledTimes(1);
    controller.hostDisconnected();
    document.body.innerHTML = '';
  });
});
