// @vitest-environment jsdom
//
// The React editor edits a tick-based annotation list in ticks (#1099), by
// core's rules (tested there): the edge drag and the boundary keys take the
// tempo of the engine there is, and are refused while there is none.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, renderHook } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import { createAnnotationStore, type AnnotationData } from '@waveform-playlist/core';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
  type AnnotationTextIntegrationProps,
} from '../AnnotationIntegrationContext';
import { MediaElementProvider } from '../MediaElementProvider';
import { AnnotationList } from '../components/AnnotationList';
import { PlayoutAdapterContext, BLOCKED } from '../contexts/providerContexts';
import { useSnapFunction } from '../hooks/useSnapFunction';
import type { SnapFunction } from '../contexts/ClipInteractionContext';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { inTicks, mapAdapter, mountDragBench } from './helpers/annotationDragBench';
import { recordingAdapter } from './helpers/arrangementProvider';

/** The warnings about an annotation. */
const said = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls.map(String).filter((text) => text.includes('annotation "'));

const LIST = [inTicks('a', 960, 1920), inTicks('b', 1920, 2880), inTicks('c', 4800, 5760)];
const ticks = (list: readonly AnnotationData[]) => list.map((a) => [a.startTick, a.endTick]);
const seconds = (list: readonly AnnotationData[]) => list.map((a) => [a.start, a.end]);
const NO_TEMPO =
  '[waveform-playlist] annotation "a" is tick-based, and there is no tempo to move its ticks by: ' +
  'that needs a WebAudioProvider whose engine is ready. The change is refused.';

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe.each([true, false])('an edge drag of a tick-based list (preview: %s)', (hasPreview) => {
  it('moves the ticks, a linked neighbour with them, and the seconds follow', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store, start, move, end, shown } = await mountDragBench({ list: LIST, hasPreview });
    start('a', 'end');
    move(50);
    expect(ticks(shown())).toEqual([
      [960, 2400],
      [2400, 2880],
      [4800, 5760],
    ]);
    expect(seconds(shown())[0]).toEqual([1, 2.5]);
    end(false);
    expect(ticks(store.getAnnotations())[0]).toEqual([960, 2400]);
    expect(seconds(store.getAnnotations()).slice(0, 2)).toEqual([
      [1, 2.5],
      [2.5, 3],
    ]);
    expect(said(warn)).toEqual([]);
  });

  it('Escape puts the ticks back', async () => {
    const { store, start, move, end } = await mountDragBench({ list: LIST, hasPreview });
    const before = store.getAnnotations();
    start('b', 'start');
    move(-40);
    end(true);
    expect(store.getAnnotations()).toEqual(before);
  });

  it('a change of the tempo ends it: the ticks are back, at the new tempo', async () => {
    const { store, engine, start, move, end } = await mountDragBench({ list: LIST, hasPreview });
    start('a', 'end');
    move(50);
    act(() => engine()!.setTempo(120, 960));
    move(80);
    end(false);
    expect(ticks(store.getAnnotations())).toEqual(ticks(LIST));
    expect(seconds(store.getAnnotations())[0]).toEqual([1, 1.5]);
  });

  it('an engine that leaves ends it; none starts until the next is there, with one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bench = await mountDragBench({ list: LIST, hasPreview });
    const { store, start, move, end } = bench;
    const before = store.getAnnotations();
    start('a', 'end');
    move(50);
    bench.leave();
    expect(store.getAnnotations()).toEqual(before);
    expect(said(warn)).toEqual([]);
    start('a', 'end');
    move(60);
    end(false);
    expect(bench.preview()).toBeNull();
    expect(store.getAnnotations()).toEqual(before);
    expect(said(warn)).toEqual([NO_TEMPO]);
    await bench.arrived();
    start('a', 'end');
    move(50);
    end(false);
    expect(ticks(store.getAnnotations())[0]).toEqual([960, 2400]);
  });
});

