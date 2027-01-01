// @vitest-environment jsdom
//
// The drag of an annotation's edge and @dnd-kit's own are one: whatever ends the
// first ends the second, which would keep the grabbing cursor over the page until
// the release. With the real sensor and manager, in the built-in lane and with a
// `DragDropProvider` of the app's own around `useAnnotationDragHandlers`.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup } from '@testing-library/react';
import React from 'react';
import { Feedback } from '@dnd-kit/dom';
import {
  DragDropProvider,
  useDragDropManager,
  useDragDropMonitor,
  useDraggable,
} from '@dnd-kit/react';
import type { AnnotationData } from '@waveform-playlist/core';
import {
  AnnotationIntegrationContext,
  type AnnotationBoxIntegrationProps,
  type AnnotationBoxesWrapperIntegrationProps,
  type AnnotationIntegration,
} from '../AnnotationIntegrationContext';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { WaveformAnnotationBoxes } from '../components/WaveformAnnotationBoxes';
import { WaveformExtentContext } from '../components/waveformLayoutContext';
import {
  useActiveAnnotation,
  useAnnotationOptions,
  usePlaybackControls,
  useZoom,
} from '../contexts/providerContexts';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useDragSensors } from '../hooks/useDragSensors';
import { inBeats, mountDragBench } from './helpers/annotationDragBench';
import { evenTime } from './helpers/evenTime';

type Manager = NonNullable<ReturnType<typeof useDragDropManager>>;
let manager: Manager;
let controls: ReturnType<typeof usePlaybackControls>;
let selected: string | null;

/** An app's monitor inside the provider: it hears every event before the drag's handlers do. */
let monitor: Parameters<typeof useDragDropMonitor>[0] = {};

const NO_FEEDBACK = [Feedback.configure({ feedback: 'none' })];

/** A box with the handle of its end. */
const Box: React.FC<
  Pick<AnnotationBoxIntegrationProps, 'annotationId' | 'editable' | 'tabIndex'>
> = (props) => {
  manager = useDragDropManager()!;
  useDragDropMonitor(monitor);
  const { ref } = useDraggable({
    id: `end-${props.annotationId}`,
    data: { annotationId: props.annotationId, edge: 'end' },
    disabled: !props.editable,
    plugins: NO_FEEDBACK,
  });
  return (
    <div role="option" tabIndex={props.tabIndex} data-annotation-id={props.annotationId}>
      <div ref={ref} data-end={props.annotationId} />
    </div>
  );
};
const Wrapper: React.FC<AnnotationBoxesWrapperIntegrationProps> = ({ children, widgetProps }) => (
  <div {...(widgetProps as React.HTMLAttributes<HTMLDivElement>)}>{children}</div>
);
const INTEGRATION = {
  AnnotationBox: Box,
  AnnotationBoxesWrapper: Wrapper,
  AnnotationText: () => null,
} as unknown as AnnotationIntegration;

const Lane: React.FC = () => (
  <AnnotationIntegrationContext value={INTEGRATION}>
    <WaveformExtentContext
      value={{ displayDuration: 60, tracksFullWidth: 6000, annotationEdgeEnd: Infinity }}
    >
      <WaveformAnnotationBoxes />
    </WaveformExtentContext>
  </AnnotationIntegrationContext>
);

/** The app's own rows: no preview, every move is stored. */
const Own: React.FC = () => {
  const handlers = useAnnotationDragHandlers({
    store: usePlaybackControls().annotationStore,
    axis: evenTime(useZoom().samplesPerPixel),
    duration: Infinity,
    linkEndpoints: true,
  });
  const { editable } = useAnnotationOptions();
  return (
    <DragDropProvider sensors={useDragSensors()} {...handlers}>
      {['a', 'b'].map((id) => (
        <Box key={id} annotationId={id} editable={editable} tabIndex={0} />
      ))}
    </DragDropProvider>
  );
};

const Probe: React.FC = () => {
  controls = usePlaybackControls();
  selected = useActiveAnnotation().activeAnnotationId;
  return null;
};

