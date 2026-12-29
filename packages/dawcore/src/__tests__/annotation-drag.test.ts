import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import { AnnotationDragHandler } from '../interactions/annotation-drag';
import { trackOwner } from '../annotations/track-annotations';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import {
  CLIP_TIME_LIMIT_UNITS,
  clipTimeSeconds,
  DRAG_THRESHOLD,
  tempoOf,
  type AnnotationData,
  type AnnotationStore,
  type SnapTo,
} from '@waveform-playlist/core';
import { songTempo } from './helpers/song-tempo';
import { probeListeners } from './helpers/listener-probe';
import { drawnHost } from './helpers/even-bars';

const flush = () => new Promise((r) => setTimeout(r, 0));

/** A beat a second. */
const TEMPO = songTempo(60);

/** Bars drawn evenly, a beat over 96 pixels. */
const BEATS = { scaleMode: 'beats', ...drawnHost({ bpm: 60, ticksPerPixel: 10 }) } as const;

function makeHost() {
  return {
    scaleMode: 'temporal' as 'temporal' | 'beats',
    snapTo: 'off' as SnapTo,
    touchOptimized: false,
    // 100px per second — round numbers for assertions
    ...drawnHost({ bpm: 60, timebase: 'seconds', samplesPerPixel: 480 }),
    _songTempo: () => TEMPO,
    _annotationDragEnded: () => {},
  };
}

/** Build a fake PointerEvent targeting an element. */
function fakePointer(
  target: HTMLElement,
  clientX: number,
  overrides: Partial<PointerEvent> = {}
): PointerEvent {
  return {
    target,
    clientX,
    pointerId: 1,
    button: 0,
    isPrimary: true,
    stopPropagation: vi.fn(),
    preventDefault: vi.fn(),
    ...overrides,
  } as unknown as PointerEvent;
}

type AnnotationEl = HTMLElement & {
  start: number;
  end: number;
  startBeat: number | null;
  endBeat: number | null;
};

/** A track and a fake lane with one boundary per [id, edge] (only what the handler reads). */
async function trackWithLane(markup: string, edges: ReadonlyArray<[string, 'start' | 'end']>) {
  const track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
  track.editable = true;
  track.innerHTML = markup;
  document.body.appendChild(track);
  await flush();
  const lane = document.createElement('div');
  lane.className = 'annotation-lane';
  lane.innerHTML = edges
    .map(
      ([id, edge]) =>
        `<div class="annotation-box" data-annotation-id="${id}">` +
        `<div class="annotation-boundary" data-edge="${edge}"></div></div>`
    )
    .join('');
  document.body.appendChild(lane);
  for (const el of lane.querySelectorAll<HTMLElement>('.annotation-box, .annotation-boundary')) {
    el.setPointerCapture = vi.fn();
    el.releasePointerCapture = vi.fn();
  }
  const boundary = (id: string) =>
    lane.querySelector(`[data-annotation-id="${id}"] .annotation-boundary`) as HTMLElement;
  const element = (id: string) => track.querySelector(`#${id}`) as AnnotationEl;
  const data = (id: string) => track.annotations.find((a) => a.id === id);
  return { track, lane, boundary, element, data };
}

