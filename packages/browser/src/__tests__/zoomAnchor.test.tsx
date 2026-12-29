// @vitest-environment jsdom
//
// #828. Where a zoom change keeps the view, in both providers: the time under
// a hovering mouse over the timeline, else a range selection on screen, else
// the cursor on screen, else the centre (the maintainer's order, after
// Audacity's). jsdom has no layout, so the container's size, position and
// scroll are given by hand. With the sample rate equal to the zoom level, one
// pixel is one second before the zoom.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, beforeEach } from 'vitest';
import { render, cleanup, act, renderHook } from '@testing-library/react';
import React, { Activity, StrictMode, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import {
  anchoredScrollLeft,
  useZoomAnchor,
  zoomAnchorX,
  type ZoomAnchorTimes,
} from '../providerInternals/zoomAnchor';
import { useScrollFollow } from '../providerInternals/useScrollFollow';
import { beatsAxis, type TimelineAxis } from '@waveform-playlist/core';
import { evenTime } from './helpers/evenTime';

// `layout.maxScroll` is the browser's clamp: the content's width minus the
// container's, which a zoom out lowers in the same commit as the zoom.
const layout = { maxScroll: Infinity };
// The container: 400 px wide, its left edge at client x 100, scrolled 1000 px.
const RECT = { left: 100, top: 50, right: 500, bottom: 250, width: 400, height: 200 };
function fakeLayout(element: HTMLElement, scrollLeft = 1000) {
  let value = scrollLeft;
  Object.defineProperty(element, 'clientWidth', { configurable: true, value: RECT.width });
  Object.defineProperty(element, 'scrollWidth', {
    configurable: true,
    get: () => layout.maxScroll + RECT.width,
  });
  Object.defineProperty(element, 'scrollLeft', {
    configurable: true,
    get: () => Math.min(value, layout.maxScroll),
    set: (v: number) => {
      value = Math.min(v, layout.maxScroll);
    },
  });
  element.getBoundingClientRect = () => ({ ...RECT, x: RECT.left, y: RECT.top, toJSON() {} });
}

// What the browser's hit test finds at a point: jsdom has no layout.
const hitTest = { element: null as Element | null };
beforeEach(() => {
  document.elementFromPoint = () => hitTest.element;
});
afterEach(() => {
  cleanup();
  layout.maxScroll = Infinity;
  hitTest.element = null;
});

const NONE: ZoomAnchorTimes = { selectionStart: 0, selectionEnd: 0, cursorTime: 0 };

describe('anchoredScrollLeft', () => {
  it('keeps the content under the anchor at the anchor', () => {
    // Content pixel 1100 at 1000 spp is pixel 2200 at 500 spp.
    expect(
      anchoredScrollLeft({
        scrollLeft: 1000,
        anchorX: 100,
        before: evenTime(1000, 1000),
        now: evenTime(500, 1000),
      })
    ).toBe(2100);
    expect(
      anchoredScrollLeft({
        scrollLeft: 1000,
        anchorX: 100,
        before: evenTime(500, 1000),
        now: evenTime(1000, 1000),
      })
    ).toBe(450);
  });

  it('never goes below 0', () => {
    expect(
      anchoredScrollLeft({
        scrollLeft: 0,
        anchorX: 300,
        before: evenTime(500, 1000),
        now: evenTime(1000, 1000),
      })
    ).toBe(0);
  });
});

describe('zoomAnchorX: the order', () => {
  const container = document.createElement('div');
  const inside = document.createElement('span');
  container.appendChild(inside);
  // In the document: the hit test runs on the container's root node.
  document.body.appendChild(container);
  fakeLayout(container);
  const anchor = (
    times: ZoomAnchorTimes,
    hover: Parameters<typeof zoomAnchorX>[0]['hover'] = null
  ) =>
    zoomAnchorX({
      container,
      hover,
      scrollLeft: 1000,
      axis: evenTime(1000, 1000),
      times,
    });

  it('1. a hovering pointer over the timeline wins over a selection and the cursor', () => {
    hitTest.element = inside;
    expect(
      anchor({ selectionStart: 1100, selectionEnd: 1200, cursorTime: 1300 }, { x: 150, y: 100 })
    ).toBe(50);
  });

  it('1. a pointer over an overlay above the timeline does not count', () => {
    // Inside the container's rectangle, but the hit test finds an element
    // outside it (drawn above the timeline).
    hitTest.element = document.body;
    expect(anchor({ ...NONE, cursorTime: 1300 }, { x: 150, y: 100 })).toBe(300);
  });

  it("1. a pointer outside the container's rectangle does not count", () => {
    hitTest.element = inside;
    expect(anchor({ ...NONE, cursorTime: 1300 }, { x: 600, y: 100 })).toBe(300);
  });

  it('1. inside a shadow root the hit test runs on the shadow root, not the document', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const shadow = host.attachShadow({ mode: 'open' });
    const shadowContainer = document.createElement('div');
    const shadowInside = document.createElement('span');
    shadowContainer.appendChild(shadowInside);
    shadow.appendChild(shadowContainer);
    fakeLayout(shadowContainer);
    // The document finds the host (retargeted); the shadow root finds the element.
    hitTest.element = host;
    shadow.elementFromPoint = () => shadowInside;
    expect(
      zoomAnchorX({
        container: shadowContainer,
        hover: { x: 150, y: 100 },
        scrollLeft: 1000,
        axis: evenTime(1000, 1000),
        times: { ...NONE, cursorTime: 1300 },
      })
    ).toBe(50);
    host.remove();
  });

  it('1. a container in no document has no hit test: the next step is used', () => {
    const detached = document.createElement('div');
    fakeLayout(detached);
    hitTest.element = detached;
    expect(
      zoomAnchorX({
        container: detached,
        hover: { x: 150, y: 100 },
        scrollLeft: 1000,
        axis: evenTime(1000, 1000),
        times: { ...NONE, cursorTime: 1300 },
      })
    ).toBe(300);
  });

  it('2. a range on screen: its centre', () => {
    expect(anchor({ selectionStart: 1100, selectionEnd: 1200, cursorTime: 1300 })).toBe(150);
  });

  it('2. a range whose centre is off screen: the centre of its visible part', () => {
    // 600 s to 1200 s: its centre (900) is left of the view (1000-1400).
    expect(anchor({ ...NONE, selectionStart: 600, selectionEnd: 1200 })).toBe(100);
    // 1300 s to 2000 s: its centre (1650) is right of the view.
    expect(anchor({ ...NONE, selectionStart: 1300, selectionEnd: 2000 })).toBe(350);
  });

  it('2. a range off screen, or one that fills the view, is passed over: the cursor, else the centre', () => {
    expect(anchor({ selectionStart: 100, selectionEnd: 200, cursorTime: 1300 })).toBe(300);
    expect(anchor({ selectionStart: 900, selectionEnd: 1500, cursorTime: 1300 })).toBe(300);
    expect(anchor({ selectionStart: 900, selectionEnd: 1500, cursorTime: 0 })).toBe(200);
  });

  it('2. a point selection is not a range', () => {
    expect(anchor({ selectionStart: 1100, selectionEnd: 1100, cursorTime: 1300 })).toBe(300);
  });

  it('3. the cursor on screen', () => {
    expect(anchor({ ...NONE, cursorTime: 1050 })).toBe(50);
  });

  it('4. the centre: nothing else on screen', () => {
    expect(anchor({ ...NONE, cursorTime: 5000 })).toBe(200);
  });
});

