import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TrackReorderHandler, type TrackReorderHost } from '../interactions/track-reorder-handler';
import { DRAG_THRESHOLD, EDGE_SCROLL_STEP } from '@waveform-playlist/core';
import { probeListeners } from './helpers/listener-probe';

/** How far the mocked page has been scrolled. */
let scrolled = 0;
/** The height of the annotation lanes' spacers above the rows. */
let spacers = 0;
beforeEach(() => {
  scrolled = 0;
  spacers = 0;
});

const rectAt = (top: number, height: number, width: number): DOMRect =>
  ({
    top,
    height,
    bottom: top + height,
    left: 0,
    right: width,
    width,
    x: 0,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect;

/** The `y` of an element's `translateY(…px)`; happy-dom lays nothing out. */
const shiftOf = (el: HTMLElement) =>
  Number(/^translateY\((.+)px\)$/.exec(el.style.transform)?.[1] ?? 0);

/** What of an element slides, and for how long. */
const slideOf = (el: HTMLElement) => [el.style.transitionProperty, el.style.transitionDuration];

/** Pixels of the viewport in a CSS pixel of the editor, whose own lengths are not scaled. */
let scale = 1;
beforeEach(() => {
  scale = 1;
});

/** The heights a test has given a row or lane since it was made. */
const heights = new WeakMap<Element, number>();

/** An element drawn at `top` when nothing is scrolled, shifted by its own transform. */
function makeBox(top: number, height: number, width: number): HTMLElement {
  const el = document.createElement('div');
  vi.spyOn(el, 'getBoundingClientRect').mockImplementation(() =>
    rectAt((top + shiftOf(el)) * scale - scrolled, (heights.get(el) ?? height) * scale, width)
  );
  return el;
}

function makeRow(trackId: string, top: number, height: number): HTMLElement {
  const el = makeBox(top, height, 100);
  el.className = 'controls-row';
  el.dataset.trackId = trackId;
  return el;
}

function makeLane(trackId: string, top: number, height: number): HTMLElement {
  const el = makeBox(top, height, 500);
  el.className = 'track-row';
  el.setAttribute('data-track-id', trackId);
  return el;
}

/** The editor's scroll area and ruler, for a test that has them. */
let scrollArea: HTMLElement | null = null;
let ruler: HTMLElement | null = null;
/** Where the track names start: at the right of the lanes on a page from right to left. */
let namesLeft = 0;
afterEach(() => {
  namesLeft = 0;
  ruler = null;
  vi.unstubAllGlobals();
  scrollArea?.remove();
  scrollArea = null;
});

function makeHost(rows: HTMLElement[], lanes: HTMLElement[] = []): TrackReorderHost {
  const column = document.createElement('div');
  column.className = 'controls-column';
  const drawnHeight = () => rows.reduce((sum, row) => sum + row.getBoundingClientRect().height, 0);
  rows.forEach((r) => column.appendChild(r));
  // The rows fill the column from its top, 0, or from under the annotation
  // lanes' spacers, whatever their transforms are.
  vi.spyOn(column, 'getBoundingClientRect').mockImplementation(() => {
    const rect = rectAt(-scrolled, spacers * scale + drawnHeight(), 100);
    return { ...rect, left: namesLeft, right: namesLeft + 100 };
  });
  Object.defineProperty(column, 'offsetHeight', { get: () => spacers + drawnHeight() / scale });
  const timeline = document.createElement('div');
  timeline.className = 'timeline';
  lanes.forEach((l) => timeline.appendChild(l));
  return {
    isConnected: true,
    touchOptimized: false,
    reorderTrack: vi.fn(),
    _onTrackDragStart: vi.fn(),
    _syncScroll: vi.fn(),
    shadowRoot: {
      querySelector: (sel: string) =>
        ({
          '.controls-column': column,
          '.timeline': timeline,
          '.scroll-area': scrollArea,
          '.ruler-viewport': ruler,
        })[sel] ?? null,
    } as unknown as ShadowRoot,
  };
}

describe('TrackReorderHandler', () => {
  it('commits the reorder on pointerup past the next row midpoint', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80), makeRow('c', 160, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 130 }));
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });

  it('pointercancel reverts without committing and clears transforms', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    expect(rows[0].style.transform).not.toBe('');
    grip.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
    expect(host.reorderTrack).not.toHaveBeenCalled();
    expect(rows[0].style.transform).toBe('');
    expect(rows[1].style.transform).toBe('');
  });

  it('ignores pointermove from a different pointerId (palm rejection)', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientY: 130 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 40 }));
    expect(host.reorderTrack).not.toHaveBeenCalled();
  });

  it('cancel() aborts an in-progress drag and allows a fresh grab', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    expect(rows[0].style.transform).not.toBe('');
    handler.cancel();
    expect(host.reorderTrack).not.toHaveBeenCalled();
    expect(rows[0].style.transform).toBe('');
    // A fresh grab works after cancel
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 2, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientY: 130 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 2, clientY: 130 }));
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });
});

