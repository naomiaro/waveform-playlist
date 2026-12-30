// @vitest-environment jsdom
//
// #1297: the app can pause, play or stop the engine itself
// (`useEngineRefs().playoutRef.current`), not only through the provider's
// `pause()` and `stop()`. The provider follows it to the same state, as
// `<daw-editor>` does (daw-editor-engine-direct.test.ts).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationStore, ClipTrack } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import { TestProvider, adapterFactory, renderWithArrangement } from './helpers/arrangementProvider';
import type { RecordingAdapter } from './helpers/arrangementProvider';
import {
  useCurrentTime,
  useEngineRefs,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
  useTimeline,
} from '../contexts/providerContexts';

const TRACK = {
  kind: 'audio',
  id: 'a',
  name: 'a',
  clips: [{ id: 'clip', start: 0, duration: 20, offset: 0 }],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} as unknown as ClipTrack;
const TRACKS = [TRACK];

type Seen = ReturnType<typeof usePlaybackControls> & {
  phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
  isReady: boolean;
  currentTime: number;
  currentTimeRef: ReturnType<typeof usePlaybackRefs>['currentTimeRef'];
  engine: () => EditorEngine;
};
let seen: Seen;

const Probe: React.FC = () => {
  const controls = usePlaybackControls();
  const { phase } = usePlaybackPhaseContext();
  const { isReady } = useTimeline();
  const { currentTime } = useCurrentTime();
  const { currentTimeRef } = usePlaybackRefs();
  const { playoutRef } = useEngineRefs();
  seen = {
    ...controls,
    phase,
    isReady,
    currentTime,
    currentTimeRef,
    engine: () => playoutRef.current!,
  };
  return null;
};

async function mount(annotationStore?: AnnotationStore) {
  const { factory } = renderWithArrangement([TRACK], { children: <Probe />, annotationStore });
  await waitFor(() => expect(seen.isReady).toBe(true));
  return factory.latest();
}

/** Plays from 2, and the clock has come to 5. */
async function playing() {
  const adapter = await mount();
  await act(() => seen.play(2));
  expect(seen.phase).toBe('playing');
  adapter.setTime(5);
  return adapter;
}

/** The arguments of the last play that reached the adapter: its start and its end. */
const lastPlay = (adapter: RecordingAdapter) => {
  const plays = adapter.calls.filter((call) => call.method === 'play');
  return plays[plays.length - 1].args;
};

const frames = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 60)));

