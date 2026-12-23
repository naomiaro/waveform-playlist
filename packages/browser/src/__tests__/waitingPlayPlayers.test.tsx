// @vitest-environment jsdom
//
// A play that waits while its engine or media player is replaced, fails or
// goes, and what `await play()` waits for (#1341).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import React, { Activity, StrictMode, useEffect, useLayoutEffect } from 'react';
import type { ArrangementTrack } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { recordingAdapter, TestProvider, testArrangement } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  useCurrentTime,
  useEngineRefs,
  useIsPlaying,
  usePlaybackControls,
} from '../contexts/providerContexts';
import { ComposedMediaElementWaveform } from './testCompositions';

let probe: ReturnType<typeof useIsPlaying> &
  ReturnType<typeof usePlaybackControls> &
  ReturnType<typeof useCurrentTime>;
const Probe = () => {
  probe = { ...useIsPlaying(), ...usePlaybackControls(), ...useCurrentTime() };
  return null;
};
/** Plays from an effect: before the provider's own of that commit. */
const PlayOnMount = () => {
  const { play } = usePlaybackControls();
  useEffect(() => void play(2), [play]);
  return null;
};

const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Whether `promise` has settled by now. */
function watch(promise: Promise<void>) {
  let isSettled = false;
  void promise.then(() => {
    isSettled = true;
  });
  return () => isSettled;
}

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('WebAudioProvider', () => {
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ArrangementTrack;

  /** An adapter whose `init()` waits for `open()`, and that notes its plays. */
  function heldAdapter() {
    let open = () => {};
    const init = new Promise<void>((resolve) => {
      open = resolve;
    });
    const plays: number[] = [];
    const adapter = recordingAdapter(undefined, { movesEnd: true });
    return {
      adapter: Object.assign(adapter, {
        init: () => init,
        play: (from: number) => void plays.push(from),
      }) as PlayoutAdapter,
      open,
      plays,
    };
  }

  async function mount(first: () => PlayoutAdapter) {
    const arrangement = testArrangement([track]);
    const tree = (createAdapter: () => PlayoutAdapter | Promise<PlayoutAdapter>, extra = false) => (
      <TestProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
        <Probe />
        {extra ? <PlayOnMount /> : null}
      </TestProvider>
    );
    const view = render(tree(first));
    await settle();
    expect(probe.canPlay).toBe(true);
    return { ...view, tree };
  }

  it('play() waits for the engine after the one it waited for', async () => {
    const [first, second] = [heldAdapter(), heldAdapter()];
    const view = await mount(() => first.adapter);
    let isSettled = () => false;
    act(() => {
      isSettled = watch(probe.play(3));
    });
    view.rerender(view.tree(() => second.adapter));
    await settle();
    first.open();
    await settle();
    expect(isSettled()).toBe(false);
    second.open();
    await settle();
    expect(isSettled()).toBe(true);
    expect([first.plays, second.plays]).toEqual([[], [3]]);
  });

  it('play() settles when the provider goes while it waits', async () => {
    const held = heldAdapter();
    const view = await mount(() => held.adapter);
    let isSettled = () => false;
    act(() => {
      isSettled = watch(probe.play(3));
    });
    await settle();
    expect(isSettled()).toBe(false);
    view.unmount();
    await settle();
    expect(isSettled()).toBe(true);
    expect(held.plays).toEqual([]);
  });

  it('play() called once the provider has gone settles, and plays nothing', async () => {
    const held = heldAdapter();
    held.open();
    const view = await mount(() => held.adapter);
    const { play } = probe;
    view.unmount();
    const isSettled = watch(play(2));
    await settle();
    expect(isSettled()).toBe(true);
    expect(held.plays).toEqual([]);
  });

  it("a play from a child's layout effect waits as the provider is shown again", async () => {
    const held = heldAdapter();
    let isSettled = () => false;
    const PlayInLayout = () => {
      const { play } = usePlaybackControls();
      useLayoutEffect(() => {
        isSettled = watch(play(2));
      }, [play]);
      return null;
    };
    const arrangement = testArrangement([track]);
    const createAdapter = () => held.adapter;
    const tree = (mode: 'visible' | 'hidden', plays: boolean) => (
      <Activity mode={mode}>
        <TestProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
          <Probe />
          {plays ? <PlayInLayout /> : null}
        </TestProvider>
      </Activity>
    );
    const view = render(tree('visible', false));
    await settle();
    view.rerender(tree('visible', true));
    view.rerender(tree('hidden', true));
    await settle();
    expect(isSettled()).toBe(true);
    view.rerender(tree('visible', true));
    await settle();
    expect(probe.isStarting).toBe(true);
    expect(isSettled()).toBe(false);
    held.open();
    await settle();
    expect(isSettled()).toBe(true);
  });

  it('play() settles while the provider is hidden, and waits again once it is shown', async () => {
    const made: ReturnType<typeof heldAdapter>[] = [];
    const createAdapter = () => {
      made.push(heldAdapter());
      return made[made.length - 1].adapter;
    };
    const arrangement = testArrangement([track]);
    const tree = (mode: 'visible' | 'hidden') => (
      <StrictMode>
        <Activity mode={mode}>
          <TestProvider arrangement={arrangement} sampleRate={48000} createAdapter={createAdapter}>
            <Probe />
          </TestProvider>
        </Activity>
      </StrictMode>
    );
    const ask = (from: number) => {
      let isSettled = () => false;
      act(() => {
        isSettled = watch(probe.play(from));
      });
      return isSettled;
    };
    const view = render(tree('visible'));
    await settle();
    const before = ask(1);
    await settle();
    expect(before()).toBe(false);
    view.rerender(tree('hidden'));
    await settle();
    expect(before()).toBe(true);
    const hidden = ask(2);
    await settle();
    expect(hidden()).toBe(true);
    view.rerender(tree('visible'));
    await settle();
    const after = ask(3);
    await settle();
    expect(after()).toBe(false);
    made.forEach(({ open }) => open());
    await settle();
    expect(after()).toBe(true);
    expect(made[made.length - 1].plays).toEqual([3]);
  });

  describe('an app that asks the provider and its engine in one listener', () => {
    type Engine = NonNullable<ReturnType<typeof useEngineRefs>['playoutRef']['current']>;
    let readEngine: () => Engine | null = () => null;
    const EngineProbe = () => {
      const { playoutRef } = useEngineRefs();
      readEngine = () => playoutRef.current;
      return null;
    };

    async function mountPlaying() {
      const adapter = recordingAdapter(undefined, { movesEnd: true });
      render(
        <TestProvider
          arrangement={testArrangement([track])}
          sampleRate={48000}
          createAdapter={() => adapter}
        >
          <Probe />
          <EngineProbe />
        </TestProvider>
      );
      await settle();
      await act(async () => probe.play(1));
      return { adapter, engine: readEngine()! };
    }

    it.each<[string, (engine: Engine) => void]>([
      ['play(5), engine.stop()', (e) => (void probe.play(5), e.stop())],
      ['pause(), engine.play(4)', (e) => (probe.pause(), e.play(4))],
    ])('%s: what it says is what is heard', async (_name, act1) => {
      const { adapter, engine: playing } = await mountPlaying();
      act(() => probe.stop());
      let isDone = false;
      playing.on('play', () => {
        if (isDone) return;
        isDone = true;
        act1(playing);
      });
      await act(async () => probe.play(3));
      expect(probe.isPlaying).toBe(adapter.isPlaying());
      act(() => probe.stop());
      expect(adapter.isPlaying()).toBe(false);
    });

    it('engine.play(4) on its stop plays from there', async () => {
      const { adapter, engine: playing } = await mountPlaying();
      let isDone = false;
      playing.on('stop', () => {
        if (isDone) return;
        isDone = true;
        playing.play(4);
      });
      act(() => probe.stop());
      expect(probe.isPlaying).toBe(true);
      expect(adapter.getCurrentTime()).toBe(4);
    });
  });

  it("after a build that failed, a play from a child's effect waits for the next engine", async () => {
    const [first, last] = [heldAdapter(), heldAdapter()];
    last.open();
    const view = await mount(() => first.adapter);
    view.rerender(view.tree(() => Promise.reject(new Error('no engine'))));
    await settle();
    view.rerender(view.tree(() => last.adapter, true));
    await settle();
    expect(last.plays).toEqual([2]);
  });
});