describe('lane preview parity', () => {
  it('shifts displaced lanes and slot-snaps the dragged lane on pointermove', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80), makeRow('c', 160, 80)];
    const lanes = [makeLane('a', 0, 80), makeLane('b', 80, 80), makeLane('c', 160, 80)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('div');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    // past row b's midpoint, at 120
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    expect(lanes[1].style.transform).toBe('translateY(-80px)');
    expect(lanes[2].style.transform).toBe('');
    // The dragged lane goes to its new place; its row follows the pointer.
    expect(lanes[0].style.transform).toBe('translateY(80px)');
    expect(rows[0].style.transform).toBe('translateY(90px)');
    expect(lanes[0].getAttribute('data-track-drag-source')).not.toBeNull();
    expect(lanes[0].style.zIndex).toBe('10');
  });

  it('cleanup on pointerup clears all lane styles and the emphasis attribute', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const lanes = [makeLane('a', 0, 80), makeLane('b', 80, 80)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('div');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 140 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 140 }));
    for (const lane of lanes) {
      expect(lane.style.transform).toBe('');
      expect([lane.style.transitionProperty, lane.style.transitionDuration]).toEqual(['', '']);
      expect(lane.style.zIndex).toBe('');
      expect(lane.getAttribute('data-track-drag-source')).toBeNull();
    }
  });

  it('missing lanes (no timeline) degrade to rows-only behavior', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows); // no lanes
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('div');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 140 }));
    expect(rows[1].style.transform).toBe('translateY(-80px)');
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 140 }));
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });
});

describe('TrackReorderHandler.isActive (#848)', () => {
  it('isActive is true from the start of the drag, not the press, until cancel', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    expect(handler.isActive).toBe(false);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    expect(handler.isActive).toBe(false);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    expect(handler.isActive).toBe(true);
    handler.cancel();
    expect(handler.isActive).toBe(false);
    expect(host.reorderTrack).not.toHaveBeenCalled();
    expect(rows.map((r) => r.style.transform)).toEqual(['', '']);
  });
});

describe('TrackReorderHandler: the grip listeners of a drag (D8, #848)', () => {
  function grab() {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const handler = new TrackReorderHandler(makeHost(rows));
    const grip = document.createElement('button');
    rows[0].appendChild(grip);
    const probe = probeListeners(grip);
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    expect(probe.live()).toBe(4); // move, up, cancel, lostpointercapture
    return { handler, grip, probe };
  }

  it('are removed on pointerup', () => {
    const { grip, probe } = grab();
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 40 }));
    expect(probe.live()).toBe(0);
  });

  it('are removed on pointercancel', () => {
    const { grip, probe } = grab();
    grip.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
    expect(probe.live()).toBe(0);
  });

  it('are removed by cancel() (Escape, the editor disconnected)', () => {
    const { handler, probe } = grab();
    handler.cancel();
    expect(probe.live()).toBe(0);
  });
});

describe('TrackReorderHandler.cancelFrom (#484)', () => {
  it('ends only the drag the given grip started; a new grab then starts', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    handler.cancelFrom(document.createElement('button'));
    expect(handler.isActive).toBe(true);
    expect(rows[0].style.transform).not.toBe('');
    handler.cancelFrom(grip);
    expect(handler.isActive).toBe(false);
    expect(rows.map((r) => r.style.transform)).toEqual(['', '']);
    expect(host.reorderTrack).not.toHaveBeenCalled();
    const next = document.createElement('button');
    handler.onGrab('b', new PointerEvent('pointerdown', { pointerId: 2, clientY: 120 }), next);
    next.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientY: 110 }));
    expect(handler.isActive).toBe(true);
  });
});