describe('the app pauses or stops the engine itself (#1297)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('pause: paused where the engine is, and the frame loop ends', async () => {
    const adapter = await playing();
    act(() => seen.engine().pause());
    expect(seen.phase).toBe('paused');
    expect(seen.currentTime).toBe(5);

    adapter.setTime(9); // a loop that still ran would follow the clock
    await frames();
    expect(seen.currentTimeRef.current).toBe(5);
  });

  it('pause: the next Play goes on from there, and Stop returns to where the play began', async () => {
    const adapter = await playing();
    act(() => seen.engine().pause());
    act(() => seen.stop());
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);

    await act(() => seen.play());
    adapter.setTime(6);
    act(() => seen.engine().pause());
    await act(() => seen.play());
    expect(seen.phase).toBe('playing');
    expect(lastPlay(adapter)[0]).toBe(6);
  });

  it('pause: a play of an annotation is carried on to its end by the next Play', async () => {
    const annotation = { id: 'x', start: 2, end: 6, lines: ['x'] };
    const adapter = await mount(createAnnotationStore([annotation]));
    await act(async () => {
      await seen.playAnnotation(annotation);
    });
    adapter.setTime(4);
    act(() => seen.engine().pause());
    await act(() => seen.play());
    expect(lastPlay(adapter)).toEqual([4, 6]);
  });

  it('pause in the same batch as the play that it pauses', async () => {
    await mount();
    await act(async () => {
      await seen.play(2);
      seen.engine().pause();
    });
    expect(seen.phase).toBe('paused');
    expect(seen.currentTime).toBe(2);
  });

  it('pause while nothing plays: the cursor stays', async () => {
    const adapter = await mount();
    act(() => seen.seekTo(3));
    adapter.setTime(7);
    act(() => seen.engine().pause());
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(3);
  });

  it('play after a pause: playing again, with the frame loop, and Stop returns there', async () => {
    const adapter = await playing();
    act(() => seen.engine().pause());
    act(() => seen.engine().play());
    expect(seen.phase).toBe('playing');
    adapter.setTime(9);
    await frames();
    expect(seen.currentTimeRef.current).toBe(9);
    act(() => seen.pause());
    expect(seen.phase).toBe('paused');
    act(() => seen.stop());
    expect(seen.currentTime).toBe(5); // as after the provider's own Play from there
  });

  it.each([
    ['a seek while stopped', () => seen.seekTo(8), 8],
    ['a selection while stopped', () => seen.setSelection(3, 6), 3],
  ])('play after %s starts at the cursor', async (_label, move, position) => {
    const adapter = await mount();
    act(move);
    act(() => seen.engine().play());
    expect(lastPlay(adapter)[0]).toBe(position);
    expect(seen.currentTimeRef.current).toBe(position);
  });

  it('play after a pause and a seek starts at the cursor', async () => {
    await playing();
    act(() => seen.pause());
    act(() => seen.seekTo(8));
    act(() => seen.engine().play());
    expect(seen.currentTimeRef.current).toBe(8);
  });

  it('play on a rebuilt engine starts at the cursor', async () => {
    const [first, second] = [adapterFactory(), adapterFactory()];
    const view = (createAdapter: typeof first.createAdapter) => (
      <TestProvider tracks={TRACKS} createAdapter={createAdapter}>
        <Probe />
      </TestProvider>
    );
    const { rerender } = render(view(first.createAdapter));
    await waitFor(() => expect(seen.isReady).toBe(true));
    act(() => seen.seekTo(8));
    rerender(view(second.createAdapter));
    await waitFor(() => expect(second.adapters).toHaveLength(1));
    await waitFor(() => expect(seen.engine()).toBeTruthy());
    act(() => seen.engine().play());
    expect(lastPlay(second.latest())[0]).toBe(8);
    expect(seen.currentTimeRef.current).toBe(8);
  });

  it('play after a pause that cancelled a waiting play starts at the cursor', async () => {
    const adapter = await mount();
    let resumed = () => {};
    vi.spyOn(adapter, 'init').mockImplementationOnce(
      () => new Promise<void>((resolve) => (resumed = resolve))
    );
    let waiting: Promise<void> | undefined;
    act(() => {
      waiting = seen.play(3);
    });
    act(() => seen.seekTo(8)); // the play that waits starts there now
    act(() => seen.pause());
    await act(async () => {
      resumed();
      await waiting;
    });
    const cursor = seen.currentTimeRef.current;
    act(() => seen.engine().play());
    expect(cursor).toBe(8);
    expect(seen.currentTimeRef.current).toBe(8);
  });

  it('play after a pause carries a play of an annotation on to its end', async () => {
    const annotation = { id: 'x', start: 2, end: 6, lines: ['x'] };
    const adapter = await mount(createAnnotationStore([annotation]));
    await act(async () => {
      await seen.playAnnotation(annotation);
    });
    adapter.setTime(4);
    act(() => seen.pause());
    act(() => seen.engine().play());
    expect(seen.phase).toBe('playing');
    adapter.setTime(6.5);
    await frames();
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
  });

  it('play while stopped, and while another play runs with an end', async () => {
    const adapter = await mount();
    act(() => seen.engine().play(3));
    expect(seen.phase).toBe('playing');
    await act(() => seen.play(1, 2));
    act(() => seen.engine().play(8));
    adapter.setTime(9); // past the end of the play before
    await frames();
    expect(seen.phase).toBe('playing');
    act(() => seen.stop());
    expect(seen.currentTime).toBe(8);
  });

  it('play replaces a play that still waits for the audio context', async () => {
    const adapter = await mount();
    let resumed = () => {};
    vi.spyOn(adapter, 'init').mockImplementationOnce(
      () => new Promise<void>((resolve) => (resumed = resolve))
    );
    let waiting: Promise<void> | undefined;
    act(() => {
      waiting = seen.play(1);
    });
    act(() => seen.engine().play(4));
    await act(async () => {
      resumed();
      await waiting;
    });
    const starts = adapter.calls
      .filter((call) => call.method === 'play')
      .map(({ args }) => args[0]);
    expect(starts).toEqual([4]);
    expect(seen.phase).toBe('playing');
  });

  it('stop after a pause: stopped where the play began', async () => {
    await playing();
    act(() => seen.pause());
    expect(seen.phase).toBe('paused');
    act(() => seen.engine().stop());
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
  });
});