describe('the tempo and the snap of an edge drag', () => {
  // 60 bpm for one beat, then 30: tick 1920 is at 3 s.
  const tempos = [{ bpm: 30, tick: 960 }];
  const dragged = async (options: Partial<Parameters<typeof mountDragBench>[0]>, px: number) => {
    const { store, start, move, end } = await mountDragBench({ list: [LIST[0]], ...options });
    start('a', 'end');
    move(px);
    end(false);
    const { endTick, end: at } = store.getAnnotations()[0];
    return [endTick, at];
  };

  it('counts at the tempo where the edge is', async () => {
    expect(await dragged({ tempos }, 50)).toEqual([2160, 3.5]);
  });

  it.each([true, false])(
    'reads the exact tick where the adapter has one (it does: %s)',
    async (isExact) => {
      const makeAdapter = () => {
        const adapter = mapAdapter();
        const whole = adapter.secondsToTicks!;
        return Object.assign(adapter, {
          // Off by a beat, to see which one is read.
          secondsToTicks: (s: number) => whole(s) + (isExact ? 960 : 0),
          ...(isExact ? {} : { secondsToTicksExact: undefined }),
        });
      };
      expect(await dragged({ makeAdapter }, 50)).toEqual([2400, 2.5]);
    }
  );

  it("counts at the engine's one bpm with an adapter that converts nothing", async () => {
    expect(await dragged({ makeAdapter: () => recordingAdapter() }, 50)).toEqual([2400, 2.5]);
  });

  it.each([
    ['second', 2400, 4],
    ['decisecond', 2112, 3.4],
    // A beat of the ticks, not of the ruler's one tempo, as in <daw-editor>.
    ['beat', 1920, 3],
    ['bar', 3840, 7],
  ] as const)('snaps to a %s under several tempos', async (snap, tick, at) => {
    const px = snap === 'second' ? 60 : snap === 'bar' ? 150 : 42;
    const [endTick, end] = await dragged({ tempos, snap }, px);
    expect(endTick).toBe(tick);
    expect(end).toBeCloseTo(at, 9);
  });

  // As in <daw-editor> (`daw-editor-annotation-tempo-map.test.ts`): what snaps the clips, the
  // selection and a seek counts the beats of the ruler's `bpm`. Here that is the app's to set:
  // in <daw-editor> it follows the engine.
  it.each([
    ['a tempo set at a tick', 1920, { edge: 5, clip: 3.5 }],
    ["an engine at another bpm than the provider's", 0, { edge: 6, clip: 4.5 }],
  ])(
    '%s: an edge snaps to the beats of the engine, a clip to those of bpm',
    async (_, tick, at) => {
      let snap!: SnapFunction | undefined;
      const Reader = () => {
        snap = useSnapFunction('beat');
        return null;
      };
      const [, end] = await dragged(
        {
          list: [inTicks('a', 3840, 5760)],
          tempos: [
            { bpm: 120, tick: 0 },
            { bpm: 60, tick },
          ],
          rulerBpm: 120,
          snap: 'beat',
          children: <Reader />,
        },
        30
      );
      expect(end).toBeCloseTo(at.edge, 9);
      expect(snap!((at.clip - 0.2) * 48000) / 48000).toBe(at.clip);
    }
  );

  it("'smart' snaps to the smallest step the beats ruler draws, in the engine's ppqn", async () => {
    // A beat is 100 px wide: a quarter of a beat, 240 of its 960 ticks.
    expect(await dragged({ snap: 'smart' }, 15)).toEqual([2160, 2.25]);
  });

  it("goes through the app's own function, which counts in samples", async () => {
    const snap = vi.fn((sample: number) => Math.round(sample / 24000) * 24000);
    expect(await dragged({ tempos, snap }, 42)).toEqual([2160, 3.5]);
    expect(snap).toHaveBeenLastCalledWith(3.42 * 48000);
  });
});