const handle = (id: string) => document.querySelector<HTMLElement>(`[data-end="${id}"]`)!;
const box = (id: string) => document.querySelector<HTMLElement>(`[data-annotation-id="${id}"]`)!;
const pointer = (type: string, clientX: number, buttons: number, target: EventTarget) =>
  act(async () => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        cancelable: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: 'mouse',
        button: type === 'pointermove' ? -1 : 0,
        buttons,
        clientX,
        clientY: 10,
      })
    );
    await new Promise((resolve) => setTimeout(resolve, 30));
  });
const escape = (target: EventTarget) => {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
  act(() => void target.dispatchEvent(event));
};
const isDragging = () => !manager.dragOperation.status.idle;
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 30)));

const page = document as unknown as Record<string, unknown>;
beforeEach(() => {
  monitor = {};
  page.elementFromPoint ??= () => null;
  page.getAnimations ??= () => [];
  document.body.setPointerCapture ??= () => {};
});
afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

const LIST = [inBeats('a', 1, 2), inBeats('b', 2, 3)];
const ends = (list: readonly AnnotationData[]) => list.map((a) => [a.startBeat, a.endBeat]);

describe.each([
  ['the built-in lane', Lane],
  ["an app's own provider", Own],
])('a held edge in %s', (_name, View) => {
  async function mount(before?: React.ReactNode) {
    const bench = await mountDragBench({
      list: LIST,
      children: (
        <>
          {before}
          <Probe />
          <View />
        </>
      ),
    });
    return bench;
  }
  async function press() {
    await pointer('pointerdown', 100, 1, handle('a'));
  }
  async function hold(before?: React.ReactNode) {
    const bench = await mount(before);
    await press();
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    expect(isDragging()).toBe(true);
    expect(ends(bench.shown())).toEqual([
      [1, 2.5],
      [2.5, 3],
    ]);
    return bench;
  }
  const release = () => pointer('pointerup', 150, 0, document);

  it('Escape takes it back and does nothing else; the next Escape goes on', async () => {
    const { store } = await hold();
    act(() => controls.setActiveAnnotationId('a'));
    const heard: boolean[] = [];
    const hear = (event: Event) => void heard.push(event.defaultPrevented);
    window.addEventListener('keydown', hear);
    // The box in focus is the selected one: its own Escape deselects.
    escape(box('a'));
    window.removeEventListener('keydown', hear);
    // A shortcut passes over a key whose default is prevented.
    expect(heard).toEqual([true]);
    await settle();
    expect(isDragging()).toBe(false);
    expect(selected).toBe('a');
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));
    await release();
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));
    if (View === Lane) {
      escape(box('a'));
      expect(selected).toBeNull();
    }
  });

  it("Escape is the drag's before a shortcut of the app has it", async () => {
    const action = vi.fn();
    await hold(<KeyboardShortcuts additionalShortcuts={[{ key: 'Escape', action }]} />);
    escape(box('b'));
    await settle();
    expect(isDragging()).toBe(false);
    expect(action).not.toHaveBeenCalled();
    escape(document.body);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('another key, and Escape with nothing held, are left alone', async () => {
    await hold();
    const other = new KeyboardEvent('keydown', { key: 'x', bubbles: true, cancelable: true });
    act(() => void document.body.dispatchEvent(other));
    expect(other.defaultPrevented).toBe(false);
    expect(isDragging()).toBe(true);
    await release();
    const late = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void document.body.dispatchEvent(late));
    expect(late.defaultPrevented).toBe(false);
  });

  type Bench = Awaited<ReturnType<typeof mount>>;
  const CAUSES: [string, (bench: Bench) => unknown][] = [
    ['another tempo', ({ engine }) => act(() => engine()!.setTempo(90))],
    [
      'other times from the app',
      ({ store }) =>
        act(() =>
          store.update((list) =>
            list.map((a) => (a.id === 'a' ? { ...a, startBeat: 0.5, start: 0.5 } : a))
          )
        ),
    ],
    [
      'its removal',
      ({ store }) => act(() => store.update((list) => list.filter((a) => a.id !== 'a'))),
    ],
    ['an engine that leaves', ({ leave }) => leave()],
    ['another zoom', ({ editor }) => act(() => editor().zoomOut())],
    ['`editable` switched off', ({ setEditable }) => setEditable(false)],
  ];
  it.each(CAUSES)("%s ends @dnd-kit's drag with it, before the release", async (_what, cause) => {
    const bench = await hold();
    await cause(bench);
    await settle();
    expect(isDragging()).toBe(false);
    expect(bench.preview()).toBeNull();
    const now = ends(bench.store.getAnnotations());
    await release();
    expect(ends(bench.store.getAnnotations())).toEqual(now);
  });

  it('`editable` switched off between the press and the first move: no drag', async () => {
    const { setEditable, store } = await mount();
    await press();
    setEditable(false);
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    expect(isDragging()).toBe(false);
    await release();
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));
  });

  it('a list in beats without an engine is dragged by the tempos of the song', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { view, engine, store } = await mount();
    act(() => view.update({ createAdapter: () => new Promise(() => {}) }));
    expect(engine()).toBeNull();
    warn.mockClear();
    await press();
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    expect(isDragging()).toBe(true);
    await release();
    expect(warn).not.toHaveBeenCalled();
    expect(ends(store.getAnnotations())[0]).toEqual([1, 2.5]);
  });

  /** Escape is left alone: no edge is held any more. */
  const expectNothingHeld = () => {
    const late = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    act(() => void document.body.dispatchEvent(late));
    expect(late.defaultPrevented).toBe(false);
  };

  it('cancelled by a listener as it starts: nothing of it is left', async () => {
    let refuses = true;
    monitor = {
      onDragStart: (_event, held) => {
        if (refuses) held.actions.stop({ canceled: true });
      },
    };
    const { store, preview } = await mount();
    await press();
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    await release();
    expect(isDragging()).toBe(false);
    expect(preview()).toBeNull();
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));
    expectNothingHeld();

    // The next one moves its own edge.
    refuses = false;
    await pointer('pointerdown', 100, 1, handle('b'));
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    await release();
    expect(ends(store.getAnnotations())).toEqual([
      [1, 2],
      [2, 3.5],
    ]);
  });

  // As a cancel, also for a drag whose moves are in the store.
  it('its end lost to a monitor that throws: what it moved goes back', async () => {
    monitor = {
      onDragEnd: () => {
        throw new Error("the app's");
      },
    };
    const { store, preview } = await hold();
    expect(() => act(() => manager.actions.stop())).toThrow("the app's");
    await settle();
    expect(preview()).toBeNull();
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));
    // Until the release, dnd-kit's sensor takes Escape too.
    await release();
    expectNothingHeld();
  });

  it('a second press after a cancelled one drags again', async () => {
    const { store } = await hold();
    escape(document.body);
    await settle();
    await release();
    await press();
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', 150, 1, document);
    await release();
    expect(ends(store.getAnnotations())[0]).toEqual([1, 2.5]);
  });
});

