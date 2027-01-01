// @vitest-environment jsdom
//
// Several reorder grips in one panel are handles of one slot: the one that is
// held says how the slot looks, whatever the others do (#615). Under the real
// ClipInteractionProvider and an app's own provider, with real dnd-kit drags.
import './jsdom-polyfills'; // must be first
import React, { StrictMode } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DragDropProvider, useDragDropManager } from '@dnd-kit/react';

const { columns } = vi.hoisted(() => ({ columns: [] as { draggedTrackId: string | null }[] }));
vi.mock('../components/FocusAfterTrackRemoval', async (importOriginal) => {
  const original = await importOriginal<typeof import('../components/FocusAfterTrackRemoval')>();
  return {
    ...original,
    createColumnFocus: () => {
      const column = original.createColumnFocus();
      columns.push(column);
      return column;
    },
  };
});

import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import { useTimeline } from '../contexts/providerContexts';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';

const IDS = ['a', 'b', 'c'];
type Wrapper = React.FC<React.PropsWithChildren>;
const Plain: Wrapper = ({ children }) => <DragDropProvider>{children}</DragDropProvider>;
type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let isReady = false;

const Probe: React.FC = () => {
  manager = useDragDropManager()!;
  isReady = useTimeline().isReady;
  return null;
};

beforeEach(() => {
  isReady = false;
  columns.length = 0;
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

describe.each<[string, React.ElementType, Wrapper]>([
  ['', React.Fragment, ClipInteractionProvider as Wrapper],
  [' in StrictMode', StrictMode, ClipInteractionProvider as Wrapper],
  [" under an app's provider", React.Fragment, Plain],
])('several grips in one panel%s (#615)', (_name, Mode, Provider) => {
  /** `grips`: the keys of the grips in every panel. */
  async function mount(grips: readonly string[]) {
    const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
    const adapter = makeFakeAdapter(48000, 'reorder');
    const page = (keys: readonly string[]) => (
      <Mode>
        <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
          <Provider>
            <Probe />
            <WaveformRoot>
              <WaveformTrackControls>
                {keys.map((key) => (
                  <TrackReorderGrip key={key} />
                ))}
              </WaveformTrackControls>
              <WaveformTracks />
            </WaveformRoot>
          </Provider>
        </TestProvider>
      </Mode>
    );
    const { rerender } = render(page(grips));
    await waitFor(() => expect(isReady).toBe(true));
    const handles = () =>
      document.querySelectorAll('[data-track-controls="a"] button[aria-label^="Drag to reorder"]');
    const sourceOf = (which: number) =>
      reorderSources(manager, 'a').find(({ handle }) => handle === handles()[which]);
    await waitFor(() => expect(sourceOf(grips.length - 1)?.element).toBeTruthy());
    return {
      order: () => arrangement.getTracks().map(({ id }) => id),
      show: (keys: readonly string[]) => act(async () => rerender(page(keys))),
      stop: (canceled: boolean) => act(async () => manager.actions.stop({ canceled })),
      /** Lifts track a with one of its grips and moves it past the others. */
      async drag(which: number) {
        const source = sourceOf(which)!;
        await act(async () => {
          manager.actions.start({ source, coordinates: { x: 10, y: 5 } });
        });
        await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
        await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
      },
    };
  }

  /** The slots that are drawn lifted, and the track the column takes for the dragged one. */
  const lifted = () => ({
    slots: IDS.filter((id) => {
      const slot = document.querySelector(`[data-track-controls="${id}"]`)!.parentElement!;
      return !['', 'none'].includes(getComputedStyle(slot).boxShadow);
    }),
    column: columns.map(({ draggedTrackId }) => draggedTrackId).filter((id) => id !== null),
  });
  const LIFTED = { slots: ['a'], column: ['a'] };
  const DOWN = { slots: [], column: [] };

  it.each([0, 1])('grip %s lifts the track and drops it', async (which) => {
    const { order, drag, stop } = await mount(['one', 'two']);
    expect(lifted()).toEqual(DOWN);
    await drag(which);
    expect(lifted()).toEqual(LIFTED);
    await stop(false);
    await waitFor(() => expect(order()).toEqual(['b', 'c', 'a']));
    await waitFor(() => expect(lifted()).toEqual(DOWN));
  });

  it.each([
    ['the first leaves', ['one', 'two'], 1, ['two']],
    ['the second leaves', ['one', 'two'], 0, ['one']],
    ['another arrives before it', ['two'], 0, ['one', 'two']],
    ['another arrives after it', ['one'], 0, ['one', 'two']],
  ])('%s: the slot of the held one stays lifted', async (_what, before, held, after) => {
    const { order, drag, show, stop } = await mount(before);
    await drag(held);
    await show(after);
    expect(manager.dragOperation.status.dragging).toBe(true);
    expect(lifted()).toEqual(LIFTED);
    await stop(true);
    await waitFor(() => expect(lifted()).toEqual(DOWN));
    expect(order()).toEqual(IDS);
  });

  it('the held one leaves: the slot is put down, and the other grip lifts it again', async () => {
    const { order, drag, show, stop } = await mount(['one', 'two']);
    await drag(0);
    await show(['two']);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    expect(lifted()).toEqual(DOWN);
    expect(order()).toEqual(IDS);
    await drag(0);
    expect(lifted()).toEqual(LIFTED);
    await stop(false);
    await waitFor(() => expect(order()).toEqual(['b', 'c', 'a']));
    await waitFor(() => expect(lifted()).toEqual(DOWN));
  });
});
