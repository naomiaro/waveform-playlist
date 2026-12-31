// @vitest-environment jsdom
//
// A reorder handle that leaves the page during its drag cancels it, as a grip
// of `<daw-editor>` does (#615): under the real ClipInteractionProvider, with a
// real dnd-kit drag.
import './jsdom-polyfills'; // must be first
import React, { Activity, useState } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDragDropManager } from '@dnd-kit/react';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import { useTrack } from '../components/trackContext';
import { useTimeline, useTrackReorderPreview } from '../contexts/providerContexts';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';

const IDS = ['a', 'b', 'c'];
type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let isReady = false;
let preview: unknown;

const Probe: React.FC = () => {
  manager = useDragDropManager()!;
  isReady = useTimeline().isReady;
  preview = useTrackReorderPreview().trackDragPreview;
  return null;
};

/** The grip of every track but `without`. */
const Grip: React.FC<{ without?: string }> = ({ without }) =>
  useTrack().id === without ? null : <TrackReorderGrip />;

interface Shown {
  without?: string;
  hidden?: boolean;
}

let hide: () => void;

/** Hidden by the page, or from outside a render of the page with `hide()`. */
const Hideable: React.FC<{ hidden?: boolean; children: React.ReactNode }> = (props) => {
  const [isHidden, setHidden] = useState(false);
  hide = () => setHidden(true);
  return (
    <Activity mode={props.hidden || isHidden ? 'hidden' : 'visible'}>{props.children}</Activity>
  );
};

async function dragA() {
  const adapter = makeFakeAdapter(48000, 'reorder');
  const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
  const page = ({ without, hidden }: Shown) => (
    <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
      <Hideable hidden={hidden}>
        <ClipInteractionProvider>
          <Probe />
          <WaveformRoot>
            <WaveformTrackControls>
              <Grip without={without} />
            </WaveformTrackControls>
            <WaveformTracks />
          </WaveformRoot>
        </ClipInteractionProvider>
      </Hideable>
    </TestProvider>
  );
  const view = render(page({}));
  await waitFor(() => expect(isReady).toBe(true));
  const source = () => reorderSources(manager, 'a')[0];
  await waitFor(() => expect(source()?.element).toBeTruthy());
  await act(async () => {
    manager.actions.start({ source: source(), coordinates: { x: 10, y: 5 } });
  });
  await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
  await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
  await waitFor(() => expect(preview).toEqual({ trackId: 'a', toIndex: 2 }));
  const ends: boolean[] = [];
  manager.monitor.addEventListener('dragend', ({ canceled }) => void ends.push(canceled));
  return {
    arrangement,
    ends,
    order: () => arrangement.getTracks().map(({ id }) => id),
    show: (shown: Shown) => act(async () => view.rerender(page(shown))),
    release: () => act(async () => manager.actions.stop()),
  };
}