const laidOut = new WeakSet<HTMLElement>();
const DOCUMENTS: readonly Document[] = [document];
const state = {
  element: null as HTMLDivElement | null,
  committed: null as React.RefObject<TimelineAxis> | null,
  times: NONE,
};
const Harness: React.FC<{ spp: number; on?: TimelineAxis }> = ({ spp, on }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const getScrollContainers = useCallback(() => (ref.current ? [ref.current] : []), []);
  state.committed = useZoomAnchor({
    getScrollContainers,
    containerDocuments: DOCUMENTS,
    axis: on ?? evenTime(spp, 1000),
    getTimes: () => state.times,
  });
  return (
    <div
      ref={(el) => {
        // Called again on every render (a new function): lay out once.
        if (el && !laidOut.has(el)) {
          laidOut.add(el);
          fakeLayout(el);
        }
        if (el) state.element = el;
        ref.current = el;
      }}
    />
  );
};

function pointer(
  type: string,
  init: { clientX?: number; clientY?: number; pointerType?: string; relatedTarget?: null },
  target: EventTarget
) {
  const event = new Event(type, { bubbles: true });
  for (const [key, value] of Object.entries(init)) {
    Object.defineProperty(event, key, { value });
  }
  act(() => {
    target.dispatchEvent(event);
  });
}

