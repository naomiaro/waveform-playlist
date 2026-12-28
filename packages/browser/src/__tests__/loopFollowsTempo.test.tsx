// @vitest-environment jsdom
//
// The loop stays on its beats when the tempo changes: `useLoop()` gives its
// new times. The provider owns the loop (#826), so only a tempo change moves
// what it holds, and a loop set on the engine object does not.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, waitFor } from '@testing-library/react';
import React, { Activity, Suspense, use, useEffect, useLayoutEffect, useState } from 'react';
import { createClipFromSeconds, createMidiClip, createTrack } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import {
  recordingAdapter,
  renderWithArrangement,
  testArrangement,
  type RecordingAdapter,
} from './helpers/arrangementProvider';
import { useEditorControls, useEngineRefs, useLoop } from '../contexts/providerContexts';

type Loop = ReturnType<typeof useLoop>;
type Controls = ReturnType<typeof useEditorControls>;
let loop: Loop;
let controls: Controls;
let playoutRef: React.RefObject<EditorEngine | null>;
let renders = 0;

const Probe: React.FC = () => {
  loop = useLoop();
  controls = useEditorControls();
  playoutRef = useEngineRefs().playoutRef;
  renders += 1;
  return null;
};

const clipAt = (start: number) =>
  createTrack({
    name: 'a',
    timebase: 'beats',
    clips: [createClipFromSeconds({ start, duration: 1, sourceDuration: 1 })],
  });

async function mount(make: () => RecordingAdapter = recordingAdapter, clipStart = 2) {
  const adapters: RecordingAdapter[] = [];
  let hold: Promise<void> | null = null;
  const createAdapter = () => async () => {
    const waiting = hold;
    hold = null;
    await waiting;
    const adapter = make();
    adapters.push(adapter);
    return adapter;
  };
  const view = renderWithArrangement([clipAt(clipStart)], {
    createAdapter: createAdapter(),
    children: <Probe />,
  });
  await waitFor(() => expect(playoutRef.current).not.toBeNull());
  return {
    adapters,
    arrangement: view.arrangement,
    clipStart: () => view.arrangement.getTracks()[0].clips[0].start,
    /** A new engine, held until the returned function is called. */
    rebuild: (nextMake = make) => {
      let open!: () => void;
      hold = new Promise((resolve) => (open = resolve));
      make = nextMake;
      act(() => view.update({ createAdapter: createAdapter() }));
      expect(playoutRef.current).toBeNull();
      return async () => {
        open();
        await waitFor(() => expect(playoutRef.current).not.toBeNull());
      };
    },
  };
}

const engine = () => playoutRef.current!;
const region = () => [loop.loopStart, loop.loopEnd];
const engineRegion = () => [engine().getState().loopStart, engine().getState().loopEnd];
const lastLoop = (adapter: RecordingAdapter) =>
  adapter.calls.filter((call) => call.method === 'setLoop').pop()!.args;

function expectRegion(actual: number[], [start, end]: number[]) {
  expect(actual[0]).toBeCloseTo(start, 8);
  expect(actual[1]).toBeCloseTo(end, 8);
}

const AT_140 = [(2 * 120) / 140, (2.6 * 120) / 140];

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('the clips of a React editor after a tempo change', () => {
  it('audio stays where it is, MIDI stays on its beat, and a timebase decides for a track', async () => {
    const { arrangement } = await mount();
    const audio = clipAt(2);
    act(() =>
      arrangement.setTracks([
        { ...clipAt(2), id: 'plain', timebase: undefined },
        { ...audio, id: 'beats' },
        createTrack({
          name: 'm',
          kind: 'midi',
          clips: [createMidiClip({ midiNotes: [], start: 2, duration: 1 })],
        }),
      ])
    );
    act(() => engine().setTempo(60));
    expect(arrangement.getTracks().map(({ clips }) => clips[0].start)).toEqual([2, 4, 4]);
  });
});

