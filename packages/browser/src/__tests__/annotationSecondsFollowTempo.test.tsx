// @vitest-environment jsdom
//
// The seconds of a tick-based annotation follow the tempo (#1099), as in
// `<daw-editor>`: the rule is core's `createAnnotationSecondsSweep`, tested
// there; here when the provider asks for it, and what it converts with.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import React, { Activity, StrictMode, useEffect } from 'react';
import {
  createAnnotationStore,
  createClipFromSeconds,
  createTrack,
  type AnnotationData,
  type AnnotationStore,
  type AnnotationStoreOptions,
} from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import {
  recordingAdapter,
  renderWithArrangement,
  type RecordingAdapter,
} from './helpers/arrangementProvider';
import { tempoAdapter, tickTempoAdapter } from './helpers/tempoAdapters';
import {
  useAnnotations,
  useEditorControls,
  useEngineRefs,
  usePlaybackControls,
  usePlaybackPhaseContext,
} from '../contexts/providerContexts';

let playoutRef: React.RefObject<EditorEngine | null>;
let shown: readonly AnnotationData[];
let probe: {
  controls: ReturnType<typeof usePlaybackControls>;
  editor: ReturnType<typeof useEditorControls>;
  phase: string;
};
/** What each render of a reader of the annotations got. */
let renders: (readonly AnnotationData[])[] = [];

const List: React.FC = () => {
  shown = useAnnotations().annotations;
  renders.push(shown);
  return null;
};
const Probe: React.FC = () => {
  playoutRef = useEngineRefs().playoutRef;
  probe = {
    controls: usePlaybackControls(),
    editor: useEditorControls(),
    phase: usePlaybackPhaseContext().phase,
  };
  return null;
};

/** In ticks, 960 to the beat; its seconds are those at 120 bpm. */
const inTicks = (id: string, startTick: number, endTick: number): AnnotationData => ({
  id,
  start: startTick / 1920,
  end: endTick / 1920,
  startTick,
  endTick,
  lines: [id],
});
const VERSE = inTicks('verse', 3840, 4992); // 2 to 2.6 s

interface MountOptions {
  make?: () => RecordingAdapter;
  list?: AnnotationData[];
  storeOptions?: AnnotationStoreOptions;
  wrapper?: React.ComponentType<{ children: React.ReactNode }>;
  extra?: React.ReactNode;
}

async function mount({
  make = tempoAdapter,
  list = [VERSE],
  storeOptions,
  wrapper,
  extra,
}: MountOptions = {}) {
  const store = createAnnotationStore(list, storeOptions);
  const adapters: RecordingAdapter[] = [];
  const factory = (next: () => RecordingAdapter) => async () => {
    const adapter = next();
    adapters.push(adapter);
    return adapter;
  };
  const clip = createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 1 });
  const onError = vi.fn();
  const view = renderWithArrangement([createTrack({ name: 't', clips: [clip] })], {
    createAdapter: factory(make),
    annotationStore: store,
    onError,
    wrapper,
    children: (
      <>
        <List />
        <Probe />
        {extra}
      </>
    ),
  });
  await waitFor(() => expect(playoutRef.current).not.toBeNull());
  await act(async () => {});
  return {
    store,
    view,
    adapters,
    onError,
    clipStart: () => view.arrangement.getTracks()[0].clips[0].start,
    async rebuild(next: () => RecordingAdapter) {
      act(() => view.update({ createAdapter: factory(next) }));
      expect(playoutRef.current).toBeNull();
      await waitFor(() => expect(playoutRef.current).not.toBeNull());
      await act(async () => {});
    },
  };
}

const engine = () => playoutRef.current!;
const times = (list: readonly AnnotationData[]) => list.map((a) => [a.start, a.end]);
function expectTimes(store: AnnotationStore, expected: number[][]) {
  expect(shown).toBe(store.getAnnotations());
  const actual = times(shown);
  expect(actual).toHaveLength(expected.length);
  expected.forEach(([start, end], i) => {
    expect(actual[i][0]).toBeCloseTo(start, 8);
    expect(actual[i][1]).toBeCloseTo(end, 8);
  });
}

afterEach(async () => {
  await act(async () => cleanup());
  renders = [];
  vi.restoreAllMocks();
});

