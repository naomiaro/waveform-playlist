/**
 * A drag ends where the pointer is let go: a release with no move before it at
 * its position is one last move, for all that is dragged with `listenForPress`.
 */
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';
import { DRAG_THRESHOLD, TOUCH_HOLD_DELAY } from '@waveform-playlist/core';
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  stubTrackRowRects,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
});
afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

/** 100 px to a second. */
async function setup(): Promise<Any> {
  stubFetch({ '/a.wav': 'ok' });
  stubTrackRowRects();
  const editor = (await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      for (const name of ['interactive-clips', 'clip-headers', 'track-reordering']) {
        e.setAttribute(name, '');
      }
      e.setAttribute('touch-optimized', '');
      e.setAttribute('samples-per-pixel', '480');
    },
    html:
      '<daw-track id="t" name="T"><daw-audio-clip src="/a.wav" start="1" duration="1"></daw-audio-clip></daw-track>' +
      '<daw-track id="u" name="U" kind="midi"></daw-track><daw-track id="v" name="V" kind="midi"></daw-track>' +
      '<daw-annotation-track editable><daw-annotation id="n" start="1" end="3">N</daw-annotation></daw-annotation-track>',
  })) as Any;
  await settle(editor);
  await editor.updateComplete;
  // Room for a selection: happy-dom lays nothing out.
  const timeline = editor.shadowRoot.querySelector('.timeline');
  timeline.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1000, height: 200 }) as DOMRect;
  return editor;
}

const pointer = (type: string, at: number, init: PointerEventInit = {}) =>
  new PointerEvent(type, {
    clientX: 100 + at,
    clientY: 10 + at,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    button: 0,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });

const inEditor = (editor: Any, selector: string) => editor.shadowRoot.querySelector(selector);
const clip = (editor: Any) => editor._arrangement.getTracks()[0].clips[0];

const DRAGS = [
  {
    name: 'a clip',
    element: (e: Any) => inEditor(e, '.clip-header'),
    read: (e: Any) => clip(e).start,
    from: 1,
    to: 1.6,
  },
  {
    name: "a clip's edge",
    element: (e: Any) => inEditor(e, '.clip-boundary[data-boundary-edge="left"]'),
    read: (e: Any) => clip(e).offset,
    from: 0,
    to: 0.6,
  },
  {
    name: "an annotation's edge",
    element: (e: Any) => inEditor(e, '.annotation-boundary[data-edge="end"]'),
    read: (e: Any) => e.querySelector('daw-annotation-track').annotations[0].end,
    from: 3,
    to: 3.6,
  },
  {
    name: 'a track',
    element: (e: Any) =>
      inEditor(e, 'daw-track-controls')
        .shadowRoot.querySelector('daw-track-grip')
        .shadowRoot.querySelector('button'),
    read: (e: Any) => e._arrangement.getTracks().findIndex((t: Any) => t.name === 'T'),
    from: 0,
    to: 1,
  },
  {
    name: 'a selection',
    element: (e: Any) => inEditor(e, '.timeline'),
    read: (e: Any) => (e.selection ? e.selection.end : 0),
    from: 0,
    to: 1.6,
  },
];

describe.each(DRAGS)('$name, let go', ({ name, element, read, from, to }) => {
  it.each([
    ['with no move there', [10]],
    ['with no move at all', []],
    ['after a move there', [10, 60]],
  ])('%s: ends there', async (_name, moves) => {
    const editor = await setup();
    const target = element(editor);
    expect(read(editor)).toBe(from);
    target.dispatchEvent(pointer('pointerdown', 0));
    for (const at of moves) target.dispatchEvent(pointer('pointermove', at));
    target.dispatchEvent(pointer('pointerup', 60));
    await tick(2);
    expect(read(editor)).toBeCloseTo(to, 9);
  });

  it('up to the threshold: is a click', async () => {
    const editor = await setup();
    const target = element(editor);
    target.dispatchEvent(pointer('pointerdown', 0));
    target.dispatchEvent(pointer('pointerup', DRAG_THRESHOLD));
    await tick(2);
    expect(read(editor)).toBe(from);
  });

  it.each([
    ['a pointercancel', (t: Any) => t.dispatchEvent(pointer('pointercancel', 60))],
    [
      'Escape',
      () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
    ],
  ])('%s takes no position', async (how, end) => {
    const editor = await setup();
    const target = element(editor);
    target.dispatchEvent(pointer('pointerdown', 0));
    target.dispatchEvent(pointer('pointermove', 20));
    end(target);
    target.dispatchEvent(pointer('pointerup', 60));
    await tick(2);
    // A selection has no Escape; the rest go back.
    if (name !== 'a selection' || how !== 'Escape') expect(read(editor)).toBe(from);
  });
});

describe('a finger that held, lifted with no move', () => {
  it.each(DRAGS.slice(0, 4))('$name: past the threshold only', async ({ element, read, from }) => {
    const editor = await setup();
    const target = element(editor);
    const touch = { pointerType: 'touch' };
    const holdAndLift = (at: number, ms: number) => {
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown', 0, touch));
      vi.advanceTimersByTime(ms);
      target.dispatchEvent(pointer('pointerup', at, touch));
      vi.useRealTimers();
    };
    // A tap, whatever way it slipped.
    holdAndLift(60, TOUCH_HOLD_DELAY - 1);
    holdAndLift(DRAG_THRESHOLD, TOUCH_HOLD_DELAY);
    await tick(2);
    expect(read(editor)).toBe(from);
    holdAndLift(60, TOUCH_HOLD_DELAY);
    await tick(2);
    expect(read(editor)).not.toBe(from);
  });
});