describe('useLoop() after a tempo change', () => {
  it('has the times the loop is at now', async () => {
    const { adapters, clipStart } = await mount();
    act(() => {
      controls.setLoopRegion(2, 2.6);
      controls.setLoopEnabled(true);
    });
    act(() => engine().setTempo(140));
    expectRegion(region(), AT_140);
    expect(loop.loopStart).toBe(clipStart());
    expect(engineRegion()).toEqual(region());
    expect(lastLoop(adapters[0])).toEqual([true, ...region()]);
    act(() => engine().setTempo(120));
    expectRegion(region(), [2, 2.6]);
  });

  it('comes back when the arrangement has one tempo again', async () => {
    const { arrangement, clipStart } = await mount(recordingAdapter, 3);
    act(() => controls.setLoopRegion(1, 3));
    act(() => engine().setTempo(60, 4));
    expectRegion(region(), [1, 4]);
    act(() => arrangement.setMusicalTime({ tempos: [], meters: [] }));
    expectRegion(region(), [1, 3]);
    expect(engineRegion()).toEqual(region());
    expect(clipStart()).toBeCloseTo(3, 8);
  });

  it('stays there in an undo, which brings a clip back to its beat', async () => {
    const { adapters, clipStart } = await mount();
    act(() => controls.setLoopRegion(2, 2.6));
    act(() => engine().moveClip(engine().getState().tracks[0].clips[0].id, 1));
    act(() => engine().setTempo(140));
    act(() => controls.undo());
    expect(clipStart()).toBe(loop.loopStart);
    expectRegion(region(), AT_140);
    act(() => engine().setTempo(120));
    act(() => controls.redo());
    expect(clipStart()).toBeCloseTo(3, 8);
    expect(adapters).toHaveLength(1);
  });

  it('is moved by a tempo at a beat as its beats are', async () => {
    await mount();
    act(() => controls.setLoopRegion(1, 3));
    act(() => engine().setTempo(60, 4));
    expectRegion(region(), [1, 4]);
    act(() => controls.setLoopRegion(1, 5));
    act(() => engine().setTempo(120, 4));
    expectRegion(region(), [1, 3.5]);
    expect(engineRegion()).toEqual(region());
  });

  it('comes back to times between two units of the grid, and keeps them where nothing moves', async () => {
    await mount();
    act(() => controls.setLoopRegion(Math.PI / 2, Math.E));
    act(() => engine().setTempo(60, 100));
    expect(region()).toEqual([Math.PI / 2, Math.E]);
    act(() => engine().setTempo(97.3));
    act(() => engine().setTempo(120));
    expectRegion(region(), [Math.PI / 2, Math.E]);
  });

  it('a region set while there is no engine has its beats too, and goes with a tempo at once', async () => {
    const { arrangement, rebuild } = await mount();
    const finish = rebuild();
    act(() => controls.setLoopRegion(2, 2.6));
    act(() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 140 }], meters: [] }));
    expectRegion(region(), AT_140);
    await finish();
    expectRegion(region(), AT_140);
    expect(engineRegion()).toEqual(region());
  });

  it.each([
    ['an effect', useEffect],
    ['a layout effect', useLayoutEffect],
  ])('a tempo set in %s of a child at the mount, before any engine', async (_name, useIt) => {
    const arrangement = testArrangement([clipAt(2)]);
    const Child: React.FC = () => {
      const { setLoopRegion } = useEditorControls();
      useIt(() => {
        setLoopRegion(2, 2.6);
        arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] });
      }, []);
      return <Probe />;
    };
    renderWithArrangement([], {
      arrangement,
      createAdapter: () => new Promise(() => {}),
      children: <Child />,
    });
    await act(async () => {});
    expect(playoutRef.current).toBeNull();
    expectRegion(region(), [4, 5.2]);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(4);
  });

  it('a tempo set while the provider is hidden', async () => {
    const arrangement = testArrangement([clipAt(2)]);
    let setMode!: (mode: 'visible' | 'hidden') => void;
    const Hideable: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
      const [mode, set] = useState<'visible' | 'hidden'>('visible');
      setMode = set;
      return <Activity mode={mode}>{children}</Activity>;
    };
    let starts = 0;
    renderWithArrangement([], {
      arrangement,
      // The second engine never comes: the loop does not wait for one.
      createAdapter: () =>
        starts++ === 0 ? Promise.resolve(recordingAdapter()) : new Promise(() => {}),
      wrapper: Hideable,
      children: <Probe />,
    });
    await waitFor(() => expect(playoutRef.current).not.toBeNull());
    act(() => controls.setLoopRegion(2, 2.6));
    act(() => setMode('hidden'));
    act(() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }));
    act(() => setMode('visible'));
    expectRegion(region(), [4, 5.2]);
  });

  it('a tempo set while a child suspends, before the build of the engine ends', async () => {
    const arrangement = testArrangement([clipAt(2)]);
    const adapter = recordingAdapter();
    let build!: () => void;
    const built = new Promise<void>((resolve) => (build = resolve));
    let resume!: () => void;
    const waiting = new Promise<void>((resolve) => (resume = resolve));
    let suspend!: () => void;
    const Suspending: React.FC = () => {
      use(waiting);
      return null;
    };
    const Child: React.FC = () => {
      const [isWaiting, setIsWaiting] = useState(false);
      suspend = () => setIsWaiting(true);
      return isWaiting ? <Suspending /> : null;
    };
    renderWithArrangement([], {
      arrangement,
      createAdapter: async () => {
        await built;
        return adapter;
      },
      wrapper: ({ children }) => <Suspense>{children}</Suspense>,
      children: (
        <>
          <Probe />
          <Child />
        </>
      ),
    });
    act(() => {
      controls.setLoopRegion(2, 2.6);
      controls.setLoopEnabled(true);
    });
    await act(async () => suspend());
    act(() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 60 }], meters: [] }));
    await act(async () => build());
    await waitFor(() => expect(playoutRef.current).not.toBeNull());
    await act(async () => resume());
    expectRegion(region(), [4, 5.2]);
    expect(engineRegion()).toEqual(region());
    expect(lastLoop(adapter)).toEqual([true, ...region()]);
  });

  it('an empty region, where a click put it, moves as the one of the engine does', async () => {
    await mount();
    act(() => controls.setLoopRegion(2, 2));
    act(() => engine().setTempo(140));
    expectRegion(region(), [AT_140[0], AT_140[0]]);
    expect(engineRegion()).toEqual(region());
  });

  it('is kept on its seconds by setting it again, also while the change is announced', async () => {
    const { adapters } = await mount();
    act(() => {
      controls.setLoopRegion(2, 2.6);
      controls.setLoopEnabled(true);
    });
    let bpm = 120;
    engine().on('statechange', (state) => {
      if (state.bpm === bpm) return;
      bpm = state.bpm;
      controls.setLoopRegion(2, 2.6);
    });
    act(() => engine().setTempo(140));
    expect(region()).toEqual([2, 2.6]);
    expect(engineRegion()).toEqual([2, 2.6]);
    expect(lastLoop(adapters[0])).toEqual([true, 2, 2.6]);
  });

  it('no loop region stays none, and renders nothing', async () => {
    await mount();
    const before = renders;
    act(() => engine().setTempo(140));
    expect(region()).toEqual([0, 0]);
    expect(renders).toBe(before);
  });
});

