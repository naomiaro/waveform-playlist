// @vitest-environment jsdom
//
// A clip's drag lets go of undo and of its preview however it ends, with real
// dnd-kit drags: also one that an app's listener cancels as it starts, and one
// whose `dragend` never comes because an app's monitor throws. Under
// `ClipInteractionProvider` and under an app's own provider with
// `useClipDragHandlers`. A track's drag: trackReorderOwnProvider.test.tsx.
import './jsdom-polyfills'; // must be first
import React, { useState } from 'react';
import { act, cleanup, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  DragDropProvider,
  useDragDropManager,
  useDragDropMonitor,
  useDraggable,
} from '@dnd-kit/react';
import { Feedback } from '@dnd-kit/dom';
import { beatsAxis, createAnnotationStore } from '@waveform-playlist/core';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { TrackReorderGrip } from '../components/TrackControlPieces';
import { WaveformTrackControls } from '../components/TrackControlsColumn';
import { WaveformClipHeaders, WaveformTracks } from '../components/TrackRows';
import { WaveformRoot } from '../components/WaveformRoot';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import {
  useEditorControls,
  usePlaybackControls,
  useSelectedClipId,
  useTimeline,
  useTrimPreviewOptional,
  useZoom,
} from '../contexts/providerContexts';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useClipDragHandlers } from '../hooks/useClipDragHandlers';
import { renderWithArrangement } from './helpers/arrangementProvider';
import { clip, RATE, track } from './helpers/engineHarness';
import { evenTime } from './helpers/evenTime';
import { reorderSources } from './helpers/reorderSources';

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
type Handlers = ReturnType<typeof useClipDragHandlers>;
type Boundary = 'left' | 'right';
let manager: Manager;
let editor: ReturnType<typeof useEditorControls>;
let trimPreview: ReturnType<typeof useTrimPreviewOptional>;
let isReady = false;
let samplesPerPixel: number;
let selected: string | null;

const Probe: React.FC = () => {
  manager = useDragDropManager()!;
  editor = useEditorControls();
  trimPreview = useTrimPreviewOptional();
  isReady = useTimeline().isReady;
  samplesPerPixel = useZoom().samplesPerPixel;
  selected = useSelectedClipId().selectedClipId;
  return null;
};
const shown = () => trimPreview!.source.getSnapshot();

type Wrapper = React.FC<React.PropsWithChildren>;
/** `wire`: how the app hands the handlers on. */
const ownProvider =
  (wire: (handlers: Handlers) => Partial<Handlers>): Wrapper =>
  ({ children }) => (
    <ClipInteractionOptions enabled>
      <DragDropProvider {...wire(useClipDragHandlers())}>{children}</DragDropProvider>
    </ClipInteractionOptions>
  );
const eventOnly = (handlers: Handlers): Handlers => ({
  onDragStart: (event) => handlers.onDragStart(event),
  onDragMove: (event) => handlers.onDragMove(event),
  onDragEnd: (event) => handlers.onDragEnd(event),
});
const PROVIDERS: [string, Wrapper][] = [
  ['ClipInteractionProvider', ClipInteractionProvider as Wrapper],
  ["an app's own provider", ownProvider((handlers) => handlers)],
  ["an app's own provider that hands on the event alone", ownProvider(eventOnly)],
];

type MonitorHandlers = Parameters<typeof useDragDropMonitor>[0];
/** Mounted before the view and inside the provider: it hears every event before the handlers do. */
const Monitor: React.FC<{ of: MonitorHandlers }> = ({ of }) => {
  const [handlers] = useState(() => of);
  useDragDropMonitor(handlers);
  return null;
};

async function mount(
  Provider: Wrapper,
  monitor: MonitorHandlers = {},
  options: Parameters<typeof renderWithArrangement>[1] = {}
) {
  const view = renderWithArrangement(
    [track('A', [clip('a1', 1, 2), clip('a2', 6, 2)]), track('B', [clip('b1', 1, 2)])],
    {
      ...options,
      children: (
        <Provider>
          <Monitor of={monitor} />
          <Probe />
          <WaveformRoot>
            <WaveformTrackControls>
              <TrackReorderGrip />
            </WaveformTrackControls>
            <WaveformTracks>
              <WaveformClipHeaders />
            </WaveformTracks>
          </WaveformRoot>
        </Provider>
      ),
    }
  );
  await waitFor(() => expect(isReady).toBe(true));
  const { arrangement } = view;
  // One step, which undo has to be able to take back afterwards.
  act(() => void arrangement.moveClip('b1', 1));
  return Object.assign(view, {
    times: () =>
      arrangement
        .getTracks()
        .map(({ id, clips }) => [id, ...clips.map((c) => [c.id, c.start, c.duration])]),
    calls: {
      move: vi.spyOn(arrangement, 'moveClip'),
      trim: vi.spyOn(arrangement, 'trimClip'),
      reorder: vi.spyOn(arrangement, 'reorderTrack'),
    },
  });
}
type View = Awaited<ReturnType<typeof mount>>;

