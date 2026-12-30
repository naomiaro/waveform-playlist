// @vitest-environment jsdom
//
// An annotation's edge held while the zoom changes, or let go where the page has
// hidden it, goes back as with Escape, as a held clip does (`dragOutdated.ts`), with
// the neighbour it carried. The same in a list in seconds and in one in beats.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import React, { use } from 'react';
import { beatsAxis, type AnnotationData } from '@waveform-playlist/core';
import { useZoom } from '../contexts/providerContexts';
import { inBeats, mountDragBench } from './helpers/annotationDragBench';

const inSeconds = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const LISTS = {
  seconds: [inSeconds('a', 1, 2), inSeconds('b', 2, 3)],
  beats: [inBeats('a', 1, 2), inBeats('b', 2, 3)],
};
const times = (list: readonly AnnotationData[]) => list.map((a) => [a.start, a.end]);

const never = new Promise<void>(() => {});
const Unfinished = () => {
  use(never);
  return null;
};
/** Keeps the render of the other zoom from finishing. */
const HoldsZoom: React.FC = () => (useZoom().samplesPerPixel === 960 ? <Unfinished /> : null);

afterEach(async () => {
  await act(async () => cleanup());
  document.body.innerHTML = '';
});

describe.each(['seconds', 'beats'] as const)('a held edge in a list in %s', (unit) => {
  describe.each([true, false])('(preview: %s)', (hasPreview) => {
    async function held(children?: React.ReactNode) {
      const bench = await mountDragBench({ list: LISTS[unit], hasPreview, children });
      const before = bench.store.getAnnotations();
      const edge = document.body.appendChild(document.createElement('div'));
      bench.start('a', 'end', edge);
      bench.move(50);
      expect(times(bench.shown())).toEqual([
        [1, 2.5],
        [2.5, 3],
      ]);
      const expectBack = () => {
        expect(bench.preview()).toBeNull();
        expect(bench.store.getAnnotations()).toEqual(before);
      };
      return { ...bench, edge, expectBack };
    }

    it('goes back when another zoom is drawn, and stays until the next press', async () => {
      const { editor, start, move, end, store, expectBack } = await held();
      await act(async () => editor().zoomOut());
      expectBack();
      move(80);
      expectBack();
      end(false);
      expectBack();
      // 50 px to a second now.
      start('a', 'end');
      move(25);
      end(false);
      expect(times(store.getAnnotations())[0]).toEqual([1, 2.5]);
    });

    it('goes back when even bars are drawn, and stays held when those are only made again', async () => {
      const { setTimelineAxis, start, move, end, store, expectBack } = await held();
      setTimelineAxis(beatsAxis);
      expectBack();
      end(false);
      start('a', 'end');
      move(25);
      setTimelineAxis({ ...beatsAxis });
      end(false);
      // A second is one beat, 50 px: the edge went half a second on.
      const [[from, to]] = times(store.getAnnotations());
      expect(from).toBe(1);
      expect(to).toBeCloseTo(2.5, 5);
    });

    it('goes back when it is let go before the other zoom is drawn', async () => {
      const { editor, end, expectBack } = await held(<HoldsZoom />);
      act(() => editor().zoomOut());
      end(false);
      expectBack();
    });

    it('writes no other move before the other zoom is drawn', async () => {
      const { editor, move, end, shown, expectBack } = await held(<HoldsZoom />);
      act(() => editor().zoomOut());
      const drawn = times(shown());
      move(90);
      expect(times(shown())).toEqual(drawn);
      end(false);
      expectBack();
    });

    it('goes back when it is let go where the page has hidden it', async () => {
      const { end, edge, expectBack } = await held();
      edge.checkVisibility = () => false;
      end(false);
      expectBack();
    });

    it('goes back when it is let go after it has left the page', async () => {
      const { end, edge, expectBack } = await held();
      edge.remove();
      end(false);
      expectBack();
    });

    it('goes back when `editable` is switched off, and stays until the next press', async () => {
      const { setEditable, start, move, end, store, expectBack } = await held();
      setEditable(false);
      expectBack();
      setEditable(true);
      move(80);
      end(false);
      expectBack();
      start('a', 'end');
      move(50);
      end(false);
      expect(times(store.getAnnotations())[0]).toEqual([1, 2.5]);
    });

    it.each(['move', 'release'])(
      'goes back at a %s once its own box is not editable, whatever the provider says',
      async (what) => {
        const { disable, move, end, expectBack } = await held();
        disable();
        if (what === 'move') move(80);
        else end(false);
        expectBack();
      }
    );

    it('goes back when another drag starts before its end, which goes on', async () => {
      const { start, move, end, store, expectBack } = await held();
      const stop = vi.fn();
      start('a', 'end', undefined, stop);
      expectBack();
      move(50);
      start('b', 'end', undefined, stop);
      expectBack();
      // dnd-kit has one drag, the new one by then.
      expect(stop).not.toHaveBeenCalled();
      move(50);
      end(false);
      expect(times(store.getAnnotations())[1]).toEqual([2, 3.5]);
    });

    it('is stored when it is let go on the screen', async () => {
      const { end, edge, store } = await held();
      edge.checkVisibility = () => true;
      end(false);
      expect(times(store.getAnnotations())[0]).toEqual([1, 2.5]);
    });
  });
});