beforeEach(() => {
  isReady = false;
  preview = undefined;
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

describe('a reorder handle that leaves the page during its drag (#615)', () => {
  it.each([
    ['is taken out', { without: 'a' }],
    ['is hidden by React with its provider', { hidden: true }],
  ])('cancels the drag when it %s', async (_how, shown) => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { arrangement, ends, order, show, release } = await dragA();
    await show(shown);
    expect(ends).toEqual([true]);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    await release();
    expect(ends).toEqual([true]);
    expect(order()).toEqual(IDS);
    expect(arrangement.canUndo).toBe(false);
    expect(error).not.toHaveBeenCalled();
    await show({});
    expect(preview).toBeNull();
  });

  // dnd-kit's end waits for a render of its provider, which has none while it is
  // hidden. `act()` removes the provider's handlers first, and nothing waits.
  it('is over at once when React hides the provider, outside act()', async () => {
    const { ends, order } = await dragA();
    const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
    const previous = environment.IS_REACT_ACT_ENVIRONMENT;
    environment.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      hide();
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect(ends).toEqual([true]);
      expect(manager.dragOperation.status.idle).toBe(true);
      expect(order()).toEqual(IDS);
    } finally {
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
  });

  it('goes on when the handle of another track leaves', async () => {
    const { ends, order, show, release } = await dragA();
    await show({ without: 'b' });
    expect(ends).toEqual([]);
    await release();
    expect(ends).toEqual([false]);
    await waitFor(() => expect(order()).toEqual(['b', 'c', 'a']));
  });
});

describe('two views under one provider (#615)', () => {
  type Shows = 'visible' | 'hidden' | 'gone';

  async function mountViews() {
    const adapter = makeFakeAdapter(48000, 'reorder');
    const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
    const view = (shows: Shows) =>
      shows !== 'gone' && (
        <Activity mode={shows}>
          <WaveformRoot>
            <WaveformTrackControls>
              <TrackReorderGrip />
            </WaveformTrackControls>
            <WaveformTracks />
          </WaveformRoot>
        </Activity>
      );
    const page = (first: Shows, second: Shows) => (
      <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
        <ClipInteractionProvider>
          <Probe />
          <div>{view(first)}</div>
          <div>{view(second)}</div>
        </ClipInteractionProvider>
      </TestProvider>
    );
    const { rerender } = render(page('visible', 'visible'));
    await waitFor(() => expect(isReady).toBe(true));
    await waitFor(() => {
      const elements = reorderSources(manager, 'a').map(({ element }) => element);
      expect(elements.filter(Boolean)).toHaveLength(2);
    });
    const ends: boolean[] = [];
    manager.monitor.addEventListener('dragend', ({ canceled }) => void ends.push(canceled));
    return {
      arrangement,
      ends,
      order: () => arrangement.getTracks().map(({ id }) => id),
      show: (first: Shows, second: Shows) => act(async () => rerender(page(first, second))),
      release: () => act(async () => manager.actions.stop()),
      /** Lifts track a in one of the views (0 or 1) and moves it past the others. */
      async drag(view: number) {
        const source = reorderSources(manager, 'a')[view];
        await act(async () => {
          manager.actions.start({ source, coordinates: { x: 10, y: 5 } });
        });
        await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
        await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
        await waitFor(() => expect(preview).toEqual({ trackId: 'a', toIndex: 2 }));
        return source;
      },
    };
  }

  it.each([0, 1])('the grip of view %s lifts its own slot, and drops the track', async (view) => {
    const { ends, order, release, drag } = await mountViews();
    const source = await drag(view);
    expect(manager.dragOperation.source?.element).toBe(source.element);
    const lifted = reorderSources(manager, 'a').map(({ isDragSource }) => isDragSource);
    expect(lifted).toEqual([view === 0, view === 1]);
    await release();
    expect(ends).toEqual([false]);
    await waitFor(() => expect(order()).toEqual(['b', 'c', 'a']));
  });

  it.each(['gone', 'hidden'] as const)('the other view %s: the drag goes on', async (shows) => {
    const { ends, order, show, release, drag } = await mountViews();
    await drag(1);
    await show(shows, 'visible');
    expect(ends).toEqual([]);
    await release();
    expect(ends).toEqual([false]);
    await waitFor(() => expect(order()).toEqual(['b', 'c', 'a']));
  });

  it.each(['gone', 'hidden'] as const)('the view of the held grip %s: cancelled', async (shows) => {
    const { arrangement, ends, order, show, release, drag } = await mountViews();
    await drag(1);
    await show('visible', shows);
    expect(ends).toEqual([true]);
    await release();
    expect(order()).toEqual(IDS);
    expect(arrangement.canUndo).toBe(false);
  });
});

it.each([0, 1])('of two grips in one panel, grip %s drags the track', async (which) => {
  const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
  const adapter = makeFakeAdapter(48000, 'reorder');
  render(
    <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
      <ClipInteractionProvider>
        <Probe />
        <WaveformRoot>
          <WaveformTrackControls>
            <TrackReorderGrip />
            <TrackReorderGrip />
          </WaveformTrackControls>
          <WaveformTracks />
        </WaveformRoot>
      </ClipInteractionProvider>
    </TestProvider>
  );
  await waitFor(() => expect(isReady).toBe(true));
  await waitFor(() => {
    const [first, second] = reorderSources(manager, 'a');
    expect(first?.element).toBeTruthy();
    expect(second?.element).toBe(first.element);
    expect(second.handle).not.toBe(first.handle);
  });
  const source = reorderSources(manager, 'a')[which];
  await act(async () => {
    manager.actions.start({ source, coordinates: { x: 10, y: 5 } });
  });
  await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
  await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
  await act(async () => manager.actions.stop());
  await waitFor(() => expect(arrangement.getTracks().map(({ id }) => id)).toEqual(['b', 'c', 'a']));
});
