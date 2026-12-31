// @vitest-environment jsdom
//
// A track is dragged by its grip under any `DragDropProvider`, as a grip of
// `<daw-editor>` needs nothing around it: the handle that is held carries its
// drag out. Here under an app's own provider, with real dnd-kit drags.
import './jsdom-polyfills'; // must be first
import React, { StrictMode, useState } from 'react';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { DragDropProvider, useDragDropManager, useDragDropMonitor } from '@dnd-kit/react';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import {
  useEditorControls,
  useSelectedTrackId,
  useTimeline,
  useTrackReorderPreview,
} from '../contexts/providerContexts';
import { testArrangement, TestProvider } from './helpers/arrangementProvider';
import { clip, makeFakeAdapter, track } from './helpers/engineHarness';
import { reorderSources } from './helpers/reorderSources';

const IDS = ['a', 'b', 'c'];
type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let isReady = false;
let preview: unknown;
let selected: string | null;
let editor: ReturnType<typeof useEditorControls>;

const InDragProvider: React.FC = () => {
  manager = useDragDropManager()!;
  return null;
};
const Probe: React.FC = () => {
  isReady = useTimeline().isReady;
  preview = useTrackReorderPreview().trackDragPreview;
  selected = useSelectedTrackId().selectedTrackId;
  editor = useEditorControls();
  return null;
};

const View: React.FC = () => (
  <>
    <InDragProvider />
    <Probe />
    <WaveformRoot>
      <WaveformTrackControls>
        <TrackReorderGrip />
      </WaveformTrackControls>
      <WaveformTracks />
    </WaveformRoot>
  </>
);

type Wrapper = React.FC<React.PropsWithChildren>;
interface Setup {
  /** Around the view, inside the `WebAudioProvider`. */
  Inside?: Wrapper;
  /** Around the `WebAudioProvider`. */
  Outside?: Wrapper;
  Mode?: React.ElementType;
}
const Plain: Wrapper = ({ children }) => <DragDropProvider>{children}</DragDropProvider>;

async function mount({
  Inside = React.Fragment as Wrapper,
  Outside = React.Fragment as Wrapper,
  Mode = React.Fragment,
}: Setup) {
  const arrangement = testArrangement(IDS.map((id) => track(id, [clip(`clip-${id}`, 0, 1)])));
  const adapter = makeFakeAdapter(48000, 'reorder');
  render(
    <Mode>
      <Outside>
        <TestProvider arrangement={arrangement} createAdapter={() => adapter}>
          <Inside>
            <View />
          </Inside>
        </TestProvider>
      </Outside>
    </Mode>
  );
  await waitFor(() => expect(isReady).toBe(true));
  const reorderTrack = vi.spyOn(arrangement, 'reorderTrack');
  return {
    arrangement,
    reorderTrack,
    order: () => arrangement.getTracks().map(({ id }) => id),
    /** Lifts track `id` and moves it past the last one. */
    async drag(id = 'a') {
      const source = () => reorderSources(manager, id)[0];
      await waitFor(() => expect(source()?.element).toBeTruthy());
      await act(async () => {
        manager.actions.start({ source: source(), coordinates: { x: 10, y: 5 } });
      });
      await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
      await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
      await waitFor(() => expect(preview).toEqual({ trackId: id, toIndex: 2 }));
    },
    stop: (canceled = false) => act(async () => manager.actions.stop({ canceled })),
  };
}