describe('TrackReorderHandler: the target follows the pointer movement (#484)', () => {
  // Rows of 100 px at 0 / 100 / 200 (midpoints 50 / 150 / 250); row 0 is dragged.
  function dragBy(downY: number, dy: number) {
    const rows = [makeRow('a', 0, 100), makeRow('b', 100, 100), makeRow('c', 200, 100)];
    const host = makeHost(rows);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: downY }), grip);
    const y = downY + dy;
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: y }));
    const transform = rows[0].style.transform;
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: y }));
    return { host, transform };
  }

  it('a grip outside the row: the row centre moves with the pointer (+10 px stays)', () => {
    const { host, transform } = dragBy(500, 10);
    expect(host.reorderTrack).not.toHaveBeenCalled();
    expect(transform).toBe('translateY(10px)');
  });

  it('a grip outside the row: +110 px passes the next midpoint', () => {
    const { host } = dragBy(500, 110);
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });

  it('a grip inside the row: the pointer itself (+60 px stays)', () => {
    const { host } = dragBy(50, 60);
    expect(host.reorderTrack).not.toHaveBeenCalled();
  });

  it('a grip inside the row: +110 px passes the next midpoint', () => {
    const { host } = dragBy(50, 110);
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });

  it('a grip inside the row off its centre: the press point, not the centre (90 + 65 passes 150)', () => {
    const { host } = dragBy(90, 65);
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });
});

describe('TrackReorderHandler: a row with no box is not grabbed (#484, disable-detached)', () => {
  // An editor with no layout (display: none, a closed <details>) measures
  // every row at zero: one pixel of movement would send the track to an end.
  it('the dragged row has height 0: no drag, nothing styled, no listener', () => {
    const rows = [makeRow('a', 0, 0), makeRow('b', 0, 0), makeRow('c', 0, 0)];
    const lanes = [makeLane('a', 0, 0), makeLane('b', 0, 0), makeLane('c', 0, 0)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    const probe = probeListeners(grip);
    handler.onGrab('b', new PointerEvent('pointerdown', { pointerId: 1, clientY: 300 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 310 }));
    expect(handler.isActive).toBe(false);
    expect(handler.draggedTrack).toBeNull();
    expect(probe.live()).toBe(0);
    expect(lanes.some((l) => l.hasAttribute('data-track-drag-source'))).toBe(false);
    expect([...rows, ...lanes].map((el) => el.style.cssText)).toEqual(['', '', '', '', '', '']);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 311 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 311 }));
    expect(host.reorderTrack).not.toHaveBeenCalled();
  });

  it('a row with a box grabs as before, with the others at zero', () => {
    const rows = [makeRow('a', 0, 0), makeRow('b', 0, 80)];
    const handler = new TrackReorderHandler(makeHost(rows));
    const grip = document.createElement('button');
    handler.onGrab('b', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 50 }));
    expect(handler.isActive).toBe(true);
  });
});

describe('TrackReorderHandler: a press is a drag past the threshold (#1264)', () => {
  function press() {
    const rows = [makeRow('a', 0, 10), makeRow('b', 10, 10)];
    const lanes = [makeLane('a', 0, 10), makeLane('b', 10, 10)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 9 }), grip);
    const move = (x: number, y: number) =>
      grip.dispatchEvent(
        new PointerEvent('pointermove', { pointerId: 1, clientX: x, clientY: 9 + y })
      );
    const styled = () => [...rows, ...lanes].some((el) => el.style.cssText !== '');
    return { host, handler, grip, move, styled };
  }

  it('up to it nothing moves, is dragged or is selected, and the release reorders nothing', () => {
    const { host, handler, grip, move, styled } = press();
    move(0, DRAG_THRESHOLD);
    move(0, -DRAG_THRESHOLD);
    // A track moves up and down only.
    move(200, 0);
    expect(handler.isActive).toBe(false);
    expect(handler.draggedTrack).toBeNull();
    expect(styled()).toBe(false);
    expect(host._onTrackDragStart).not.toHaveBeenCalled();
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 9 }));
    expect(host.reorderTrack).not.toHaveBeenCalled();
    // The press is over.
    move(0, 50);
    expect(handler.isActive).toBe(false);
  });

  it('past it the drag starts once, with the whole way since the press, and stays one', () => {
    const { host, handler, grip, move } = press();
    move(0, DRAG_THRESHOLD + 1);
    expect(handler.isActive).toBe(true);
    move(0, 1);
    expect(handler.isActive).toBe(true);
    move(0, 9);
    expect(host._onTrackDragStart).toHaveBeenCalledTimes(1);
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 18 }));
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });
});