const clipSource = (clipId: string, boundary?: Boundary) =>
  [...manager.registry.draggables].find(({ data }) => {
    const of = data as { clipId?: string; boundary?: Boundary };
    return of.clipId === clipId && of.boundary === boundary;
  });
type Source = ReturnType<typeof clipSource>;

async function press(find: () => Source) {
  await waitFor(() => expect(find()?.element).toBeTruthy());
  await act(async () => {
    manager.actions.start({ source: find()!, coordinates: { x: 10, y: 5 } });
  });
}
async function lift(find: () => Source) {
  await press(find);
  await waitFor(() => expect(manager.dragOperation.status.dragging).toBe(true));
}
const moveTo = (x: number, y = 5) => act(async () => manager.actions.move({ to: { x, y } }));
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 50)));

/** Undo acts, on the one step there is. */
function expectUndoWorks({ arrangement }: View) {
  expect(arrangement.canUndo).toBe(true);
  act(() => editor.undo());
  expect(arrangement.canUndo).toBe(false);
}

const page = document as unknown as Record<string, unknown>;
const elements = Element.prototype as unknown as Record<string, unknown>;
beforeEach(() => {
  isReady = false;
  selected = null;
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  // What dnd-kit's drag asks for and jsdom lacks.
  window.matchMedia ??= (() => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  })) as unknown as typeof window.matchMedia;
  page.getAnimations ??= () => [];
  page.elementFromPoint ??= () => null;
  elements.getAnimations ??= () => [];
});
afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

const KINDS: [string, Boundary | undefined][] = [
  ['a move', undefined],
  ['a trim of the start', 'left'],
  ['a trim of the end', 'right'],
];

describe.each(PROVIDERS)('under %s', (_where, Provider) => {
  describe.each(KINDS)('%s', (_kind, boundary) => {
    it('undo does nothing during it, and works after it', async () => {
      const view = await mount(Provider);
      await lift(() => clipSource('a1', boundary));
      act(() => editor.undo());
      expect(view.arrangement.canRedo).toBe(false);
      await act(async () => manager.actions.stop({ canceled: true }));
      expectUndoWorks(view);
    });

    it('cancelled by a listener as it starts: nothing of it is left', async () => {
      let refuses = true;
      const view = await mount(Provider, {
        onDragStart: (_event, held) => {
          if (refuses) held.actions.stop({ canceled: true });
        },
      });
      const before = view.times();
      await press(() => clipSource('a1', boundary));
      await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
      expect(shown()).toBeNull();
      expect(selected).toBeNull();
      expect(view.times()).toEqual(before);
      expectUndoWorks(view);

      // The next ones change what they hold, and nothing else.
      refuses = false;
      const { move, trim, reorder } = view.calls;
      const drop = async () => {
        await act(async () => manager.actions.stop());
        await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
      };
      await lift(() => clipSource('a2'));
      await moveTo(60);
      await drop();
      expect(move.mock.calls.map(([id]) => id)).toEqual(['a2']);
      await lift(() => clipSource('b1', 'right'));
      await moveTo(-10);
      expect(shown()).toMatchObject({ clipId: 'b1' });
      await drop();
      expect(trim.mock.calls.map(([id, edge]) => [id, edge])).toEqual([['b1', 'right']]);
      await lift(() => reorderSources(manager, 'A')[0]);
      await moveTo(10, 5000);
      await drop();
      expect(reorder.mock.calls).toEqual([['A', 1]]);
      expect(move).toHaveBeenCalledTimes(1);
      expect(trim).toHaveBeenCalledTimes(1);
      expect(shown()).toBeNull();
    });

    // dnd-kit never ends its own operation then: no other drag starts under that
    // provider. The editor goes on.
    it('its end lost to a monitor that throws: cancelled, and undo works', async () => {
      const view = await mount(Provider, {
        onDragEnd: () => {
          throw new Error("the app's");
        },
      });
      const before = view.times();
      await lift(() => clipSource('a1', boundary));
      await moveTo(30);
      if (boundary) expect(shown()).toMatchObject({ clipId: 'a1' });
      expect(() => act(() => manager.actions.stop())).toThrow("the app's");
      await settle();
      expect(shown()).toBeNull();
      expect(view.times()).toEqual(before);
      expect(view.calls.move).not.toHaveBeenCalled();
      expect(view.calls.trim).not.toHaveBeenCalled();
      expectUndoWorks(view);
      // A change of the clip draws the preview of an open drag anew.
      act(() => void view.arrangement.moveClip('a1', 0.5));
      expect(shown()).toBeNull();
    });
  });

  // Its preview is published two microtasks after the pointer's move.
  it('a move that is previewed, let go right after the pointer moved', async () => {
    const view = await mount(
      Provider,
      {
        onDragEnd: () => {
          throw new Error("the app's");
        },
      },
      { timelineAxis: beatsAxis }
    );
    await lift(() => clipSource('a1'));
    await moveTo(30);
    expect(shown()).toMatchObject({ clipId: 'a1' });
    expect(() =>
      act(() => {
        manager.actions.move({ to: { x: 40, y: 5 } });
        manager.actions.stop();
      })
    ).toThrow("the app's");
    await settle();
    expect(shown()).toBeNull();
    expectUndoWorks(view);
    act(() => void view.arrangement.moveClip('a1', 0.5));
    expect(shown()).toBeNull();
  });
});