describe('useZoomAnchor', () => {
  afterEach(() => {
    state.times = NONE;
  });

  it('keeps the time under a mouse over the container (a keyboard zoom does not move it)', () => {
    const view = render(<Harness spp={1000} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, state.element!);
    state.times = { selectionStart: 1100, selectionEnd: 1200, cursorTime: 1300 };
    view.rerender(<Harness spp={500} />);
    // Content pixel 1100 at 1000 spp is 2200 at 500 spp, minus the anchor 100.
    expect(state.element!.scrollLeft).toBe(2100);
    expect(state.committed!.current.samplesPerPixel).toBe(500);
  });

  it('a tempo change scrolls nothing, and even bars keep the time that is looked at', () => {
    const bars = (bpm: number) =>
      beatsAxis.create({ tempos: [{ beat: 0, bpm }], sampleRate: 1000, samplesPerPixel: 1000 });
    const view = render(<Harness spp={1000} />);
    const now = bars(60);
    view.rerender(<Harness spp={1000} on={now} />);
    // Centre: 1200 s, 1200 beats at 60 bpm, half a pixel each; minus 200.
    expect(now.pixelAtSeconds(1200)).toBeCloseTo(600, 6);
    expect(state.element!.scrollLeft).toBe(400);
    view.rerender(<Harness spp={1000} on={bars(120)} />);
    expect(state.element!.scrollLeft).toBe(400);
    expect(state.committed!.current.pixelAtSeconds(1200)).toBeCloseTo(1200, 6);
  });

  it('a resting mouse over an element that the zoom replaces still counts (a ruler chunk)', () => {
    const view = render(<Harness spp={1000} />);
    const chunk = document.createElement('canvas');
    state.element!.appendChild(chunk);
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, chunk);
    // The chunk is replaced; the hit test now finds the container itself.
    chunk.remove();
    hitTest.element = state.element;
    view.rerender(<Harness spp={500} />);
    expect(state.element!.scrollLeft).toBe(2100);
  });

  it('a mouse outside the container (on a zoom button): the selection first', () => {
    const view = render(<Harness spp={1000} />);
    pointer('pointermove', { clientX: 600, clientY: 100, pointerType: 'mouse' }, document.body);
    state.times = { selectionStart: 1100, selectionEnd: 1200, cursorTime: 1300 };
    view.rerender(<Harness spp={500} />);
    // The selection's centre, 1150 s, at anchor 150: 2300 - 150.
    expect(state.element!.scrollLeft).toBe(2150);
  });

  it('keeps the centre before any pointer has moved, with nothing on screen', () => {
    const view = render(<Harness spp={1000} />);
    view.rerender(<Harness spp={500} />);
    // Centre: content pixel 1200 at 1000 spp is 2400 at 500 spp, minus 200.
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a touch does not hover', () => {
    const view = render(<Harness spp={1000} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, state.element!);
    pointer('pointerdown', { clientX: 200, clientY: 100, pointerType: 'touch' }, state.element!);
    view.rerender(<Harness spp={500} />);
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a touch moving over the container does not hover either', () => {
    const view = render(<Harness spp={1000} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'touch' }, state.element!);
    view.rerender(<Harness spp={500} />);
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a pointer that left the window is not over the container', () => {
    const view = render(<Harness spp={1000} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, state.element!);
    pointer('pointerout', { relatedTarget: null }, document);
    view.rerender(<Harness spp={500} />);
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a zoom out anchors from the scroll before the content shrank, not the clamped one', () => {
    const view = render(<Harness spp={500} />);
    act(() => {
      state.element!.scrollLeft = 1422;
      state.element!.dispatchEvent(new Event('scroll'));
    });
    // The content halves in the commit of the zoom; by the layout effect the
    // browser has clamped scrollLeft to the new maximum.
    layout.maxScroll = 1000;
    view.rerender(<Harness spp={1000} />);
    // Centre: content pixel 1422 + 200 at 500 spp is 811 at 1000 spp, minus 200.
    expect(state.element!.scrollLeft).toBe(611);
  });

  it("this hook's own write is recorded: a zoom out after a zoom in, with no scroll event between", () => {
    const view = render(<Harness spp={1000} />);
    // Centre: (1000 + 200) * 2 - 200.
    view.rerender(<Harness spp={500} />);
    expect(state.element!.scrollLeft).toBe(2200);
    layout.maxScroll = 1000;
    view.rerender(<Harness spp={1000} />);
    // From the recorded 2200: 1200 - 200. From the clamped 1000 it is 400.
    expect(state.element!.scrollLeft).toBe(1000);
  });

  it('a scroll written by code just before the zoom is the one anchored from', () => {
    const view = render(<Harness spp={1000} />);
    act(() => {
      state.element!.dispatchEvent(new Event('scroll'));
    });
    // "Go to the start, then zoom": the write's scroll event has not fired yet.
    // (The cursor is off screen, so the centre is the anchor.)
    state.element!.scrollLeft = 0;
    state.times = { ...NONE, cursorTime: 5000 };
    view.rerender(<Harness spp={500} />);
    // Centre: content pixel 200 at 1000 spp is 400 at 500 spp, minus 200.
    expect(state.element!.scrollLeft).toBe(200);
  });

  it('a render at the same level leaves the scroll alone, StrictMode included', () => {
    const view = render(
      <StrictMode>
        <Harness spp={1000} />
      </StrictMode>
    );
    view.rerender(
      <StrictMode>
        <Harness spp={1000} />
      </StrictMode>
    );
    expect(state.element!.scrollLeft).toBe(1000);
    expect(state.committed!.current.samplesPerPixel).toBe(1000);
  });
});