it('a lane that an `Activity` hides leaves nothing held after the release', async () => {
  let show!: (mode: 'visible' | 'hidden') => void;
  const Page: React.FC = () => {
    const [mode, setMode] = React.useState<'visible' | 'hidden'>('visible');
    show = setMode;
    return (
      <React.Activity mode={mode}>
        <Lane />
      </React.Activity>
    );
  };
  const { store } = await mountDragBench({ list: LIST, children: <Page /> });
  await pointer('pointerdown', 100, 1, handle('a'));
  await pointer('pointermove', 120, 1, document);
  await pointer('pointermove', 150, 1, document);
  expect(isDragging()).toBe(true);
  await act(async () => show('hidden'));
  await pointer('pointerup', 150, 0, document);
  expect(isDragging()).toBe(false);
  expect(ends(store.getAnnotations())).toEqual(ends(LIST));
  await act(async () => show('visible'));
  expect(ends(store.getAnnotations())).toEqual(ends(LIST));
});

describe.each([
  ['', React.Fragment],
  [' in StrictMode', React.StrictMode],
])('a lane that leaves the page with an edge held%s (#615)', (_name, Mode) => {
  let show!: (shows: 'one' | 'another' | 'none') => void;
  const Page: React.FC = () => {
    const [shows, setShows] = React.useState<'one' | 'another' | 'none'>('one');
    show = setShows;
    return shows === 'none' ? null : <Lane key={shows} />;
  };

  it.each(['none', 'another'] as const)('%s in its place: React reports nothing', async (shows) => {
    const { store, preview } = await mountDragBench({
      list: LIST,
      children: (
        <Mode>
          <Page />
        </Mode>
      ),
    });
    const hold = async () => {
      await pointer('pointerdown', 100, 1, handle('a'));
      await pointer('pointermove', 120, 1, document);
      await pointer('pointermove', 150, 1, document);
      expect(isDragging()).toBe(true);
      expect(preview()).not.toBeNull();
    };
    await hold();
    const held = manager;
    const canceled: boolean[] = [];
    held.monitor.addEventListener('dragend', (event) => void canceled.push(event.canceled));
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    await act(async () => show(shows));
    expect(error.mock.calls.map(([message]) => message)).toEqual([]);
    expect(canceled).toEqual([true]);
    expect(held.registry.plugins.values).toEqual([]);
    expect(preview()).toBeNull();
    await pointer('pointerup', 150, 0, document);
    expect(ends(store.getAnnotations())).toEqual(ends(LIST));

    if (shows === 'none') return;
    await hold();
    await pointer('pointerup', 150, 0, document);
    expect(ends(store.getAnnotations())[0]).toEqual([1, 2.5]);
  });
});

