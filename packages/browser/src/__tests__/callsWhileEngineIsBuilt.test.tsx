// @vitest-environment jsdom
//
// Selection, loop, track selection and zoom calls made while there is no
// engine (#826).
//
// Until #826 the engine owned these values while it lived. It is null from a
// dispose until the next adapter resolves (a new `createAdapter` function,
// other zoom levels), and on a mount until the first adapter arrives. A call in
// that window used to be `engineRef.current?.…`: dropped, with nothing said.
// The provider's hooks own them now and hand them to the engine there is.
//
// The provider is mounted with one recording adapter per build; `holdNext()`
// keeps a build open, as an adapter that loads asynchronously does.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { act, render, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import {
  renderWithArrangement,
  testArrangement,
  TestProvider,
  type ArrangementRender,
} from './helpers/arrangementProvider';
import {
  useArrangement,
  useEditorControls,
  useEngineRefs,
  useLoop,
  usePlaybackControls,
  useMixer,
  useTimeline,
  useZoom,
  useSelectedTrackId,
  useSelection,
  useTrackUse,
} from '../contexts/providerContexts';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import type { Arrangement, EditorEngine } from '@waveform-playlist/engine';

function makeTrack(id: string): ClipTrack {
  const clip = {
    id: `${id}-clip`,
    start: 0,
    duration: 10,
    offset: 0,
  } as AudioClip;
  return {
    kind: 'audio',
    id,
    name: id,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack;
}

type Probe = ReturnType<typeof useSelection> &
  ReturnType<typeof useLoop> &
  ReturnType<typeof useZoom> &
  ReturnType<typeof useSelectedTrackId> &
  Pick<ReturnType<typeof usePlaybackControls>, 'setSelection' | 'play'> &
  Pick<
    ReturnType<typeof useEditorControls>,
    | 'setLoopEnabled'
    | 'setLoopRegion'
    | 'clearLoopRegion'
    | 'setSelectedTrackId'
    | 'zoomIn'
    | 'zoomOut'
    | 'setMasterVolume'
  > & {
    masterVolume: number;
    isReady: boolean;
    trackUse: ReturnType<typeof useTrackUse>;
    arrangement: ReturnType<typeof useArrangement>;
    engine: () => EditorEngine | null;
  };

let probe: Probe;

const ProbeChild: React.FC = () => {
  const selection = useSelection();
  const loop = useLoop();
  const zoom = useZoom();
  const selectedTrack = useSelectedTrackId();
  const { setSelection, play } = usePlaybackControls();
  const {
    setLoopEnabled,
    setLoopRegion,
    clearLoopRegion,
    setSelectedTrackId,
    zoomIn,
    zoomOut,
    setMasterVolume,
  } = useEditorControls();
  const { masterVolume } = useMixer();
  const { isReady } = useTimeline();
  const arrangement = useArrangement();
  const trackUse = useTrackUse();
  const { playoutRef } = useEngineRefs();
  probe = {
    trackUse,
    arrangement,
    engine: () => playoutRef.current,
    ...selection,
    ...loop,
    ...zoom,
    ...selectedTrack,
    setSelection,
    play,
    setLoopEnabled,
    setLoopRegion,
    clearLoopRegion,
    setSelectedTrackId,
    zoomIn,
    zoomOut,
    setMasterVolume,
    masterVolume,
    isReady,
  };
  return null;
};

const settle = (ms = 30) => new Promise<void>((resolve) => setTimeout(resolve, ms));

async function mountReady(): Promise<ArrangementRender> {
  // The helper's factory's own `createAdapter` builds the first engine.
  const view = renderWithArrangement([makeTrack('track-a'), makeTrack('track-b')], {
    children: <ProbeChild />,
  });
  await waitFor(() => expect(probe.isReady).toBe(true));
  expect(view.adapters).toHaveLength(1);
  return view;
}

/**
 * A new `createAdapter` function (one that delegates to the same factory):
 * the old engine is disposed, the next one waits for `open()`.
 */
function startHeldRebuild(view: ArrangementRender): () => Promise<void> {
  const gate = view.factory.holdNext();
  const changedAdapter = () => view.factory.createAdapter();
  act(() => {
    view.update({ createAdapter: changedAdapter });
  });
  expect(view.adapters[0].disposed).toBe(true);
  expect(view.adapters).toHaveLength(2);
  expect(probe.isReady).toBe(false);
  return async () => {
    await act(async () => {
      gate.open();
      await settle();
    });
    expect(probe.isReady).toBe(true);
  };
}

describe('calls made while the engine is being rebuilt (#826)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(async () => {
    await act(async () => {
      cleanup();
    });
    vi.restoreAllMocks();
  });

  it('setSelection is kept: shown at once and still there on the new engine', async () => {
    const view = await mountReady();
    act(() => probe.setSelection(1, 2));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([1, 2]);

    const finishBuild = startHeldRebuild(view);
    act(() => probe.setSelection(5, 7));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);

    await finishBuild();
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);
  });

  it('setSelection puts the ends in order, as the engine does', async () => {
    const view = await mountReady();
    const finishBuild = startHeldRebuild(view);
    act(() => probe.setSelection(7, 5));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);
    await finishBuild();
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);
  });

  // #825: the new engine is given the selection from the hook's refs, so
  // they hold the times as the highlight shows them (0 or later).
  it('a time before 0 given while no engine exists reaches the new engine as 0', async () => {
    const view = await mountReady();
    const finishBuild = startHeldRebuild(view);
    act(() => probe.setSelection(2, -1.5));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([0, 2]);
    await finishBuild();
    expect(probe.engine()!.getState()).toMatchObject({ selectionStart: 0, selectionEnd: 2 });
  });

  it('the loop region and the loop switch are kept and reach the new adapter', async () => {
    const view = await mountReady();
    const finishBuild = startHeldRebuild(view);
    act(() => {
      probe.setLoopRegion(4, 2);
      probe.setLoopEnabled(true);
    });
    expect([probe.loopStart, probe.loopEnd, probe.isLoopEnabled]).toEqual([2, 4, true]);

    await finishBuild();
    expect([probe.loopStart, probe.loopEnd, probe.isLoopEnabled]).toEqual([2, 4, true]);
    const loopCalls = view.adapters[1].calls.filter((call) => call.method === 'setLoop');
    expect(loopCalls[loopCalls.length - 1].args).toEqual([true, 2, 4]);
  });

  it('switching the loop off and clearing its region are kept', async () => {
    const view = await mountReady();
    act(() => {
      probe.setLoopRegion(2, 4);
      probe.setLoopEnabled(true);
    });
    expect([probe.loopStart, probe.loopEnd, probe.isLoopEnabled]).toEqual([2, 4, true]);

    const finishBuild = startHeldRebuild(view);
    act(() => {
      probe.setLoopEnabled(false);
      probe.clearLoopRegion();
    });
    expect([probe.loopStart, probe.loopEnd, probe.isLoopEnabled]).toEqual([0, 0, false]);

    await finishBuild();
    expect([probe.loopStart, probe.loopEnd, probe.isLoopEnabled]).toEqual([0, 0, false]);
  });

  it('setSelectedTrackId is kept, also back to none', async () => {
    const view = await mountReady();
    act(() => probe.setSelectedTrackId('track-a'));
    expect(probe.selectedTrackId).toBe('track-a');

    let finishBuild = startHeldRebuild(view);
    act(() => probe.setSelectedTrackId('track-b'));
    expect(probe.selectedTrackId).toBe('track-b');
    await finishBuild();
    expect(probe.selectedTrackId).toBe('track-b');

    const gate = view.factory.holdNext();
    // Back to the factory's own function: another new identity, another build.
    act(() => view.update({ createAdapter: view.factory.createAdapter }));
    finishBuild = async () => {
      await act(async () => {
        gate.open();
        await settle();
      });
    };
    act(() => probe.setSelectedTrackId(null));
    expect(probe.selectedTrackId).toBeNull();
    await finishBuild();
    expect(probe.selectedTrackId).toBeNull();
  });

  it('zoomIn and zoomOut step through the levels and the new engine starts there', async () => {
    const view = await mountReady();
    expect(probe.samplesPerPixel).toBe(1024);

    const finishBuild = startHeldRebuild(view);
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(512));
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(256));
    expect(probe.canZoomIn).toBe(false);
    // Already at the smallest level: nothing more to do.
    act(() => probe.zoomIn());
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(512));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, true]);

    await finishBuild();
    expect(probe.samplesPerPixel).toBe(512);
    // The engine agrees: one more step from 512 is 256.
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(256));
  });

  it('zoom steps through the zoomLevels prop, not the default levels', async () => {
    const view = renderWithArrangement([makeTrack('track-a')], {
      zoomLevels: [100, 1000, 3000],
      samplesPerPixel: 1000,
      children: <ProbeChild />,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));

    const finishBuild = startHeldRebuild(view);
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(3000));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, false]);
    await finishBuild();
    expect(probe.samplesPerPixel).toBe(3000);
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, false]);
  });

  it('calls before the first engine of a mount are kept too', async () => {
    const tracks = [makeTrack('track-a')];
    // Hold the first build: the factory is made by the helper, so the gate
    // is taken through a createAdapter of this test.
    let open!: () => void;
    const held = new Promise<void>((resolve) => {
      open = resolve;
    });
    const { recordingAdapter } = await import('./helpers/arrangementProvider');
    const adapter = recordingAdapter();
    renderWithArrangement(tracks, {
      createAdapter: () => held.then(() => adapter) as unknown as typeof adapter,
      children: <ProbeChild />,
    });
    expect(probe.isReady).toBe(false);

    act(() => {
      probe.setSelection(3, 6);
      probe.setSelectedTrackId('track-a');
      probe.setLoopRegion(1, 2);
      probe.zoomOut();
    });
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([3, 6]);

    await act(async () => {
      open();
      await settle();
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([3, 6]);
    expect(probe.selectedTrackId).toBe('track-a');
    expect([probe.loopStart, probe.loopEnd]).toEqual([1, 2]);
    expect(probe.samplesPerPixel).toBe(2048);
  });

  it('other zoom levels: the steps that are possible follow the new levels', async () => {
    const view = renderWithArrangement([makeTrack('track-a')], {
      zoomLevels: [512, 1024, 2048],
      children: <ProbeChild />,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, true]);

    const gate = view.factory.holdNext();
    act(() => view.update({ zoomLevels: [1024, 2048] }));
    // Known before the new engine exists.
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([false, true]);
    await act(async () => {
      gate.open();
      await settle();
    });
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([false, true]);
  });

  it('removing the selected track selects nothing, with an engine', async () => {
    await mountReady();
    act(() => probe.setSelectedTrackId('track-b'));
    expect(probe.selectedTrackId).toBe('track-b');
    act(() => probe.arrangement.removeTrack('track-b'));
    expect(probe.selectedTrackId).toBeNull();
    act(() => probe.arrangement.undo());
    expect(probe.selectedTrackId).toBeNull();
  });

  it('setTracks that drops the selected track keeps the id, as the engine does', async () => {
    await mountReady();
    act(() => probe.setSelectedTrackId('track-b'));
    const tracks = probe.arrangement.getTracks();
    // A host empties the tracks and adds them again.
    act(() => probe.arrangement.setTracks([]));
    expect(probe.selectedTrackId).toBe('track-b');
    expect(probe.engine()!.getState().selectedTrackId).toBe('track-b');
    act(() => probe.arrangement.setTracks(tracks));
    expect(probe.selectedTrackId).toBe('track-b');
  });

  it('a track change that keeps the selected track keeps the selection', async () => {
    await mountReady();
    act(() => probe.setSelectedTrackId('track-b'));
    act(() => probe.arrangement.removeTrack('track-a'));
    expect(probe.selectedTrackId).toBe('track-b');
    act(() => probe.arrangement.undo());
    expect(probe.selectedTrackId).toBe('track-b');
  });

  it('removing the selected track while no engine exists selects nothing on the next one', async () => {
    const view = await mountReady();
    act(() => probe.setSelectedTrackId('track-b'));
    const finishBuild = startHeldRebuild(view);
    act(() => probe.arrangement.removeTrack('track-b'));
    expect(probe.selectedTrackId).toBeNull();
    await finishBuild();
    expect(probe.selectedTrackId).toBeNull();
    expect(probe.engine()!.getState().selectedTrackId).toBeNull();
  });

  it('the engine there is holds what the setters were given', async () => {
    await mountReady();
    act(() => {
      probe.setSelection(1, 2);
      probe.setLoopRegion(3, 4);
      probe.setLoopEnabled(true);
      probe.setSelectedTrackId('track-a');
      probe.zoomIn();
      probe.setMasterVolume(0.25);
    });
    expect(probe.engine()!.getState()).toMatchObject({
      masterVolume: 0.25,
      selectionStart: 1,
      selectionEnd: 2,
      loopStart: 3,
      loopEnd: 4,
      isLoopEnabled: true,
      selectedTrackId: 'track-a',
      samplesPerPixel: 512,
    });
  });

  it('setMasterVolume is kept and reaches the new adapter', async () => {
    const view = await mountReady();
    const finishBuild = startHeldRebuild(view);
    act(() => probe.setMasterVolume(0.4));
    expect(probe.masterVolume).toBe(0.4);
    await finishBuild();
    expect(probe.masterVolume).toBe(0.4);
    const volumeCalls = view.adapters[1].calls.filter((call) => call.method === 'setMasterVolume');
    expect(volumeCalls[volumeCalls.length - 1].args).toEqual([0.4]);
  });

  it('zoom steps by place in zoomLevels: a level given twice is two places', async () => {
    renderWithArrangement([makeTrack('track-a')], {
      zoomLevels: [512, 1024, 1024, 2048],
      samplesPerPixel: 512,
      children: <ProbeChild />,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(1024));
    // The second place holds the same level: the step changes no level.
    act(() => probe.zoomOut());
    await act(() => settle());
    expect(probe.samplesPerPixel).toBe(1024);
    expect(probe.canZoomOut).toBe(true);
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(2048));
    expect(probe.canZoomOut).toBe(false);
    expect(probe.engine()!.getState().samplesPerPixel).toBe(2048);
    act(() => probe.zoomIn());
    act(() => probe.zoomIn());
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(512));
    expect(probe.canZoomIn).toBe(false);
  });

  it('every place of unsorted, repeated zoomLevels is reached, in order', async () => {
    renderWithArrangement([makeTrack('track-a')], {
      zoomLevels: [1024, 512, 1024, 2048],
      samplesPerPixel: 1024,
      children: <ProbeChild />,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([false, true]);
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(512));
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(1024));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, true]);
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(2048));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([true, false]);
    act(() => probe.zoomIn());
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(512));
    act(() => probe.zoomIn());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(1024));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([false, true]);
  });

  it('a level given twice at the end: the last place is the end', async () => {
    renderWithArrangement([makeTrack('track-a')], {
      zoomLevels: [512, 1024, 1024],
      samplesPerPixel: 512,
      children: <ProbeChild />,
    });
    await waitFor(() => expect(probe.isReady).toBe(true));
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.samplesPerPixel).toBe(1024));
    await waitFor(() => expect(probe.canZoomOut).toBe(true));
    act(() => probe.zoomOut());
    await waitFor(() => expect(probe.canZoomOut).toBe(false));
    expect(probe.samplesPerPixel).toBe(1024);
  });

  it('a level that is not one of zoomLevels has no step in either direction', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    renderWithArrangement([makeTrack('track-a')], {
      samplesPerPixel: 1000,
      onError,
      children: <ProbeChild />,
    });
    // No engine can be built for it: the build fails and says so.
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect([probe.canZoomIn, probe.canZoomOut]).toEqual([false, false]);
    act(() => {
      probe.zoomIn();
      probe.zoomOut();
    });
    expect(probe.samplesPerPixel).toBe(1000);
  });

  it('a selected track that is given a new id is no longer selected', async () => {
    await mountReady();
    act(() => probe.setSelectedTrackId('track-b'));
    act(() => probe.arrangement.updateTrack('track-b', makeTrack('track-c')));
    expect(probe.selectedTrackId).toBeNull();
    expect(probe.engine()!.getState().selectedTrackId).toBeNull();
  });

  it('an undo that takes the selected track away selects nothing', async () => {
    await mountReady();
    // #994: the user's add (one undo step), so an Undo takes the track away.
    act(() => probe.arrangement.addTrack(makeTrack('track-c'), { undoable: true }));
    act(() => probe.setSelectedTrackId('track-c'));
    act(() => probe.arrangement.undo());
    expect(probe.selectedTrackId).toBeNull();
    act(() => probe.arrangement.redo());
    expect(probe.selectedTrackId).toBeNull();
  });

  it('an arrangement that does not say what changed: a removed selected track is still cleared', async () => {
    // An arrangement made by an older copy of the engine package calls its
    // subscribers with no argument.
    const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
    const subscribe = arrangement.subscribe.bind(arrangement);
    vi.spyOn(arrangement, 'subscribe').mockImplementation((listener) =>
      subscribe(() => (listener as () => void)())
    );
    renderWithArrangement([], { arrangement, children: <ProbeChild /> });
    await waitFor(() => expect(probe.isReady).toBe(true));
    act(() => probe.setSelectedTrackId('track-b'));
    act(() => arrangement.removeTrack('track-b'));
    expect(probe.selectedTrackId).toBeNull();
    // The listener did not throw (a subscriber that throws is reported so).
    expect(console.warn).not.toHaveBeenCalledWith(
      expect.stringContaining('arrangement subscriber'),
      expect.anything()
    );
  });

  describe('while the provider is hidden in an <Activity> (#1039)', () => {
    // Hidden, the provider has no engine and hears nothing of the arrangement.
    async function mountInActivity(arrangement: Arrangement) {
      const tree = (mode: 'visible' | 'hidden') => (
        <React.Activity mode={mode}>
          <TestProvider arrangement={arrangement}>
            <ProbeChild />
          </TestProvider>
        </React.Activity>
      );
      const view = render(tree('visible'));
      await waitFor(() => expect(probe.isReady).toBe(true));
      return {
        hide: () => {
          view.rerender(tree('hidden'));
          expect(probe.engine()).toBeNull();
        },
        reveal: async () => {
          view.rerender(tree('visible'));
          await waitFor(() => expect(probe.engine()).not.toBeNull());
        },
      };
    }

    const selectedInProviderAndEngine = () => [
      probe.selectedTrackId,
      probe.engine()!.getState().selectedTrackId,
    ];

    it('the hide ends every subscription on the arrangement', async () => {
      const arrangement = testArrangement([makeTrack('track-a')]);
      const subscribe = arrangement.subscribe.bind(arrangement);
      let open = 0;
      vi.spyOn(arrangement, 'subscribe').mockImplementation((listener) => {
        const unsubscribe = subscribe(listener);
        open++;
        return () => {
          unsubscribe();
          open--;
        };
      });
      const { hide, reveal } = await mountInActivity(arrangement);
      const whileVisible = open;
      expect(whileVisible).toBeGreaterThan(0);
      hide();
      expect(open).toBe(0);
      await reveal();
      expect(open).toBe(whileVisible);
    });

    const waysToTakeTheTrackAway: [string, (arrangement: Arrangement) => void][] = [
      ['removed', (arrangement) => arrangement.removeTrack('track-c')],
      ['taken away by an undo', (arrangement) => arrangement.undo()],
      ['given a new id', (arrangement) => arrangement.updateTrack('track-c', makeTrack('track-d'))],
      // Nobody hears that it was a `setTracks`, which keeps the id in a visible provider.
      ['dropped by setTracks', (arrangement) => arrangement.setTracks([makeTrack('track-a')])],
    ];

    it.each(waysToTakeTheTrackAway)(
      'a selected track that is %s is not selected after the reveal',
      async (_way, takeTrackAway) => {
        const arrangement = testArrangement([makeTrack('track-a')]);
        const { hide, reveal } = await mountInActivity(arrangement);
        act(() => arrangement.addTrack(makeTrack('track-c'), { undoable: true }));
        act(() => probe.setSelectedTrackId('track-c'));
        hide();
        act(() => takeTrackAway(arrangement));
        await reveal();
        expect(selectedInProviderAndEngine()).toEqual([null, null]);
      }
    );

    it('a selected track that is still there stays selected', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      hide();
      act(() => arrangement.removeTrack('track-a'));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it('a track that setTracks dropped before the hide keeps its id for when it comes back', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      const tracks = arrangement.getTracks();
      act(() => arrangement.setTracks([]));
      hide();
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
      act(() => arrangement.setTracks(tracks));
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it('an id chosen before its track is added is kept through a reveal', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      hide();
      act(() => {
        arrangement.removeTrack('track-b');
        probe.setSelectedTrackId('track-c');
      });
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-c', 'track-c']);
    });

    it('a track chosen while hidden and then removed is not selected after the reveal', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      hide();
      act(() => probe.setSelectedTrackId('track-b'));
      act(() => arrangement.removeTrack('track-b'));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual([null, null]);
    });

    it('so is one whose choice waited for the end of an event and landed after the hide', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.trackUse.selectAfterEvent('track-b'));
      hide();
      await act(() => settle(5));
      expect(probe.selectedTrackId).toBe('track-b');
      act(() => arrangement.removeTrack('track-b'));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual([null, null]);
    });

    it('the same id chosen again after its track went is kept, as any id without a track', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      hide();
      act(() => arrangement.removeTrack('track-b'));
      act(() => probe.setSelectedTrackId('track-b'));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it('a track that setTracks takes and brings back while hidden stays selected', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      const tracks = arrangement.getTracks();
      hide();
      act(() => arrangement.setTracks([]));
      act(() => arrangement.setTracks(tracks));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it('an id that setTracks dropped before the hide and that is chosen again is kept', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      act(() => arrangement.setTracks([]));
      hide();
      act(() => probe.setSelectedTrackId('track-b'));
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it.each([false, true])(
      'a mount effect that selects a track and drops it with setTracks keeps the id (StrictMode: %s)',
      async (isStrict) => {
        const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
        const SelectAndDrop: React.FC = () => {
          const { setSelectedTrackId } = useEditorControls();
          const isDone = React.useRef(false);
          React.useEffect(() => {
            if (isDone.current) return;
            isDone.current = true;
            setSelectedTrackId('track-b');
            arrangement.setTracks([makeTrack('track-a')]);
          }, [setSelectedTrackId]);
          return null;
        };
        const tree = (
          <TestProvider arrangement={arrangement}>
            <ProbeChild />
            <SelectAndDrop />
          </TestProvider>
        );
        render(isStrict ? <React.StrictMode>{tree}</React.StrictMode> : tree);
        await waitFor(() => expect(probe.isReady).toBe(true));
        expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
      }
    );

    it('an id that setTracks dropped between two hides is kept through the second', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      const { hide, reveal } = await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-b'));
      hide();
      await reveal();
      act(() => arrangement.setTracks([]));
      hide();
      await reveal();
      expect(selectedInProviderAndEngine()).toEqual(['track-b', 'track-b']);
    });

    it('an id that never named a track survives updates and removals of other tracks', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('ghost'));
      act(() => {
        arrangement.updateTrack('track-a', makeTrack('track-a'));
        arrangement.removeTrack('track-b');
        arrangement.undo();
      });
      expect(selectedInProviderAndEngine()).toEqual(['ghost', 'ghost']);
    });

    it('after setTracks drops the selected track, updating or removing another track keeps it', async () => {
      const arrangement = testArrangement([makeTrack('track-a'), makeTrack('track-b')]);
      await mountInActivity(arrangement);
      act(() => probe.setSelectedTrackId('track-a'));
      act(() => {
        arrangement.setTracks([makeTrack('track-b')]);
        arrangement.updateTrack('track-b', makeTrack('track-b'));
      });
      expect(selectedInProviderAndEngine()).toEqual(['track-a', 'track-a']);
      act(() => arrangement.removeTrack('track-b'));
      expect(selectedInProviderAndEngine()).toEqual(['track-a', 'track-a']);
      act(() => arrangement.setTracks([makeTrack('track-a'), makeTrack('track-b')]));
      act(() => arrangement.removeTrack('track-a'));
      expect(selectedInProviderAndEngine()).toEqual([null, null]);
    });
  });

  it('a play queued behind the rebuild plays the range the highlight shows', async () => {
    const view = await mountReady();
    act(() => probe.setSelection(1, 2));
    await act(async () => {
      await probe.play();
    });

    const finishBuild = startHeldRebuild(view);
    act(() => probe.setSelection(5, 7));
    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);
    await finishBuild();

    expect([probe.selectionStart, probe.selectionEnd]).toEqual([5, 7]);
    const plays = view.adapters[1].calls.filter((call) => call.method === 'play');
    expect(plays[plays.length - 1].args).toEqual([5, 7]);
  });

  // #825: the queued play was given the arguments as passed, so a reversed
  // pair started open-ended from the larger time.
  it('a reversed pair given to a play queued behind the rebuild plays the ordered range', async () => {
    const view = await mountReady();
    act(() => probe.setSelection(1, 2));
    await act(async () => {
      await probe.play();
    });

    const finishBuild = startHeldRebuild(view);
    act(() => probe.setSelection(7, 5));
    await finishBuild();

    const plays = view.adapters[1].calls.filter((call) => call.method === 'play');
    expect(plays[plays.length - 1].args).toEqual([5, 7]);
  });
});
