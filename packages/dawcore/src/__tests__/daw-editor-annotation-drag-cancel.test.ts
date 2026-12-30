/* eslint-disable @typescript-eslint/no-explicit-any */
// An annotation's edge held while the zoom changes or `editable` is switched off, or
// let go where the page has hidden it, goes back as with Escape, as a held clip does, with the neighbour it
// carried. The same in a list in seconds and in one in ticks.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { trackOwner } from '../annotations/track-annotations';
import { makeFakeAdapter, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';
import { evenBars, ticksZoom } from './helpers/even-bars';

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
    '<daw-annotation id="a" start-beat="1" end-beat="2"></daw-annotation>' +
    '<daw-annotation id="b" start-beat="2" end-beat="3"></daw-annotation>',
};

/** 100 px to a second in either mode; the end of `a` is held 50 px on. */
async function held(unit: keyof typeof LISTS, scaleMode: 'temporal' | 'beats') {
  const editor: any = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e: any) => {
      stubPeakPipeline(e);
      Object.assign(e, {
        ...(scaleMode === 'beats' ? evenBars(9.6) : { samplesPerPixel: 480 }),
        bpm: 60,
      });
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
  const send = (type: string, px: number, on = edge) =>
    on.dispatchEvent(
      new PointerEvent(type, {
        clientX: 200 + px,
        pointerId: 1,
        isPrimary: true,
        bubbles: true,
        composed: true,
      })
    );
  const press = (px: number, on = edge) => {
    send('pointerdown', 0, on);
    send('pointermove', px, on);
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
  return { editor, lane, box, edge, send, press, times, clicked, expectBack };
}

const ZOOMS = {
  temporal: { samplesPerPixel: 960 },
  beats: { samplesPerPixel: ticksZoom(19.2) },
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

  it('goes back when it is let go before the other zoom is drawn', async () => {
    const { editor, send, expectBack } = await held(unit, scaleMode);
    Object.assign(editor, ZOOMS[scaleMode]);
    send('pointerup', 50);
    expectBack();
  });

  it('is put back in one write when it is let go elsewhere before that zoom is drawn', async () => {
    const { editor, lane, send, expectBack } = await held(unit, scaleMode);
    Object.assign(editor, ZOOMS[scaleMode]);
    const write = vi.spyOn(trackOwner(lane), 'write');
    send('pointerup', 90);
    expectBack();
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('goes back when it is moved before the other zoom is drawn', async () => {
    const { editor, send, expectBack } = await held(unit, scaleMode);
    Object.assign(editor, ZOOMS[scaleMode]);
    send('pointermove', 60);
    await editor.updateComplete;
    expectBack();
  });

  it('goes back when `editable` is switched off, and stays until the next press', async () => {
    const { editor, lane, send, press, times, clicked, box, expectBack } = await held(
      unit,
      scaleMode
    );
    lane.removeAttribute('editable');
    await lane.updateComplete;
    await editor.updateComplete;
    expectBack();
    lane.editable = true;
    await lane.updateComplete;
    await editor.updateComplete;
    send('pointermove', 80);
    send('pointerup', 80);
    expectBack();
    box.dispatchEvent(new PointerEvent('click', { pointerType: 'mouse', bubbles: true }));
    expect(clicked).not.toHaveBeenCalled();
    const next = box.querySelector('.annotation-boundary[data-edge="end"]');
    press(50, next);
    send('pointerup', 50, next);
    expect(times()[0]).toEqual([1, 2.5]);
  });

  it('goes back when it is let go before `editable` off is drawn', async () => {
    const { lane, send, expectBack } = await held(unit, scaleMode);
    lane.editable = false;
    send('pointerup', 50);
    expectBack();
  });

  it('goes back when it is let go where the page has hidden it', async () => {
    const { edge, send, expectBack } = await held(unit, scaleMode);
    edge.checkVisibility = () => false;
    send('pointerup', 50);
    expectBack();
  });

  it('goes on through a zoom set to what it was', async () => {
    const { editor, send, times } = await held(unit, scaleMode);
    editor.samplesPerPixel = scaleMode === 'beats' ? ticksZoom(9.6) : 480;
    await editor.updateComplete;
    send('pointerup', 50);
    expect(times()[0]).toEqual([1, 2.5]);
  });
});