// #934: a playlist drawn into an iframe's document (a portal) while the app,
// and so this hook's own `window`, is the parent page. The listeners were on
// the hook's own window and document: a pointer over the playlist was never
// heard, a pointer in the parent at coordinates inside the container's rect
// (the rect is in the iframe's coordinates) counted as hovering, and the
// container's scroll events never reached the parent's document. They are on
// the container's own document and its window.
describe('useZoomAnchor with the playlist in an iframe', () => {
  // As the providers wire it: the container is registered with
  // `useScrollFollow`, and the anchor reads the container's document from it.
  const InFrame: React.FC<{ spp: number; frame: HTMLIFrameElement }> = ({ spp, frame }) => {
    const follow = useScrollFollow(false);
    state.committed = useZoomAnchor({
      getScrollContainers: follow.getScrollContainers,
      containerDocuments: follow.containerDocuments,
      axis: evenTime(spp, 1000),
      getTimes: () => state.times,
    });
    // An inline callback, in the component that is also the provider: each
    // render detaches and attaches the container again, which must not
    // render this component again (#803: it looped when a removal was not
    // deferred).
    return createPortal(
      <div
        ref={(el) => {
          if (el && !laidOut.has(el)) {
            laidOut.add(el);
            fakeLayout(el);
          }
          if (el) state.element = el;
          return follow.registerScrollContainer(el);
        }}
      />,
      frame.contentDocument!.body
    );
  };

  let frame: HTMLIFrameElement;
  beforeEach(() => {
    frame = document.createElement('iframe');
    document.body.appendChild(frame);
    frame.contentDocument!.elementFromPoint = () => hitTest.element;
  });
  afterEach(() => {
    cleanup();
    frame.remove();
    state.times = NONE;
  });

  it('the container is in the iframe document (the test builds what it says)', () => {
    render(<InFrame spp={1000} frame={frame} />);
    expect(state.element!.ownerDocument).toBe(frame.contentDocument);
    expect(state.element!.ownerDocument).not.toBe(document);
  });

  it('a mouse over the playlist inside the iframe is the anchor', () => {
    const view = render(<InFrame spp={1000} frame={frame} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, state.element!);
    state.times = { selectionStart: 1100, selectionEnd: 1200, cursorTime: 1300 };
    view.rerender(<InFrame spp={500} frame={frame} />);
    expect(state.element!.scrollLeft).toBe(2100);
  });

  it('a mouse in the parent page at coordinates inside the rect is not hovering', () => {
    const view = render(<InFrame spp={1000} frame={frame} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, document.body);
    view.rerender(<InFrame spp={500} frame={frame} />);
    // The centre, not the pointer: 2400 - 200.
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a mouse heard in the page before the container registered in the iframe does not count', () => {
    // The container is drawn later than the hook: until then the listeners
    // are on the page, and a pointer there has the page's coordinates.
    const Late: React.FC<{ spp: number; shown: boolean }> = ({ spp, shown }) => {
      const follow = useScrollFollow(false);
      useZoomAnchor({
        getScrollContainers: follow.getScrollContainers,
        containerDocuments: follow.containerDocuments,
        axis: evenTime(spp, 1000),
        getTimes: () => state.times,
      });
      if (!shown) return null;
      return createPortal(
        <div
          ref={(el) => {
            if (el && !laidOut.has(el)) {
              laidOut.add(el);
              fakeLayout(el);
            }
            if (el) state.element = el;
            return follow.registerScrollContainer(el);
          }}
        />,
        frame.contentDocument!.body
      );
    };
    const view = render(<Late spp={1000} shown={false} />);
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, document.body);
    view.rerender(<Late spp={1000} shown />);
    hitTest.element = state.element;
    view.rerender(<Late spp={500} shown />);
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it('a mouse that leaves the iframe is no longer hovering', () => {
    const view = render(<InFrame spp={1000} frame={frame} />);
    hitTest.element = state.element;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, state.element!);
    pointer('pointerout', { relatedTarget: null }, state.element!);
    view.rerender(<InFrame spp={500} frame={frame} />);
    expect(state.element!.scrollLeft).toBe(2200);
  });

  it("the container's scroll events are heard: a zoom out anchors from before the clamp", () => {
    const view = render(<InFrame spp={500} frame={frame} />);
    act(() => {
      state.element!.scrollLeft = 1422;
      state.element!.dispatchEvent(new Event('scroll'));
    });
    layout.maxScroll = 1000;
    view.rerender(<InFrame spp={1000} frame={frame} />);
    // From the recorded 1422: 811 - 200. From the clamped 1000 it is 400.
    expect(state.element!.scrollLeft).toBe(611);
  });
});

