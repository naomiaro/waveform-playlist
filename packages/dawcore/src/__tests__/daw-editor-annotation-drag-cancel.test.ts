/* eslint-disable @typescript-eslint/no-explicit-any */
// An annotation's edge held while the zoom changes, or let go where the page has
// hidden it, goes back as with Escape, as a held clip does, with the neighbour it
// carried. The same in a list in seconds and in one in ticks.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // fabricated pointer capture
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const LISTS = {
  seconds:
    '<daw-annotation id="a" start="1" end="2"></daw-annotation>' +
    '<daw-annotation id="b" start="2" end="3"></daw-annotation>',
  // 60 bpm.
  ticks:
    '<daw-annotation id="a" start-tick="960" end-tick="1920"></daw-annotation>' +
    '<daw-annotation id="b" start-tick="1920" end-tick="2880"></daw-annotation>',
};

/** 100 px to a second in either mode; the end of `a` is held 50 px on. */
async function held(unit: keyof typeof LISTS, scaleMode: 'temporal' | 'beats') {
  const editor: any = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e: any) => {
      stubPeakPipeline(e);
      Object.assign(e, { scaleMode, bpm: 60, samplesPerPixel: 480, ticksPerPixel: 9.6 });
    },
  });
  const lane: any = document.createElement('daw-annotation-track');
  Object.assign(lane, { editable: true, linkEndpoints: true, innerHTML: LISTS[unit] });
  editor.appendChild(lane);
  await tick(3);
  await editor.updateComplete;
  const before = lane.annotations;
  const times = () => lane.annotations.map((a: any) => [a.start, a.end]);
  expect(times()).toEqual([
    [1, 2],
    [2, 3],
  ]);
  const box = editor.shadowRoot.querySelector('.annotation-box[data-annotation-id="a"]');
  const edge = box.querySelector('.annotation-boundary[data-edge="end"]');
  const send = (type: string, px: number) =>
    edge.dispatchEvent(
      new PointerEvent(type, {
        clientX: 200 + px,
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
        composed: true,
      })
    );
  const press = (px: number) => {
    send('pointerdown', 0);
    send('pointermove', px);
  };
  const clicked = vi.spyOn(lane, '_selectAndPlay');
  press(50);
  expect(times()).toEqual([
    [1, 2.5],
    [2.5, 3],
  ]);
  const expectBack = () => {
    expect(lane.annotations).toEqual(before);
    expect(editor._annotationDrag.isActive).toBe(false);
  };
  return { editor, box, send, press, times, clicked, expectBack };
}

const ZOOMS = {
  temporal: { samplesPerPixel: 960 },
  beats: { ticksPerPixel: 19.2 },
};

describe.each([
  ['seconds', 'temporal'],
  ['seconds', 'beats'],
  ['ticks', 'temporal'],
  ['ticks', 'beats'],
] as const)('a held edge in a list in %s (%s)', (unit, scaleMode) => {
  it('goes back when another zoom is drawn, and stays until the next press', async () => {
    const { editor, box, send, press, times, clicked, expectBack } = await held(unit, scaleMode);
    Object.assign(editor, ZOOMS[scaleMode]);
    await editor.updateComplete;
    expectBack();
    // Drawn there in the same update.
    expect([box.style.left, box.style.width]).toEqual(['50px', '50px']);
    send('pointermove', 80);
    send('pointerup', 80);
    expectBack();
    box.dispatchEvent(new PointerEvent('click', { pointerType: 'mouse', bubbles: true }));
    expect(clicked).not.toHaveBeenCalled();
    // 50 px to a second now.
    press(25);
    send('pointerup', 25);
    expect(times()[0]).toEqual([1, 2.5]);
  });

  it.each(['pointermove', 'pointerup'])(
    'goes back at a %s before the other zoom is drawn',
    async (type) => {
      const { editor, send, expectBack } = await held(unit, scaleMode);
      Object.assign(editor, ZOOMS[scaleMode]);
      send(type, 60);
      expectBack();
    }
  );

  it('goes back when it is let go where the page has hidden it', async () => {
    const { box, send, expectBack } = await held(unit, scaleMode);
    box.checkVisibility = () => false;
    send('pointerup', 50);
    expectBack();
  });

  it('goes on through a zoom set to what it was', async () => {
    const { editor, send, times } = await held(unit, scaleMode);
    Object.assign(editor, { samplesPerPixel: 480, ticksPerPixel: 9.6 });
    await editor.updateComplete;
    send('pointerup', 50);
    expect(times()[0]).toEqual([1, 2.5]);
  });
});