describe("an app's onDragEnd that calls the handler later, or not at all", () => {
  type Handlers = ReturnType<typeof useAnnotationDragHandlers>;
  type EndEvent = Parameters<Handlers['onDragEnd']>[0];
  const MOVED = [
    [1, 2.5],
    [2.5, 3],
  ];

  async function mountLate(hasPreview = true, list = LIST) {
    const late: ((changes?: Partial<EndEvent>) => void)[] = [];
    let latest: Handlers;
    const Late: React.FC = () => {
      const { annotationStore, annotationPreview } = usePlaybackControls();
      const handlers = useAnnotationDragHandlers({
        store: annotationStore,
        preview: hasPreview ? annotationPreview : undefined,
        axis: evenTime(useZoom().samplesPerPixel),
        duration: Infinity,
        linkEndpoints: true,
      });
      latest = handlers;
      return (
        <DragDropProvider
          sensors={useDragSensors()}
          {...handlers}
          onDragEnd={(event) =>
            void late.push((changes) => latest.onDragEnd({ ...event, ...changes }))
          }
        >
          {list.map(({ id }) => (
            <Box key={id} annotationId={id} editable tabIndex={0} />
          ))}
        </DragDropProvider>
      );
    };
    const bench = await mountDragBench({ list, children: <Late /> });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    return { ...bench, late, warn, now: () => ends(bench.store.getAnnotations()) };
  }
  const hold = async (id: string, to = 150) => {
    await pointer('pointerdown', 100, 1, handle(id));
    await pointer('pointermove', 120, 1, document);
    await pointer('pointermove', to, 1, document);
    expect(isDragging()).toBe(true);
  };
  const drag = async (id: string) => {
    await hold(id);
    await pointer('pointerup', 150, 0, document);
  };
  const LATE_WARNING = expect.stringContaining('onDragEnd was called for a drag that');

  it('the preview ends at the release; the call stores what was released, once', async () => {
    const { late, now, preview, store, warn } = await mountLate();
    await drag('a');
    expect(preview()).toBeNull();
    expect(now()).toEqual(ends(LIST));
    act(() => late[0]());
    expect(now()).toEqual(MOVED);
    expect(warn).not.toHaveBeenCalled();
    act(() => store.set(LIST));
    act(() => late[0]());
    expect(now()).toEqual(ends(LIST));
    expect(warn).toHaveBeenCalledWith(LATE_WARNING);
  });

  it('handled at once: a later call for it stores nothing, and says so', async () => {
    const { late, now, store, warn } = await mountLate();
    await hold('a');
    manager.monitor.addEventListener('dragend', () => late[0]());
    await pointer('pointerup', 150, 0, document);
    expect(now()).toEqual(MOVED);
    expect(warn).not.toHaveBeenCalled();
    act(() => store.set(LIST));
    act(() => late[0]());
    expect(now()).toEqual(ends(LIST));
    expect(warn).toHaveBeenCalledWith(LATE_WARNING);
  });

  it('at another zoom, the same time', async () => {
    const { late, now, editor } = await mountLate();
    await drag('a');
    act(() => editor().zoomOut());
    act(() => late[0]());
    expect(now()).toEqual(MOVED);
  });

  it('a drag made after another zoom is stored too', async () => {
    const { late, now, editor } = await mountLate();
    act(() => editor().zoomOut());
    await drag('a');
    act(() => late[0]());
    expect(now()[0][1]).toBeGreaterThan(2);
  });

  it('a next drag that is cancelled leaves it', async () => {
    const { late, now, warn } = await mountLate();
    await drag('a');
    await hold('b');
    await act(async () => manager.actions.stop({ canceled: true }));
    act(() => late[0]());
    expect(now()).toEqual(MOVED);
    expect(warn).not.toHaveBeenCalled();
  });

  it('so does one whose end a monitor lost', async () => {
    const { late, now, warn } = await mountLate();
    await drag('a');
    await hold('b');
    manager.monitor.addEventListener('dragend', () => {
      throw new Error("the app's");
    });
    expect(() => act(() => manager.actions.stop())).toThrow("the app's");
    await settle();
    act(() => late[0]());
    expect(now()).toEqual(MOVED);
    expect(warn).not.toHaveBeenCalled();
  });

  it('called with a cancel: nothing is stored', async () => {
    const { late, now, warn } = await mountLate();
    await drag('a');
    act(() => late[0]({ canceled: true }));
    act(() => late[0]({ canceled: true }));
    expect(now()).toEqual(ends(LIST));
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([true, false])('leaves the drag under way alone (a preview: %s)', async (hasPreview) => {
    const { late, now, preview, shown } = await mountLate(hasPreview, [
      ...LIST,
      inBeats('c', 5, 6),
    ]);
    await drag('a');
    await hold('c');
    act(() => late[0]());
    const during = [...MOVED, [5, 6.5]];
    expect(ends(shown())).toEqual(during);
    expect(now()).toEqual(hasPreview ? [...MOVED, [5, 6]] : during);
    await pointer('pointermove', 170, 1, document);
    expect(ends(shown())).toEqual([...MOVED, [5, 6.7]]);
    await pointer('pointerup', 170, 0, document);
    expect(preview()).toBeNull();
    act(() => late[1]());
    expect(now()).toEqual([...MOVED, [5, 6.7]]);
  });

  it('an older drag than the last one: nothing', async () => {
    const { late, now, warn } = await mountLate();
    await drag('a');
    await drag('b');
    act(() => late[0]());
    expect(now()).toEqual(ends(LIST));
    expect(warn).toHaveBeenCalledWith(LATE_WARNING);
    act(() => late[1]());
    expect(now()).toEqual([
      [1, 2],
      [2, 3.5],
    ]);
  });

  it('the app gives the annotation other times first: they stay', async () => {
    const { late, now, store } = await mountLate();
    await drag('a');
    act(() => store.set([inBeats('a', 0.25, 0.5), LIST[1]]));
    act(() => late[0]());
    expect(now()).toEqual([
      [0.25, 0.5],
      [2, 3],
    ]);
  });

  // The moves are in the app's list already: only a cancel takes them back.
  it('without a preview: a release leaves what is stored, a cancel puts it back', async () => {
    const { now, late, warn } = await mountLate(false);
    await drag('a');
    expect(now()).toEqual(MOVED);
    act(() => late[0]());
    expect(now()).toEqual(MOVED);
    expect(warn).not.toHaveBeenCalled();
    await hold('b');
    await act(async () => manager.actions.stop({ canceled: true }));
    expect(now()).toEqual(MOVED);
  });
});