describe('AnnotationDragHandler', () => {
  let host: ReturnType<typeof makeHost>;
  let handler: AnnotationDragHandler;
  let track: DawAnnotationTrackElement;
  let lane: HTMLElement;

  beforeEach(async () => {
    host = makeHost();
    handler = new AnnotationDragHandler(host);
    track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.editable = true;
    track.innerHTML =
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
      '<daw-annotation id="b" start="3" end="5">B</daw-annotation>';
    document.body.appendChild(track);
    await flush();
    // Fake lane DOM as the editor would render it (only structure the handler reads).
    lane = document.createElement('div');
    lane.className = 'annotation-lane';
    lane.innerHTML =
      '<div class="annotation-box" data-annotation-id="a">' +
      '<div class="annotation-boundary" data-edge="end"></div>' +
      '</div>';
    document.body.appendChild(lane);
    // happy-dom has no layout — stub capture APIs the handler calls.
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    boundary.setPointerCapture = vi.fn();
    boundary.releasePointerCapture = vi.fn();
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    box.setPointerCapture = vi.fn();
    box.releasePointerCapture = vi.fn();
  });

  afterEach(() => {
    handler.cancel();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('boundary drag updates the annotation end through core math (write-through)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const down = fakePointer(boundary, 300); // at end=3s (100px/s)
    handler.onPointerDown(down, track);
    expect(down.stopPropagation).toHaveBeenCalled();
    handler._onPointerMove(fakePointer(boundary, 250)); // -0.5s (b at 3 s is a hard stop to the right)
    expect(track.annotations[0].end).toBeCloseTo(2.5);
    handler._onPointerUp(fakePointer(boundary, 250));
    expect(track.annotations[0].end).toBeCloseTo(2.5);
  });

  it('on even bars moves by the seconds of where the edge is', async () => {
    // 100 px to a beat; from beat 2 (1 s) a beat is a second, before it half a second.
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ];
    const song = drawnHost({ tempos, ticksPerPixel: 9.6 });
    const bars = new AnnotationDragHandler({
      ...host,
      ...song,
      _songTempo: () => tempoOf(song._musicalTime),
    });
    const lone = await trackWithLane(
      '<daw-annotation id="z" start="0" end="2">Z</daw-annotation>',
      [['z', 'end']]
    );
    bars.onPointerDown(fakePointer(lone.boundary('z'), 300), lone.track);
    bars._onPointerMove(fakePointer(lone.boundary('z'), 350));
    bars._onPointerUp(fakePointer(lone.boundary('z'), 350));
    expect(lone.data('z')!.end).toBeCloseTo(2.5, 6);
  });

  it("an edge moves once the pointer is past core's DRAG_THRESHOLD, not at it (#1264)", () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler._onPointerMove(fakePointer(boundary, 300 - DRAG_THRESHOLD));
    expect(handler.isDragging).toBe(false);
    expect(track.annotations[0].end).toBe(3);
    handler._onPointerMove(fakePointer(boundary, 300 - DRAG_THRESHOLD - 1));
    expect(handler.isDragging).toBe(true);
    expect(track.annotations[0].end).toBeCloseTo(2.96);
  });

  it('a dragged end has no upper limit: the timeline has no end (#851)', async () => {
    const lone = await trackWithLane(
      '<daw-annotation id="z" start="1" end="3">Z</daw-annotation>',
      [['z', 'end']]
    );
    handler.onPointerDown(fakePointer(lone.boundary('z'), 300), lone.track); // end = 3 s
    handler._onPointerMove(fakePointer(lone.boundary('z'), 100300)); // +1000 s
    handler._onPointerUp(fakePointer(lone.boundary('z'), 100300));
    expect(lone.data('z')!.end).toBeCloseTo(1003);
  });

  it("a linked drag stops at the neighbour's minimum duration and follows the pointer back (#748)", () => {
    track.linkEndpoints = true;
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track); // a's end, at 3 s
    handler._onPointerMove(fakePointer(boundary, 600)); // +3 s, past b's end (5 s)
    expect(track.annotations[0].end).toBeCloseTo(4.9);
    expect(track.annotations[1].start).toBe(track.annotations[0].end);
    expect(track.annotations[1].end).toBe(5);
    handler._onPointerMove(fakePointer(boundary, 350)); // back to +0.5 s
    handler._onPointerUp(fakePointer(boundary, 350));
    expect(track.annotations[0].end).toBeCloseTo(3.5);
    expect(track.annotations[1].start).toBeCloseTo(3.5);
  });

  it('without link-endpoints, the next annotation is a hard stop for a dragged end (#748)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track); // a's end, at 3 s = b's start
    handler._onPointerMove(fakePointer(boundary, 400)); // +1 s, into b
    expect(track.annotations[0].end).toBe(3);
    expect(track.annotations[1]).toMatchObject({ start: 3, end: 5 });
    handler._onPointerMove(fakePointer(boundary, 250)); // back, away from b
    handler._onPointerUp(fakePointer(boundary, 250));
    expect(track.annotations[0].end).toBeCloseTo(2.5);
    expect(track.annotations[1].start).toBe(3);
  });

  it('pointercancel restores the drag-start snapshot', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler._onPointerMove(fakePointer(boundary, 220));
    expect(track.annotations[0].end).toBeCloseTo(2.2);
    handler._onPointerCancel(fakePointer(boundary, 220));
    expect(track.annotations[0].end).toBeCloseTo(3); // restored
  });

  it('isDragging is true only once the pointer has moved past the threshold (#848)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track);
    expect(handler.isActive).toBe(true);
    expect(handler.isDragging).toBe(false);
    handler._onPointerMove(fakePointer(boundary, 380));
    expect(handler.isDragging).toBe(true);
    handler.cancel();
    expect(handler.isDragging).toBe(false);
  });

  it('cancel restores the boundaries from the start of the drag (#848)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const probe = probeListeners(boundary);
    expect(handler.isActive).toBe(false);
    handler.onPointerDown(fakePointer(boundary, 300), track);
    expect(handler.isActive).toBe(true);
    handler._onPointerMove(fakePointer(boundary, 220));
    expect(track.annotations[0].end).toBeCloseTo(2.2);
    handler.cancel();
    expect(track.annotations[0].end).toBeCloseTo(3);
    expect(handler.isActive).toBe(false);
    expect(probe.live()).toBe(0);
  });

  it('a drag removes its listeners on pointerup and on pointercancel (D8)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const probe = probeListeners(boundary);
    handler.onPointerDown(fakePointer(boundary, 300), track);
    expect(probe.live()).toBe(4);
    handler._onPointerUp(fakePointer(boundary, 300));
    expect(probe.live()).toBe(0);
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler._onPointerCancel(fakePointer(boundary, 300));
    expect(probe.live()).toBe(0);
  });

  it('a second press during a drag keeps one set of listeners, removed when it ends (D8)', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    const onBoundary = probeListeners(boundary);
    const onBox = probeListeners(box);
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler.onPointerDown(fakePointer(boundary, 300, { pointerId: 2 }), track);
    expect(onBoundary.live()).toBe(4);
    handler._onPointerUp(fakePointer(boundary, 300, { pointerId: 2 }));
    expect(onBoundary.live()).toBe(0);
    // A press on a box during a drag leaves the drag alone: it is no drag.
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler.onPointerDown(fakePointer(box, 150, { pointerId: 2 }), track);
    expect(onBoundary.live()).toBe(4);
    expect(onBox.live()).toBe(0);
    handler._onPointerUp(fakePointer(boundary, 300));
    expect(onBoundary.live()).toBe(0);
  });

  const click = (target: Element, init: MouseEventInit = {}) => {
    const event = new MouseEvent('click', init);
    Object.defineProperty(event, 'target', { value: target });
    handler.onClick(event, track);
  };

  it('a click on a box, or on its label, selects and plays (#1272)', () => {
    const play = vi.spyOn(track, '_selectAndPlay');
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    box.insertAdjacentHTML('beforeend', '<span>A</span>');
    click(box);
    click(box.querySelector('span')!);
    expect(track.activeAnnotationId).toBe('a');
    expect(play.mock.calls).toEqual([['a'], ['a']]);
  });

  it('a press and a release play nothing: the click does, which the browser decides', () => {
    const play = vi.spyOn(track, '_selectAndPlay');
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    handler.onPointerDown(fakePointer(box, 150), track);
    handler._onPointerUp(fakePointer(box, 150));
    expect(box.setPointerCapture).not.toHaveBeenCalled(); // it would retarget the click
    expect(play).not.toHaveBeenCalled();
  });

  describe('a press and a release on an edge (#1111)', () => {
    let play: MockInstance;
    let boundary: HTMLElement;
    let box: HTMLElement;
    beforeEach(() => {
      play = vi.spyOn(track, '_selectAndPlay');
      boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
      box = boundary.closest('.annotation-box') as HTMLElement;
    });
    /** Press the edge, move to `toX`, end the press. */
    const press = (toX: number, end: (e: PointerEvent) => void = handler._onPointerUp) => {
      handler.onPointerDown(fakePointer(boundary, 300), track);
      handler._onPointerMove(fakePointer(boundary, toX));
      end(fakePointer(boundary, toX));
    };
    const dragged = 300 + DRAG_THRESHOLD + 5;

    it('is a click on its box; a drag of the edge is none', () => {
      press(300);
      click(boundary);
      expect(play).toHaveBeenCalledTimes(1);
      press(dragged);
      click(boundary);
      expect(play).toHaveBeenCalledTimes(1);
      // The next press starts anew.
      press(300);
      click(boundary);
      expect(play).toHaveBeenCalledTimes(2);
    });

    // The cancel gives the capture back, so the release is wherever the
    // pointer is: over the box, whose edge went back, the click is the box's.
    it('a drag cancelled with the button still down gives no click, on the box either', () => {
      press(dragged, () => handler.cancel());
      click(box);
      click(boundary);
      expect(play).not.toHaveBeenCalled();
    });

    it('a press on the body after a drag of an edge is a click again', () => {
      press(dragged);
      handler.onPointerDown(fakePointer(box, 150), track);
      click(box);
      expect(play).toHaveBeenCalledTimes(1);
    });

    // What assistive technology and `click()` send, with no press before it.
    it('a click without a pointer after a drag is one', () => {
      press(dragged);
      const synthetic = new MouseEvent('click', { bubbles: true });
      Object.defineProperty(synthetic, 'pointerType', { value: '' });
      Object.defineProperty(synthetic, 'target', { value: box });
      handler.onClick(synthetic, track);
      expect(play).toHaveBeenCalledTimes(1);
    });
  });

  it('a click on the lane, or on a box the track does not hold, plays nothing', () => {
    const play = vi.spyOn(track, '_selectAndPlay');
    click(lane);
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    box.dataset.annotationId = 'gone';
    click(box);
    expect(play).not.toHaveBeenCalled();
  });

  it('Ctrl+click on a Mac opens the context menu and plays nothing', () => {
    const play = vi.spyOn(track, '_selectAndPlay');
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    click(box, { ctrlKey: true });
    expect(play).not.toHaveBeenCalled();
    platform.mockReturnValue('Win32');
    click(box, { ctrlKey: true });
    expect(play).toHaveBeenCalledOnce();
  });

  it.each([
    ['right', { button: 2 }],
    ['middle', { button: 1 }],
    ['second-finger', { isPrimary: false }],
  ])('a %s press drags no edge and is left to the browser', (_name, init) => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const down = fakePointer(boundary, 300, init);
    handler.onPointerDown(down, track);
    expect(handler.isActive).toBe(false);
    expect(down.preventDefault).not.toHaveBeenCalled();
  });

  it('a press on a box focuses it, also on its edge (the default it prevents would not, #723)', () => {
    const box = lane.querySelector('.annotation-box') as HTMLElement;
    box.tabIndex = -1; // as the lane draws it: an option off the Tab stop
    handler.onPointerDown(fakePointer(box, 150), track);
    expect(document.activeElement).toBe(box);
    handler._onPointerUp(fakePointer(box, 150));
    box.blur();
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    handler.onPointerDown(fakePointer(boundary, 300), track);
    expect(document.activeElement).toBe(box);
  });

  it('boundary drag on a non-editable track is ignored', () => {
    track.editable = false;
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const down = fakePointer(boundary, 300);
    handler.onPointerDown(down, track);
    handler._onPointerMove(fakePointer(boundary, 380));
    expect(track.annotations[0].end).toBe(3);
  });

  it('pointerdown on empty lane space is NOT consumed (falls through to timeline seek)', () => {
    const down = fakePointer(lane, 500);
    handler.onPointerDown(down, track);
    expect(down.stopPropagation).not.toHaveBeenCalled();
  });

  it("a drag writes by id across a mid-drag insert, and keeps the page's request (#609)", () => {
    // Extend the fake lane with a box for "b" whose start-edge boundary we'll
    // drag — the existing beforeEach lane only wires "a".
    lane.insertAdjacentHTML(
      'beforeend',
      '<div class="annotation-box" data-annotation-id="b">' +
        '<div class="annotation-boundary" data-edge="start"></div>' +
        '</div>'
    );
    const bBox = lane.querySelector('[data-annotation-id="b"]') as HTMLElement;
    const bBoundary = bBox.querySelector('.annotation-boundary') as HTMLElement;
    bBoundary.setPointerCapture = vi.fn();
    bBoundary.releasePointerCapture = vi.fn();

    // b.start = 3s at 100px/s (480 samples per pixel at 48000 Hz) = 300px.
    handler.onPointerDown(fakePointer(bBoundary, 300), track);

    // Frame 1: drag b's start right, from 300px to 350px -> 3.5 s.
    handler._onPointerMove(fakePointer(bBoundary, 350));
    const aEl = track.querySelector('#a') as AnnotationEl;
    const bEl = track.querySelector('#b') as AnnotationEl;
    expect(bEl.start).toBeCloseTo(3.5);

    // The page inserts an annotation before a and changes a during the drag,
    // so the store's indices shift versus the drag-start snapshot [a, b]. (A
    // list that does not overlap cannot reorder one edge at a time, #960.)
    const first = document.createElement('daw-annotation') as AnnotationEl;
    first.id = 'n';
    first.setAttribute('start', '0');
    first.setAttribute('end', '0.5');
    track.prepend(first);
    aEl.end = 2.5;
    expect(track.annotations.map((a) => a.id)).toEqual(['n', 'a', 'b']);

    handler._onPointerMove(fakePointer(bBoundary, 380)); // -> 3.8 s
    // Core math runs on the FROZEN drag-start snapshot, and the results are
    // merged by id: b gets b's result, and a (not touched by the drag) keeps
    // the page's values.
    expect(bEl.start).toBeCloseTo(3.8);
    expect(bEl.end).toBeCloseTo(5); // b's end never touched by this drag
    expect(track.annotations.find((a) => a.id === 'a')).toMatchObject({ start: 1, end: 2.5 });
    expect(track.annotations.find((a) => a.id === 'n')).toMatchObject({ start: 0, end: 0.5 });

    handler._onPointerUp(fakePointer(bBoundary, 380));
  });

  it('a drag move changes the store and writes no attribute', () => {
    const boundary = lane.querySelector('.annotation-boundary') as HTMLElement;
    const aEl = track.querySelector('#a') as AnnotationEl;
    const commits = vi.fn();
    const off = track.annotationStore.subscribe(commits);
    // The drag writes the store itself, not through the element's requests.
    const request = vi.spyOn(trackOwner(track), 'request');
    handler.onPointerDown(fakePointer(boundary, 300), track);
    handler._onPointerMove(fakePointer(boundary, 250));
    off();
    expect(commits).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
    expect(track.annotations[0].end).toBeCloseTo(2.5);
    expect(aEl.getAttribute('start')).toBe('1');
    expect(aEl.getAttribute('end')).toBe('3');
    handler._onPointerUp(fakePointer(boundary, 250));
  });

  it('a move back to the start restores the edges', async () => {
    Object.assign(host, BEATS); // 10 ticks per px; 960 ticks per second
    // Both beat-based (a track is one kind, #960); b's start is linked to a's
    // end (both 2880 ticks), and its seconds (3.0004 s) are a stale cache.
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3" start-beat="1" end-beat="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3.0004" end="5" start-beat="3" end-beat="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('a'), 288), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 336)); // +480 ticks
    expect(t.data('a')?.endBeat).toBe(3.5);
    expect(t.data('b')?.startBeat).toBe(3.5);
    handler._onPointerMove(fakePointer(t.boundary('a'), 288)); // back
    expect(t.data('a')).toMatchObject({ start: 1, end: 3, startBeat: 1, endBeat: 3 });
    // Written back from the store's values at drag start, not through ticks.
    expect(t.data('b')).toMatchObject({ start: 3.0004, end: 5, startBeat: 3, endBeat: 5 });
    handler._onPointerUp(fakePointer(t.boundary('a'), 288));
  });

  it('a seconds drag stops an end at the last time below the clip-time limit (#1141)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await trackWithLane(
      '<daw-annotation id="z" start="4194300" end="4194301">Z</daw-annotation>',
      [['z', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('z'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('z'), 300 + 100000)); // far past the limit
    expect(t.data('z')?.end).toBe(clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1));
    handler._onPointerUp(fakePointer(t.boundary('z'), 300 + 100000));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('a tick drag has no limit in ticks: only the seconds are judged (#1141)', async () => {
    Object.assign(host, BEATS); // 10 ticks per px; 960 ticks per second
    // Ticks above 2^22, at seconds far below the limit (5000 s).
    const t = await trackWithLane(
      '<daw-annotation id="a" start="5000" end="5001" start-beat="5000" end-beat="5001">A</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 288), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 336)); // +480 ticks
    expect(t.data('a')?.endBeat).toBe(5001.5);
    handler._onPointerUp(fakePointer(t.boundary('a'), 336));
  });

  it('an annotation the page added in the path during a drag stops the edge, as in React (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await trackWithLane('<daw-annotation id="b" start="3" end="5">B</daw-annotation>', [
      ['b', 'end'],
    ]);
    handler.onPointerDown(fakePointer(t.boundary('b'), 500), t.track);
    handler._onPointerMove(fakePointer(t.boundary('b'), 600)); // 6 s
    const n = document.createElement('daw-annotation');
    n.id = 'n';
    n.setAttribute('start', '6.5');
    n.setAttribute('end', '7');
    t.track.append(n);
    handler._onPointerMove(fakePointer(t.boundary('b'), 680)); // 6.8 s: stops at n
    expect(t.data('b')).toMatchObject({ start: 3, end: 6.5 });
    expect(t.data('n')).toMatchObject({ start: 6.5, end: 7 });
    handler._onPointerMove(fakePointer(t.boundary('b'), 640)); // 6.4 s
    expect(t.data('b')?.end).toBeCloseTo(6.4);
    handler._onPointerUp(fakePointer(t.boundary('b'), 640));
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('an edge dragged into a separated neighbour carries it along once they touch, as in React', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="b" start="1" end="2">B</daw-annotation>' +
        '<daw-annotation id="c" start="3" end="4">C</daw-annotation>',
      [['b', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('b'), 200), t.track);
    for (let px = 210; px <= 330; px += 10)
      handler._onPointerMove(fakePointer(t.boundary('b'), px));
    expect(t.data('b')?.end).toBeCloseTo(3.3, 5);
    expect(t.data('c')?.start).toBe(t.data('b')?.end);
    handler._onPointerUp(fakePointer(t.boundary('b'), 330));
  });

  describe("the page changes the times of the dragged annotation: the drag ends, what the page wrote stays and the drag's moves go back (#1099)", () => {
    const drag = async () => {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
          '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      const probe = probeListeners(t.boundary('a'));
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      const move = (px: number) => handler._onPointerMove(fakePointer(t.boundary('a'), px));
      move(350); // a 1-3.5, b 3.5-5
      return { ...t, move, probe };
    };

    it.each<[string, Record<string, number>, number]>([
      ['the dragged edge, short of its old place', { end: 2.8 }, 3],
      ['the dragged edge, where the neighbour was: that one stays', { end: 3.2 }, 3.5],
      ['the other edge', { start: 1.5 }, 3],
      ['a beat', { startBeat: 0 }, 3],
    ])('%s', async (_, change, startOfB) => {
      const t = await drag();
      Object.assign(t.element('a'), change);
      const written = t.track.annotations; // the read lands the set
      expect(t.data('a')).toMatchObject({ start: 1, end: 3, ...change });
      expect(t.data('b')).toMatchObject({ start: startOfB, end: 5 });
      expect(handler.isActive).toBe(false);
      expect(t.probe.live()).toBe(0);
      t.move(380);
      handler.cancel();
      expect(t.track.annotations).toEqual(written);
    });

    it('in the same task as a move, and as a cancel: neither is written', async () => {
      for (const next of ['move', 'cancel'] as const) {
        const t = await drag();
        t.element('a').end = 3.2;
        if (next === 'move') t.move(380);
        else handler.cancel();
        expect(handler.isActive).toBe(false);
        expect(t.data('a')).toMatchObject({ start: 1, end: 3.2 });
        expect(t.data('b')).toMatchObject({ start: 3.5, end: 5 });
        document.body.innerHTML = '';
      }
    });

    it('to beats, the whole list', async () => {
      const t = await drag();
      Object.assign(t.element('a'), { startBeat: 1, endBeat: 3.5 });
      Object.assign(t.element('b'), { startBeat: 3.5, endBeat: 5 });
      const written = t.track.annotations;
      expect(handler.isActive).toBe(false);
      handler.cancel();
      expect(t.track.annotations).toEqual(written);
      expect(t.data('a')).toMatchObject({ startBeat: 1, endBeat: 3.5 });
    });

    it('with a boundary key or its method, as well', async () => {
      const t = await drag();
      t.track.activeAnnotationId = 'a';
      t.track.moveStartBoundary(100);
      expect(handler.isActive).toBe(false);
      expect(t.data('a')).toMatchObject({ start: 1.1, end: 3 });
    });

    it('beside a set in the same task that the rules refuse', async () => {
      const t = await drag();
      t.element('a').end = 3.2;
      t.element('b').start = 6; // after its end: waits, and is refused at the end of the task
      expect(t.data('a')).toMatchObject({ start: 1, end: 3.2 });
      expect(handler.isActive).toBe(false);
      t.element('b').start = 3.5;
    });

    it('a drag that ended listens to its track no more', async () => {
      const t = await trackWithLane('<daw-annotation id="a" start="1" end="3">A</daw-annotation>', [
        ['a', 'end'],
      ]);
      const off = vi.fn();
      const on = vi.spyOn(trackOwner(t.track), 'onEdited').mockReturnValue(off);
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      expect(on).toHaveBeenCalledTimes(1);
      expect(off).not.toHaveBeenCalled();
      handler.cancel();
      expect(off).toHaveBeenCalledTimes(1);
      on.mockRestore();
    });

    it('a set the rules refuse is no change: the drag goes on', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await drag();
      t.element('a').end = 4; // over b
      expect(t.data('a')?.end).toBe(3.5);
      expect(handler.isActive).toBe(true);
      t.move(380);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(t.data('a')?.end).toBeCloseTo(3.8);
      warn.mockRestore();
    });
  });

  it('a cancel whose restore would overlap an annotation the page added writes nothing and warns (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await trackWithLane('<daw-annotation id="b" start="3" end="5">B</daw-annotation>', [
      ['b', 'end'],
    ]);
    handler.onPointerDown(fakePointer(t.boundary('b'), 500), t.track);
    handler._onPointerMove(fakePointer(t.boundary('b'), 400)); // 4 s
    const n = document.createElement('daw-annotation');
    n.id = 'n';
    n.setAttribute('start', '4.5');
    n.setAttribute('end', '5');
    t.track.append(n);
    handler._onPointerCancel(fakePointer(t.boundary('b'), 400));
    expect(handler.isActive).toBe(false);
    expect(t.data('b')).toMatchObject({ start: 3, end: 4 });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toMatch(/"b" \(3–5\) and "n" \(4\.5–5\) overlap/);
    warn.mockRestore();
  });

  // A move is computed over the current list, so a refusal is not reachable
  // from markup alone: these stub the owner's write to run the move and then
  // refuse it, as the store would for a list that breaks a rule.
  function refuseWrites(t: { track: DawAnnotationTrackElement }) {
    const owner = trackOwner(t.track);
    return vi.spyOn(owner, 'write').mockImplementation((fn, onRefused) => {
      const current = owner.list();
      const next = fn(current);
      const problem = { rule: 'endsBeforeStart' as const, annotation: next[0] ?? current[0] };
      onRefused?.(problem);
      return problem;
    });
  }

  it('a drag warns once, however many of its writes are refused (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await trackWithLane('<daw-annotation id="b" start="3" end="5">B</daw-annotation>', [
      ['b', 'end'],
    ]);
    handler.onPointerDown(fakePointer(t.boundary('b'), 500), t.track);
    const refused = refuseWrites(t);
    for (const px of [510, 520, 530]) handler._onPointerMove(fakePointer(t.boundary('b'), px));
    handler._onPointerCancel(fakePointer(t.boundary('b'), 530));
    expect(refused).toHaveBeenCalledTimes(3);
    expect(warn).toHaveBeenCalledTimes(1);
    refused.mockRestore();
    warn.mockRestore();
  });

  it('a refused move touches nothing: the cancel leaves a neighbour as the page set it (#960)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    // This move would carry b's start along, had it landed.
    const refused = refuseWrites(t);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350));
    refused.mockRestore();
    expect(t.data('b')).toMatchObject({ start: 3, end: 5 });
    t.element('b').end = 6;
    handler._onPointerCancel(fakePointer(t.boundary('a'), 350));
    expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
    expect(t.data('b')).toMatchObject({ start: 3, end: 6 });
    warn.mockRestore();
  });

  it('a page text change during a drag survives the next move and the cancel', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350)); // 3.5 s
    t.element('a').textContent = 'changed';
    // A request on an annotation the drag has not touched survives too.
    t.element('b').end = 6;
    handler._onPointerMove(fakePointer(t.boundary('a'), 360)); // 3.6 s
    expect(t.data('a')?.end).toBeCloseTo(3.6);
    expect(t.data('a')?.lines).toEqual(['changed']);
    expect(t.data('b')).toMatchObject({ start: 4, end: 6 });
    handler._onPointerCancel(fakePointer(t.boundary('a'), 360));
    expect(t.data('a')).toMatchObject({ start: 1, end: 3, lines: ['changed'] });
    expect(t.data('b')).toMatchObject({ start: 4, end: 6 });
  });

  it('cancel restores every touched edge', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>' +
        '<daw-annotation id="c" start="6" end="8">C</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350)); // b's start carried to 3.5
    handler._onPointerMove(fakePointer(t.boundary('a'), 380)); // and to 3.8
    expect(t.data('b')?.start).toBeCloseTo(3.8);
    t.element('c').end = 9; // the page; c is not touched by the drag
    handler.cancel();
    expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
    expect(t.data('b')).toMatchObject({ start: 3, end: 5 });
    expect(t.data('c')).toMatchObject({ start: 6, end: 9 });
  });

  describe('a linked neighbour the page changes during the drag stays where the page put it, as in React', () => {
    const linkedPair = async () => {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
          '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      const move = (px: number) => handler._onPointerMove(fakePointer(t.boundary('a'), px));
      const setB = (start: number, end: number) =>
        Object.assign(t.element('b'), { start, end }) && t.data('b');
      return { ...t, move, setB };
    };

    it('moved after the last move: a cancel leaves it', async () => {
      const t = await linkedPair();
      t.move(350); // b's start carried to 3.5
      expect(t.setB(6, 7)).toMatchObject({ start: 6, end: 7 });
      handler.cancel();
      expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
      expect(t.data('b')).toMatchObject({ start: 6, end: 7 });
    });

    it('moved, and the pointer back at its press: it stays, then and after a cancel', async () => {
      const t = await linkedPair();
      t.move(350);
      t.setB(8, 9);
      t.move(300);
      expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
      expect(t.data('b')).toMatchObject({ start: 8, end: 9 });
      handler.cancel();
      expect(t.data('b')).toMatchObject({ start: 8, end: 9 });
    });

    it('moved to where the drag had it, after the pointer was back at its press', async () => {
      const t = await linkedPair();
      t.move(350);
      t.move(300);
      expect(t.data('b')).toMatchObject({ start: 3, end: 5 });
      t.setB(3.5, 5);
      handler.cancel();
      expect(t.data('b')).toMatchObject({ start: 3.5, end: 5 });
    });

    it('carried, and the way back to the press refused: the drag goes on, and a cancel puts it back', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await linkedPair();
      t.move(350);
      const refused = refuseWrites(t);
      t.move(300);
      expect(refused).toHaveBeenCalledTimes(1);
      refused.mockRestore();
      expect(t.data('b')).toMatchObject({ start: 3.5, end: 5 });
      t.move(340);
      expect(t.data('b')?.start).toBeCloseTo(3.4);
      handler.cancel();
      expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
      expect(t.data('b')).toMatchObject({ start: 3, end: 5 });
      warn.mockRestore();
    });

    it('moved, then more moves that do not reach it', async () => {
      const t = await linkedPair();
      t.move(350);
      t.setB(6, 7);
      t.move(360);
      t.move(340);
      handler.cancel();
      expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
      expect(t.data('b')).toMatchObject({ start: 6, end: 7 });
    });

    it('moved, then carried again: a cancel puts it where the page put it', async () => {
      const t = await linkedPair();
      t.move(350);
      t.setB(3.6, 7);
      t.move(360);
      t.move(380);
      expect(t.data('b')?.start).toBeCloseTo(3.8);
      handler.cancel();
      expect(t.data('a')).toMatchObject({ start: 1, end: 3 });
      expect(t.data('b')).toMatchObject({ start: 3.6, end: 7 });
    });

    it('moved before the drag first carried it', async () => {
      const t = await linkedPair();
      t.setB(3.2, 5);
      t.move(320);
      t.move(350);
      expect(t.data('b')?.start).toBeCloseTo(3.5);
      handler.cancel();
      expect(t.data('b')).toMatchObject({ start: 3.2, end: 5 });
    });

    it('one edge changed: the other, which the drag had moved, goes back', async () => {
      const t = await linkedPair();
      t.move(350);
      t.element('b').end = 6;
      expect(t.data('b')).toMatchObject({ start: 3.5, end: 6 });
      handler.cancel();
      expect(t.data('b')).toMatchObject({ start: 3, end: 6 });
    });

    it('added by the page and then carried', async () => {
      const t = await linkedPair();
      t.setB(6, 7);
      const n = document.createElement('daw-annotation');
      n.id = 'n';
      n.setAttribute('start', '3.2');
      n.setAttribute('end', '5');
      t.track.insertBefore(n, t.element('b'));
      t.move(320);
      t.move(350);
      expect(t.data('n')?.start).toBeCloseTo(3.5);
      handler.cancel();
      expect(t.data('n')).toMatchObject({ start: 3.2, end: 5 });
    });

    it('in a list in beats', async () => {
      const t = await trackWithLane(
        '<daw-annotation id="a" start-beat="1" end-beat="3">A</daw-annotation>' +
          '<daw-annotation id="b" start-beat="3" end-beat="5">B</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      handler._onPointerMove(fakePointer(t.boundary('a'), 350));
      expect(t.data('b')).toMatchObject({ startBeat: 3.5, endBeat: 5 });
      Object.assign(t.element('b'), { startBeat: 6, endBeat: 7 });
      expect(t.data('b')).toMatchObject({ startBeat: 6, endBeat: 7 });
      handler.cancel();
      expect(t.data('a')).toMatchObject({ startBeat: 1, endBeat: 3 });
      expect(t.data('b')).toMatchObject({ startBeat: 6, endBeat: 7 });
    });
  });

  it('removing the dragged element during a drag ends it as a cancel', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350));
    expect(t.data('b')?.start).toBeCloseTo(3.5);
    t.element('a').remove();
    expect(t.track.annotations.map((a) => a.id)).toEqual(['b']); // the read flushes
    expect(handler.isActive).toBe(false);
    expect(t.data('b')).toMatchObject({ start: 3, end: 5 }); // put back
    handler._onPointerMove(fakePointer(t.boundary('a'), 380)); // ignored
    expect(t.data('b')).toMatchObject({ start: 3, end: 5 });
  });

  it('a removal in the same task as a move leaves the drag going: the move is written without it', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 250));
    expect(t.data('a')?.end).toBeCloseTo(2.5);
    t.element('b').remove();
    // No read in between: the move's own flush sees the removal.
    handler._onPointerMove(fakePointer(t.boundary('a'), 220));
    expect(handler.isActive).toBe(true);
    expect(t.track.annotations).toEqual([{ id: 'a', start: 1, end: 2.2, lines: ['A'] }]);
    handler._onPointerMove(fakePointer(t.boundary('a'), 480)); // past where b was
    expect(t.data('a')?.end).toBeCloseTo(4.8);
    handler.cancel();
    expect(t.track.annotations).toEqual([{ id: 'a', start: 1, end: 3, lines: ['A'] }]);
  });

  it('new times for the dragged annotation stay whatever cancels the drag in that task: Escape, or a new id (#960, #1099)', async () => {
    const results: Array<[number, number] | undefined> = [];
    for (const how of ['escape', 'rename']) {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
          '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
        [['a', 'end']]
      );
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      handler._onPointerMove(fakePointer(t.boundary('a'), 250));
      t.element('a').start = 1.5;
      if (how === 'escape') handler.cancel();
      else {
        t.element('a').id = 'z';
        handler._onPointerMove(fakePointer(t.boundary('a'), 220));
      }
      expect(handler.isActive).toBe(false);
      const a = t.data('a') ?? t.data('z');
      results.push(a && [a.start, a.end]);
      document.body.innerHTML = '';
    }
    expect(results).toEqual([
      [1.5, 3],
      [1.5, 3],
    ]);
  });

  it('a rename in the same task as a move leaves the drag going, and the move is written', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 250));
    t.element('b').id = 'z';
    handler._onPointerMove(fakePointer(t.boundary('a'), 220));
    expect(handler.isActive).toBe(true);
    expect(t.track.annotations).toEqual([
      { id: 'a', start: 1, end: 2.2, lines: ['A'] },
      { id: 'z', start: 4, end: 5, lines: ['B'] },
    ]);
  });

  it('moving the dragged element to another track cancels the drag; it moves with its pre-drag edges', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    document.body.appendChild(other);
    await flush();
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350));
    expect(t.data('b')?.start).toBeCloseTo(3.5);
    other.appendChild(t.element('a')); // taken over at once by the connected track
    expect(handler.isActive).toBe(false);
    expect(other.annotations).toEqual([{ id: 'a', start: 1, end: 3, lines: ['A'] }]);
    expect(t.track.annotations).toEqual([{ id: 'b', start: 3, end: 5, lines: ['B'] }]);
  });

  it('a rename of the dragged annotation during a drag cancels it', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 250));
    expect(t.data('a')?.end).toBeCloseTo(2.5);
    t.element('a').id = 'z';
    expect(t.track.annotations.map((a) => a.id)).toEqual(['z', 'b']); // the read flushes
    expect(handler.isActive).toBe(false);
    // The edge went back, under the new id.
    expect(t.data('z')).toMatchObject({ start: 1, end: 3 });
    handler._onPointerMove(fakePointer(t.boundary('a'), 270)); // ignored
    expect(t.data('z')).toMatchObject({ start: 1, end: 3 });
  });

  it('a rename of a touched neighbour during a drag: the drag goes on with it, and a cancel puts its edge back', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350)); // b's start carried to 3.5
    t.element('b').id = 'q';
    const edges = () => t.track.annotations.map((a) => [a.id, a.start, a.end]);
    expect(edges()).toEqual([
      ['a', 1, 3.5],
      ['q', 3.5, 5],
    ]);
    expect(handler.isActive).toBe(true);
    handler._onPointerMove(fakePointer(t.boundary('a'), 325));
    expect(edges()).toEqual([
      ['a', 1, 3.25],
      ['q', 3.25, 5],
    ]);
    // The playing mark's list, asked for twice with a rename between.
    const held = t.track.annotations;
    expect(handler.committed(t.track, held)[1]).toMatchObject({ id: 'q', start: 3 });
    // One who asks inside the commit of a rename does not fix the answer.
    const { store } = trackOwner(t.track) as unknown as { store: AnnotationStore };
    const stop = store.subscribe(() => void handler.committed(t.track, store.getAnnotations()));
    t.element('q').id = 'p';
    const named = trackOwner(t.track).list();
    expect(handler.committed(t.track, named)[1]).toMatchObject({ id: 'p', start: 3 });
    stop();
    t.element('p').id = 'r';
    handler.cancel(); // no read since the rename
    expect(edges()).toEqual([
      ['a', 1, 3],
      ['r', 3, 5],
    ]);
  });

  it('an id-only swap during a drag cancels it and puts every edge back', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350)); // a's end at 3.5
    const elA = t.element('a');
    const elB = t.element('b');
    elA.id = 'b';
    elB.id = 'a';
    // The swap renames the two annotations; the drag's edge goes back on the
    // annotation it moved (now called b), and nothing overlaps.
    expect(t.track.annotations).toEqual([
      { id: 'b', start: 1, end: 3, lines: ['A'] },
      { id: 'a', start: 4, end: 5, lines: ['B'] },
    ]);
    expect(handler.isActive).toBe(false);
    handler._onPointerMove(fakePointer(t.boundary('a'), 360)); // ignored
    expect(t.data('a')).toMatchObject({ start: 4, end: 5 });
    expect(t.data('b')).toMatchObject({ start: 1, end: 3 });
  });

  it('a touched neighbour moved to another track arrives with its pre-drag edge, and the drag goes on without it', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    document.body.appendChild(other);
    await flush();
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350)); // b's start carried to 3.5
    expect(t.data('b')?.start).toBeCloseTo(3.5);
    other.appendChild(t.element('b')); // taken over at once by the connected track
    expect(handler.isActive).toBe(true);
    const arrived = [{ id: 'b', start: 3, end: 5, lines: ['B'] }];
    expect(other.annotations).toEqual(arrived);
    expect(t.data('a')?.end).toBeCloseTo(3.5);
    handler._onPointerMove(fakePointer(t.boundary('a'), 450)); // past where b was
    expect(t.data('a')?.end).toBeCloseTo(4.5);
    handler.cancel();
    expect(other.annotations).toEqual(arrived);
    expect(t.track.annotations).toEqual([{ id: 'a', start: 1, end: 3, lines: ['A'] }]);
  });

  it('a touched neighbour taken out, read, then put in another track arrives with its pre-drag edge; back in its own it is carried still', async () => {
    for (const isElsewhere of [true, false]) {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
          '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      document.body.appendChild(other);
      await flush();
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      handler._onPointerMove(fakePointer(t.boundary('a'), 350));
      const b = t.element('b');
      b.remove();
      expect(t.track.annotations).toHaveLength(1); // the read takes the removal in
      const target = isElsewhere ? other : t.track;
      target.appendChild(b);
      b.end = 6; // a set while it waits lands on the values it enters with
      expect(target.annotations.find((a) => a.id === 'b')).toMatchObject({
        start: isElsewhere ? 3 : 3.5,
        end: 6,
      });
      handler.cancel();
      expect(target.annotations.find((a) => a.id === 'b')).toMatchObject({ start: 3, end: 6 });
      document.body.innerHTML = '';
    }
  });

  // #1099: as in React's boxes, whose store never holds a move before the release.
  describe('the page is never refused for a move that is not released', () => {
    const dragged = async (px: number) => {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="2">A</daw-annotation>' +
          '<daw-annotation id="b" start="2" end="4">B</daw-annotation>' +
          '<daw-annotation id="c" start="6" end="7">C</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      const move = (by: number) => handler._onPointerMove(fakePointer(t.boundary('a'), 300 + by));
      move(px);
      const release = () => handler._onPointerUp(fakePointer(t.boundary('a'), 300 + px));
      const times = () => t.track.annotations.map((a) => [a.id, a.start, a.end]);
      return { ...t, move, release, times };
    };
    const added = (track: Element, id: string, start: number, end: number) => {
      const el = document.createElement('daw-annotation');
      Object.assign(el, { id, start, end, textContent: id });
      track.appendChild(el);
      return el;
    };
    const C = ['c', 6, 7];

    describe.each([50, -50])('a carried neighbour whose element is replaced (%s px)', (px) => {
      describe.each(['one task', 'a read between', 'two tasks'])('in %s', (when) => {
        it('stays in the drag; a cancel gives it its own times', async () => {
          const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
          for (const end of ['release', 'cancel', 'move'] as const) {
            const t = await dragged(px);
            t.element('b').remove();
            if (when !== 'one task') expect(t.times()).toHaveLength(2);
            if (when === 'two tasks') await flush();
            added(t.track, 'b', 2, 4);
            const at = 2 + px / 100;
            expect(t.times()).toEqual([['a', 1, at], ['b', at, 4], C]);
            await flush();
            expect(handler.isActive).toBe(true);
            if (end === 'cancel') handler.cancel();
            if (end === 'move') t.move(px + 10);
            t.release();
            const left = { release: at, cancel: 2, move: at + 0.1 }[end];
            expect(t.times()).toEqual([
              ['a', 1, expect.closeTo(left)],
              ['b', expect.closeTo(left), 4],
              C,
            ]);
            document.body.innerHTML = '';
          }
          expect(warn).not.toHaveBeenCalled();
        });
      });
    });

    it.each(['an element', 'the edge of another'])(
      '%s under the drag: the moves give way, and the next one stops there',
      async (what) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        for (const hasMove of [false, true]) {
          const t = await dragged(450); // a 1-3.9, b 3.9-4
          expect(t.times()[1][1]).toBeCloseTo(3.9);
          t.element('b').remove();
          t.move(450); // a 1-6: up to c
          t.move(450);
          expect(t.times()[0][2]).toBeGreaterThan(5);
          if (what === 'an element') added(t.track, 'n', 3, 5);
          else t.element('c').start = 3;
          await flush();
          const other = what === 'an element' ? ['n', 3, 5] : ['c', 3, 7];
          expect(t.times().slice(0, 2)).toEqual([['a', 1, 2], other]);
          expect(handler.isActive).toBe(true);
          if (hasMove) t.move(300);
          t.release();
          expect(t.times()[0]).toEqual(['a', 1, hasMove ? 3 : 2]);
          document.body.innerHTML = '';
        }
        expect(warn).not.toHaveBeenCalled();
      }
    );

    it('new times for the dragged one that fit without its moves only: they stand, the drag is over', async () => {
      const t = await dragged(-50); // a 1-1.5, b 1.5-4
      Object.assign(t.element('a'), { start: 0.5, end: 1.8 }); // over b's start of the drag
      await flush();
      await flush(); // a refusal comes at the end of the task
      expect(handler.isActive).toBe(false);
      expect(t.times()).toEqual([['a', 0.5, 1.8], ['b', 2, 4], C]);
    });

    it('what breaks a rule without the moves too is refused, once', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await dragged(50);
      added(t.track, 'n', 1.2, 1.4);
      t.element('c').start = 1.5;
      await flush();
      await flush(); // a refusal comes at the end of the task
      expect(warn).toHaveBeenCalledTimes(2);
      expect(t.times()).toEqual([['a', 1, 2.5], ['b', 2.5, 4], C]);
      handler.cancel();
      expect(t.times()).toEqual([['a', 1, 2], ['b', 2, 4], C]);
    });

    it('what fits only where the drag made room enters, as before', async () => {
      const t = await dragged(-50);
      t.element('b').start = 1.9; // the page's edge now
      expect(t.data('b')?.start).toBe(1.9);
      added(t.track, 'n', 1.6, 1.8);
      expect(t.times()).toEqual([['a', 1, 1.5], ['n', 1.6, 1.8], ['b', 1.9, 4], C]);
      expect(handler.isActive).toBe(true);
    });

    it('a rename in the same change, a swap with a new element too: the drag has the new ids', async () => {
      const t = await dragged(50);
      t.element('b').id = 'z';
      added(t.track, 'b', 8, 9);
      expect(t.times()).toEqual([['a', 1, 2.5], ['z', 2.5, 4], C, ['b', 8, 9]]);
      handler.cancel();
      expect(t.times()).toEqual([['a', 1, 2], ['z', 2, 4], C, ['b', 8, 9]]);
    });

    it('a rename of the dragged one in the same change cancels the drag', async () => {
      const t = await dragged(50);
      t.element('a').id = 'z';
      added(t.track, 'a', 8, 9);
      expect(t.times()).toEqual([['z', 1, 2], ['b', 2, 4], C, ['a', 8, 9]]);
      expect(handler.isActive).toBe(false);
    });

    // A framework that renders the times back a move late: the drag ends there.
    it.each([
      ['right', [50, 60], ['a', 1, 2.5], ['b', 2.6, 4]],
      ['left', [-50, -60], ['a', 1, 1.5], ['b', 2, 4]],
    ] as const)('a late echo of the move before (%s) is a new time', async (_, [px, on], a, b) => {
      const t = await dragged(px);
      t.move(on);
      t.element('a').end = a[2];
      t.move(on + 10);
      expect(handler.isActive).toBe(false);
      expect(t.times()).toEqual([a, [b[0], expect.closeTo(b[1]), b[2]], C]);
    });

    it.each(['one task', 'two tasks'])(
      'a carried neighbour replaced at other times (%s) keeps them through a move and the release',
      async (when) => {
        const t = await dragged(-50); // a 1-1.5, b 1.5-4
        t.element('b').remove();
        if (when === 'two tasks') await flush();
        added(t.track, 'b', 8, 9);
        expect(t.times()).toEqual([['a', 1, 1.5], C, ['b', 8, 9]]);
        t.move(-60);
        t.release();
        expect(t.times()).toEqual([['a', 1, expect.closeTo(1.4)], C, ['b', 8, 9]]);
      }
    );

    // The set waits while the list has no room for it, and the drag's end makes it.
    it.each<[string, (a: HTMLElement) => void]>([
      ['is removed', (a) => a.remove()],
      ['gets another id', (a) => void (a.id = 'z')],
      ['gets other times', (a) => void ((a as unknown as { end: number }).end = 1.9)],
    ])('the dragged one %s and another takes the place it had', async (_, change) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await dragged(50);
      t.element('b').remove();
      t.move(60); // a 1-2.6
      change(t.element('a'));
      t.element('c').start = 2.2;
      await flush();
      await flush();
      expect(t.data('c')).toMatchObject({ start: 2.2, end: 7 });
      expect(handler.isActive).toBe(false);
      expect(warn).not.toHaveBeenCalled();
    });

    it('the dragged one moves to another track with an end set in the same task', async () => {
      const t = await dragged(50);
      const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      document.body.appendChild(other);
      const a = t.element('a');
      a.end = 4.5; // over b, in the track it leaves
      other.append(a);
      await flush();
      await flush();
      expect(other.annotations.map((x) => [x.start, x.end])).toEqual([[1, 4.5]]);
      expect(t.times()).toEqual([['b', 2, 4], C]);
    });

    it('an element enters where the drag made room, and stays there', async () => {
      const t = await dragged(-50);
      t.track.linkEndpoints = false;
      t.element('b').start = 3;
      expect(t.data('b')?.start).toBe(3); // the drag has a's end only: 2, now 1.5
      const n = added(t.track, 'n', 1.6, 1.8);
      expect(t.times()).toEqual([['a', 1, 1.5], ['n', 1.6, 1.8], ['b', 3, 4], C]);
      // Then a set that lands there, beside one that is refused everywhere.
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      n.start = 1.7;
      t.element('c').start = 3.5;
      expect(t.data('n')?.start).toBe(1.7);
      await flush();
      await flush();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('"c"');
      await flush();
    });

    it('an element enters where the drag made room beside another that leaves', async () => {
      const t = await dragged(-50);
      t.element('b').remove();
      added(t.track, 'n', 1.6, 1.8);
      expect(t.times()).toEqual([['a', 1, 1.5], ['n', 1.6, 1.8], C]);
    });

    it('a set that only fits without the moves lands also just before a write, with no warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await dragged(50);
      t.element('b').remove();
      t.move(300); // a 1-5
      t.element('c').start = 4;
      trackOwner(t.track).write((list) => list);
      expect(t.times()).toEqual([
        ['a', 1, 2],
        ['c', 4, 7],
      ]);
      expect(warn).not.toHaveBeenCalled();
    });

    it('markup and sets that change nothing write nothing', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const t = await dragged(50);
      const { store } = trackOwner(t.track) as unknown as { store: AnnotationStore };
      const told = vi.fn();
      store.subscribe(told);
      t.track.append(document.createElement('daw-annotation'), t.element('b'));
      t.track.lastElementChild!.previousElementSibling!.remove();
      expect(t.times()).toHaveLength(3);
      t.element('c').start = 1.5;
      await flush();
      await flush();
      expect(warn).toHaveBeenCalledTimes(1);
      expect(told).not.toHaveBeenCalled();
    });

    it('a swap of ids whose commit throws once is followed once', async () => {
      const t = await dragged(50);
      const { store } = trackOwner(t.track) as unknown as { store: AnnotationStore };
      const spy = vi.spyOn(store, 'update').mockImplementationOnce(() => {
        throw new Error('no');
      });
      const [b, c] = [t.element('b'), t.element('c')];
      b.id = 'c';
      c.id = 'b';
      added(t.track, 'n', 8, 9);
      expect(() => t.track.annotations).toThrow('no');
      spy.mockRestore();
      expect(t.times()).toEqual([
        ['a', 1, 2.5],
        ['c', 2.5, 4],
        ['b', 6, 7],
        ['n', 8, 9],
      ]);
      handler.cancel();
      expect(t.times()).toEqual([
        ['a', 1, 2],
        ['c', 2, 4],
        ['b', 6, 7],
        ['n', 8, 9],
      ]);
    });

    it('a commit that throws leaves the drag where it was', async () => {
      const t = await dragged(50);
      const { store } = trackOwner(t.track) as unknown as { store: AnnotationStore };
      const spy = vi.spyOn(store, 'update').mockImplementation(() => {
        throw new Error('no');
      });
      t.element('b').id = 'z';
      added(t.track, 'n', 8, 9);
      expect(() => t.track.annotations).toThrow('no');
      spy.mockRestore();
      expect(t.times()).toEqual([['a', 1, 2.5], ['z', 2.5, 4], C, ['n', 8, 9]]);
      handler.cancel();
      expect(t.times()).toEqual([['a', 1, 2], ['z', 2, 4], C, ['n', 8, 9]]);
    });
  });

  describe('the dragged element leaves, and the neighbour now belongs in its old place', () => {
    /** a is at 1-2.2 (1-3 before the drag), b at 2.2-5: the page had put it at 2.5-5. */
    const dragged = async () => {
      const t = await trackWithLane(
        '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
          '<daw-annotation id="b" start="4" end="5">B</daw-annotation>',
        [['a', 'end']]
      );
      t.track.linkEndpoints = true;
      const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      document.body.appendChild(other);
      await flush();
      handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
      handler._onPointerMove(fakePointer(t.boundary('a'), 200));
      t.element('b').start = 2.5;
      expect(t.data('b')?.start).toBe(2.5);
      handler._onPointerMove(fakePointer(t.boundary('a'), 270)); // carries b's start
      handler._onPointerMove(fakePointer(t.boundary('a'), 220));
      expect(t.data('b')?.start).toBeCloseTo(2.2);
      const startOfB = t.data('b')!.start;
      return { ...t, other, startOfB };
    };

    it.each([false, true])(
      'the neighbour goes back once it has left, with no warning (to another track: %s)',
      async (isMoved) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { other, startOfB, ...t } = await dragged();
        const a = t.element('a');
        if (isMoved) other.appendChild(a);
        else a.remove();
        expect(t.track.annotations).toEqual([{ id: 'b', start: 2.5, end: 5, lines: ['B'] }]);
        expect(handler.isActive).toBe(false);
        expect(other.annotations.map((x) => [x.start, x.end])).toEqual(isMoved ? [[1, 3]] : []);
        expect(warn).not.toHaveBeenCalled();
        // Nothing of the drag is left on the track: b moves with what the page sets.
        t.element('b').start = startOfB;
        expect(t.data('b')?.start).toBe(startOfB);
        await flush();
        other.replaceChildren(t.element('b'));
        expect(other.annotations.map((x) => x.start)).toEqual([startOfB]);
      }
    );

    it('under the id the neighbour got in the same task', async () => {
      const t = await dragged();
      t.element('b').id = 'z';
      t.element('a').remove();
      expect(t.track.annotations).toEqual([{ id: 'z', start: 2.5, end: 5, lines: ['B'] }]);
    });

    it('under the id of the one that left, which it got in the same task', async () => {
      const t = await dragged();
      const [a, b] = [t.element('a'), t.element('b')];
      a.remove();
      b.id = 'a';
      expect(t.track.annotations).toEqual([{ id: 'a', start: 2.5, end: 5, lines: ['B'] }]);
    });

    it('a removal that throws and does not come leaves nothing behind', async () => {
      const { startOfB, ...t } = await dragged();
      const { store } = trackOwner(t.track) as unknown as { store: AnnotationStore };
      const update = store.update.bind(store);
      const spy = vi.spyOn(store, 'update').mockImplementation((fn) =>
        update((list) => {
          const next = fn(list);
          if (next.length < list.length) throw new Error('no');
          return next;
        })
      );
      const a = t.element('a');
      a.remove();
      expect(() => t.track.annotations).toThrow('no');
      t.track.prepend(a);
      spy.mockRestore();
      await flush();
      expect(t.data('b')?.start).toBe(startOfB);
      a.remove();
      await flush();
      expect(t.track.annotations.map((x) => [x.id, x.start])).toEqual([['b', startOfB]]);
    });
  });

  it('an annotation that moves to another track after the drag keeps the edge the drag gave it', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start="1" end="3">A</daw-annotation>' +
        '<daw-annotation id="b" start="3" end="5">B</daw-annotation>',
      [['a', 'end']]
    );
    t.track.linkEndpoints = true;
    const other = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    document.body.appendChild(other);
    await flush();
    handler.onPointerDown(fakePointer(t.boundary('a'), 300), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 350));
    handler._onPointerUp(fakePointer(t.boundary('a'), 350));
    other.appendChild(t.element('b'));
    expect(other.annotations).toEqual([{ id: 'b', start: 3.5, end: 5, lines: ['B'] }]);
  });

  it('a write of the tempo sweep between a rename and its news does not end the drag: a cancel under the new id', async () => {
    const t = await trackWithLane(
      '<daw-annotation id="a" start-beat="1" end-beat="2" start="1" end="2">A</daw-annotation>',
      [['a', 'end']]
    );
    handler.onPointerDown(fakePointer(t.boundary('a'), 200), t.track);
    handler._onPointerMove(fakePointer(t.boundary('a'), 250));
    expect(t.data('a')?.endBeat).toBe(2.5);
    const owner = trackOwner(t.track);
    let isSwept = false;
    const { store } = owner as unknown as { store: AnnotationStore };
    const stop = store.subscribe(() => {
      if (isSwept) return;
      isSwept = true;
      const sweep = (list: readonly AnnotationData[]) => list.map((a) => ({ ...a, start: 1.001 }));
      owner.write(sweep, undefined, { userEdit: false });
    });
    t.element('a').id = 'z';
    expect(t.track.annotations).toHaveLength(1);
    stop();
    expect(isSwept).toBe(true);
    expect(handler.isActive).toBe(false);
    expect(t.data('z')).toMatchObject({ startBeat: 1, endBeat: 2 });
  });

  it('tick annotation drag edits ticks via beats-mode pixel math', async () => {
    Object.assign(host, BEATS);
    const beatTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    beatTrack.editable = true;
    beatTrack.innerHTML =
      '<daw-annotation id="ta" start-beat="0" end-beat="1" start="0" end="1">A</daw-annotation>';
    document.body.appendChild(beatTrack);
    await flush();
    const lane2 = document.createElement('div');
    lane2.innerHTML =
      '<div class="annotation-box" data-annotation-id="ta">' +
      '<div class="annotation-boundary" data-edge="end"></div></div>';
    document.body.appendChild(lane2);
    const boundary = lane2.querySelector('.annotation-boundary') as HTMLElement;
    boundary.setPointerCapture = vi.fn();
    boundary.releasePointerCapture = vi.fn();

    handler.onPointerDown(fakePointer(boundary, 96), beatTrack); // end at 960/10=96px
    handler._onPointerMove(fakePointer(boundary, 144)); // +48px × 10 = +480 ticks
    const el = beatTrack.querySelector('#ta') as HTMLElement & {
      endBeat: number | null;
      end: number;
    };
    expect(el.endBeat).toBe(1.5);
    expect(el.end).toBeCloseTo(1.5); // seconds cache re-derived
    handler._onPointerUp(fakePointer(boundary, 144));
    beatTrack.remove();
    lane2.remove();
  });

  describe('snap-to in both modes, with every value (#1139)', () => {
    it('a seconds edge snaps to a time unit (2.63 s to 2.6 s)', async () => {
      host.snapTo = 'decisecond';
      const lone = await trackWithLane(
        '<daw-annotation id="s" start="1" end="3">S</daw-annotation>',
        [['s', 'end']]
      );
      handler.onPointerDown(fakePointer(lone.boundary('s'), 300), lone.track);
      handler._onPointerMove(fakePointer(lone.boundary('s'), 263));
      expect(lone.data('s')?.end).toBeCloseTo(2.6, 12);
      handler._onPointerUp(fakePointer(lone.boundary('s'), 263));
    });

    it('a tick edge snaps to the beat in time mode (2.7 s to tick 2880)', async () => {
      host.snapTo = 'beat';
      const lone = await trackWithLane(
        '<daw-annotation id="t" start-beat="0" end-beat="1" start="0" end="1">T</daw-annotation>',
        [['t', 'end']]
      );
      handler.onPointerDown(fakePointer(lone.boundary('t'), 100), lone.track);
      handler._onPointerMove(fakePointer(lone.boundary('t'), 270));
      expect(lone.element('t').endBeat).toBe(3);
      handler._onPointerUp(fakePointer(lone.boundary('t'), 270));
    });

    it('a tick edge snaps to a time unit and lands on a whole tick (2.63 s to 2.6 s, tick 2496)', async () => {
      host.snapTo = 'decisecond';
      const lone = await trackWithLane(
        '<daw-annotation id="t" start-beat="0" end-beat="1" start="0" end="1">T</daw-annotation>',
        [['t', 'end']]
      );
      handler.onPointerDown(fakePointer(lone.boundary('t'), 100), lone.track);
      handler._onPointerMove(fakePointer(lone.boundary('t'), 263));
      expect(lone.element('t').endBeat).toBe(2.6);
      handler._onPointerUp(fakePointer(lone.boundary('t'), 263));
    });

    it.each([
      ['seconds', 'start="1" end="2.33"', 'start="2.33" end="4"'],
      ['beats', 'start-beat="1" end-beat="2.33"', 'start-beat="2.33" end-beat="4"'],
    ])(
      '%s: an edge off the grid stays there when the pointer is back at its press, a linked neighbour too (#1264)',
      async (_name, a, b) => {
        host.snapTo = 'second';
        const pair = await trackWithLane(
          `<daw-annotation id="p" ${a}>P</daw-annotation><daw-annotation id="q" ${b}>Q</daw-annotation>`,
          [['p', 'end']]
        );
        pair.track.linkEndpoints = true;
        const before = pair.track.annotations;
        handler.onPointerDown(fakePointer(pair.boundary('p'), 233), pair.track);
        handler._onPointerMove(fakePointer(pair.boundary('p'), 283));
        expect(pair.data('p')?.end).toBeCloseTo(3, 9);
        expect(pair.data('q')?.start).toBeCloseTo(3, 9);
        handler._onPointerMove(fakePointer(pair.boundary('p'), 233));
        expect(pair.track.annotations).toEqual(before);
        handler._onPointerUp(fakePointer(pair.boundary('p'), 233));
        expect(pair.track.annotations).toEqual(before);
      }
    );

    it('an unknown value moves the edge with the pointer', async () => {
      host.snapTo = 'nope' as SnapTo;
      const lone = await trackWithLane(
        '<daw-annotation id="s" start="1" end="3">S</daw-annotation>',
        [['s', 'end']]
      );
      handler.onPointerDown(fakePointer(lone.boundary('s'), 300), lone.track);
      handler._onPointerMove(fakePointer(lone.boundary('s'), 263));
      expect(lone.data('s')?.end).toBeCloseTo(2.63, 12);
      handler._onPointerUp(fakePointer(lone.boundary('s'), 263));
    });
  });

  it('snapTo snaps the dragged edge of a beat-based annotation to the grid', async () => {
    Object.assign(host, BEATS);
    host.snapTo = 'beat';
    const beatTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    beatTrack.editable = true;
    beatTrack.innerHTML =
      '<daw-annotation id="ta" start-beat="0" end-beat="1" start="0" end="1">A</daw-annotation>';
    document.body.appendChild(beatTrack);
    await flush();
    const lane2 = document.createElement('div');
    lane2.innerHTML =
      '<div class="annotation-box" data-annotation-id="ta">' +
      '<div class="annotation-boundary" data-edge="end"></div></div>';
    document.body.appendChild(lane2);
    const boundary = lane2.querySelector('.annotation-boundary') as HTMLElement;
    boundary.setPointerCapture = vi.fn();
    boundary.releasePointerCapture = vi.fn();

    handler.onPointerDown(fakePointer(boundary, 96), beatTrack);
    // 94 px of 10 ticks are 0.98 beats: from beat 1 to 1.98, and beat 2 is the
    // nearest line, which is neither the old end nor the end not snapped.
    handler._onPointerMove(fakePointer(boundary, 190));
    const el = beatTrack.querySelector('#ta') as HTMLElement & { endBeat: number | null };
    expect(el.endBeat).toBe(2);
    handler._onPointerUp(fakePointer(boundary, 190));
    beatTrack.remove();
    lane2.remove();
  });

  it('pointercancel restores the beats and the seconds', async () => {
    Object.assign(host, BEATS);
    const beatTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    beatTrack.editable = true;
    beatTrack.innerHTML =
      '<daw-annotation id="ta" start-beat="0" end-beat="1" start="0" end="1">A</daw-annotation>';
    document.body.appendChild(beatTrack);
    await flush();
    const lane2 = document.createElement('div');
    lane2.innerHTML =
      '<div class="annotation-box" data-annotation-id="ta">' +
      '<div class="annotation-boundary" data-edge="end"></div></div>';
    document.body.appendChild(lane2);
    const boundary = lane2.querySelector('.annotation-boundary') as HTMLElement;
    boundary.setPointerCapture = vi.fn();
    boundary.releasePointerCapture = vi.fn();

    handler.onPointerDown(fakePointer(boundary, 96), beatTrack);
    // 104 px of 10 ticks are 13/12 of a beat: beat 1 to 25/12 (snapTo off).
    handler._onPointerMove(fakePointer(boundary, 200));
    const el = beatTrack.querySelector('#ta') as HTMLElement & {
      endBeat: number | null;
      end: number;
    };
    // Interim assertion: the move must have actually changed the element —
    // otherwise the post-cancel "restoration" would pass vacuously.
    expect(el.endBeat).toBe(25 / 12);
    expect(el.end).toBeCloseTo(25 / 12);
    handler._onPointerCancel(fakePointer(boundary, 200));
    expect(el.endBeat).toBe(1);
    expect(el.end).toBeCloseTo(1);
    beatTrack.remove();
    lane2.remove();
  });
});