describe('the loop is the provider’s, not the engine’s', () => {
  it('one set on the engine object is not followed, and gives way at a tempo change', async () => {
    const { adapters } = await mount();
    act(() => {
      controls.setLoopRegion(2, 2.6);
      controls.setLoopEnabled(true);
    });
    act(() => engine().setLoopRegion(5, 6));
    expect(region()).toEqual([2, 2.6]);
    act(() => engine().setTempo(140));
    expectRegion(region(), AT_140);
    expect(engineRegion()).toEqual(region());
    expect(lastLoop(adapters[0])).toEqual([true, ...region()]);
  });

  it('an edit of a clip is no tempo change: the engine keeps the loop it was given', async () => {
    await mount();
    act(() => controls.setLoopRegion(2, 2.6));
    act(() => engine().setLoopRegion(5, 6));
    act(() => engine().setTracks([clipAt(3)]));
    expect(region()).toEqual([2, 2.6]);
    expect(engineRegion()).toEqual([5, 6]);
  });

  it('with no region of the provider, one set on the engine object stays there', async () => {
    await mount();
    act(() => engine().setLoopRegion(2, 2.6));
    act(() => engine().setTempo(140));
    expect(region()).toEqual([0, 0]);
    expectRegion(engineRegion(), AT_140);
  });
});

describe('a new engine has the tempo of the one before it', () => {
  it('and one set at a beat: nothing moves', async () => {
    const { clipStart, rebuild } = await mount(recordingAdapter, 3);
    act(() => controls.setLoopRegion(1, 3));
    act(() => engine().setTempo(60, 4));
    await rebuild()();
    expect([...region(), clipStart()]).toEqual([1, 4, 4]);
    expect(engineRegion()).toEqual(region());
  });

  it('or the one the arrangement got in between: the loop and the clips go there together', async () => {
    const { arrangement, clipStart, rebuild } = await mount();
    act(() => controls.setLoopRegion(2, 2.6));
    const finish = rebuild();
    act(() => arrangement.setMusicalTime({ tempos: [{ beat: 0, bpm: 100 }], meters: [] }));
    await finish();
    expect(engine().getState().bpm).toBe(100);
    expectRegion(region(), [2.4, 3.12]);
    expect(clipStart()).toBeCloseTo(2.4, 8);
    expect(engineRegion()).toEqual(region());
  });

  it('the loop and the clips stay together', async () => {
    const { adapters, clipStart, rebuild } = await mount();
    act(() => {
      controls.setLoopRegion(2, 2.6);
      controls.setLoopEnabled(true);
    });
    act(() => engine().setTempo(140));
    const at140 = region();
    await rebuild()();
    expect(region()).toEqual(at140);
    expect(clipStart()).toBe(at140[0]);

    expect(engine().getState().bpm).toBe(140);
    expect(engineRegion()).toEqual(at140);
    // The same region again is on the same beats.
    act(() => controls.setLoopRegion(at140[0], at140[1]));
    act(() => engine().play(1.8));
    const states: number[][] = [];
    engine().on('statechange', (state) => states.push([state.loopStart, state.loopEnd]));
    act(() => engine().setTempo(140));
    expect(states).toEqual([]);
    expect(region()).toEqual(at140);
    expect(clipStart()).toBeCloseTo(at140[0], 8);
    expect(engineRegion()).toEqual(at140);
    expect(lastLoop(adapters[1])).toEqual([true, ...at140]);

    act(() => engine().stop());
    act(() => engine().setTempo(120));
    expectRegion(region(), [2, 2.6]);
    expect(clipStart()).toBeCloseTo(2, 8);
  });
});
