// @vitest-environment jsdom
//
// The React editor edits a beat-based annotation list in beats (#1099), by
// core's rules (tested there): the edge drag and the boundary keys take the
// tempos of the arrangement, engine or not, and are refused where there is none.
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
import { inBeats, mountDragBench } from './helpers/annotationDragBench';

/** The warnings about an annotation. */
const said = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls.map(String).filter((text) => text.includes('annotation "'));

const LIST = [inBeats('a', 1, 2), inBeats('b', 2, 3), inBeats('c', 5, 6)];
const beats = (list: readonly AnnotationData[]) => list.map((a) => [a.startBeat, a.endBeat]);
const seconds = (list: readonly AnnotationData[]) => list.map((a) => [a.start, a.end]);
const NO_TEMPO =
  '[waveform-playlist] annotation "a" is beat-based, and there is no tempo to move its beats by: ' +
  'that needs a WebAudioProvider. The change is refused.';

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe.each([true, false])('an edge drag of a beat-based list (preview: %s)', (hasPreview) => {
  it('moves the beats, a linked neighbour with them, and the seconds follow', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store, start, move, end, shown } = await mountDragBench({ list: LIST, hasPreview });
    start('a', 'end');
    move(50);
    expect(beats(shown())).toEqual([
      [1, 2.5],
      [2.5, 3],
      [5, 6],
    ]);
    expect(seconds(shown())[0]).toEqual([1, 2.5]);
    end(false);
    expect(beats(store.getAnnotations())[0]).toEqual([1, 2.5]);
    expect(seconds(store.getAnnotations()).slice(0, 2)).toEqual([
      [1, 2.5],
      [2.5, 3],
    ]);
    expect(said(warn)).toEqual([]);
  });

  it('Escape puts the beats back', async () => {
    const { store, start, move, end } = await mountDragBench({ list: LIST, hasPreview });
    const before = store.getAnnotations();
    start('b', 'start');
    move(-40);
    end(true);
    expect(store.getAnnotations()).toEqual(before);
  });

  it('a change of the tempo ends it: the beats are back, at the new tempo', async () => {
    const { store, engine, start, move, end } = await mountDragBench({ list: LIST, hasPreview });
    start('a', 'end');
    move(50);
    act(() => engine()!.setTempo(120, 1));
    move(80);
    end(false);
    expect(beats(store.getAnnotations())).toEqual(beats(LIST));
    expect(seconds(store.getAnnotations())[0]).toEqual([1, 1.5]);
  });

  it('an engine that leaves ends it; another starts at once, by the tempos of the song', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bench = await mountDragBench({ list: LIST, hasPreview });
    const { store, start, move, end } = bench;
    const before = store.getAnnotations();
    start('a', 'end');
    move(50);
    bench.leave();
    expect(store.getAnnotations()).toEqual(before);
    start('a', 'end');
    move(50);
    end(false);
    expect(beats(store.getAnnotations())[0]).toEqual([1, 2.5]);
    await bench.arrived();
    expect(beats(store.getAnnotations())[0]).toEqual([1, 2.5]);
    expect(said(warn)).toEqual([]);
  });
});

