/**
 * `<daw-editor touch-optimized>` (#1264): a finger holds for core's
 * TOUCH_HOLD_DELAY, within TOUCH_HOLD_TOLERANCE, before it drags a clip, a
 * trim handle, an annotation's edge or a grip; a mouse does not wait. The
 * browser's part (what scrolls before the hold is over) is in
 * `e2e/timeline-press-and-drag.spec.ts`.
 */
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import { DRAG_THRESHOLD, TOUCH_HOLD_DELAY, TOUCH_HOLD_TOLERANCE } from '@waveform-playlist/core';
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
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-annotation-track');
  await import('../elements/daw-annotation');
  await import('../elements/daw-track-grip');
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

async function setup(attrs: string[] = ['touch-optimized']): Promise<Any> {
  stubFetch({ '/a.wav': 'ok' });
  stubTrackRowRects();
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
  const editor = (await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      for (const name of ['interactive-clips', 'clip-headers', 'track-reordering', ...attrs]) {
        e.setAttribute(name, '');
      }
      e.setAttribute('samples-per-pixel', '1024');
    },
    html:
      '<daw-track id="t" name="T"><daw-audio-clip src="/a.wav" start="0" duration="1"></daw-audio-clip></daw-track>' +
      '<daw-track id="u" name="U" kind="midi"></daw-track>' +
      '<daw-annotation-track editable><daw-annotation id="n" start="1" end="3">N</daw-annotation></daw-annotation-track>',
  })) as Any;
  await settle(editor);
  await editor.updateComplete;
  return editor;
}

const inEditor = (editor: Any, selector: string): HTMLElement =>
  editor.shadowRoot.querySelector(selector);

const pointer = (type: string, x = 0, y = 0, pointerType = 'touch') =>
  new PointerEvent(type, {
    clientX: 100 + x,
    clientY: 100 + y,
    pointerId: 1,
    pointerType,
    isPrimary: true,
    button: 0,
    bubbles: true,
    composed: true,
    cancelable: true,
  });

interface Part {
  name: string;
  /** The element the finger presses. */
  element: (editor: Any) => HTMLElement;
  /** True while its drag is in progress. */
  isDragging: (editor: Any) => boolean;
}

const PARTS: Part[] = [
  {
    name: 'a clip header',
    element: (e) => inEditor(e, '.clip-header'),
    isDragging: (e) => e._clipPointer.isDragging,
  },
  {
    name: 'a trim handle',
    element: (e) => inEditor(e, '.clip-boundary[data-boundary-edge="right"]'),
    isDragging: (e) => e._clipPointer.isDragging,
  },
  {
    name: "an annotation's edge",
    element: (e) => inEditor(e, '.annotation-boundary[data-edge="end"]'),
    isDragging: (e) => e._annotationDrag.isDragging,
  },
  {
    name: 'a grip',
    element: (e) =>
      inEditor(e, 'daw-track-controls')
        .shadowRoot!.querySelector('daw-track-grip')!
        .shadowRoot!.querySelector('button')!,
    isDragging: (e) => e._trackReorderDrag.isActive,
  },
];