describe('MediaElementProvider', () => {
  function fakePlayout() {
    const fake = { time: 0, isAudible: false };
    const playout = {
      playbackRate: 1,
      addTrack() {},
      getTrack: () => undefined,
      setOnPlaybackComplete() {},
      on() {},
      off() {},
      play(_when?: number, offset?: number) {
        fake.isAudible = true;
        fake.time = offset ?? fake.time;
      },
      pause() {
        fake.isAudible = false;
      },
      seekTo(time: number) {
        fake.time = time;
      },
      setPlaybackRate() {},
      getCurrentTime: () => fake.time,
      dispose() {
        fake.isAudible = false;
      },
    } as unknown as MediaElementPlayout;
    return { fake, playout };
  }
  const waveformData = { sample_rate: 48000, duration: 60 } as never;
  const tree = (
    name: string,
    createPlayout: () => MediaElementPlayout,
    { source = 'a.mp3', view = false } = {}
  ) => (
    <MediaElementProvider track={{ source, waveformData, name }} createPlayout={createPlayout}>
      <Probe />
      {view ? <ComposedMediaElementWaveform /> : null}
    </MediaElementProvider>
  );

  // The player's arrival and the start of the play are a few microtasks apart.
  it.each([0, 1, 2, 3, 4, 5, 6, 7, 8])(
    'a play whose player is replaced %i microtasks after it came plays on the next one',
    async (turns) => {
      const made: ReturnType<typeof fakePlayout>[] = [];
      const deliver: (() => void)[] = [];
      const create = (() => {
        const next = fakePlayout();
        made.push(next);
        return new Promise((resolve) => deliver.push(() => resolve(next.playout)));
      }) as unknown as () => MediaElementPlayout;
      const view = render(tree('1', create));
      let isSettled = () => false;
      act(() => {
        isSettled = watch(probe.play(3));
      });
      await settle();
      expect(probe.isStarting).toBe(true);
      deliver[0]();
      for (let i = 0; i < turns; i++) await Promise.resolve();
      const wasPlaying = made.some(({ fake }) => fake.isAudible);
      view.rerender(tree('2', create));
      await settle();
      expect(probe.isPlaying).toBe(false);
      expect(probe.isStarting).toBe(!wasPlaying);
      deliver[1]();
      await settle();
      const last = made[made.length - 1].fake;
      // One that already ran ends with its player, as before.
      expect(probe.isPlaying).toBe(!wasPlaying);
      expect(last.isAudible).toBe(probe.isPlaying);
      expect(probe.isStarting).toBe(false);
      expect(isSettled()).toBe(true);
    }
  );

  it('play() settles when the provider goes before there is a player', async () => {
    const never = (() => new Promise(() => {})) as unknown as () => MediaElementPlayout;
    const view = render(tree('1', never));
    let isSettled = () => false;
    act(() => {
      isSettled = watch(probe.play(3));
    });
    await settle();
    expect(isSettled()).toBe(false);
    view.unmount();
    await settle();
    expect(isSettled()).toBe(true);
  });

  it('new audio drops what a selection drag at rest has drawn', async () => {
    const create = () => fakePlayout().playout;
    const view = render(tree('1', create, { view: true }));
    await settle();
    const playhead = document.querySelector('[data-playhead]') as HTMLElement;
    const overlay = playhead.parentElement!.lastElementChild as HTMLElement;
    overlay.getBoundingClientRect = () =>
      ({ left: 0, top: 0, width: 3000, height: 100 }) as DOMRect;
    act(() => {
      fireEvent.mouseDown(overlay, { button: 0, clientX: 200, clientY: 5 });
    });
    act(() => {
      fireEvent.mouseMove(window, { button: 0, buttons: 1, clientX: 100, clientY: 5 });
    });
    expect(probe.currentTime).toBeGreaterThan(0);
    view.rerender(tree('1', create, { source: 'b.mp3', view: true }));
    await settle();
    expect(probe.currentTime).toBe(0);
  });
});
