import { describe, it, expect, vi } from 'vitest';
import { TrackReorderHandler, type TrackReorderHost } from '../interactions/track-reorder-handler';
import { DRAG_THRESHOLD } from '@waveform-playlist/core';
import { probeListeners } from './helpers/listener-probe';

function makeRow(trackId: string, top: number, height: number): HTMLElement {
  const el = document.createElement('div');
  el.className = 'controls-row';
  el.dataset.trackId = trackId;
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 100,
    width: 100,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect);
  return el;
}

function makeLane(trackId: string, top: number, height: number): HTMLElement {
  const el = document.createElement('div');
  el.className = 'track-row';
  el.setAttribute('data-track-id', trackId);
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    top,
    height,
    bottom: top + height,
    left: 0,
    right: 500,
    width: 500,
    x: 0,
    y: top,
    toJSON: () => ({}),
  } as DOMRect);
  return el;
}

function makeHost(rows: HTMLElement[], lanes: HTMLElement[] = []): TrackReorderHost {
  const column = document.createElement('div');
  column.className = 'controls-column';
  rows.forEach((r) => column.appendChild(r));
  const timeline = document.createElement('div');
  timeline.className = 'timeline';
  lanes.forEach((l) => timeline.appendChild(l));
  return {
    isConnected: true,
    touchOptimized: false,
    reorderTrack: vi.fn(),
    _onTrackDragStart: vi.fn(),
    shadowRoot: {
      querySelector: (sel: string) =>
        sel === '.controls-column' ? column : sel === '.timeline' ? timeline : null,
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
    const lanes = [makeLane('a', 0, 120), makeLane('b', 120, 120), makeLane('c', 240, 120)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('div');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    // past row b's midpoint (rows drive collision, at 120)
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 130 }));
    // displaced lane b shifts up by dragged LANE height (120, not row height 80)
    expect(lanes[1].style.transform).toBe('translateY(-120px)');
    expect(lanes[2].style.transform).toBe('');
    // dragged lane slot-snaps to lane b's slot: (120 + 120) - (0 + 120) = 120
    expect(lanes[0].style.transform).toBe('translateY(120px)');
    expect(lanes[0].getAttribute('data-track-drag-source')).not.toBeNull();
    expect(lanes[0].style.zIndex).toBe('10');
  });

  it('cleanup on pointerup clears all lane styles and the emphasis attribute', () => {
    const rows = [makeRow('a', 0, 80), makeRow('b', 80, 80)];
    const lanes = [makeLane('a', 0, 100), makeLane('b', 100, 100)];
    const host = makeHost(rows, lanes);
    const handler = new TrackReorderHandler(host);
    const grip = document.createElement('div');
    handler.onGrab('a', new PointerEvent('pointerdown', { pointerId: 1, clientY: 40 }), grip);
    grip.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientY: 140 }));
    grip.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientY: 140 }));
    for (const lane of lanes) {
      expect(lane.style.transform).toBe('');
      expect(lane.style.transition).toBe('');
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