// The listeners follow the container's document and are taken off the one it
// left: counted on the real `addEventListener` / `removeEventListener` of the
// page and of an iframe. With no container registered they are back on the
// page, so the Document of a closed pop-out is not held by them.
describe("the zoom anchor's listeners", () => {
  type Where = 'none' | 'page' | 'frame';
  let frame: HTMLIFrameElement;
  let counts: Map<string, number>;
  let restore: Array<() => void>;

  function count(target: EventTarget, name: string) {
    const { addEventListener, removeEventListener } = target;
    const bump = (type: string, by: number) => {
      if (/^pointer|^scroll$/.test(type)) {
        counts.set(`${name}:${type}`, (counts.get(`${name}:${type}`) ?? 0) + by);
      }
    };
    target.addEventListener = function (this: EventTarget, type: string, ...rest: unknown[]) {
      bump(type, 1);
      return (addEventListener as (...a: unknown[]) => void).call(this, type, ...rest);
    } as EventTarget['addEventListener'];
    target.removeEventListener = function (this: EventTarget, type: string, ...rest: unknown[]) {
      bump(type, -1);
      return (removeEventListener as (...a: unknown[]) => void).call(this, type, ...rest);
    } as EventTarget['removeEventListener'];
    restore.push(() => {
      target.addEventListener = addEventListener;
      target.removeEventListener = removeEventListener;
    });
  }
  const live = () =>
    [...counts]
      .filter(([, n]) => n !== 0)
      .map(([key, n]) => `${key}=${n}`)
      .sort();
  const ON = (doc: string, win: string) => [
    `${doc}:pointerout=1`,
    `${doc}:scroll=1`,
    `${win}:pointerdown=1`,
    `${win}:pointermove=1`,
  ];

  beforeEach(() => {
    counts = new Map();
    restore = [];
    frame = document.createElement('iframe');
    document.body.appendChild(frame);
    count(window, 'win');
    count(document, 'doc');
    count(frame.contentWindow!, 'frameWin');
    count(frame.contentDocument!, 'frameDoc');
  });
  afterEach(() => {
    cleanup();
    restore.forEach((undo) => undo());
    frame.remove();
  });

  const Movable: React.FC<{ where: Where }> = ({ where }) => {
    const follow = useScrollFollow(false);
    useZoomAnchor({
      getScrollContainers: follow.getScrollContainers,
      containerDocuments: follow.containerDocuments,
      axis: evenTime(1000, 1000),
      getTimes: () => NONE,
    });
    if (where === 'none') return null;
    const container = <div key={where} ref={follow.registerScrollContainer} />;
    return where === 'page' ? container : createPortal(container, frame.contentDocument!.body);
  };

  it.each([
    ['', React.Fragment],
    [' (StrictMode)', StrictMode],
  ])('are on one document at a time, and on none after the unmount%s', async (_name, Wrapper) => {
    const ui = (where: Where) => (
      <Wrapper>
        <Movable where={where} />
      </Wrapper>
    );
    const view = render(ui('page'));
    expect(live()).toEqual(ON('doc', 'win'));
    // The page's container leaves and the iframe's joins: the iframe's
    // document at once, the page's until the removal settles a microtask later.
    view.rerender(ui('frame'));
    expect(live()).toEqual([...ON('doc', 'win'), ...ON('frameDoc', 'frameWin')].sort());
    await act(async () => {});
    expect(live()).toEqual(ON('frameDoc', 'frameWin'));
    // No container: back on the page, off the iframe's document
    // (decided a microtask after the detach).
    await act(async () => {
      view.rerender(ui('none'));
    });
    expect(live()).toEqual(ON('doc', 'win'));
    view.rerender(ui('frame'));
    expect(live()).toEqual(ON('frameDoc', 'frameWin'));
    view.unmount();
    expect(live()).toEqual([]);
    // The unmount detached the container too: its microtask adds nothing.
    await act(async () => {});
    expect(live()).toEqual([]);
  });
});