describe('WebAudioProvider: a tick-based annotation at another tempo', () => {
  it.each([
    ['an adapter that converts', tempoAdapter],
    ['one that does not', () => recordingAdapter()],
  ])('is where the clip on its beat is, with %s', async (_, make) => {
    const { store, clipStart } = await mount({ make });
    act(() => engine().setTempo(140));
    expectTimes(store, [[(2 * 120) / 140, (2.6 * 120) / 140]]);
    expect(shown[0].start).toBeCloseTo(clipStart()!, 8);
    expect(shown[0]).toMatchObject({ startTick: 3840, endTick: 4992 });
    act(() => engine().setTempo(120));
    expectTimes(store, [[2, 2.6]]);
  });

  it('follows a tempo at a tick as the clips do', async () => {
    const { store } = await mount({
      make: tickTempoAdapter,
      list: [inTicks('a', 1920, 3840), inTicks('b', 3840, 5760)],
    });
    act(() => engine().setTempo(60, 3840));
    expectTimes(store, [
      [1, 2],
      [2, 4],
    ]);
  });

  it('stays there in an undo and a redo of a clip edit', async () => {
    const { store, view } = await mount();
    act(() => engine().moveClip(view.arrangement.getTracks()[0].clips[0].id, 1));
    act(() => engine().setTempo(60));
    act(() => probe.editor.undo());
    expectTimes(store, [[4, 5.2]]);
    act(() => probe.editor.redo());
    expectTimes(store, [[4, 5.2]]);
  });

  it('a refused tempo changes nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = await mount({
      make: () => Object.assign(recordingAdapter(), { setTempo: () => false }),
    });
    const before = store.getAnnotations();
    act(() => engine().setTempo(60));
    expect(store.getAnnotations()).toBe(before);
  });
});

describe('WebAudioProvider: when the seconds are derived', () => {
  it('at the first engine, by the tempo its adapter has', async () => {
    const { store } = await mount({
      make: () => {
        const adapter = tempoAdapter();
        adapter.setTempo!(60);
        return adapter;
      },
    });
    expectTimes(store, [[4, 5.2]]);
  });

  it('at a new engine with a tempo of its own', async () => {
    const { store, rebuild, clipStart } = await mount();
    await rebuild(() => {
      const adapter = tempoAdapter();
      adapter.setTempo!(100);
      return adapter;
    });
    expectTimes(store, [[2.4, 3.12]]);
    expect(shown[0].start).toBeCloseTo(clipStart()!, 8);
  });

  it('not between two engines, then by the next one, also in a store given meanwhile', async () => {
    const { view } = await mount();
    let arrive!: () => void;
    const held = new Promise<void>((resolve) => (arrive = resolve));
    const createAdapter = async () => {
      await held;
      return tempoAdapter();
    };
    act(() => view.update({ createAdapter }));
    const next = createAnnotationStore([]);
    act(() => view.update({ annotationStore: next }));
    act(() => next.set([{ ...VERSE, start: 7, end: 8 }]));
    expect(times(shown)).toEqual([[7, 8]]);
    arrive();
    await waitFor(() => expect(playoutRef.current).not.toBeNull());
    await act(async () => {});
    expectTimes(next, [[2, 2.6]]);
  });

  it('for annotations the app adds or gives other ticks', async () => {
    const { store } = await mount({ list: [] });
    act(() => engine().setTempo(60));
    act(() => store.set([VERSE]));
    expectTimes(store, [[4, 5.2]]);
    act(() => store.update((list) => list.map((a) => ({ ...a, endTick: 5760 }))));
    expectTimes(store, [[4, 6]]);
  });

  it('for another store, and no longer for the one before it', async () => {
    const { store, view } = await mount();
    act(() => engine().setTempo(60));
    const next = createAnnotationStore([VERSE]);
    act(() => view.update({ annotationStore: next }));
    expectTimes(next, [[4, 5.2]]);
    act(() => engine().setTempo(120));
    expectTimes(next, [[2, 2.6]]);
    expect(times(store.getAnnotations())[0][0]).toBe(4);
  });

  it('for an annotation an effect of a child adds', async () => {
    let added = false;
    const Adds: React.FC = () => {
      const { annotationStore } = usePlaybackControls();
      useEffect(() => {
        if (added) return;
        added = true;
        annotationStore!.set([{ ...VERSE, start: 0, end: 0 }]);
      }, [annotationStore]);
      return null;
    };
    const { store } = await mount({ list: [], extra: <Adds /> });
    expectTimes(store, [[2, 2.6]]);
  });

  it('under StrictMode, with one warning for a time that cannot be used', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = await mount({
      wrapper: StrictMode,
      list: [VERSE, inTicks('far', 9600, 10560)],
      make: () => {
        const adapter = tempoAdapter();
        const convert = adapter.ticksToSeconds!;
        adapter.ticksToSeconds = (tick) => (tick === 10560 ? NaN : convert(tick));
        return adapter;
      },
    });
    act(() => engine().setTempo(60));
    act(() => engine().setTempo(100));
    expectTimes(store, [
      [2.4, 3.12],
      [5, 5.5],
    ]);
    const said = warn.mock.calls.map(String).filter((text) => text.includes('tick-to-seconds'));
    expect(said).toEqual([
      '[waveform-playlist] annotation "far": tick-to-seconds gave NaN — seconds left as they are',
    ]);
  });

  it('after the provider was hidden, and not while it is', async () => {
    let mode: 'visible' | 'hidden' = 'visible';
    const Hides: React.FC<{ children: React.ReactNode }> = ({ children }) => (
      <Activity mode={mode}>{children}</Activity>
    );
    const { store, view } = await mount({ wrapper: Hides });
    mode = 'hidden';
    act(() => view.update({}));
    expect(playoutRef.current).toBeNull();
    const wrong = [{ ...VERSE, start: 7, end: 8 }];
    act(() => store.set(wrong));
    expect(times(store.getAnnotations())).toEqual([[7, 8]]);
    mode = 'visible';
    act(() => view.update({}));
    await waitFor(() => expect(times(store.getAnnotations())).toEqual([[2, 2.6]]));
  });

  it('not after an unmount', async () => {
    const { store, view } = await mount();
    await act(async () => view.unmount());
    store.set([{ ...VERSE, start: 7, end: 8 }]);
    expect(times(store.getAnnotations())).toEqual([[7, 8]]);
  });
});

