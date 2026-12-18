// @vitest-environment jsdom
//
// A new selection, or a seek, while a play waits for its audio context or for
// a rebuilt engine: that play starts at the new place (#1270).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider, testArrangement } from './helpers/arrangementProvider';
import {
  useCurrentTime,
  useIsPlaying,
  usePlaybackControls,
  useTimeline,
} from '../contexts/providerContexts';
import type { ClipTrack } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

function deferred() {
  let resolve!: () => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** An adapter that records its plays. */
function fakeAdapter() {
  let now = 0;
  const plays: [number, number | undefined][] = [];
  const adapter = {
    audioContext: {
      currentTime: 0,
      sampleRate: 48000,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    init: async () => {},
    play: (start: number, end?: number) => {
      now = start;
      plays.push([start, end]);
    },
    seek: (time: number) => {
      now = time;
    },
    getCurrentTime: () => now,
    isPlaying: () => false,
    ...Object.fromEntries(
      [
        ...['setTracks', 'addTrack', 'removeTrack', 'updateTrack', 'pause', 'stop', 'setLoop'],
        ...['setMasterVolume', 'setTrackVolume', 'setTrackMute', 'setTrackSolo', 'setTrackPan'],
        'dispose',
      ].map((name) => [name, () => {}])
    ),
  } as unknown as PlayoutAdapter;
  /** From now on init() waits; `open` lets it through and `refuse` rejects it. */
  const holdInit = () => {
    const gate = deferred();
    adapter.init = () => gate.promise;
    return { open: () => gate.resolve(), refuse: () => gate.reject(new Error('no audio')) };
  };
  return { adapter, plays, holdInit };
}

type Probe = ReturnType<typeof usePlaybackControls> & {
  isPlaying: boolean;
  isReady: boolean;
  currentTime: number;
};
let probe: Probe;
const ProbeChild = () => {
  probe = {
    ...usePlaybackControls(),
    ...useIsPlaying(),
    ...useCurrentTime(),
    isReady: useTimeline().isReady,
  };
  return null;
};

/** Run `change` and let what it started settle. */
const step = (change: () => void) =>
  act(async () => {
    change();
    await new Promise((resolve) => setTimeout(resolve, 30));
  });

async function mount() {
  const first = fakeAdapter();
  const next = fakeAdapter();
  const wait = first.holdInit();
  const build = deferred();
  const createFirst = () => first.adapter;
  const createNext = async () => {
    await build.promise;
    return next.adapter;
  };
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [{ id: 'c', start: 0, duration: 10, offset: 0 }],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as unknown as ClipTrack;
  const arrangement = testArrangement([track]);
  const tree = (createAdapter: () => PlayoutAdapter | Promise<PlayoutAdapter>) => (
    <TestProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
      <ProbeChild />
    </TestProvider>
  );
  const view = render(tree(createFirst));
  await waitFor(() => expect(probe.isReady).toBe(true));
  return {
    first,
    next,
    wait,
    /** A new `createAdapter`: the old engine goes, `finishBuild` gives the new one. */
    rebuild: () => step(() => view.rerender(tree(createNext))),
    finishBuild: () => step(() => build.resolve()),
  };
}

describe.each([
  ['a new selection', () => probe.setSelection(3, 5), [3, 5]],
  ['a seek', () => probe.seekTo(3), [3, undefined]],
] as const)('%s while a play waits', (_name, move, played) => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('for its audio context: it starts there, and Stop returns there', async () => {
    const { first, wait } = await mount();
    await step(() => void probe.play(8, 1));
    await step(move);
    expect(first.plays).toEqual([]);
    expect(probe.currentTime).toBe(3);
    await step(wait.open);
    expect(first.plays).toEqual([played]);
    expect(probe.isPlaying).toBe(true);
    await step(() => probe.stop());
    expect(probe.currentTime).toBe(3);
  });

  it('that is then refused its audio context: the cursor rests there', async () => {
    const { wait } = await mount();
    await step(() => void probe.play(8));
    await step(move);
    await step(wait.refuse);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(3);
  });

  it('that the adapter then refuses: the cursor rests there', async () => {
    const { first, wait } = await mount();
    await step(() => void probe.play(8));
    await step(move);
    first.adapter.play = () => {
      throw new Error('refused');
    };
    await step(wait.open);
    expect(probe.isPlaying).toBe(false);
    expect(probe.currentTime).toBe(3);
  });

  it('and the engine is then replaced: the new one starts there', async () => {
    const { next, wait, rebuild, finishBuild } = await mount();
    await step(() => void probe.play(8));
    await step(move);
    await rebuild();
    await finishBuild();
    await step(wait.open);
    expect(next.plays).toEqual([played]);
  });

  it('and the wait ends while the new engine is built: it starts there', async () => {
    const { next, wait, rebuild, finishBuild } = await mount();
    await step(() => void probe.play(8));
    await step(move);
    await rebuild();
    await step(wait.open);
    await finishBuild();
    expect(next.plays).toEqual([played]);
  });

  it('for a second context, an older wait having ended meanwhile', async () => {
    const { next, wait, rebuild, finishBuild } = await mount();
    await step(() => void probe.play(8));
    await step(() => probe.stop());
    await rebuild();
    await finishBuild();
    const second = next.holdInit();
    await step(() => void probe.play(9));
    await step(wait.open);
    await step(move);
    await step(second.open);
    expect(next.plays).toEqual([played]);
  });

  it('but not one that a newer, running play has replaced', async () => {
    const { next, rebuild, finishBuild } = await mount();
    await step(() => void probe.play(1)); // waits for good: the context never comes
    await rebuild();
    await step(() => void probe.play(2));
    await finishBuild();
    expect(next.plays).toEqual([[2, undefined]]);
    await step(move);
    expect(next.plays).toEqual([[2, undefined], played]);
  });
});