it('a snapped edge in seconds is on the line itself, not on the nearest sample', async () => {
  const { store, start, move, end } = await mountDragBench({
    list: [{ id: 's', start: 0, end: 1, lines: [] }],
    snap: 'beat',
    rulerBpm: 133,
  });
  start('s', 'end');
  move(40);
  end(false);
  // The third beat is at sample 64962.4.
  expect(store.getAnnotations()[0].end).toBeCloseTo(180 / 133, 12);
});

describe('a boundary key on a tick-based annotation', () => {
  type Tempo = { tempo: () => null } | typeof BLOCKED | null;
  const keys = (tempo: Tempo, store = createAnnotationStore(LIST)) => {
    const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) =>
      tempo === null ? (
        <>{children}</>
      ) : (
        <PlayoutAdapterContext value={tempo as never}>{children}</PlayoutAdapterContext>
      );
    const { result } = renderHook(
      () =>
        useAnnotationKeyboardControls({
          store,
          activeAnnotationId: 'a',
          duration: Infinity,
          linkEndpoints: true,
          editable: true,
        }),
      { wrapper }
    );
    const press = (key: string) =>
      act(() => result.current.shortcuts.find((s) => s.key === key)!.action());
    return { store, press };
  };

  it('moves its edge by 10 ms at the tempo there, and by one tick at the least', async () => {
    // 30 bpm from tick 960 on: 10 ms is 4.8 ticks there.
    const { store, engine, press } = await mountDragBench({
      list: LIST,
      tempos: [{ bpm: 30, tick: 960 }],
    });
    press('a', '}');
    expect(ticks(store.getAnnotations()).slice(0, 2)).toEqual([
      [960, 1925],
      [1925, 2880],
    ]);
    act(() => engine()!.setTempo(1, 960));
    press('a', '{');
    expect(ticks(store.getAnnotations())[0]).toEqual([960, 1924]);
  });

  it.each<[string, Tempo]>([
    ['between two engines', { tempo: () => null }],
    ['under MediaElementProvider', BLOCKED],
    ['outside a provider', null],
  ])('is refused %s, with one warning', (_, tempo) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store, press } = keys(tempo);
    const before = store.getAnnotations();
    press('}');
    expect(store.getAnnotations()).toBe(before);
    expect(said(warn)).toEqual([NO_TEMPO]);
  });
});

describe("the list's action buttons: `hasTempo`", () => {
  let asked: AnnotationTextIntegrationProps['hasTempo'][] = [];
  const FakeList: React.FC<AnnotationTextIntegrationProps> = ({ hasTempo }) => {
    asked.push(hasTempo);
    return null;
  };
  const list = (
    <AnnotationIntegrationContext
      value={{ AnnotationText: FakeList } as unknown as AnnotationIntegration}
    >
      <AnnotationList />
    </AnnotationIntegrationContext>
  );
  afterEach(() => {
    asked = [];
  });

  it('is true while there is an engine, and one function for a mount', async () => {
    const bench = await mountDragBench({ list: LIST, children: list });
    const [first] = asked;
    expect(first!()).toBe(true);
    bench.leave();
    expect(first!()).toBe(false);
    await bench.arrived();
    expect(first!()).toBe(true);
    expect(new Set(asked).size).toBe(1);
  });

  it('is false under MediaElementProvider', () => {
    const waveformData = WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: 48000,
      samples_per_pixel: 480,
      bits: 8,
      length: 1,
      data: [-10, 10],
    });
    render(
      <MediaElementProvider
        track={{ source: 'x.mp3', name: 'x', waveformData }}
        annotationStore={createAnnotationStore(LIST)}
      >
        {list}
      </MediaElementProvider>
    );
    expect(asked[0]!()).toBe(false);
  });
});