describe('WebAudioProvider: what a sweep costs and what it must not break', () => {
  it('one more render of what shows the annotations, and none when they are in seconds', async () => {
    const { store } = await mount();
    renders = [];
    act(() => engine().setTempo(140));
    expect(renders).toHaveLength(1);
    act(() => store.set([{ id: 's', start: 1, end: 2, lines: [] }]));
    renders = [];
    act(() => engine().setTempo(100));
    expect(renders).toHaveLength(0);
  });

  it('a change of the app is drawn once, with the seconds of its ticks', async () => {
    const { store } = await mount();
    act(() => engine().setTempo(60));
    renders = [];
    act(() => store.update((list) => [...list, inTicks('b', 5760, 6720)]));
    expect(renders.map(times)).toEqual([
      [
        [4, 5.2],
        [6, 7],
      ],
    ]);
  });

  it('a rule of the app that rounds the seconds is no loop', async () => {
    const round = (value: number) => Math.round(value * 10) / 10;
    const beforeChange = vi.fn((next: readonly AnnotationData[]) =>
      next.map((a) => ({ ...a, start: round(a.start), end: round(a.end) }))
    );
    const { store } = await mount({ storeOptions: { beforeChange } });
    act(() => engine().setTempo(140));
    expectTimes(store, [[1.7, 2.2]]);
    expect(beforeChange).toHaveBeenCalledTimes(1);
    // An edit of the app is one change: the seconds are asked for again, and are the same.
    renders = [];
    const told = vi.fn();
    store.subscribe(told);
    act(() => store.update((list) => list.map((a) => ({ ...a, lines: ['edited'] }))));
    expect(shown[0].lines).toEqual(['edited']);
    expect(beforeChange).toHaveBeenCalledTimes(3);
    expect(told).toHaveBeenCalledTimes(1);
    expect(renders).toHaveLength(1);
  });

  const roundTime = (value: number) => Math.round(value * 10) / 10;
  type Rule = (
    next: readonly AnnotationData[],
    current: readonly AnnotationData[]
  ) => readonly AnnotationData[];
  it.each<[string, Rule]>([
    [
      'rounds',
      (next) => next.map((a) => ({ ...a, start: roundTime(a.start), end: roundTime(a.end) })),
    ],
    [
      'refuses what changes the first one',
      (next, current) => (next[0].start === current[0].start ? next : current),
    ],
    [
      'keeps the first one',
      (next, current) => next.map((a) => (a.id === current[0].id ? { ...current[0] } : a)),
    ],
  ])(
    'an undo of the app has one step for each edit, under a rule that %s',
    async (_, beforeChange) => {
      const { store } = await mount({
        list: [VERSE, inTicks('b', 5760, 6720)],
        storeOptions: { beforeChange },
      });
      act(() => engine().setTempo(140));
      const past: (readonly AnnotationData[])[] = [];
      let last = store.getAnnotations();
      store.subscribe(() => {
        past.push(last);
        last = store.getAnnotations();
      });
      for (const text of ['one', 'two']) {
        act(() =>
          store.update((list) => list.map((a) => (a.id === 'b' ? { ...a, lines: [text] } : a)))
        );
      }
      expect(past.map((list) => list[1].lines[0])).toEqual(['b', 'one']);
    }
  );

  it('two providers of one store at two tempos write once each after an edit', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store } = await mount();
    const first = engine();
    const clip = createClipFromSeconds({ start: 2, duration: 1, sourceDuration: 1 });
    renderWithArrangement([createTrack({ name: 'u', clips: [clip] })], {
      createAdapter: async () => tempoAdapter(),
      annotationStore: store,
      children: <Probe />,
    });
    await waitFor(() => expect(engine()).not.toBe(first));
    await waitFor(() => expect(playoutRef.current).not.toBeNull());
    await act(async () => {});
    act(() => first.setTempo(60));
    act(() => engine().setTempo(100));
    warn.mockClear();
    const told = vi.fn();
    store.subscribe(told);
    act(() => store.update((list) => list.map((a) => ({ ...a, lines: ['edited'] }))));
    expect(told.mock.calls.length).toBeLessThanOrEqual(3);
    expect(warn).not.toHaveBeenCalled();
    expect(times(store.getAnnotations())[0][0]).toBeCloseTo(2.4, 8);
  });

  it('a lock of one annotation is asked again when it is off', async () => {
    let isLocked = true;
    const { store } = await mount({
      storeOptions: {
        beforeChange: (next, current) => (isLocked ? [...current] : next),
      },
    });
    act(() => engine().setTempo(60));
    act(() => engine().setTempo(120));
    isLocked = false;
    act(() => engine().setTempo(60));
    expectTimes(store, [[4, 5.2]]);
  });

  it('a lock that compares ticks and text lets the seconds through (the sample of the upgrade guide)', async () => {
    let isLocked = true;
    const isSameButSeconds = (a: AnnotationData, b: AnnotationData | undefined) =>
      a.id === b?.id &&
      a.startTick != null &&
      a.startTick === b.startTick &&
      a.endTick != null &&
      a.endTick === b.endTick &&
      a.lines.join('\n') === b.lines.join('\n');
    const { store } = await mount({
      storeOptions: {
        beforeChange: (next, current) => {
          const isTempoChange =
            next.length === current.length && next.every((a, i) => isSameButSeconds(a, current[i]));
          return isLocked && !isTempoChange ? current : next;
        },
      },
    });
    act(() => engine().setTempo(60));
    expectTimes(store, [[4, 5.2]]);
    act(() => store.update((list) => list.map((a) => ({ ...a, lines: ['edited'] }))));
    act(() => store.update((list) => list.map((a) => ({ ...a, endTick: 5760 }))));
    act(() => store.set([]));
    expectTimes(store, [[4, 5.2]]);
    expect(shown[0].lines).toEqual(VERSE.lines);
    isLocked = false;
    act(() => store.set([]));
    expect(shown).toEqual([]);
  });

  it('a rule of the app that throws stops neither the tempo change nor an engine', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    let isBroken = false;
    const { store, rebuild, onError, clipStart } = await mount({
      storeOptions: {
        beforeChange: (next) => {
          if (isBroken) throw new Error('no change today');
          return next;
        },
      },
    });
    isBroken = true;
    expect(() => act(() => engine().setTempo(60))).not.toThrow();
    expect(clipStart()).toBe(4);
    expect(times(store.getAnnotations())).toEqual([[2, 2.6]]);
    await rebuild(tempoAdapter);
    expect(onError).not.toHaveBeenCalled();
    expect(
      warn.mock.calls.map(String).filter((text) => text.includes('no change today'))
    ).not.toEqual([]);
  });

  it('a play of the annotation ends where its end is now', async () => {
    const { store, adapters } = await mount({
      make: () => Object.assign(tempoAdapter(), { setPlayEnd: vi.fn() }),
    });
    await act(async () => probe.controls.playAnnotation(store.getAnnotations()[0]));
    expect(probe.phase).toBe('playing');
    const adapter = adapters[0] as RecordingAdapter & { setPlayEnd: ReturnType<typeof vi.fn> };
    adapter.setPlayEnd.mockClear();
    await act(async () => engine().setTempo(100));
    expect(probe.phase).toBe('playing');
    expect(adapter.setPlayEnd.mock.lastCall![0]).toBeCloseTo(3.12, 8);
  });
});