// A view that hands its container over through an inline ref callback is
// detached and attached again on each of its renders (React calls the old
// cleanup and then the new function). That is no change of document, and must
// not run the provider again (#803: a removal is settled a microtask later,
// and an attach in between keeps the element registered).
describe('a container registered through an inline ref callback', () => {
  let frame: HTMLIFrameElement;
  beforeEach(() => {
    frame = document.createElement('iframe');
    document.body.appendChild(frame);
  });
  afterEach(() => {
    cleanup();
    frame.remove();
  });

  it.each([
    ['in the page', false, false, React.Fragment],
    ['in an iframe', true, false, React.Fragment],
    ['in an iframe (StrictMode)', true, false, StrictMode],
    ['in an iframe, stable callback', true, true, React.Fragment],
  ])(
    '%s: renders of the view do not render the provider',
    async (_name, inFrame, stable, Wrapper) => {
      let providerRenders = 0;
      let renderView: () => void = () => {};
      const View: React.FC<{
        register: (el: HTMLDivElement | null) => (() => void) | undefined;
      }> = ({ register }) => {
        const [, setCount] = React.useState(0);
        renderView = () => setCount((n) => n + 1);
        const stableRef = useCallback((el: HTMLDivElement | null) => register(el), [register]);
        const container = <div ref={stable ? stableRef : (el) => register(el)} />;
        return inFrame ? createPortal(container, frame.contentDocument!.body) : container;
      };
      const Provider: React.FC = () => {
        providerRenders += 1;
        const follow = useScrollFollow(false);
        useZoomAnchor({
          getScrollContainers: follow.getScrollContainers,
          containerDocuments: follow.containerDocuments,
          axis: evenTime(1000, 1000),
          getTimes: () => NONE,
        });
        return <View register={follow.registerScrollContainer} />;
      };
      await act(async () => {
        render(
          <Wrapper>
            <Provider />
          </Wrapper>
        );
      });
      providerRenders = 0;
      for (let i = 0; i < 10; i++) {
        await act(async () => renderView());
      }
      expect(providerRenders).toBe(0);
    }
  );
});