let error: MockInstance<typeof console.error>;
beforeEach(() => {
  isReady = false;
  preview = undefined;
  selected = null;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  error = vi.spyOn(console, 'error').mockImplementation(() => {});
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

describe.each<[string, Setup]>([
  ['inside the WebAudioProvider', { Inside: Plain }],
  ['around the WebAudioProvider', { Outside: Plain }],
  ['inside it, in StrictMode', { Inside: Plain, Mode: StrictMode }],
  ['ClipInteractionProvider, for comparison', { Inside: ClipInteractionProvider as Wrapper }],
])('a grip under a plain DragDropProvider: %s', (_where, setup) => {
  it('reorders the tracks, as one undo step', async () => {
    const { arrangement, reorderTrack, order, drag, stop } = await mount(setup);
    await drag();
    await stop();
    expect(order()).toEqual(['b', 'c', 'a']);
    expect(preview).toBeNull();
    expect(reorderTrack).toHaveBeenCalledTimes(1);
    act(() => arrangement.undo());
    expect(order()).toEqual(IDS);
    expect(arrangement.canUndo).toBe(false);
    expect(error).not.toHaveBeenCalled();
  });

  it('selects the track when the drag starts', async () => {
    const { drag, stop } = await mount(setup);
    expect(selected).toBeNull();
    await drag('b');
    expect(selected).toBe('b');
    await stop(true);
  });

  it('cancelled: nothing changes', async () => {
    const { arrangement, reorderTrack, order, drag, stop } = await mount(setup);
    await drag();
    await stop(true);
    expect(order()).toEqual(IDS);
    expect(preview).toBeNull();
    expect(reorderTrack).not.toHaveBeenCalled();
    expect(arrangement.canUndo).toBe(false);
  });

  it.each([true, false])('undo and redo do nothing until it ends (cancelled: %s)', async (end) => {
    const { arrangement, drag, stop } = await mount(setup);
    act(() => void arrangement.moveClip('clip-c', 2));
    await drag();
    act(() => editor.undo());
    expect(arrangement.canRedo).toBe(false);
    await stop(end);
    act(() => editor.undo());
    expect(arrangement.canRedo).toBe(true);
  });

  it('goes on when the mix changes, and drops', async () => {
    const { arrangement, order, drag, stop } = await mount(setup);
    await drag();
    await act(async () => arrangement.setTrackVolume('b', 0.5));
    expect(manager.dragOperation.status.dragging).toBe(true);
    await stop();
    expect(order()).toEqual(['b', 'c', 'a']);
  });

  it.each([
    ['dropped', false, ['c', 'a', 'b']],
    ['cancelled', true, ['a', 'c', 'b']],
  ])('nothing of a drag is left once it is %s', async (_end, canceled, after) => {
    const { arrangement, order, drag, stop } = await mount(setup);
    const { registry } = manager.monitor as unknown as { registry: Map<string, Set<unknown>> };
    const listeners = () => registry.get('dragend')?.size ?? 0;
    const before = listeners();
    await drag('a');
    await stop(canceled);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    expect(listeners()).toBe(before);
    await drag('b');
    // The first drag's watch would find another order than its own.
    await act(async () => arrangement.setTrackVolume('b', 0.5));
    expect(manager.dragOperation.status.dragging).toBe(true);
    await stop();
    expect(order()).toEqual(after);
  });

  it.each<[string, (arrangement: ReturnType<typeof testArrangement>) => void, string[]]>([
    ['another order', (arrangement) => arrangement.reorderTrack('c', 0), ['c', 'a', 'b']],
    ['the dragged track removed', (arrangement) => arrangement.removeTrack('a'), ['b', 'c']],
    ['another track removed', (arrangement) => arrangement.removeTrack('b'), ['a', 'c']],
  ])('is cancelled by %s', async (_what, change, after) => {
    const { arrangement, order, drag, stop } = await mount(setup);
    await drag();
    const ends: boolean[] = [];
    manager.monitor.addEventListener('dragend', ({ canceled }) => void ends.push(canceled));
    await act(async () => change(arrangement));
    expect(ends).toEqual([true]);
    await stop();
    expect(ends).toEqual([true]);
    expect(order()).toEqual(after);
    expect(preview).toBeNull();
    // The guard is let go: one step, the change.
    act(() => editor.undo());
    expect(order()).toEqual(IDS);
  });
});

describe('an app that commits the reorder itself, as it had to', () => {
  /** What the app does with the release: the last place, or the one before it. */
  const reorderTo = (toIndex: number) => (event: { canceled: boolean; operation: unknown }) => {
    const { source } = event.operation as { source: { data: { trackId: string } } };
    if (!event.canceled) editor.reorderTrack(source.data.trackId, toIndex);
  };
  const viaProvider =
    (toIndex: number): Wrapper =>
    ({ children }) => (
      <DragDropProvider onDragEnd={reorderTo(toIndex)}>{children}</DragDropProvider>
    );
  const Monitor: React.FC<{ toIndex: number }> = ({ toIndex }) => {
    const [handlers] = useState(() => ({ onDragEnd: reorderTo(toIndex) }));
    useDragDropMonitor(handlers);
    return null;
  };
  const viaMonitor =
    (toIndex: number): Wrapper =>
    ({ children }) => (
      <DragDropProvider>
        {children}
        <Monitor toIndex={toIndex} />
      </DragDropProvider>
    );

  /** Subscribed again by dnd-kit at each render: also during the drag, after the handle. */
  const viaInlineMonitor = (toIndex: number): Wrapper => {
    const Inline: React.FC = () => {
      useTrackReorderPreview();
      useDragDropMonitor({ onDragEnd: (event) => reorderTo(toIndex)(event) });
      return null;
    };
    return ({ children }) => (
      <DragDropProvider>
        {children}
        <Inline />
      </DragDropProvider>
    );
  };

  it.each([
    ['onDragEnd, at the same place', viaProvider(2), ['b', 'c', 'a']],
    ['onDragEnd, at another place', viaProvider(1), ['b', 'a', 'c']],
    ['useDragDropMonitor, at another place', viaMonitor(1), ['b', 'a', 'c']],
    ['an inline useDragDropMonitor, at another place', viaInlineMonitor(1), ['b', 'a', 'c']],
  ])('%s: its reorder stands, one undo step', async (_how, Inside, after) => {
    const { arrangement, order, drag, stop } = await mount({ Inside });
    await drag();
    await stop();
    expect(order()).toEqual(after);
    expect(preview).toBeNull();
    act(() => editor.undo());
    expect(order()).toEqual(IDS);
    expect(arrangement.canUndo).toBe(false);
  });
});

/** Presses the grip of `id`; for a drag that something refuses. */
async function tryDrag(id: string) {
  const source = () => reorderSources(manager, id)[0];
  await waitFor(() => expect(source()?.element).toBeTruthy());
  await act(async () => {
    manager.actions.start({ source: source(), coordinates: { x: 10, y: 5 } });
  });
  await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
}

/** Undo acts: `before` made one step, and nothing else is to be undone. */
function expectUndoWorks({ arrangement }: Awaited<ReturnType<typeof mount>>) {
  expect(arrangement.canUndo).toBe(true);
  act(() => editor.undo());
  expect(arrangement.canUndo).toBe(false);
}

describe('a drag that the app cancels as it starts, before the handle hears of it', () => {
  let refuses = true;
  type Stops = { actions: { stop: (args: { canceled: boolean }) => void } };
  const onDragStart = (_event: unknown, held: Stops) => {
    if (refuses) held.actions.stop({ canceled: true });
  };
  const Monitor: React.FC = () => {
    const [handlers] = useState(() => ({ onDragStart }));
    useDragDropMonitor(handlers);
    return null;
  };
  const monitorBeforeTheView =
    (Provider: React.ElementType): Wrapper =>
    ({ children }) => (
      <Provider>
        <Monitor />
        {children}
      </Provider>
    );
  const ofTheProvider: Wrapper = ({ children }) => (
    <DragDropProvider onDragStart={onDragStart}>{children}</DragDropProvider>
  );
  beforeEach(() => {
    refuses = true;
  });

  it.each<[string, Wrapper, boolean]>([
    ['a monitor mounted before the view', monitorBeforeTheView(DragDropProvider), false],
    ['one under ClipInteractionProvider', monitorBeforeTheView(ClipInteractionProvider), false],
    ["the provider's, for a track added later", ofTheProvider, true],
  ])('%s: nothing of it is left, for undo or for the next drag', async (_how, Inside, isAdded) => {
    const view = await mount({ Inside });
    const { arrangement, order, reorderTrack } = view;
    let held = 'a';
    if (isAdded) {
      held = 'd';
      await act(async () => arrangement.addTrack(track('d', [clip('clip-d', 0, 1)])));
    }
    const ids = order();
    act(() => void arrangement.moveClip('clip-c', 2));
    await tryDrag(held);
    expect(preview).toBeNull();
    expectUndoWorks(view);

    // The next one is of another track: the end of the first must not answer it.
    refuses = false;
    await act(async () => {
      manager.actions.start({
        source: reorderSources(manager, 'b')[0],
        coordinates: { x: 10, y: 5 },
      });
    });
    await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
    await act(async () => manager.actions.move({ to: { x: 10, y: 5000 } }));
    await view.stop();
    expect(reorderTrack.mock.calls).toEqual([['b', ids.length - 1]]);
  });
});

describe('a drag that the app refuses in onBeforeDragStart', () => {
  it('selects nothing, reorders nothing and leaves undo alone', async () => {
    const view = await mount({
      Inside: ({ children }) => (
        <DragDropProvider onBeforeDragStart={(event) => event.preventDefault()}>
          {children}
        </DragDropProvider>
      ),
    });
    act(() => void view.arrangement.moveClip('clip-c', 2));
    await tryDrag('a');
    expect(selected).toBeNull();
    expect(preview).toBeNull();
    expect(view.reorderTrack).not.toHaveBeenCalled();
    expectUndoWorks(view);
  });
});

describe("an app's monitor that throws at the end of a drag", () => {
  // dnd-kit calls it with nothing around it and never ends its own operation then:
  // no other drag starts under that provider. The editor goes on.
  // The second reads what a handler of v20 did: it breaks under our provider too.
  it.each<[string, React.ElementType, string]>([
    ["an app's own provider", DragDropProvider, "the app's"],
    ['ClipInteractionProvider', ClipInteractionProvider, 'index'],
  ])('cancels the drag, under %s: no preview is left, and undo works', async (_p, Around, text) => {
    const onDragEnd = (event: { operation: unknown }) => {
      const { source } = event.operation as { source: { sortable: { index: number } } };
      if (text === 'index') editor.reorderTrack('a', source.sortable.index);
      throw new Error(text);
    };
    const Monitor: React.FC = () => {
      const [handlers] = useState(() => ({ onDragEnd }));
      useDragDropMonitor(handlers);
      return null;
    };
    const view = await mount({
      Inside: ({ children }) => (
        <Around>
          <Monitor />
          {children}
        </Around>
      ),
    });
    act(() => void view.arrangement.moveClip('clip-c', 2));
    await view.drag();
    expect(() => act(() => manager.actions.stop())).toThrow(text);
    // Some frames: the preview is looked for on each while the drag goes on.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    expect(preview).toBeNull();
    expect(view.order()).toEqual(IDS);
    expect(manager.dragOperation.status.dragging).toBe(true);
    expectUndoWorks(view);
  });
});

describe('an onDragEnd written for the sortable of v20, which throws', () => {
  const readSortable = (event: { operation: unknown }) => {
    const { source } = event.operation as { source: { sortable: { index: number } } };
    editor.reorderTrack('a', source.sortable.index);
  };
  const Inside: Wrapper = ({ children }) => (
    <DragDropProvider onDragEnd={readSortable}>{children}</DragDropProvider>
  );

  // Not in `useDragDropMonitor`: dnd-kit calls that one with nothing around it, and
  // a throw there leaves its drag operation running for good, whatever is dragged.
  it('the drop still reorders, and undo works again', async () => {
    const reported: unknown[] = [];
    const onError = (event: ErrorEvent) => {
      event.preventDefault();
      reported.push(event.error);
    };
    window.addEventListener('error', onError);
    const { order, drag, stop } = await mount({ Inside });
    await drag();
    try {
      await stop();
    } catch (thrown) {
      reported.push(thrown);
    } finally {
      window.removeEventListener('error', onError);
    }
    expect(reported.map(String)).toEqual([expect.stringContaining('TypeError')]);
    expect(order()).toEqual(['b', 'c', 'a']);
    expect(preview).toBeNull();
    act(() => editor.undo());
    expect(order()).toEqual(IDS);
  });
});

describe.each([
  ['', React.Fragment],
  [' in StrictMode', StrictMode],
])("the app's provider leaves during the drag%s", (_name, Mode) => {
  let show: (shows: boolean) => void;
  const Leaves: Wrapper = ({ children }) => {
    const [shown, setShown] = useState(true);
    show = setShown;
    return shown ? <DragDropProvider>{children}</DragDropProvider> : null;
  };

  it.each([true, false])('cancelled, without an error (inside act: %s)', async (inAct) => {
    const { arrangement, order, drag } = await mount({ Inside: Leaves, Mode });
    act(() => void arrangement.moveClip('clip-c', 2));
    await drag();
    const ends: boolean[] = [];
    manager.monitor.addEventListener('dragend', ({ canceled }) => void ends.push(canceled));
    error.mockClear();
    if (inAct) await act(async () => show(false));
    else {
      const environment = globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean };
      const previous = environment.IS_REACT_ACT_ENVIRONMENT;
      environment.IS_REACT_ACT_ENVIRONMENT = false;
      show(false);
      await new Promise((resolve) => setTimeout(resolve, 60));
      environment.IS_REACT_ACT_ENVIRONMENT = previous;
    }
    expect(error.mock.calls.map(([message]) => message)).toEqual([]);
    expect(ends).toEqual([true]);
    expect(order()).toEqual(IDS);
    act(() => editor.undo());
    expect(arrangement.canUndo).toBe(false);
  });
});
