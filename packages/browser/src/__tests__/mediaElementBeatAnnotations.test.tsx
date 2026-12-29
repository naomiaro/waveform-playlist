// @vitest-environment jsdom
//
// Beat-based annotations under `MediaElementProvider`: with its `musicalTime`
// they are edited in beats and their seconds follow, as under
// `WebAudioProvider`; without one they are left as they are.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import React, { useLayoutEffect } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import type { DragEndEvent, DragMoveEvent, DragStartEvent } from '@dnd-kit/abstract';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { createAnnotationStore, type MusicalTime } from '@waveform-playlist/core';
import { inBeats } from './helpers/annotationDragBench';
import { adapterFactory, testArrangement } from './helpers/arrangementProvider';
import { WebAudioProvider } from '../web-audio';
import { MediaElementProvider } from '../media-element';
import { usePlaybackControls } from '../contexts/providerContexts';
import { useAnnotationDragHandlers } from '../hooks/useAnnotationDragHandlers';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { evenTime } from './helpers/evenTime';

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

const at = (bpm: number, ...more: MusicalTime['tempos']): MusicalTime => ({
  tempos: [{ beat: 0, bpm }, ...more],
  meters: [],
});
const track = { source: 'a.mp3', waveformData: { sample_rate: 48000, duration: 10 } } as never;
const said = (warn: { mock: { calls: unknown[][] } }) =>
  warn.mock.calls.map(String).filter((text) => text.includes('annotation "'));

/** 100 px to a second, 10 s of audio. */
async function mount(first: MusicalTime | undefined, isInWebAudio = false, hasPreview = true) {
  const store = createAnnotationStore([inBeats('a', 1, 2), inBeats('b', 4, 5)]);
  let handlers!: ReturnType<typeof useAnnotationDragHandlers>;
  let keys!: ReturnType<typeof useAnnotationKeyboardControls>;
  let preview!: () => readonly unknown[] | null;
  const Boxes = () => {
    const { annotationPreview } = usePlaybackControls();
    const options = { store, duration: 10, linkEndpoints: false };
    const drawn = useAnnotationDragHandlers({
      ...options,
      axis: evenTime(480),
      ...(hasPreview && { preview: annotationPreview }),
    });
    useLayoutEffect(() => {
      handlers = drawn;
      preview = annotationPreview.source.getSnapshot;
    });
    keys = useAnnotationKeyboardControls({ ...options, activeAnnotationId: 'b', editable: true });
    return null;
  };
  const addTrack = vi.fn();
  const createPlayout = () =>
    ({
      addTrack,
      getTrack: () => undefined,
      setOnPlaybackComplete() {},
      on() {},
      off() {},
      pause() {},
      stop() {},
      seekTo() {},
      setPlaybackRate() {},
      getCurrentTime: () => 0,
      dispose() {},
    }) as unknown as MediaElementPlayout;
  const child = <Boxes />;
  const arrangement = testArrangement([]);
  const { createAdapter } = adapterFactory();
  const ui = (musicalTime: MusicalTime | undefined) => {
    const player = (
      <MediaElementProvider
        track={track}
        samplesPerPixel={480}
        createPlayout={createPlayout}
        annotationStore={store}
        annotationList={{ editable: true }}
        musicalTime={musicalTime}
      >
        {child}
      </MediaElementProvider>
    );
    if (!isInWebAudio) return player;
    return (
      <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
        {player}
      </WebAudioProvider>
    );
  };
  const view = render(ui(first));
  await waitFor(() => expect(addTrack).toHaveBeenCalled());
  await act(async () => {});
  const operation = {
    source: { data: { annotationId: 'b', edge: 'end' } },
    position: { initial: { x: 0 }, current: { x: 0 } },
  };
  return {
    store,
    seconds: () => store.getAnnotations().map(({ start, end }) => [start, end]),
    beats: () => store.getAnnotations().map(({ startBeat, endBeat }) => [startBeat, endBeat]),
    give: (next: MusicalTime | undefined) => act(() => view.rerender(ui(next))),
    press: (key: string) => act(() => keys.shortcuts.find((s) => s.key === key)!.action()),
    start: () => act(() => handlers.onDragStart({ operation } as unknown as DragStartEvent)),
    move: (x: number) =>
      act(() => handlers.onDragMove({ operation, to: { x } } as unknown as DragMoveEvent)),
    end: () =>
      act(() => handlers.onDragEnd({ canceled: false, operation } as unknown as DragEndEvent)),
    preview: () => preview(),
  };
}