// #803: several views under one provider. Each registered view keeps its own
// anchor at a zoom: the one under the pointer anchors on it, the others on the
// selection, the cursor or their centre, each from its own scroll position.
describe('useZoomAnchor with several views', () => {
  const views = { a: null as HTMLDivElement | null, b: null as HTMLDivElement | null };
  let frame: HTMLIFrameElement;
  beforeEach(() => {
    frame = document.createElement('iframe');
    document.body.appendChild(frame);
    frame.contentDocument!.elementFromPoint = () => hitTest.element;
  });
  afterEach(() => {
    cleanup();
    frame.remove();
    state.times = NONE;
  });

  const View: React.FC<{
    name: 'a' | 'b';
    register: (el: HTMLElement | null) => (() => void) | undefined;
    scrollLeft: number;
  }> = ({ name, register, scrollLeft }) => {
    const ref = useCallback(
      (el: HTMLDivElement | null) => {
        if (el && !laidOut.has(el)) {
          laidOut.add(el);
          fakeLayout(el, scrollLeft);
        }
        if (el) views[name] = el;
        return register(el);
      },
      [name, register, scrollLeft]
    );
    return <div ref={ref} />;
  };

  const TwoViews: React.FC<{
    spp: number;
    bInFrame?: boolean;
    bScrollLeft?: number;
    bShown?: boolean;
  }> = ({ spp, bInFrame = false, bScrollLeft = 1000, bShown = true }) => {
    const follow = useScrollFollow(false);
    useZoomAnchor({
      getScrollContainers: follow.getScrollContainers,
      containerDocuments: follow.containerDocuments,
      axis: evenTime(spp, 1000),
      getTimes: () => state.times,
    });
    const b = <View name="b" register={follow.registerScrollContainer} scrollLeft={bScrollLeft} />;
    return (
      <>
        <View name="a" register={follow.registerScrollContainer} scrollLeft={1000} />
        {bShown && (bInFrame ? createPortal(b, frame.contentDocument!.body) : b)}
      </>
    );
  };

  it('the view under the pointer anchors on it, the other on the cursor', () => {
    const view = render(<TwoViews spp={1000} />);
    hitTest.element = views.b;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, views.b!);
    state.times = { selectionStart: 0, selectionEnd: 0, cursorTime: 1300 };
    view.rerender(<TwoViews spp={500} />);
    // b: content pixel 1100 at 1000 spp is 2200 at 500 spp, minus the anchor 100.
    expect(views.b!.scrollLeft).toBe(2100);
    // a: the cursor, 1300 s at anchor 300: 2600 - 300.
    expect(views.a!.scrollLeft).toBe(2300);
  });

  it('a zoom out anchors each view from its own scroll position before the clamp', () => {
    const view = render(<TwoViews spp={500} />);
    act(() => {
      views.a!.scrollLeft = 1422;
      views.a!.dispatchEvent(new Event('scroll'));
    });
    layout.maxScroll = 1000;
    view.rerender(<TwoViews spp={1000} />);
    // a: from its recorded 1422, 811 - 200. b: from its own 1000, 600 - 200.
    expect(views.a!.scrollLeft).toBe(611);
    expect(views.b!.scrollLeft).toBe(400);
  });

  it('a view in an iframe: its scroll events are heard beside a view in the page', () => {
    const view = render(<TwoViews spp={500} bInFrame />);
    act(() => {
      views.b!.scrollLeft = 1422;
      views.b!.dispatchEvent(new Event('scroll'));
    });
    layout.maxScroll = 1000;
    view.rerender(<TwoViews spp={1000} bInFrame />);
    // b: from its recorded 1422, 811 - 200; from the clamped 1000 it is 400.
    expect(views.b!.scrollLeft).toBe(611);
  });

  it('a scroll recorded at another zoom level is not used', async () => {
    const OneView: React.FC<{ spp: number; hidden?: boolean }> = ({ spp, hidden = false }) => {
      const follow = useScrollFollow(false);
      useZoomAnchor({
        getScrollContainers: follow.getScrollContainers,
        containerDocuments: follow.containerDocuments,
        axis: evenTime(spp, 1000),
        getTimes: () => state.times,
      });
      return (
        <Activity mode={hidden ? 'hidden' : 'visible'}>
          <View name="a" register={follow.registerScrollContainer} scrollLeft={1000} />
        </Activity>
      );
    };
    const view = render(<OneView spp={500} />);
    act(() => {
      views.a!.scrollLeft = 1422;
      views.a!.dispatchEvent(new Event('scroll'));
    });
    // Hidden, the view is not anchored by a zoom; shown at another level, the
    // same element comes back with the record from 500.
    await act(async () => view.rerender(<OneView spp={500} hidden />));
    view.rerender(<OneView spp={250} hidden />);
    await act(async () => view.rerender(<OneView spp={250} />));
    layout.maxScroll = 1000;
    view.rerender(<OneView spp={500} />);
    // From the live (clamped) 1000: 600 - 200. From the record it is 611.
    expect(views.a!.scrollLeft).toBe(400);
  });

  it('a view in a document with no window is registered without listeners there', () => {
    const windowless = document.implementation.createHTMLDocument('');
    const { result } = renderHook(() => {
      const follow = useScrollFollow(false);
      useZoomAnchor({
        getScrollContainers: follow.getScrollContainers,
        containerDocuments: follow.containerDocuments,
        axis: evenTime(1000, 1000),
        getTimes: () => NONE,
      });
      return follow;
    });
    act(() => {
      result.current.registerScrollContainer(windowless.createElement('div'));
    });
    expect(result.current.containerDocuments[0]).toBe(windowless);
  });

  it('a pointer heard in a document no view is in any more is let go', async () => {
    // Its listeners are off that document, so a pointerout there is not
    // heard: the point may be stale when a view joins there again.
    const view = render(<TwoViews spp={1000} bInFrame />);
    hitTest.element = views.b;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, views.b!);
    await act(async () => view.rerender(<TwoViews spp={1000} bInFrame bShown={false} />));
    view.rerender(<TwoViews spp={1000} bInFrame />);
    hitTest.element = views.b;
    view.rerender(<TwoViews spp={500} bInFrame />);
    // b: its centre, 2400 - 200; on the old pointer it would be 2100.
    expect(views.b!.scrollLeft).toBe(2200);
  });

  it('a pointer heard in a document a view is still in is kept when another document leaves', async () => {
    const view = render(<TwoViews spp={1000} bInFrame />);
    hitTest.element = views.a;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, views.a!);
    // The iframe's view leaves: the documents change, the page's stays.
    await act(async () => view.rerender(<TwoViews spp={1000} bInFrame bShown={false} />));
    view.rerender(<TwoViews spp={500} bInFrame bShown={false} />);
    // a: on the pointer, 2200 - 100; its centre would give 2200.
    expect(views.a!.scrollLeft).toBe(2100);
  });

  it('a mouse over a view in an iframe is heard while another view is in the page', () => {
    const view = render(<TwoViews spp={1000} bInFrame />);
    expect(views.b!.ownerDocument).toBe(frame.contentDocument);
    hitTest.element = views.b;
    pointer('pointermove', { clientX: 200, clientY: 100, pointerType: 'mouse' }, views.b!);
    view.rerender(<TwoViews spp={500} bInFrame />);
    expect(views.b!.scrollLeft).toBe(2100);
    // a: nothing on screen, its centre: 2400 - 200.
    expect(views.a!.scrollLeft).toBe(2200);
  });
});
