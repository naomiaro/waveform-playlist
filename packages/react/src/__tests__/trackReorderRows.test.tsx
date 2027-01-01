// @vitest-environment jsdom
//
// The rows a track-reorder drag picks its place among, from the real controls
// column (#615): `TrackSlotWiring.measureRows` under a scale and in an iframe,
// the slides of the panels, and their order in the DOM. The rule and the frames
// of the drag: trackReorderDropPlace.test.tsx.
import './jsdom-polyfills'; // must be first
import React from 'react';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformViewOptions } from '../index';
import { WaveformTracks } from '../components/TrackRows';
import { useTimeline } from '../contexts/providerContexts';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';

const IDS = ['a', 'b', 'c', 'd'];
let trackIds: string[] = [];
let isReady = false;

const Probe: React.FC = () => {
  const timeline = useTimeline();
  trackIds = timeline.tracks.map(({ id }) => id);
  isReady = timeline.isReady;
  return null;
};

async function mount() {
  const manager = new DragDropManager();
  const adapter = makeFakeAdapter(48000, 'reorder');
  const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
  const view = (waveHeight?: number) => (
    <DragDropProvider manager={manager}>
      <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
        <Probe />
        <WaveformViewOptions waveHeight={waveHeight}>
          <WaveformRoot>
            <WaveformTrackControls>
              <TrackReorderGrip />
            </WaveformTrackControls>
            <WaveformTracks />
          </WaveformRoot>
        </WaveformViewOptions>
      </TestProvider>
    </DragDropProvider>
  );
  const { rerender } = render(view());
  await waitFor(() => expect(isReady).toBe(true));
  const sourceOf = (id: string) => reorderSources(manager, id)[0];
  await waitFor(() => expect(sourceOf('a')?.element).toBeTruthy());
  const slotOf = (id: string) => sourceOf(id).element as HTMLElement;
  const column = slotOf('a').parentElement!;
  /** The rows' height in the layout, which jsdom does not work out. */
  const rowHeight = parseFloat(getComputedStyle(slotOf('b')).top);
  return {
    manager,
    arrangement,
    column,
    slotOf,
    rowHeight,
    setWaveHeight: (height: number) => act(async () => rerender(view(height))),
    domOrder: () => IDS.map((_, i) => IDS.find((id) => column.children[i] === slotOf(id))),
    async drag(id: string, y: number) {
      await act(async () => {
        manager.actions.start({ source: sourceOf(id), coordinates: { x: 10, y } });
      });
      await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
    },
    moveTo: (y: number) => act(async () => manager.actions.move({ to: { x: 10, y } })),
    stop: () => act(async () => manager.actions.stop({ canceled: true })),
    drop: () => act(async () => manager.actions.stop()),
  };
}

/** The element's box in its viewport, and its height in the layout. */
function drawAt(el: Element, top: number, height: number, layoutHeight: number) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, top, 500, height));
  Object.defineProperty(el, 'offsetHeight', { value: layoutHeight, configurable: true });
  Object.defineProperty(el, 'offsetWidth', { value: 500, configurable: true });
}

beforeEach(() => {
  isReady = false;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  // What dnd-kit's drag asks for and jsdom lacks.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  document.getAnimations ??= () => [];
  document.elementFromPoint ??= () => null;
  Element.prototype.getAnimations ??= () => [];
  globalThis.IntersectionObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof IntersectionObserver;
});
afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('where the rows are, for a track-reorder drag (#615)', () => {
  /** The first y, from `top`, at which track a takes the next place, and the one after. */
  async function expectMiddles(
    { arrangement, manager, drag, moveTo, drop }: Awaited<ReturnType<typeof mount>>,
    top: number,
    row: number
  ) {
    /** Where track a lands when it is dropped at `y`; it is put back. */
    const dropIndex = async (y: number) => {
      await drag('a', top);
      await moveTo(y);
      await drop();
      const index = arrangement.getTracks().findIndex(({ id }) => id === 'a');
      if (index > 0) act(() => arrangement.undo());
      expect(arrangement.getTracks().map(({ id }) => id)).toEqual(IDS);
      await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
      return index;
    };
    expect(await dropIndex(top + row * 1.5 - 1)).toBe(0);
    expect(await dropIndex(top + row * 1.5)).toBe(1);
    expect(await dropIndex(top + row * 2.5 - 1)).toBe(1);
    expect(await dropIndex(top + row * 2.5)).toBe(2);
  }

  it('from the top of the column, wherever the page is scrolled to', async () => {
    const view = await mount();
    const { column, rowHeight } = view;
    expect(rowHeight).toBeGreaterThan(0);
    const total = rowHeight * IDS.length;
    drawAt(column, 300, total, total);
    await expectMiddles(view, 300, rowHeight);
    drawAt(column, -120, total, total);
    await expectMiddles(view, -120, rowHeight);
  });

  it.each([0.5, 1.5])('under a zoom or a scale of %s', async (scale) => {
    const view = await mount();
    const { column, rowHeight } = view;
    const total = rowHeight * IDS.length;
    drawAt(column, 300, total * scale, total);
    await expectMiddles(view, 300, rowHeight * scale);
  });

  it("in an iframe: dnd-kit's positions are counted in the page around it", async () => {
    const view = await mount();
    const { column, slotOf, rowHeight } = view;
    const frame = document.body.appendChild(document.createElement('iframe'));
    // What dnd-kit's drag asks this document for, as the page's above.
    frame.contentDocument!.getAnimations ??= () => [];
    frame.contentWindow!.matchMedia ??= window.matchMedia;
    // The slot as part of the iframe's document. Only as far as dnd-kit's
    // `getFrameTransform` looks: jsdom's documents have an `AbortSignal` each,
    // and dnd-kit's listeners do not take the other one's.
    Object.defineProperty(slotOf('a'), 'ownerDocument', { value: frame.contentDocument });
    const total = rowHeight * IDS.length;
    drawAt(column, 40, total, total);
    drawAt(frame, 250, 900, 900);
    await expectMiddles(view, 290, rowHeight);
    // The iframe drawn at half its size.
    vi.spyOn(frame, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 250, 250, 450));
    await expectMiddles(view, 270, rowHeight / 2);
    frame.remove();
  });
});