describe('the tempo and the snap of an edge drag', () => {
  // 60 bpm for one beat, then 30: beat 2 is at 3 s.
  const tempos = [{ bpm: 30, beat: 1 }];
  const dragged = async (options: Partial<Parameters<typeof mountDragBench>[0]>, px: number) => {
    const { store, start, move, end } = await mountDragBench({ list: [LIST[0]], ...options });
    start('a', 'end');
    move(px);
    end(false);
    const { endBeat, end: at } = store.getAnnotations()[0];
    return [endBeat, at];
  };

  it('counts at the tempo where the edge is', async () => {
    expect(await dragged({ tempos }, 50)).toEqual([2.25, 3.5]);
  });

  it.each([
    ['second', 2.5, 4],
    ['decisecond', 2.2, 3.4],
    // A beat of the song, not of the ruler's one tempo, as in <daw-editor>.
    ['beat', 2, 3],
    ['bar', 4, 7],
  ] as const)('snaps to a %s under several tempos', async (snap, beat, at) => {
    const px = snap === 'second' ? 60 : snap === 'bar' ? 150 : 42;
    const [endBeat, end] = await dragged({ tempos, snap }, px);
    expect(endBeat).toBeCloseTo(beat, 5);
    expect(end).toBeCloseTo(at, 9);
  });

  // As in <daw-editor> (`daw-editor-annotation-tempo-map.test.ts`): what snaps the clips, the
  // selection and a seek counts the beats of the ruler's `bpm`. Here that is the app's to set:
  // in <daw-editor> it follows the engine.
  it.each([
    ['a tempo set at a beat', 2, { edge: 5, clip: 3.5 }],
    ["an engine at another bpm than the provider's", 0, { edge: 6, clip: 4.5 }],
  ])(
    '%s: an edge snaps to the beats of the engine, a clip to those of bpm',
    async (_, beat, at) => {
      let snap!: SnapFunction | undefined;
      const Reader = () => {
        snap = useSnapFunction('beat');
        return null;
      };
      const [, end] = await dragged(
        {
          list: [inBeats('a', 4, 6)],
          tempos: [
            { bpm: 120, beat: 0 },
            { bpm: 60, beat },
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

  it("'smart' snaps to the smallest step the beats ruler draws", async () => {
    // A beat is 100 px wide: a quarter of a beat.
    expect(await dragged({ snap: 'smart' }, 15)).toEqual([2.25, 2.25]);
  });

  it("goes through the app's own function, which counts in samples", async () => {
    const snap = vi.fn((sample: number) => Math.round(sample / 24000) * 24000);
    expect(await dragged({ tempos, snap }, 42)).toEqual([2.25, 3.5]);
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

describe('a boundary key on a beat-based annotation', () => {
  type Tempo = typeof BLOCKED | null;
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

  it('moves its edge by 10 ms at the tempo there', async () => {
    // 30 bpm from beat 1 on: 10 ms is 0.005 of a beat there.
    const { store, engine, press } = await mountDragBench({
      list: LIST,
      tempos: [{ bpm: 30, beat: 1 }],
    });
    press('a', '}');
    const [a, b] = beats(store.getAnnotations());
    expect(a).toEqual([1, expect.closeTo(2.005, 5)]);
    expect(b).toEqual([a[1], 3]);
    act(() => engine()!.setTempo(1, 1));
    press('a', '{');
    expect(beats(store.getAnnotations())[0][1]).toBeCloseTo(2.005 - 0.01 / 60, 5);
  });

  it.each<[string, Tempo]>([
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

  it('is true under WebAudioProvider, engine or not, and one function for a mount', async () => {
    const bench = await mountDragBench({ list: LIST, children: list });
    const [first] = asked;
    expect(first!()).toBe(true);
    bench.leave();
    expect(first!()).toBe(true);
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

describe('the app writes only the seconds of a beat-based annotation', () => {
  const alone = (id: string) =>
    `[waveform-playlist] annotation "${id}": start/end of a beat-based annotation follow its ` +
    'beats under WebAudioProvider. The seconds were put back; set startBeat/endBeat.';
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

  it('a rule that rounds only the beats leaves the seconds of the rounded beats', async () => {
    const beat = (at?: number) => Math.round(at!);
    const { store, press } = await mountDragBench({
      list: [LIST[0]],
      beforeChange: (list) =>
        list.map((a) => ({ ...a, startBeat: beat(a.startBeat), endBeat: beat(a.endBeat) })),
    });
    const before = store.getAnnotations();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    press('a', '}');
    expect(store.getAnnotations()).toEqual(before);
    expect(said(warn)).toEqual([alone('a')]);
  });

  it('beside one whose beats move, only the one with seconds alone is named', async () => {
    const { store } = await mountDragBench({ list: LIST });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() =>
      store.update((list) => put('c', { endBeat: 7, end: 99 })(put('b', { end: 2.9 })(list)))
    );
    expect(said(warn)).toEqual([alone('b')]);
  });

  it('no warning for beats, with or without seconds, for a tempo, an edit or a cancel', async () => {
    const { store, engine, start, move, end, press } = await mountDragBench({
      list: LIST,
      hasPreview: false,
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update(put('c', { endBeat: 7 })));
    act(() => store.update(put('c', { endBeat: 8, end: 99 })));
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

  it('they are put back between two engines too', async () => {
    const { store, leave, arrived } = await mountDragBench({ list: LIST });
    leave();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update(put('a', { end: 1.5 })));
    expect(store.getAnnotations()[0].end).toBe(2);
    expect(said(warn)).toEqual([alone('a')]);
    await arrived();
    expect(store.getAnnotations()[0].end).toBe(2);
  });
});