it('handlers that hold nothing leave the preview of a drag alone when they unmount', async () => {
  let remove = () => {};
  const Idle: React.FC = () => {
    useClipDragHandlers();
    return null;
  };
  const view = await mount(({ children }) => {
    const [isThere, setIsThere] = useState(true);
    remove = () => setIsThere(false);
    return (
      <>
        {isThere && <Idle />}
        <ClipInteractionProvider>{children}</ClipInteractionProvider>
      </>
    );
  });
  await lift(() => clipSource('a1', 'right'));
  await moveTo(-10);
  expect(shown()).toMatchObject({ clipId: 'a1' });
  act(() => remove());
  expect(shown()).toMatchObject({ clipId: 'a1' });
  await act(async () => manager.actions.stop());
  expect(view.calls.trim).toHaveBeenCalledTimes(1);
});

describe("an app's onDragEnd that does not call the handler", () => {
  it.each(KINDS)('%s: no preview is left, and undo works', async (_kind, boundary) => {
    const view = await mount(ownProvider((handlers) => ({ ...handlers, onDragEnd: () => {} })));
    const before = view.times();
    await lift(() => clipSource('a1', boundary));
    await moveTo(30);
    await act(async () => manager.actions.stop());
    expect(shown()).toBeNull();
    expect(view.times()).toEqual(before);
    expectUndoWorks(view);
  });

  it.each(KINDS)('%s: called later with a cancel, nothing changes', async (_kind, boundary) => {
    const view = await mountLate();
    const before = view.times();
    await dragBy(clipSource, 'a1', boundary);
    act(() => view.late[0]({ canceled: true }));
    expect(view.times()).toEqual(before);
    expect(console.warn).not.toHaveBeenCalled();
    act(() => view.late[0]());
    expect(view.times()).toEqual(before);
  });
});

type EndEvent = Parameters<Handlers['onDragEnd']>[0];
let latest: Handlers;
/** An app that calls `onDragEnd` when it likes: `late` has one call for each release, in order. */
async function mountLate(options: Parameters<typeof mount>[2] = {}, Inside = React.Fragment) {
  const late: ((changes?: Partial<EndEvent>) => void)[] = [];
  const Provider = ownProvider((handlers) => {
    latest = handlers;
    return {
      ...handlers,
      onDragEnd: (event) => void late.push((changes) => latest.onDragEnd({ ...event, ...changes })),
    };
  });
  let setKey = (_key: number) => {};
  const view = await mount(
    ({ children }) => {
      const [key, set] = useState(0);
      setKey = set;
      return (
        <Provider key={key}>
          {children}
          <Inside />
        </Provider>
      );
    },
    {},
    options
  );
  vi.mocked(console.warn).mockClear();
  return Object.assign(view, { late, remount: () => act(() => setKey(1)) });
}

/** Holds a clip, or an edge of it, 30 px from where it was. */
async function holdBy(find: typeof clipSource, clipId: string, boundary?: Boundary) {
  await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
  await lift(() => find(clipId, boundary));
  await moveTo(boundary === 'right' ? -20 : 40);
}
async function dragBy(find: typeof clipSource, clipId: string, boundary?: Boundary) {
  await holdBy(find, clipId, boundary);
  await act(async () => manager.actions.stop());
}
/** The `dragend` of the next release, as the app's own handler gets it. */
function nextEnd() {
  const heard: { event?: EndEvent } = {};
  const stopListening = manager.monitor.addEventListener('dragend', (event) => {
    heard.event = event;
    stopListening();
  });
  return () => heard.event!;
}
const withOwnOperation = (event: EndEvent): EndEvent => ({
  ...event,
  operation: { ...event.operation },
});
const LATE_WARNING = expect.stringContaining('onDragEnd was called for a drag that');