describe('the app writes only the seconds of a tick-based annotation', () => {
  const alone = (id: string) =>
    `[waveform-playlist] annotation "${id}": start/end of a tick-based annotation follow its ` +
    'ticks under WebAudioProvider. The seconds were put back; set startTick/endTick.';
  const put = (id: string, fields: Partial<AnnotationData>) => (list: readonly AnnotationData[]) =>
    list.map((a) => (a.id === id ? { ...a, ...fields } : a));

  it('they are put back, with one warning for each annotation', async () => {
    const { store } = await mountDragBench({ list: LIST });
    const before = store.getAnnotations();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update(put('a', { end: 1.5 })));
    act(() => store.update(put('a', { start: 0.5 })));
    act(() => store.update(put('c', { end: 9 })));
    expect(store.getAnnotations()).toEqual(before);
    expect(said(warn)).toEqual([alone('a'), alone('c')]);
  });

  it('several in one change: each has its warning, once', async () => {
    const { store } = await mountDragBench({ list: LIST });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update((list) => put('b', { end: 2.9 })(put('a', { start: 0.5 })(list))));
    expect(said(warn)).toEqual([alone('a'), alone('b')]);
    act(() => store.update((list) => put('c', { end: 9 })(put('a', { start: 0.5 })(list))));
    expect(said(warn)).toEqual([alone('a'), alone('b'), alone('c')]);
  });

  it('one whose seconds stay, by a rule of the app, has no warning', async () => {
    let isPinned = false;
    const { store } = await mountDragBench({
      list: LIST,
      beforeChange: (list) => (isPinned ? put('b', { end: 2.9 })(list) : list),
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    isPinned = true;
    act(() => store.update(put('a', { start: 0.5 })));
    expect(store.getAnnotations()[1].end).toBe(2.9);
    expect(said(warn)).toEqual([alone('a')]);
  });

  // What the guide says of the warning: these lists end up right all the same.
  it('an older list put back after a tempo change gets the seconds of the new tempo', async () => {
    const { store, engine } = await mountDragBench({ list: [LIST[0]] });
    const older = store.getAnnotations();
    act(() => engine()!.setTempo(120));
    const now = store.getAnnotations();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.set(older));
    expect(store.getAnnotations()).toEqual(now);
    expect(said(warn)).toEqual([alone('a')]);
  });

  it('a rule that rounds only the ticks leaves the seconds of the rounded ticks', async () => {
    const beat = (tick?: number) => Math.round(tick! / 960) * 960;
    const { store, press } = await mountDragBench({
      list: [LIST[0]],
      beforeChange: (list) =>
        list.map((a) => ({ ...a, startTick: beat(a.startTick), endTick: beat(a.endTick) })),
    });
    const before = store.getAnnotations();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    press('a', '}');
    expect(store.getAnnotations()).toEqual(before);
    expect(said(warn)).toEqual([alone('a')]);
  });

  it('beside one whose ticks move, only the one with seconds alone is named', async () => {
    const { store } = await mountDragBench({ list: LIST });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() =>
      store.update((list) => put('c', { endTick: 6720, end: 99 })(put('b', { end: 2.9 })(list)))
    );
    expect(said(warn)).toEqual([alone('b')]);
  });

  it('no warning for ticks, with or without seconds, for a tempo, an edit or a cancel', async () => {
    const { store, engine, start, move, end, press } = await mountDragBench({
      list: LIST,
      hasPreview: false,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update(put('c', { endTick: 6720 })));
    act(() => store.update(put('c', { endTick: 7680, end: 99 })));
    act(() => engine()!.setTempo(90));
    press('a', '{');
    start('a', 'end');
    move(20);
    move(0);
    act(() => engine()!.setTempo(120));
    start('a', 'end');
    move(20);
    end(true);
    expect(said(warn)).toEqual([]);
  });

  it('they stay between two engines', async () => {
    const { store, leave, arrived } = await mountDragBench({ list: LIST });
    leave();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update(put('a', { end: 1.5 })));
    expect(store.getAnnotations()[0].end).toBe(1.5);
    expect(said(warn)).toEqual([]);
    await arrived();
    expect(store.getAnnotations()[0].end).toBe(2);
  });
});