describe('TrackReorderHandler: the preview is the layout the drop gives (#615)', () => {
  const IDS = ['a', 'b', 'c', 'd'];

  /** Rows and lanes of these heights, and a grip that holds a drag of row `from`, pressed in its middle or at `pressY`. */
  function grab(
    rowHeights: readonly number[],
    from: number,
    { drawn = 1, pressY }: { drawn?: number; pressY?: number } = {}
  ) {
    const tops = rowHeights.map((_, i) =>
      rowHeights.slice(0, i).reduce((sum, h) => sum + h, spacers)
    );
    const rows = rowHeights.map((h, i) => makeRow(IDS[i], tops[i], h));
    const lanes = rowHeights.map((h, i) => makeLane(IDS[i], tops[i], h));
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('button');
    const downY = pressY ?? (tops[from] + rowHeights[from] / 2) * drawn;
    handler.onGrab(
      IDS[from],
      new PointerEvent('pointerdown', { pointerId: 1, clientY: downY }),
      grip
    );
    const send = (type: string, dy: number, clientX = 0) =>
      grip.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, clientY: downY + dy }));
    return { rows, lanes, host, handler, tops, downY, send };
  }

  const topOf = (el: HTMLElement) => el.getBoundingClientRect().top;

  it.each([
    { name: 'a tall row down past a short one', rowHeights: [300, 100, 200, 100], from: 0, to: 1 },
    { name: 'a short row down past a tall one', rowHeights: [100, 300, 200, 100], from: 0, to: 1 },
    { name: 'down to the end', rowHeights: [100, 300, 200, 150], from: 0, to: 3 },
    { name: 'a tall row up past a short one', rowHeights: [100, 100, 300, 200], from: 2, to: 1 },
    { name: 'a short row up past a tall one', rowHeights: [100, 300, 100, 200], from: 2, to: 1 },
    { name: 'up to the start', rowHeights: [200, 300, 100, 150], from: 3, to: 0 },
  ])('$name', ({ rowHeights, from, to }) => {
    const { rows, lanes, host, tops, downY, send } = grab(rowHeights, from);
    const pastMiddle = tops[to] + rowHeights[to] / 2 + Math.sign(to - from);
    const dy = pastMiddle - downY;
    send('pointermove', dy);

    // The rows one below the other in the order of the drop.
    const order = rowHeights.map((_, i) => i).filter((i) => i !== from);
    order.splice(to, 0, from);
    const dropped = new Map<number, number>();
    order.reduce((top, i) => (dropped.set(i, top), top + rowHeights[i]), 0);
    for (const i of order) {
      expect([IDS[i], topOf(lanes[i])]).toEqual([IDS[i], dropped.get(i)]);
      // The dragged row is at the pointer instead.
      expect([IDS[i], topOf(rows[i])]).toEqual([
        IDS[i],
        i === from ? tops[from] + dy : dropped.get(i),
      ]);
    }

    send('pointerup', dy);
    expect(host.reorderTrack).toHaveBeenCalledWith(IDS[from], to);
  });

  it('annotation lanes above the rows are not part of the order', () => {
    spacers = 60;
    const { rows, lanes, host, send } = grab([100, 300, 200, 100], 0);
    // Short of b's middle by 1 px, then on it.
    send('pointermove', 199);
    expect(lanes.map(topOf)).toEqual([60, 160, 460, 660]);
    expect(topOf(rows[0])).toBe(60 + 199);
    send('pointermove', 200);
    expect(lanes.map(topOf)).toEqual([360, 60, 460, 660]);
    expect(topOf(rows[0])).toBe(60 + 200);
    send('pointerup', 200);
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });

  it.each([0.5, 1.5])('in an editor drawn at a scale of %s', (drawn) => {
    scale = drawn;
    const { rows, lanes, host, send } = grab([100, 300, 200, 100], 0, { drawn: scale });
    // Short of b's middle by 1 px of the viewport, then on it.
    send('pointermove', 200 * scale - 1);
    expect(lanes.map(shiftOf)).toEqual([0, 0, 0, 0]);
    send('pointermove', 200 * scale);
    // A shift is counted in the editor's own pixels.
    expect(lanes.map(shiftOf)).toEqual([300, -100, 0, 0]);
    expect(rows.slice(1).map(shiftOf)).toEqual([-100, 0, 0]);
    // The row stays under the pointer.
    expect(topOf(rows[0])).toBeCloseTo(200 * scale, 9);
    send('pointerup', 200 * scale);
    expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
  });

  it('what slides: the lanes, and the rows except the one at the pointer', () => {
    const { rows, lanes, send } = grab([100, 100, 100], 0);
    send('pointermove', 110);
    const SLIDES = ['transform', '150ms'];
    expect(rows.map(slideOf)).toEqual([['', ''], SLIDES, SLIDES]);
    expect(lanes.map(slideOf)).toEqual([SLIDES, SLIDES, SLIDES]);
    // The dragged track is drawn over the ones it passes.
    expect([...rows, ...lanes].map((el) => el.style.zIndex)).toEqual(['10', '', '', '10', '', '']);
  });

  it('nothing slides for a user who asked for less motion', () => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query) => ({ matches: query === '(prefers-reduced-motion: reduce)' }) as MediaQueryList
    );
    const { rows, lanes, send } = grab([100, 100, 100], 0);
    send('pointermove', 110);
    vi.restoreAllMocks();
    expect(shiftOf(lanes[1])).toBe(-100);
    expect([...rows, ...lanes].map(slideOf)).toEqual(Array(6).fill(['', '']));
  });

  describe('the rows move with no pointer event', () => {
    beforeEach(() => {
      vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });
    const frame = () => vi.advanceTimersToNextFrame();

    it('a scroll: the row stays under the pointer and the target is the row that is there', () => {
      const { rows, lanes, host, downY, send } = grab([100, 300, 200, 100], 0);
      send('pointermove', 60);
      expect(topOf(rows[0])).toBe(60);
      // The pointer, at 110, is now over what was at 310: past b's middle.
      scrolled = 200;
      frame();
      expect(topOf(rows[0])).toBe(60);
      expect(lanes.map(topOf)).toEqual([300 - 200, -200, 400 - 200, 600 - 200]);
      expect(topOf(rows[1])).toBe(-200);
      expect(downY + 60 + scrolled).toBe(310);
      send('pointerup', 60);
      expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
    });

    describe('held near the edge of the scroll area (#1427)', () => {
      const AREA = 400;
      /** The rows of `grab` in a scroll area from y 0 to `height`, which scrolls them. */
      function grabInArea(from: number, height = AREA, pressY?: number) {
        scrollArea = document.createElement('div');
        scrollArea.style.overflowY = 'auto';
        vi.spyOn(scrollArea, 'getBoundingClientRect').mockReturnValue({
          ...rectAt(0, height, 500),
          left: 100,
          right: 600,
        });
        Object.defineProperty(scrollArea, 'clientHeight', { value: height });
        Object.defineProperty(scrollArea, 'scrollHeight', { value: 900 });
        Object.defineProperty(scrollArea, 'scrollTop', {
          get: () => scrolled,
          set: (top: number) => {
            scrolled = top;
          },
        });
        document.body.append(scrollArea);
        // A window around it all: what is out of it is over what it was over last.
        vi.stubGlobal('visualViewport', {
          offsetTop: -100,
          offsetLeft: -100,
          width: 1000,
          height: 1000,
        });
        return grab([100, 300, 200, 300], from, { pressY });
      }

      it('it scrolls every frame, the row stays under the pointer and the target follows', () => {
        const { rows, host, send } = grabInArea(0);
        send('pointermove', AREA - 50);
        expect(scrolled).toBe(0);
        frame();
        expect(scrolled).toBe(EDGE_SCROLL_STEP);
        // Drawn for the new place in the same frame, the column too.
        expect(host._syncScroll).toHaveBeenCalledTimes(1);
        expect(topOf(rows[0])).toBe(AREA - 50);
        for (let i = 0; i < 9; i++) frame();
        expect(scrolled).toBe(250);
        send('pointerup', AREA - 50);
        // The pointer is over what is at 650: past c's middle, 500, not d's, 750.
        expect(host.reorderTrack).toHaveBeenCalledWith('a', 2);
        frame();
        expect(scrolled).toBe(250);
      });

      /** How far each move scrolls in the frame after it. */
      const scrolledBy = (send: (type: string, dy: number) => void, moves: readonly number[]) =>
        moves.map((dy) => {
          const before = scrolled;
          send('pointermove', dy);
          frame();
          return Math.sign(scrolled - before);
        });

      it('down: once the pointer has moved down, also when it then moves back up', () => {
        // The lower zone starts at 240, and the press is at 250.
        const { send } = grabInArea(1, 300);
        expect(scrolledBy(send, [-5, -4, -6])).toEqual([0, 1, 1]);
      });

      it('up: once the pointer has moved up, also when it then moves back down', () => {
        // The upper zone ends at 60. The row is drawn from -100 to 200.
        scrolled = 200;
        const { send } = grabInArea(1, 300, 50);
        expect(scrolledBy(send, [5, 4, 6])).toEqual([0, -1, -1]);
      });

      it('the next drag starts anew', () => {
        const { send, handler } = grabInArea(1, 300);
        expect(scrolledBy(send, [-5, -4])).toEqual([0, 1]);
        handler.cancel();
        scrolled = 0;
        const grip = document.createElement('button');
        const at = (type: string, clientY: number) =>
          grip.dispatchEvent(new PointerEvent(type, { pointerId: 2, clientY }));
        handler.onGrab('b', new PointerEvent('pointerdown', { pointerId: 2, clientY: 250 }), grip);
        at('pointermove', 245);
        frame();
        expect(scrolled).toBe(0);
      });

      it.each([
        ['under the scroll area', 600],
        ['over another row, near the lower edge', 370],
      ])('a grip outside its row scrolls nothing: %s', (_, pressY) => {
        const { host, send } = grabInArea(0, AREA, pressY);
        send('pointermove', 12);
        for (let i = 0; i < 5; i++) frame();
        expect(scrolled).toBe(0);
        send('pointerup', 12);
        expect(host.reorderTrack).not.toHaveBeenCalled();
      });

      it('straight up over the ruler above it, not above that', () => {
        ruler = document.createElement('div');
        vi.spyOn(ruler, 'getBoundingClientRect').mockReturnValue(rectAt(-30, 30, 500));
        scrolled = 200;
        // Row b, drawn from -100 to 200, is pressed at 150: no frame sees the pointer in between.
        const { send } = grabInArea(1, AREA, 150);
        send('pointermove', -190);
        frame();
        expect(scrolled).toBe(200);
        // The ruler's top edge.
        send('pointermove', -180);
        frame();
        expect(scrolled).toBe(200 - EDGE_SCROLL_STEP);
      });

      it('over the names or the lanes, not beside the editor', () => {
        const { send } = grabInArea(0);
        const scrolls = [0, 100, 350, 600, 700, 350, -20].map((clientX) => {
          const before = scrolled;
          send('pointermove', AREA - 50, clientX);
          frame();
          return scrolled > before;
        });
        expect(scrolls).toEqual([true, true, true, true, false, true, false]);
      });

      it('over the names at the right of the lanes, on a page from right to left', () => {
        namesLeft = 600;
        const { send } = grabInArea(0);
        const scrolls = [650, 350, 750, 650, 50].map((clientX) => {
          const before = scrolled;
          send('pointermove', AREA - 50, clientX);
          frame();
          return scrolled > before;
        });
        expect(scrolls).toEqual([true, true, false, true, false]);
      });

      it('the page, where a pinch zoom shows the names and not the lanes', () => {
        const { send } = grabInArea(0);
        // The lanes start at 100.
        vi.stubGlobal('visualViewport', { offsetTop: 0, offsetLeft: 0, width: 80, height: 300 });
        const page = document.scrollingElement!;
        const scrollTo = vi.spyOn(page, 'scrollTo').mockImplementation(() => {});
        vi.spyOn(page, 'scrollHeight', 'get').mockReturnValue(5000);
        // The upper part of the lanes' lower zone, and the window's lower edge.
        send('pointermove', 250, 20);
        frame();
        expect(scrollTo).toHaveBeenCalledExactlyOnceWith({
          top: EDGE_SCROLL_STEP,
          behavior: 'instant',
        });
        expect(scrolled).toBe(0);
      });

      it('an editor that has lost its boxes scrolls nothing', () => {
        const { rows, send } = grabInArea(0);
        send('pointermove', AREA - 50);
        for (const row of rows) heights.set(row, 0);
        frame();
        expect(scrolled).toBe(0);
      });

      it('does not scroll sideways when the grip moves left or right', () => {
        const { send } = grabInArea(0);
        let scrollLeft = 300;
        scrollArea!.style.overflowX = 'auto';
        Object.defineProperty(scrollArea!, 'clientWidth', { value: 500, configurable: true });
        Object.defineProperty(scrollArea!, 'scrollWidth', { value: 2000, configurable: true });
        Object.defineProperty(scrollArea!, 'scrollLeft', {
          get: () => scrollLeft,
          set: (left: number) => {
            scrollLeft = left;
          },
          configurable: true,
        });
        // To the left over the names, which are in the left zone, and to the right edge.
        for (const clientX of [60, 5, 595, 600]) {
          send('pointermove', 20, clientX);
          frame();
        }
        expect(scrollLeft).toBe(300);
        // The drag scrolls down all the same.
        expect(scrolled).toBe(0);
        send('pointermove', AREA - 50, 5);
        frame();
        expect(scrolled).toBe(EDGE_SCROLL_STEP);
        expect(scrollLeft).toBe(300);
      });
    });

    it('a scroll after the last frame counts at the release', () => {
      const { host, send } = grab([100, 300, 200, 100], 0);
      send('pointermove', 60);
      scrolled = 200;
      send('pointerup', 60);
      expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
    });

    it('a row that changes its height: the rows and lanes are placed again', () => {
      const { rows, lanes, send } = grab([100, 100, 100, 100], 0);
      send('pointermove', 110);
      expect(topOf(lanes[0])).toBe(100);
      // The editor draws a new height as a new `style`, without the shift.
      for (const el of [rows[1], lanes[1]]) {
        heights.set(el, 200);
        el.style.cssText = 'height: 200px;';
      }
      frame();
      // Its middle is at 200 now, and the pointer at 160: not passed any more.
      expect([rows[1], lanes[1], lanes[0]].map(shiftOf)).toEqual([0, 0, 0]);
      expect(slideOf(rows[1])).toEqual(['transform', '150ms']);
      send('pointermove', 151);
      expect([rows[1], lanes[1], lanes[0]].map(shiftOf)).toEqual([-100, -100, 200]);
    });

    // A row in its slide measures 99.99997: a shift that differs by that starts
    // the slide of the lane again.
    it('a height that is off by less than browsers lay out in writes nothing', async () => {
      const { rows, lanes, send } = grab([100, 100, 100, 100], 0);
      send('pointermove', 210);
      const seen: MutationRecord[] = [];
      const observer = new MutationObserver((records) => seen.push(...records));
      for (const el of [...rows, ...lanes]) observer.observe(el, { attributeFilter: ['style'] });
      heights.set(rows[1], 99.99997);
      heights.set(rows[2], 100.00003);
      frame();
      frame();
      await Promise.resolve();
      seen.push(...observer.takeRecords());
      observer.disconnect();
      // The dragged row follows the pointer, whatever the others measure.
      expect(seen.filter(({ target }) => target !== rows[0])).toEqual([]);
      expect(lanes.map(shiftOf)).toEqual([200, -100, -100, 0]);
    });

    it('an editor that loses its boxes mid-drag keeps the last target', () => {
      const { rows, host, send } = grab([100, 100, 100, 100], 0);
      send('pointermove', 110);
      for (const row of rows) heights.set(row, 0);
      frame();
      send('pointerup', 110);
      expect(host.reorderTrack).toHaveBeenCalledWith('a', 1);
    });

    it.each(['pointerup', 'pointercancel'])('no frame is asked for after %s', (type) => {
      const { send } = grab([100, 100, 100, 100], 0);
      send('pointermove', 110);
      expect(vi.getTimerCount()).toBe(1);
      frame();
      expect(vi.getTimerCount()).toBe(1);
      send(type, 110);
      expect(vi.getTimerCount()).toBe(0);
    });
  });
});