describe("an app's onDragEnd that calls the handler later", () => {
  /** What a call in dnd-kit's own `onDragEnd` makes of the same drag. */
  async function timesAtOnce(boundary: Boundary | undefined) {
    const view = await mount(ownProvider((handlers) => handlers));
    await dragBy(clipSource, 'a1', boundary);
    const times = view.times();
    await act(async () => cleanup());
    return times;
  }

  it.each(KINDS)('%s: commits what was released, once', async (_kind, boundary) => {
    const expected = await timesAtOnce(boundary);
    const view = await mountLate();
    const before = view.times();
    await dragBy(clipSource, 'a1', boundary);
    expect(view.times()).toEqual(before);
    expect(shown()).toBeNull();
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
    expect(view.times()).not.toEqual(before);
    expect(console.warn).not.toHaveBeenCalled();
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
    expect(console.warn).toHaveBeenCalledWith(LATE_WARNING);
  });

  it.each(KINDS)('%s: at another zoom, the same seconds', async (_kind, boundary) => {
    const expected = await timesAtOnce(boundary);
    const view = await mountLate();
    await dragBy(clipSource, 'a1', boundary);
    act(() => editor.zoomOut());
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
  });

  it('a drag made after another zoom commits by that zoom', async () => {
    const view = await mountLate();
    act(() => editor.zoomOut());
    await dragBy(clipSource, 'b1');
    act(() => view.late[0]());
    const [, delta] = view.calls.move.mock.lastCall!;
    // `holdBy`: 30 px.
    expect(delta).toBeCloseTo((30 * samplesPerPixel) / RATE, 6);
  });

  it('a move on even bars is held in seconds, wherever the clip is by then', async () => {
    const view = await mountLate({ timelineAxis: beatsAxis });
    act(() =>
      view.arrangement.setMusicalTime({
        tempos: [
          { beat: 0, bpm: 120 },
          { beat: 16, bpm: 60 },
        ],
        meters: [],
      })
    );
    const start = () => view.arrangement.getTracks()[1].clips[0].start!;
    const from = start();
    await holdBy(clipSource, 'b1');
    const released = shown()!.start! - from;
    expect(released).toBeGreaterThan(0);
    await act(async () => manager.actions.stop());
    // To where a beat is twice as long.
    act(() => void view.arrangement.moveClip('b1', 18));
    act(() => view.late[0]());
    expect(start()).toBeCloseTo(from + 18 + released, 6);
  });

  it('a release that was handled at once lets go of the one held before it', async () => {
    const view = await mountLate();
    await dragBy(clipSource, 'a1');
    await holdBy(clipSource, 'b1');
    manager.monitor.addEventListener('dragend', (event) => latest.onDragEnd(event));
    await act(async () => manager.actions.stop());
    expect(view.calls.move.mock.calls.map(([id]) => id)).toEqual(['b1']);
    act(() => view.late[0]());
    expect(view.calls.move).toHaveBeenCalledTimes(1);
  });

  it.each(KINDS)('%s: a next drag that is cancelled leaves it', async (_kind, boundary) => {
    const expected = await timesAtOnce(boundary);
    const view = await mountLate();
    await dragBy(clipSource, 'a1', boundary);
    await holdBy(clipSource, 'b1', 'right');
    await act(async () => manager.actions.stop({ canceled: true }));
    act(() => view.late[1]());
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each(KINDS)('%s: so does one whose end a monitor lost', async (_kind, boundary) => {
    const expected = await timesAtOnce(boundary);
    const view = await mountLate();
    await dragBy(clipSource, 'a1', boundary);
    await holdBy(clipSource, 'b1', 'right');
    manager.monitor.addEventListener('dragend', () => {
      throw new Error("the app's");
    });
    expect(() => act(() => manager.actions.stop())).toThrow("the app's");
    await settle();
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
    expect(console.warn).not.toHaveBeenCalled();
    act(() => view.late[1]());
    expect(view.times()).toEqual(expected);
  });

  // dnd-kit knows nothing of the zoom: to it that drag was released.
  it('a next drag let go before a zoom is drawn replaces it', async () => {
    const view = await mountLate();
    const before = view.times();
    await dragBy(clipSource, 'a1');
    await holdBy(clipSource, 'b1');
    await act(async () => {
      editor.zoomOut();
      manager.actions.stop();
    });
    act(() => view.late[0]());
    act(() => view.late[1]());
    expect(view.times()).toEqual(before);
  });

  it.each(KINDS)('%s: an event with an operation of its own: nothing', async (_kind, boundary) => {
    const expected = await timesAtOnce(boundary);
    const view = await mountLate();
    const before = view.times();
    const end = nextEnd();
    await dragBy(clipSource, 'a1', boundary);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    act(() => latest.onDragEnd(withOwnOperation(end())));
    expect(view.times()).toEqual(before);
    expect(console.warn).toHaveBeenCalledWith(LATE_WARNING);
    act(() => view.late[0]());
    expect(view.times()).toEqual(expected);
  });

  it.each(KINDS)('%s: nothing once the handlers are mounted anew', async (_kind, boundary) => {
    const view = await mountLate();
    const before = view.times();
    await dragBy(clipSource, 'a1', boundary);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    act(() => editor.zoomOut());
    view.remount();
    act(() => view.late[0]());
    expect(view.times()).toEqual(before);
    expect(console.warn).toHaveBeenCalledWith(LATE_WARNING);
  });

  it('an older drag, of a clip that is gone by then: nothing, and it says so', async () => {
    const view = await mountLate();
    await dragBy(clipSource, 'a1');
    await dragBy(clipSource, 'b1');
    act(() => void view.arrangement.removeClip('a1'));
    act(() => view.late[0]());
    expect(view.calls.move).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(LATE_WARNING);
  });

  it.each(KINDS)('%s: leaves the drag under way alone', async (_kind, boundary) => {
    const view = await mountLate();
    await dragBy(clipSource, 'a1', boundary);
    await holdBy(clipSource, 'b1', 'right');
    const held = shown();
    expect(held).toMatchObject({ clipId: 'b1' });
    act(() => view.late[0]());
    const { move, trim } = view.calls;
    expect([...move.mock.calls, ...trim.mock.calls].map(([id]) => id)).toEqual(['a1']);
    expect(shown()).toEqual(held);
    const { canRedo } = view.arrangement;
    act(() => editor.undo());
    expect(view.arrangement.canRedo).toBe(canRedo);
    await act(async () => manager.actions.stop());
    act(() => view.late[1]());
    expect(trim.mock.lastCall?.[0]).toBe('b1');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each(['a1', 'b1'])('an older drag than the last one (of %s): nothing', async (second) => {
    const view = await mountLate();
    const before = view.times();
    await dragBy(clipSource, 'a1', 'left');
    await dragBy(clipSource, second, 'right');
    act(() => view.late[0]());
    expect(view.times()).toEqual(before);
    expect(console.warn).toHaveBeenCalledWith(LATE_WARNING);
    act(() => view.late[1]());
    expect(view.calls.trim.mock.calls.map(([id, edge]) => [id, edge])).toEqual([[second, 'right']]);
  });

  it('an older drag, or one that was refused, leaves the drag under way alone', async () => {
    const view = await mountLate();
    const before = view.times();
    // Refused before the handlers hear of it.
    const stopListening = manager.monitor.addEventListener('dragstart', () => {
      manager.actions.stop({ canceled: true });
    });
    const { registry } = manager.monitor as unknown as { registry: Map<string, Set<unknown>> };
    const starts = registry.get('dragstart')!;
    registry.set('dragstart', new Set([[...starts].pop(), ...starts]));
    await press(() => clipSource('a1'));
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    stopListening();
    expect(view.late).toHaveLength(1);
    await dragBy(clipSource, 'a1');
    await dragBy(clipSource, 'a2');
    await holdBy(clipSource, 'b1', 'right');
    const held = shown();
    act(() => view.late[0]());
    act(() => view.late[1]());
    expect(view.times()).toEqual(before);
    expect(shown()).toEqual(held);
    act(() => editor.undo());
    expect(view.times()).toEqual(before);
  });

  it('a monitor that throws after it: cancelled, and the later call does nothing', async () => {
    let throws = false;
    // Inline, so dnd-kit hears it after the provider's own handler.
    const Inline: React.FC = () => {
      const [, draw] = useState(0);
      redraw = () => draw((n) => n + 1);
      useDragDropMonitor({
        onDragEnd: () => {
          if (throws) throw new Error("the app's");
        },
      });
      return null;
    };
    let redraw = () => {};
    const view = await mountLate({}, Inline as typeof React.Fragment);
    act(() => redraw());
    const before = view.times();
    await holdBy(clipSource, 'a1');
    throws = true;
    expect(() => act(() => manager.actions.stop())).toThrow("the app's");
    await settle();
    expect(view.late).toHaveLength(1);
    act(() => view.late[0]());
    expect(view.times()).toEqual(before);
    expectUndoWorks(view);
  });
});

it('a handler that is called again for one release, at once and later, commits once', async () => {
  let again = () => {};
  const view = await mount(
    ownProvider((handlers) => ({
      ...handlers,
      onDragEnd: (event) => {
        handlers.onDragEnd(event);
        handlers.onDragEnd(event);
        again = () => handlers.onDragEnd(event);
      },
    }))
  );
  await dragBy(clipSource, 'a1');
  expect(view.calls.move).toHaveBeenCalledTimes(1);
  act(() => again());
  expect(view.calls.move).toHaveBeenCalledTimes(1);
});

it('a move is committed by onDragEnd alone, without the other handlers', async () => {
  const view = await mount(ownProvider(({ onDragEnd }) => ({ onDragEnd })));
  await dragBy(clipSource, 'a1');
  expect(view.calls.move.mock.calls.map(([id]) => id)).toEqual(['a1']);
});

it('so is one that it is given later, when no start was ever heard', async () => {
  let late = () => {};
  const view = await mount(
    ownProvider(({ onDragEnd }) => ({ onDragEnd: (event) => void (late = () => onDragEnd(event)) }))
  );
  await dragBy(clipSource, 'a1');
  await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
  act(() => late());
  expect(view.calls.move.mock.calls.map(([id]) => id)).toEqual(['a1']);
});

it.each(KINDS)(
  '%s: an event with an operation of its own counts at the release',
  async (_kind, boundary) => {
    const view = await mount(
      ownProvider((handlers) => ({
        ...handlers,
        onDragEnd: (event) => handlers.onDragEnd(withOwnOperation(event)),
      }))
    );
    await dragBy(clipSource, 'a1', boundary);
    const { move, trim } = view.calls;
    expect([...move.mock.calls, ...trim.mock.calls].map(([id]) => id)).toEqual(['a1']);
  }
);

// A test of an app's may do so: no operation runs, so there is no signal to go by.
it.each(KINDS)(
  '%s: made-up events of a real draggable count as they come',
  async (_k, boundary) => {
    const view = await mountLate();
    await waitFor(() => expect(clipSource('a1', boundary)).toBeTruthy());
    const x = boundary === 'right' ? -30 : 30;
    const operation = {
      source: clipSource('a1', boundary),
      transform: { x, y: 0 },
      position: { initial: { x: 0, y: 0 }, current: { x, y: 0 } },
    };
    const event = { canceled: false, operation } as unknown as EndEvent;
    act(() => latest.onDragStart(event as unknown as Parameters<Handlers['onDragStart']>[0]));
    act(() => latest.onDragMove(event as unknown as Parameters<Handlers['onDragMove']>[0]));
    act(() => latest.onDragEnd(event));
    const { move, trim } = view.calls;
    expect([...move.mock.calls, ...trim.mock.calls].map(([id]) => id)).toEqual(['a1']);
  }
);

describe("an app's provider that hands every event to both hooks", () => {
  const EDGE = 'edge';
  const Edge: React.FC = () => {
    const { ref } = useDraggable({
      id: EDGE,
      data: { annotationId: 'a', edge: 'end' },
      plugins: [Feedback.configure({ feedback: 'none' })],
    });
    return <div ref={ref} />;
  };
  const byId = (wanted: string) => () =>
    [...manager.registry.draggables].find(({ id }) => id === wanted);
  const edgeSource = byId(EDGE);
  /** A draggable of the app's own, with an id of the app's in the field we use. */
  const PoolItem: React.FC = () => {
    const { ref } = useDraggable({
      id: 'pool',
      data: { clipId: 'pool-1', trackIndex: 0 },
      plugins: [Feedback.configure({ feedback: 'none' })],
    });
    return <div ref={ref} />;
  };
  type Order = 'clips first' | 'annotations first';
  type Case = [Order, string, Boundary | typeof EDGE | undefined, boolean];
  const WHAT: [string, Boundary | typeof EDGE | undefined, boolean][] = [
    ...KINDS.map(([name, boundary]) => [name, boundary, true] as [string, typeof boundary, true]),
    ['an edge', EDGE, true],
    ['an edge without a preview', EDGE, false],
  ];
  const CASES = (['clips first', 'annotations first'] as const).flatMap((order) =>
    WHAT.map((what): Case => [order, ...what])
  );

  /** `late` has one call for each release, when the app keeps them. */
  async function mountBoth(
    order: Order,
    hasPreview: boolean,
    { isLate = false, isStrict = false, otherId = 'c' } = {}
  ) {
    const note = (id: string, start: number) => ({ id, start, end: start + 1, lines: [id] });
    const store = createAnnotationStore([note('a', 1), note('b', 4)]);
    // Another list of the app's: by default it does not hold the edge that is dragged.
    const otherStore = createAnnotationStore([note(otherId, 1)]);
    const late: (() => void)[] = [];
    const Both: Wrapper = ({ children }) => {
      const clips = useClipDragHandlers();
      const { annotationPreview } = usePlaybackControls();
      const options = {
        preview: hasPreview ? annotationPreview : undefined,
        axis: evenTime(useZoom().samplesPerPixel),
        duration: Infinity,
        linkEndpoints: true,
      };
      const others = useAnnotationDragHandlers({ ...options, store: otherStore });
      const annotations = useAnnotationDragHandlers({ ...options, store });
      const all = [clips, others, annotations];
      if (order === 'annotations first') all.reverse();
      const end = (event: EndEvent) => all.forEach(({ onDragEnd }) => onDragEnd(event));
      return (
        <ClipInteractionOptions enabled>
          <DragDropProvider
            onDragStart={(...args) => all.forEach(({ onDragStart }) => onDragStart(...args))}
            onDragMove={(...args) => all.forEach(({ onDragMove }) => onDragMove(...args))}
            onDragEnd={(event) => (isLate ? void late.push(() => end(event)) : end(event))}
          >
            <Edge />
            <PoolItem />
            {children}
          </DragDropProvider>
        </ClipInteractionOptions>
      );
    };
    const view = await mount(
      isStrict
        ? (props) => (
            <React.StrictMode>
              <Both {...props} />
            </React.StrictMode>
          )
        : Both
    );
    vi.mocked(console.warn).mockClear();
    const { move, trim } = view.calls;
    return Object.assign(view, {
      late,
      otherStore,
      /** What was stored, and how often. */
      stored: () => [
        ...[...move.mock.calls, ...trim.mock.calls].map(([id]) => id),
        ...(store.getAnnotations()[0].end > 2 ? [EDGE] : []),
      ],
    });
  }
  const hold = async (what: Case[2]) => {
    if (what !== EDGE) return holdBy(clipSource, 'a1', what);
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    await lift(edgeSource);
    await moveTo(40);
  };
  const release = () => act(async () => manager.actions.stop());
  const named = (what: Case[2]) => (what === EDGE ? EDGE : 'a1');

  it.each(CASES)('%s: %s is stored', async (order, _name, what, hasPreview) => {
    const view = await mountBoth(order, hasPreview);
    await hold(what);
    await release();
    expect(view.stored()).toEqual([named(what)]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each(CASES)('%s, in StrictMode: %s is stored', async (order, _name, what, hasPreview) => {
    const view = await mountBoth(order, hasPreview, { isStrict: true });
    await hold(what);
    await release();
    expect(view.stored()).toEqual([named(what)]);
  });

  it.each(CASES)('%s, later: %s is stored, once', async (order, _name, what, hasPreview) => {
    const view = await mountBoth(order, hasPreview, { isLate: true });
    await hold(what);
    await release();
    act(() => view.late[0]());
    expect(view.stored()).toEqual([named(what)]);
    expect(console.warn).not.toHaveBeenCalled();
    await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
    act(() => view.late[0]());
    expect(view.stored()).toEqual([named(what)]);
  });

  it.each(CASES)(
    '%s: %s is held while one of the other kind is released',
    async (order, _name, what, hasPreview) => {
      const view = await mountBoth(order, hasPreview, { isLate: true });
      await hold(what);
      await release();
      await hold(what === EDGE ? undefined : EDGE);
      act(() => view.late[0]());
      expect(view.stored()).toEqual([named(what)]);
      await release();
      act(() => view.late[1]());
      expect(view.stored().sort()).toEqual(['a1', EDGE]);
      expect(console.warn).not.toHaveBeenCalled();
    }
  );

  it.each(CASES)(
    '%s: %s is stored after one of the other kind was released',
    async (order, _name, what, hasPreview) => {
      const view = await mountBoth(order, hasPreview, { isLate: true });
      await hold(what);
      await release();
      await hold(what === EDGE ? undefined : EDGE);
      await release();
      act(() => view.late[0]());
      expect(view.stored()).toContain(named(what));
      expect(console.warn).not.toHaveBeenCalled();
    }
  );

  it.each(CASES)(
    '%s: %s is stored after an item of the app was dropped',
    async (order, _name, what, hasPreview) => {
      const view = await mountBoth(order, hasPreview, { isLate: true });
      await hold(what);
      await release();
      await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
      await lift(byId('pool'));
      await moveTo(40);
      await release();
      act(() => view.late[1]());
      act(() => view.late[0]());
      expect(view.stored()).toEqual([named(what)]);
      await waitFor(() => expect(manager.dragOperation.status.idle).toBe(true));
      act(() => view.late[1]());
      expect(console.warn).not.toHaveBeenCalled();
    }
  );

  it('an item of the app that is dropped at once is nothing to us', async () => {
    const view = await mountBoth('clips first', true);
    await lift(byId('pool'));
    await moveTo(40);
    await release();
    expect(view.stored()).toEqual([]);
    expect(console.warn).not.toHaveBeenCalled();
    expectUndoWorks(view);
  });

  // Each hook takes the end for itself.
  it('two lists that hold the same annotation: both store it', async () => {
    const view = await mountBoth('clips first', false, { otherId: 'a' });
    await hold(EDGE);
    await release();
    expect(view.stored()).toEqual([EDGE]);
    expect(view.otherStore.getAnnotations()[0].end).toBeGreaterThan(2);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it.each(['clips first', 'annotations first'] as const)(
    '%s: undo does nothing while an edge is held, and works after it',
    async (order) => {
      const view = await mountBoth(order, true);
      await hold(EDGE);
      act(() => editor.undo());
      expect(view.arrangement.canUndo).toBe(true);
      await release();
      expectUndoWorks(view);
    }
  );
});

/** A draggable of the app's own that carries the data of a clip. */
const Carrier: React.FC<{ data: object }> = ({ data }) => {
  const { ref } = useDraggable({
    id: 'carrier',
    data,
    plugins: [Feedback.configure({ feedback: 'none' })],
  });
  return <div ref={ref} />;
};
const carrier = () => [...manager.registry.draggables].find(({ id }) => id === 'carrier');
/** `wire`: how the app hands the handlers on. */
function mountCarrier(
  data: object,
  wire: (handlers: Handlers) => Partial<Handlers> = (handlers) => handlers
) {
  const Own = ownProvider(wire);
  return mount(({ children }) => (
    <Own>
      <Carrier data={data} />
      {children}
    </Own>
  ));
}

// The element of a clip leaves the page with it, and the drop is cancelled; a row of the app's can stay.
it('a clip that is removed while a row of the app holds it: the drop says so', async () => {
  const view = await mountCarrier({ clipId: 'a1', trackId: 'A', trackIndex: 0 });
  await lift(carrier);
  await moveTo(40);
  vi.mocked(console.warn).mockClear();
  act(() => void view.arrangement.removeClip('a1'));
  await act(async () => manager.actions.stop());
  expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('The move was dropped'));
  expect(view.calls.move).not.toHaveBeenCalled();
});

it.each(['at once', 'later'])(
  'an item of the app that its drop makes a clip of, our handler called %s: the clip stays there',
  async (when) => {
    let drop = (handOn: () => void) => handOn();
    const view = await mountCarrier({ clipId: 'new', trackId: 'A', trackIndex: 0 }, (handlers) => ({
      ...handlers,
      onDragEnd: (event) => drop(() => handlers.onDragEnd(event)),
    }));
    let late = () => {};
    drop = (handOn) => {
      view.arrangement.addClip('A', clip('new', 20, 1));
      if (when === 'later') late = handOn;
      else handOn();
    };
    await lift(carrier);
    await moveTo(40);
    vi.mocked(console.warn).mockClear();
    await act(async () => manager.actions.stop());
    await settle();
    act(late);
    expect(view.times()[0]).toContainEqual(['new', 20, 1]);
    expect(view.calls.move).not.toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalledWith(expect.stringContaining('onDragEnd was called'));
  }
);

it("a start that is handed on for the app's own item only: the next clip is moved", async () => {
  const view = await mountCarrier({ poolItem: 1 }, (handlers) => ({
    ...handlers,
    onDragStart: (event) => {
      if (event.operation.source?.id === 'carrier') handlers.onDragStart(event);
    },
  }));
  await lift(carrier);
  await moveTo(40);
  await act(async () => manager.actions.stop());
  await settle();
  await lift(() => clipSource('a1'));
  await moveTo(40);
  await act(async () => manager.actions.stop());
  expect(view.calls.move).toHaveBeenCalledTimes(1);
});