describe("the panels' slots during a track-reorder drag (#615)", () => {
  const topOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).top);
  const slides = (el: HTMLElement) => /\btop\b/.test(getComputedStyle(el).transition);

  it('stay in the order of the tracks in the DOM, also when a track is removed meanwhile', async () => {
    const { arrangement, column, slotOf, rowHeight, domOrder, drag, moveTo, stop } = await mount();
    const total = rowHeight * IDS.length;
    drawAt(column, 0, total, total);
    await drag('b', rowHeight * 1.5);
    await moveTo(rowHeight * 3.5);
    // Drawn at the last place, and not moved in the DOM.
    await waitFor(() => expect(topOf(slotOf('d'))).toBe(rowHeight * 2));
    expect(domOrder()).toEqual(IDS);

    act(() => arrangement.removeTrack('a'));
    await stop();
    await waitFor(() => expect(trackIds).toEqual(['b', 'c', 'd']));
    const names = [...column.querySelectorAll('[data-track-controls]')].map((el) =>
      el.getAttribute('data-track-controls')
    );
    expect(names).toEqual(['b', 'c', 'd']);
  });

  it('slide back after a cancel, except the one that was dragged', async () => {
    const { column, slotOf, rowHeight, drag, moveTo, stop } = await mount();
    const total = rowHeight * IDS.length;
    drawAt(column, 0, total, total);
    await drag('a', rowHeight / 2);
    await moveTo(rowHeight * 1.6);
    await waitFor(() => expect(topOf(slotOf('b'))).toBe(0));
    expect(slides(slotOf('b'))).toBe(true);
    await stop();
    await waitFor(() => expect(topOf(slotOf('b'))).toBe(rowHeight));
    expect([slides(slotOf('b')), slides(slotOf('a'))]).toEqual([true, false]);
    await waitFor(() => expect(slides(slotOf('b'))).toBe(false));
  });

  // dnd-kit copies the slot's transition when it lifts it (#796).
  it('a press ends the slide back, so that a lift after it finds no transition', async () => {
    const { column, slotOf, rowHeight, drag, moveTo, stop } = await mount();
    const total = rowHeight * IDS.length;
    drawAt(column, 0, total, total);
    await drag('a', rowHeight / 2);
    await moveTo(rowHeight * 1.6);
    await waitFor(() => expect(topOf(slotOf('b'))).toBe(0));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      await stop();
      expect(slides(slotOf('b'))).toBe(true);
      fireEvent.pointerDown(slotOf('b'));
      expect(slides(slotOf('b'))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('do not slide after a drop at another place', async () => {
    const { arrangement, column, slotOf, rowHeight, drag, moveTo, drop } = await mount();
    const total = rowHeight * IDS.length;
    drawAt(column, 0, total, total);
    await drag('a', rowHeight / 2);
    await moveTo(rowHeight * 1.6);
    await waitFor(() => expect(topOf(slotOf('b'))).toBe(0));
    await drop();
    expect(arrangement.getTracks().map(({ id }) => id)).toEqual(['b', 'a', 'c', 'd']);
    expect(IDS.map((id) => slides(slotOf(id)))).toEqual([false, false, false, false]);
  });
});

describe('the rows of a drag are the ones on the page now (#615)', () => {
  const topOf = (el: HTMLElement) => parseFloat(getComputedStyle(el).top);

  it('a second drag starts from the order the first one left', async () => {
    const { column, slotOf, rowHeight, drag, moveTo, drop, stop } = await mount();
    const total = rowHeight * IDS.length;
    drawAt(column, 0, total, total);
    await drag('a', rowHeight / 2);
    await moveTo(rowHeight * 3.6);
    await waitFor(() => expect(topOf(slotOf('d'))).toBe(rowHeight * 2));
    await drop();
    await waitFor(() => expect(trackIds).toEqual(['b', 'c', 'd', 'a']));

    // a, in the last row now, up past the middle of the third. From its first
    // place, the first row, the pointer has passed the second one only.
    await drag('a', rowHeight * 3.5);
    await moveTo(rowHeight * 2.4);
    await waitFor(() => expect(topOf(slotOf('d'))).toBe(rowHeight * 3));
    expect(['b', 'c'].map((id) => topOf(slotOf(id)))).toEqual([0, rowHeight]);
    await stop();
  });

  it('a drag after the rows have changed their height', async () => {
    const { column, slotOf, rowHeight, setWaveHeight, drag, moveTo, stop } = await mount();
    await setWaveHeight(300);
    const tall = topOf(slotOf('b'));
    expect(tall).toBeGreaterThan(rowHeight * 2);
    drawAt(column, 0, tall * IDS.length, tall * IDS.length);
    await drag('a', tall / 2);
    // Past the middle of b, and by the old heights past every row.
    await moveTo(tall * 1.6);
    await waitFor(() => expect(topOf(slotOf('b'))).toBe(0));
    expect(['c', 'd'].map((id) => topOf(slotOf(id)))).toEqual([tall * 2, tall * 3]);
    await stop();
  });
});