describe('<daw-editor touch-optimized>', () => {
  it('is off by default, is not reflected, and follows its attribute', async () => {
    const editor = await setup([]);
    expect(editor.touchOptimized).toBe(false);
    for (const part of PARTS) expect(part.element(editor).dataset.touchHold).toBeUndefined();

    editor.touchOptimized = true;
    await tick(2);
    expect(editor.hasAttribute('touch-optimized')).toBe(false);
    for (const part of PARTS) expect(part.element(editor).dataset.touchHold).toBe('');

    editor.setAttribute('touch-optimized', '');
    editor.removeAttribute('touch-optimized');
    await tick(2);
    expect(editor.touchOptimized).toBe(false);
    for (const part of PARTS) expect(part.element(editor).dataset.touchHold).toBeUndefined();
  });

  it('gives a header no hold while its clips do not drag', async () => {
    const editor = await setup();
    editor.interactiveClips = false;
    await editor.updateComplete;
    expect(inEditor(editor, '.clip-header').dataset.touchHold).toBeUndefined();
  });

  describe.each(PARTS)('$name', ({ element, isDragging }) => {
    it('a finger drags it once it has held, not before', async () => {
      const editor = await setup();
      const target = element(editor);
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown'));
      target.dispatchEvent(pointer('pointermove', TOUCH_HOLD_TOLERANCE));
      // A grip counts this way.
      target.dispatchEvent(pointer('pointermove', 0, TOUCH_HOLD_TOLERANCE));
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY - 1);
      expect(isDragging(editor)).toBe(false);
      vi.advanceTimersByTime(1);
      expect(isDragging(editor)).toBe(true);
      // The tolerance is the hold's: the drag goes as far as it likes.
      target.dispatchEvent(pointer('pointermove', 30, 30));
      expect(isDragging(editor)).toBe(true);
      target.dispatchEvent(pointer('pointerup', 30, 30));
      expect(isDragging(editor)).toBe(false);
    });

    it.each([
      [
        'moves too far',
        (target: HTMLElement) => target.dispatchEvent(pointer('pointermove', 4, 4)),
      ],
      ['is lifted', (target: HTMLElement) => target.dispatchEvent(pointer('pointerup'))],
      ['is taken by a scroll', (t: HTMLElement) => t.dispatchEvent(pointer('pointercancel'))],
      [
        'presses in an editor taken off the page',
        (_t: HTMLElement, editor: Any) => editor.remove(),
      ],
    ])('no drag starts once the finger %s', async (_name, act) => {
      const editor = await setup();
      const target = element(editor);
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown'));
      act(target, editor);
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY * 2);
      expect(isDragging(editor)).toBe(false);
      target.dispatchEvent(pointer('pointermove', 60));
      expect(isDragging(editor)).toBe(false);
    });

    it('its touch moves scroll until it is dragged, and not from then on', async () => {
      const editor = await setup();
      const target = element(editor);
      const touchMove = () => {
        const e = new Event('touchmove', { bubbles: true, cancelable: true, composed: true });
        target.dispatchEvent(e);
        return e.defaultPrevented;
      };
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown'));
      expect(touchMove()).toBe(false);
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
      expect(touchMove()).toBe(true);
      target.dispatchEvent(pointer('pointerup'));
      expect(touchMove()).toBe(false);
    });

    it('a mouse does not wait, and without the attribute a finger does not', async () => {
      const editor = await setup();
      const target = element(editor);
      target.dispatchEvent(pointer('pointerdown', 0, 0, 'mouse'));
      target.dispatchEvent(pointer('pointermove', 10, 10, 'mouse'));
      expect(isDragging(editor)).toBe(true);
      target.dispatchEvent(pointer('pointercancel', 0, 0, 'mouse'));

      editor.touchOptimized = false;
      await editor.updateComplete;
      target.dispatchEvent(pointer('pointerdown'));
      target.dispatchEvent(pointer('pointermove', 10, 10));
      expect(isDragging(editor)).toBe(true);
    });
  });

  it('a held clip follows the finger from its press once past the drag threshold, and its track is selected at the hold', async () => {
    const editor = await setup();
    const header = inEditor(editor, '.clip-header');
    const { start } = editor._arrangement.getTracks()[0].clips[0];
    vi.useFakeTimers();
    header.dispatchEvent(pointer('pointerdown'));
    vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
    expect(editor.selectedTrackId).toBe(editor.tracks[0]?.id ?? editor.querySelector('#t').trackId);
    header.dispatchEvent(pointer('pointermove', 4));
    // Back under the threshold: a drag stays one.
    header.dispatchEvent(pointer('pointermove', 2));
    header.dispatchEvent(pointer('pointerup', 2));
    expect(editor._arrangement.getTracks()[0].clips[0].start - start).toBeCloseTo(2048 / 48000, 9);
  });

  describe('a finger that has held moves nothing up to the drag threshold', () => {
    /** What a move would change, for a part of PARTS. */
    const placeOf = (editor: Any) =>
      JSON.stringify([
        inEditor(editor, '.clip-container').style.cssText,
        editor.querySelector('daw-annotation-track').annotations,
        [...editor.shadowRoot.querySelectorAll('.controls-row')].map(
          (row: HTMLElement) => row.style.transform
        ),
      ]);

    it.each(PARTS)('$name', async ({ name, element }) => {
      const editor = await setup();
      // Off the snap grid, where one pixel would jump.
      editor._arrangement.moveClip(editor._arrangement.getTracks()[0].clips[0].id, 0.3);
      editor.querySelector('daw-annotation').end = 3.3;
      editor.snapTo = 'second';
      await editor.updateComplete;
      await tick(2);
      const { tracksVersion } = editor._arrangement;
      const events: string[] = [];
      for (const name of ['daw-clip-move', 'daw-clip-trim', 'daw-seek', 'daw-selection']) {
        editor.addEventListener(name, () => events.push(name));
      }
      const target = element(editor);
      const before = placeOf(editor);
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown'));
      // It drifts during the hold: the next pixel is no move either.
      target.dispatchEvent(pointer('pointermove', 3, 3));
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
      for (const px of [4, -DRAG_THRESHOLD, 0, DRAG_THRESHOLD]) {
        target.dispatchEvent(pointer('pointermove', px, px));
        expect(placeOf(editor)).toBe(before);
      }
      // The other way does not count, as for a mouse.
      const across = name === 'a grip' ? ([40, 2] as const) : ([2, 40] as const);
      target.dispatchEvent(pointer('pointermove', ...across));
      expect(placeOf(editor)).toBe(before);
      target.dispatchEvent(pointer('pointerup', DRAG_THRESHOLD, DRAG_THRESHOLD));
      expect(placeOf(editor)).toBe(before);
      expect(editor._arrangement.tracksVersion).toBe(tracksVersion);
      expect(events).toEqual([]);

      target.dispatchEvent(pointer('pointerdown'));
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
      target.dispatchEvent(pointer('pointermove', DRAG_THRESHOLD + 1, DRAG_THRESHOLD + 1));
      expect(placeOf(editor)).not.toBe(before);
      target.dispatchEvent(pointer('pointercancel'));
    });
  });

  it('a clip that was held and not moved is where it was, with no undo step', async () => {
    const editor = await setup();
    // Off the snap grid: a hold alone must not snap it.
    editor._arrangement.moveClip(editor._arrangement.getTracks()[0].clips[0].id, 0.3);
    editor.snapTo = 'second';
    await editor.updateComplete;
    const version = editor._arrangement.tracksVersion;
    const header = inEditor(editor, '.clip-header');
    vi.useFakeTimers();
    header.dispatchEvent(pointer('pointerdown'));
    vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
    // Nor out and back: the pointer is where it pressed.
    header.dispatchEvent(pointer('pointermove', 20));
    header.dispatchEvent(pointer('pointermove', 0));
    header.dispatchEvent(pointer('pointerup'));
    expect(editor._arrangement.tracksVersion).toBe(version);
  });

  it('Escape ends the drag of a held clip', async () => {
    const editor = await setup();
    const header = inEditor(editor, '.clip-header');
    vi.useFakeTimers();
    header.dispatchEvent(pointer('pointerdown'));
    vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(editor._clipPointer.isDragging).toBe(false);
  });

  it('a grip taken off the page, or reordering turned off, ends the hold', async () => {
    for (const end of [
      (grip: HTMLElement) => grip.remove(),
      (_grip: HTMLElement, editor: Any) => (editor.trackReordering = false),
    ]) {
      const editor = await setup();
      const target = PARTS[3].element(editor);
      vi.useFakeTimers();
      target.dispatchEvent(pointer('pointerdown'));
      end((target.getRootNode() as ShadowRoot).host as HTMLElement, editor);
      vi.advanceTimersByTime(TOUCH_HOLD_DELAY);
      expect(editor._trackReorderDrag.isActive).toBe(false);
      vi.useRealTimers();
      editor.remove();
    }
  });
});