describe('with a `musicalTime`', () => {
  it('the seconds follow the beats, at the start and when it changes', async () => {
    const { seconds, give, beats } = await mount(at(120));
    expect(seconds()).toEqual([
      [0.5, 1],
      [2, 2.5],
    ]);
    give(at(120, { beat: 4, bpm: 60 }));
    expect(seconds()[1]).toEqual([2, 3]);
    expect(beats()).toEqual([
      [1, 2],
      [4, 5],
    ]);
  });

  it('follows lists the app changed in place and gave again in a new object', async () => {
    const tempos = [{ beat: 0, bpm: 120 }];
    const { seconds, give } = await mount({ tempos, meters: [] });
    tempos.push({ beat: 4, bpm: 60 });
    give({ tempos, meters: [] });
    expect(seconds()[1]).toEqual([2, 3]);
  });

  it('an edge drag moves the beats, at the tempo where the edge is', async () => {
    const { start, move, end, beats, seconds } = await mount(at(120, { beat: 5, bpm: 30 }));
    start();
    move(100);
    end();
    expect(beats()[1]).toEqual([4, 5.5]);
    expect(seconds()[1]).toEqual([2, 3.5]);
  });

  it('a boundary key moves them too, and an edge stops at the end of the audio', async () => {
    const { press, start, move, end, beats, seconds } = await mount(at(60));
    press('}');
    expect(beats()[1][1]).toBeCloseTo(5.01, 5);
    start();
    move(5000);
    end();
    expect(beats()[1]).toEqual([4, 10]);
    expect(seconds()[1]).toEqual([4, 10]);
  });

  it('another one ends a drag: the edges are back, at the new tempo', async () => {
    const { start, move, end, give, beats, seconds, preview } = await mount(at(120));
    start();
    move(100);
    expect(preview()).not.toBeNull();
    give(at(60));
    expect(preview()).toBeNull();
    move(200);
    end();
    expect(beats()[1]).toEqual([4, 5]);
    expect(seconds()[1]).toEqual([4, 5]);
  });

  it('without a preview too, before the seconds are worked out again', async () => {
    const { store, start, move, give, beats, seconds } = await mount(at(120), false, false);
    start();
    move(100);
    expect(beats()[1]).toEqual([4, 7]);
    const told: unknown[] = [];
    store.subscribe(() => told.push(beats()[1]));
    give(at(60));
    // The edges are put back, then the seconds follow: no write works them out for the moved edge.
    expect(told).toEqual([
      [4, 5],
      [4, 5],
    ]);
    expect(seconds()[1]).toEqual([4, 5]);
  });

  it('an equal one does not', async () => {
    const { start, move, end, give, beats } = await mount(at(120));
    start();
    move(100);
    give(at(120));
    end();
    expect(beats()[1]).toEqual([4, 7]);
  });

  it('seconds the app writes without their beats are put back, with a warning', async () => {
    const { store, seconds } = await mount(at(120));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    act(() => store.update((list) => list.map((a) => (a.id === 'b' ? { ...a, end: 9 } : a))));
    expect(seconds()[1]).toEqual([2, 2.5]);
    expect(said(warn)).toHaveLength(1);
  });
});

describe.each<[string, MusicalTime | undefined, boolean]>([
  ['without one', undefined, false],
  ['without one, inside a WebAudioProvider', undefined, true],
  ['with one that is not a song', { tempos: [{ beat: 0, bpm: 0 }], meters: [] }, false],
])('%s', (_, musicalTime, isInWebAudio) => {
  it('the seconds stay as they are, and an edit is refused with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { store, start, move, end, press } = await mount(musicalTime, isInWebAudio);
    const before = store.getAnnotations();
    expect(before[1]).toMatchObject({ start: 4, end: 5 });
    press('}');
    start();
    move(100);
    end();
    expect(store.getAnnotations()).toBe(before);
    expect(said(warn)).toHaveLength(2);
    expect(said(warn)[0]).toContain('or a MediaElementProvider with a musicalTime');
  });
});

it('a value that JSON cannot write is refused at every render, without a throw', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const wrong = () => at(BigInt(120) as unknown as number);
  const { give, seconds } = await mount(wrong());
  give(wrong());
  expect(seconds()[1]).toEqual([4, 5]);
  expect(warn).toHaveBeenCalled();
});

it('taken away, it leaves the seconds of its tempos', async () => {
  const { give, seconds } = await mount(at(120));
  give(undefined);
  expect(seconds()[1]).toEqual([2, 2.5]);
});
