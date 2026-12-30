// @vitest-environment jsdom
//
// #1294: what pauses or stops playback ends a running take
// (`arrangement.takes`), whoever asks (a button, a key, the app, the engine),
// the end of a take stops the playback that runs with it, a take starts at
// rest, and nothing moves the playhead during one. `<daw-editor>` does the same
// (daw-editor-take-transport.test.ts).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore, takenByShortcutsFirst } from '@waveform-playlist/core';
import { DEFAULT_ZOOM_LEVELS } from '@waveform-playlist/core';
import type { AnnotationStore, ArrangementTrack } from '@waveform-playlist/core';
import {
  createArrangement,
  playbackSampleRate,
  playbackSamplesPerPixel,
  takePosition,
  takeRefusal,
} from '@waveform-playlist/engine';
import type { EditorEngine } from '@waveform-playlist/engine';
import { adapterFactory, renderWithArrangement } from './helpers/arrangementProvider';
import type { RecordingAdapter, RenderWithArrangementOptions } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import {
  useAudioSettings,
  useCurrentTime,
  useEditorControls,
  useEngineRefs,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
  useSelection,
  useShortcutsEditor,
  useTimeline,
  useActiveAnnotation,
} from '../contexts/providerContexts';
import {
  FastForwardButton,
  PlayPauseButton,
  RewindButton,
  SkipBackwardButton,
  SkipForwardButton,
  StopButton,
} from '../components/PlaybackControls';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';

const TRACK = {
  kind: 'audio',
  id: 'a',
  name: 'a',
  clips: [{ id: 'clip', start: 0, duration: 20, offset: 0 }],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} as unknown as ArrangementTrack;
const ANNOTATION = { id: 'x', start: 3, end: 6, lines: ['x'] };

type Seen = ReturnType<typeof usePlaybackControls> &
  ReturnType<typeof useSelection> &
  Pick<ReturnType<typeof useEditorControls>, 'setLoopRegion' | 'setLoopEnabled' | 'zoomIn'> & {
    phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
    isReady: boolean;
    sampleRate: number;
    currentTime: number;
    activeAnnotationId: string | null;
    engine: () => EditorEngine;
    shortcutsEditor: object | null;
    cursor: () => number;
  };
let seen: Seen;

const Probe: React.FC = () => {
  const controls = usePlaybackControls();
  const { setLoopRegion, setLoopEnabled, zoomIn } = useEditorControls();
  const selection = useSelection();
  const { phase } = usePlaybackPhaseContext();
  const { isReady } = useTimeline();
  const { sampleRate } = useAudioSettings();
  const { currentTime } = useCurrentTime();
  const { activeAnnotationId } = useActiveAnnotation();
  const { playoutRef } = useEngineRefs();
  const { currentTimeRef } = usePlaybackRefs();
  seen = {
    zoomIn,
    ...controls,
    ...selection,
    setLoopRegion,
    setLoopEnabled,
    phase,
    isReady,
    sampleRate,
    currentTime,
    activeAnnotationId,
    engine: () => playoutRef.current!,
    shortcutsEditor: useShortcutsEditor(),
    cursor: () => currentTimeRef.current,
  };
  return null;
};

/** An app that uses the hook instead of the component. */
const HookShortcuts: React.FC = () => {
  usePlaybackShortcuts();
  return null;
};

async function mount(
  annotationStore?: AnnotationStore,
  shortcuts = <KeyboardShortcuts playback />,
  options: Pick<RenderWithArrangementOptions, 'onPlayRefused' | 'onError'> = {}
) {
  const view = renderWithArrangement([TRACK], {
    ...options,
    annotationStore,
    children: (
      <>
        <Probe />
        {shortcuts}
        <PlayPauseButton />
        <StopButton />
        <RewindButton />
        <FastForwardButton />
        <SkipBackwardButton />
        <SkipForwardButton />
      </>
    ),
  });
  await waitFor(() => expect(seen.isReady).toBe(true));
  const { arrangement, factory, update } = view;
  return { arrangement, factory, update, adapter: factory.latest() };
}

/** An overdub: the take and playback began at 2, and the clock has come to 5. */
async function overdub(annotationStore?: AnnotationStore, options?: Parameters<typeof mount>[2]) {
  const { arrangement, adapter, factory, update } = await mount(
    annotationStore,
    undefined,
    options
  );
  act(() => seen.seekTo(2));
  let take!: ReturnType<typeof addFakeTake>;
  await act(async () => {
    take = addFakeTake(arrangement, 'a');
    await seen.play();
  });
  expect(seen.phase).toBe('playing');
  adapter.setTime(5);
  return { arrangement, adapter, factory, update, take };
}

const button = (name: string) => screen.getByRole('button', { name });
// The first two buttons of the page.
const playPauseButton = () => screen.getAllByRole('button')[0];
const stopButton = () => screen.getAllByRole('button')[1];
const click = (element: HTMLElement) => act(async () => void fireEvent.click(element));
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const key = (value: string) => act(async () => void fireEvent.keyDown(window, { key: value }));
const plays = (adapter: RecordingAdapter) =>
  adapter.calls.filter((call) => call.method === 'play').map((call) => call.args);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('the end of a take', () => {
  const ways: [string, () => Promise<void>][] = [
    ['Space', () => key(' ')],
    [
      'Space on the unavailable Play/Pause button',
      () => act(async () => void fireEvent.keyDown(playPauseButton(), { key: ' ' })),
    ],
    ['pause()', () => act(async () => seen.pause())],
    ['the Stop button', () => click(stopButton())],
    ['Escape', () => key('Escape')],
    ['stop()', () => act(async () => seen.stop())],
  ];
  const engineWays: [string, () => Promise<void>][] = [
    ["the app's own pause of the engine", () => act(async () => seen.engine().pause())],
    ["the app's own stop of the engine", () => act(async () => seen.engine().stop())],
  ];

  it.each([...ways, ...engineWays])(
    '%s ends an overdub once, stops playback, and the cursor is where it began',
    async (_name, end) => {
      const { arrangement, adapter, take } = await overdub();
      await end();
      expect(take.stop).toHaveBeenCalledTimes(1);
      expect(arrangement.takes).toEqual([]);
      expect(seen.phase).toBe('stopped');
      expect(seen.engine().getState().isPlaying).toBe(false);
      expect(seen.currentTime).toBe(2);
      expect(adapter.getCurrentTime()).toBe(2);
    }
  );

  it.each(ways)('%s ends a take alone, and one that is starting', async (_name, end) => {
    const { arrangement, adapter } = await mount();
    act(() => seen.seekTo(2));
    for (const phase of ['recording', 'starting'] as const) {
      let take!: ReturnType<typeof addFakeTake>;
      act(() => {
        take = addFakeTake(arrangement, 'a', phase);
      });
      await end();
      expect(take.stop).toHaveBeenCalledTimes(1);
      expect(seen.phase).toBe('stopped');
      expect(seen.currentTime).toBe(2);
    }
    expect(plays(adapter)).toEqual([]);
  });

  it('a play that reaches its end ends the take', async () => {
    const { arrangement, adapter } = await mount();
    let take!: ReturnType<typeof addFakeTake>;
    await act(async () => {
      take = addFakeTake(arrangement, 'a');
      await seen.play(0, 4);
    });
    adapter.setTime(4.1);
    await waitFor(() => expect(take.stop).toHaveBeenCalledTimes(1));
    expect(seen.phase).toBe('stopped');
  });

  it('a take that ends by itself (stopRecording(), an unplug) stops the playback', async () => {
    const { take } = await overdub();
    act(() => take.publish('stopping'));
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
  });

  it('of two takes, the first to end leaves playback to the other', async () => {
    const { arrangement } = await mount();
    let first!: ReturnType<typeof addFakeTake>;
    let second!: ReturnType<typeof addFakeTake>;
    await act(async () => {
      first = addFakeTake(arrangement, 'a');
      second = addFakeTake(arrangement, 'a');
      await seen.play();
    });
    act(() => first.publish('stopping'));
    expect(seen.phase).toBe('playing');
    act(() => second.publish('stopping'));
    expect(seen.phase).toBe('stopped');
  });

  it('a take whose stop() throws does not keep playback running', async () => {
    const { take } = await overdub();
    take.stop.mockImplementation(() => {
      throw new Error('no capture');
    });
    await key('Escape');
    expect(seen.phase).toBe('stopped');
  });

  it('it cancels a play that still waits for the audio context', async () => {
    const { arrangement, adapter } = await mount();
    vi.spyOn(seen.engine(), 'init').mockReturnValue(new Promise(() => {}));
    let take!: ReturnType<typeof addFakeTake>;
    await act(async () => {
      take = addFakeTake(arrangement, 'a');
      void seen.play();
    });
    // The play waits: a second one is not a second play.
    const engineCalls = adapter.calls.length;
    await act(async () => void seen.play());
    expect(adapter.calls).toHaveLength(engineCalls);
    act(() => take.publish('stopping'));
    expect(() => addFakeTake(arrangement, 'a')).not.toThrow();
  });

  it('stop() stops the engine once', async () => {
    const { adapter } = await overdub();
    const stops = () => adapter.calls.filter((call) => call.method === 'stop').length;
    const before = stops();
    act(() => seen.stop());
    expect(stops()).toBe(before + 1);
  });

  it('stop() ends it also while no engine is attached', () => {
    const { arrangement } = renderWithArrangement([TRACK], { children: <Probe /> });
    expect(seen.engine()).toBeNull();
    act(() => seen.seekTo(3));
    expect(takePosition(arrangement)).toBe(3);
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a', 'starting');
    });
    act(() => seen.stop());
    expect(take.stop).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['<KeyboardShortcuts>', <KeyboardShortcuts key="k" playback />],
    ['usePlaybackShortcuts()', <HookShortcuts key="k" />],
  ])('%s: Escape goes before the annotation keys during a take', async (_name, shortcuts) => {
    const { arrangement } = await mount(undefined, shortcuts);
    const escape = new KeyboardEvent('keydown', { key: 'Escape' });
    const goesFirst = () => takenByShortcutsFirst(seen.shortcutsEditor, escape);
    expect(goesFirst()).toBe(false);
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a');
    });
    expect(goesFirst()).toBe(true);
    // Being saved: it is over for the keys, as in <daw-editor>.
    act(() => take.publish('stopping'));
    expect(goesFirst()).toBe(false);
    act(() => take.end());
    expect(goesFirst()).toBe(false);
  });

  it('started where playback was paused: Stop leaves the cursor where the take began', async () => {
    const { arrangement, adapter } = await mount();
    await act(async () => void (await seen.play(2)));
    adapter.setTime(5);
    await press('Pause');
    expect(takePosition(arrangement)).toBe(5);
    act(() => void addFakeTake(arrangement, 'a'));
    await click(stopButton());
    expect(seen.currentTime).toBe(5);
    expect(adapter.getCurrentTime()).toBe(5);
  });
});

describe('an overdub over the rest of the selection', () => {
  /** The selection is 2 to 6, the take begins at 3, and the clock has come to 5. */
  const overTheRest = async (isTake = true) => {
    const { arrangement, adapter } = await mount();
    act(() => seen.setSelection(2, 6));
    act(() => seen.seekTo(3));
    if (isTake) act(() => void addFakeTake(arrangement, 'a'));
    await act(async () => void (await seen.play(3, 3)));
    expect(plays(adapter).slice(-1)[0]).toEqual([3, 6]);
    adapter.setTime(5);
    return { arrangement, adapter };
  };

  it.each<[string, (adapter: RecordingAdapter) => void]>([
    ['stop()', () => act(() => seen.stop())],
    ['pause()', () => act(() => seen.pause())],
    ['its end', (adapter) => adapter.setTime(6.1)],
    [
      'a stop the adapter throws on once',
      (adapter) => {
        vi.spyOn(adapter, 'stop').mockImplementationOnce(() => {
          throw new Error('no stop');
        });
        act(() => seen.stop());
      },
    ],
  ])('%s returns the cursor to where the take began', async (_name, end) => {
    const { arrangement, adapter } = await overTheRest();
    end(adapter);
    await waitFor(() => expect(seen.phase).toBe('stopped'));
    expect(arrangement.takes).toEqual([]);
    expect(seen.currentTime).toBe(3);
    expect(seen.cursor()).toBe(3);
    expect(seen.engine().getState().currentTime).toBe(3);
  });

  it('a refused one leaves the cursor there', async () => {
    const { arrangement, adapter } = await mount();
    act(() => seen.setSelection(2, 6));
    act(() => seen.seekTo(3));
    act(() => void addFakeTake(arrangement, 'a'));
    vi.spyOn(adapter, 'play').mockImplementationOnce(() => {
      throw new Error('no play');
    });
    await act(async () => void (await seen.play(3, 3)));
    expect(arrangement.takes).toEqual([]);
    expect(seen.currentTime).toBe(3);
    expect(seen.engine().getState().currentTime).toBe(3);
  });

  it('without a take a Stop returns to the start of the selection', async () => {
    await overTheRest(false);
    act(() => seen.stop());
    expect(seen.currentTime).toBe(2);
  });
});

describe('playback that fails during a take', () => {
  const refuse = (adapter: RecordingAdapter, method: 'play' | 'stop') => {
    adapter[method] = () => {
      throw new Error(`no ${method}`);
    };
  };

  /** An overdub from 2 whose cursor is drawn at 5. */
  const drawnAt5 = async (options?: Parameters<typeof overdub>[1]) => {
    const running = await overdub(undefined, options);
    await waitFor(() => expect(seen.cursor()).toBe(5));
    return running;
  };

  it('a refused overdub ends the take, the cursor stays, and it is reported last', async () => {
    const onPlayRefused = vi.fn();
    const { arrangement, adapter } = await mount(undefined, undefined, { onPlayRefused });
    act(() => seen.seekTo(2));
    refuse(adapter, 'play');
    const take = addFakeTake(arrangement, 'a');
    onPlayRefused.mockImplementation(() => expect(take.stop).toHaveBeenCalledTimes(1));
    await act(async () => void (await seen.play()));
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(arrangement.takes).toEqual([]);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
  });

  it('an audio context that does not start ends one that is starting', async () => {
    const onPlayRefused = vi.fn();
    const { arrangement } = await mount(undefined, undefined, { onPlayRefused });
    vi.spyOn(seen.engine(), 'init').mockRejectedValue(new Error('no context'));
    const take = addFakeTake(arrangement, 'a', 'starting');
    await act(async () => void (await seen.play()));
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
  });

  it('an engine that throws on the stop: the take ends, back at its start', async () => {
    const onPlayRefused = vi.fn();
    const { arrangement, adapter, take } = await drawnAt5({ onPlayRefused });
    refuse(adapter, 'stop');
    act(() => seen.stop());
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(arrangement.takes).toEqual([]);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
    expect(seen.cursor()).toBe(2);
  });

  it('one that throws once is stopped again, with the engine where the take began', async () => {
    const { arrangement, adapter } = await drawnAt5();
    let position = 5;
    adapter.getCurrentTime = () => position;
    adapter.seek = (time) => void (position = time);
    adapter.stop = vi.fn().mockImplementationOnce(() => {
      throw new Error('no stop');
    });
    act(() => seen.stop());
    expect(arrangement.takes).toEqual([]);
    expect(adapter.stop).toHaveBeenCalledTimes(2);
    expect(seen.engine().getCurrentTime()).toBe(2);
    // An app's own play on it starts there too.
    expect(seen.engine().getState()).toMatchObject({ isPlaying: false, currentTime: 2 });
  });

  it.each(['stop', 'pause'] as const)(
    'a take the app starts as a failed %s() is reported goes on',
    async (method) => {
      const onPlayRefused = vi.fn();
      const { arrangement, adapter, take } = await drawnAt5({ onPlayRefused });
      refuse(adapter, 'stop');
      let next!: ReturnType<typeof addFakeTake>;
      onPlayRefused.mockImplementation(() => (next = addFakeTake(arrangement, 'a')));
      act(() => seen[method]());
      expect(take.stop).toHaveBeenCalledTimes(1);
      expect(next.stop).not.toHaveBeenCalled();
      expect(arrangement.takes).toHaveLength(1);
    }
  );

  it('the same when the take ends by itself', async () => {
    const { adapter, take } = await drawnAt5();
    refuse(adapter, 'stop');
    act(() => take.publish('stopping'));
    expect(seen.phase).toBe('stopped');
    expect(seen.cursor()).toBe(2);
  });

  it('a rebuild that fails under an overdub ends it, back at its start', async () => {
    const onError = vi.fn();
    const { arrangement, take, update, factory } = await drawnAt5({ onError });
    factory.failNext(new Error('no engine'));
    await act(async () => update({ createAdapter: () => factory.createAdapter() }));
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(arrangement.takes).toEqual([]);
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
    expect(seen.cursor()).toBe(2);
  });

  it('a rebuild that fails stops playback also when the take does not end', async () => {
    const { take, update, factory } = await drawnAt5({ onError: vi.fn() });
    take.stop.mockImplementation(() => {
      throw new Error('no capture');
    });
    factory.failNext(new Error('no engine'));
    await act(async () => update({ createAdapter: () => factory.createAdapter() }));
    await waitFor(() => expect(seen.phase).toBe('stopped'));
    expect(seen.cursor()).toBe(2);
  });

  it('a rebuilt engine that refuses to go on ends it, back at its start', async () => {
    const onPlayRefused = vi.fn();
    const { take, update, factory } = await drawnAt5({ onPlayRefused });
    await act(async () =>
      update({
        createAdapter: () => {
          const next = factory.createAdapter() as RecordingAdapter;
          refuse(next, 'play');
          return next;
        },
      })
    );
    await waitFor(() => expect(onPlayRefused).toHaveBeenCalledTimes(1));
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(seen.currentTime).toBe(2);
    expect(seen.engine().getCurrentTime()).toBe(2);
  });

  it('a rebuild that fails leaves a take without playback, and ends one whose play waits', async () => {
    const { arrangement, update, factory } = await mount();
    const take = addFakeTake(arrangement, 'a');
    factory.failNext(new Error('no engine'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => update({ createAdapter: () => factory.createAdapter() }));
    expect(seen.engine()).toBeNull();
    expect(take.stop).not.toHaveBeenCalled();

    const gate = factory.holdNext();
    await act(async () => update({ createAdapter: () => factory.createAdapter() }));
    await act(async () => void seen.play());
    expect(take.stop).not.toHaveBeenCalled();
    await act(async () => gate.fail(new Error('no engine')));
    expect(take.stop).toHaveBeenCalledTimes(1);
  });

  it('a play with no engine left ends the take and is reported', async () => {
    const onPlayRefused = vi.fn();
    const { arrangement, update, factory } = await mount(undefined, undefined, { onPlayRefused });
    factory.failNext(new Error('no engine'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await act(async () => update({ createAdapter: () => factory.createAdapter() }));
    const take = addFakeTake(arrangement, 'a');
    await act(async () => void (await seen.play()));
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(onPlayRefused).toHaveBeenCalledTimes(1);
  });
});

describe('what the controls say during a take', () => {
  it('one button is Stop: Play/Pause is named Pause and unavailable', async () => {
    const { arrangement } = await mount();
    const label = () => [playPauseButton(), stopButton()].map((b) => b.textContent);
    const unavailable = () =>
      [playPauseButton(), stopButton()].map((b) => b.getAttribute('aria-disabled'));
    expect(label()).toEqual(['Play', 'Stop']);
    expect(unavailable()).toEqual([null, 'true']);
    let take!: ReturnType<typeof addFakeTake>;
    for (const phase of ['starting', 'recording'] as const) {
      act(() => {
        take = addFakeTake(arrangement, 'a', phase);
      });
      expect(label()).toEqual(['Pause', 'Stop']);
      expect(unavailable()).toEqual(['true', null]);
      await click(playPauseButton());
      expect(take.stop).not.toHaveBeenCalled();
      act(() => take.end());
    }
    expect(label()).toEqual(['Play', 'Stop']);
  });

  it('before the first ready Stop ends a take of the app too', async () => {
    const arrangement = createArrangement({ tracks: [TRACK] });
    arrangement.holdFirstReady();
    renderWithArrangement([], {
      arrangement,
      children: (
        <>
          <PlayPauseButton />
          <StopButton />
        </>
      ),
    });
    expect(playPauseButton().getAttribute('aria-disabled')).toBe('true');
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a');
    });
    expect(playPauseButton().getAttribute('aria-disabled')).toBe('true');
    await click(stopButton());
    expect(take.stop).toHaveBeenCalledTimes(1);
  });

  it('pauseLabel translates it', () => {
    const { arrangement } = renderWithArrangement([TRACK], {
      children: <PlayPauseButton pauseLabel="Suspendre" />,
    });
    act(() => void addFakeTake(arrangement, 'a'));
    expect(button('Suspendre')).toBeTruthy();
  });
});

describe('the start of a take', () => {
  it('is refused while the playlist plays, which goes on', async () => {
    const { arrangement, adapter } = await mount();
    await act(async () => void (await seen.play(2)));
    const calls = adapter.calls.length;
    expect(() => addFakeTake(arrangement, 'a')).toThrow(/the playlist is playing/);
    expect(takeRefusal(arrangement, 'a')?.message).toMatch(/the playlist is playing/);
    expect(arrangement.takes).toEqual([]);
    expect(seen.phase).toBe('playing');
    expect(adapter.calls).toHaveLength(calls);
  });

  it('is refused while a play waits for the audio context', async () => {
    const { arrangement } = await mount();
    vi.spyOn(seen.engine(), 'init').mockReturnValue(new Promise(() => {}));
    await act(async () => void seen.play());
    expect(seen.phase).toBe('stopped');
    expect(takeRefusal(arrangement, 'a')?.message).toMatch(/the playlist is playing/);
    act(() => seen.stop());
    expect(takeRefusal(arrangement, 'a')).toBeNull();
  });

  it('is refused while a play waits for an engine that is being built', async () => {
    const view = renderWithArrangement([TRACK], { children: <Probe /> });
    await waitFor(() => expect(seen.isReady).toBe(true));
    const gate = view.factory.holdNext();
    act(() => view.update({ createAdapter: () => view.factory.createAdapter() }));
    expect(takeRefusal(view.arrangement, 'a')).toBeNull();
    await act(async () => void seen.play());
    expect(seen.phase).toBe('stopped');
    expect(takeRefusal(view.arrangement, 'a')?.message).toMatch(/the playlist is playing/);
    act(() => seen.stop());
    expect(takeRefusal(view.arrangement, 'a')).toBeNull();
    await act(async () => gate.open());
  });

  it('is placed where playback has come to by the time it captures', async () => {
    const { arrangement, adapter } = await overdub();
    adapter.setTime(6);
    // Read before a frame has moved the cursor there.
    expect(takePosition(arrangement)).toBe(6);
  });

  it("the provider says its rate: the prop's until an adapter is built, then the adapter's", async () => {
    const factory = adapterFactory(44100);
    const gate = factory.holdNext();
    const { arrangement } = renderWithArrangement([TRACK], {
      sampleRate: 48000,
      createAdapter: factory.createAdapter,
      children: <Probe />,
    });
    expect(playbackSampleRate(arrangement)).toBe(48000);
    await act(async () => gate.open());
    await waitFor(() => expect(seen.isReady).toBe(true));
    expect(seen.sampleRate).toBe(44100);
    expect(playbackSampleRate(arrangement)).toBe(44100);
  });

  it('a capture reads the zoom the view is drawn at, also after a zoom', async () => {
    const { arrangement } = await mount();
    const before = playbackSamplesPerPixel(arrangement)!;
    expect(DEFAULT_ZOOM_LEVELS).toContain(before);
    act(() => seen.zoomIn());
    const finer = DEFAULT_ZOOM_LEVELS[DEFAULT_ZOOM_LEVELS.indexOf(before) - 1];
    expect(playbackSamplesPerPixel(arrangement)).toBe(finer);
  });

  it('after a seek in the same handler it is placed at the new cursor', async () => {
    const { arrangement } = await mount();
    act(() => {
      seen.seekTo(7);
      expect(takePosition(arrangement)).toBe(7);
    });
  });

  it('a play during a paused play of an annotation is a plain play', async () => {
    const { arrangement, adapter } = await mount(createAnnotationStore([ANNOTATION]));
    await act(async () => void (await seen.playAnnotation(ANNOTATION)));
    adapter.setTime(4);
    await act(async () => seen.pause());
    act(() => void addFakeTake(arrangement, 'a'));
    await act(async () => void (await seen.play()));
    expect(plays(adapter)).toEqual([
      [3, 6],
      [4, undefined],
    ]);
  });
});

describe('the start of an overdub', () => {
  it('play() with the take still starting plays from the cursor', async () => {
    const { arrangement, adapter } = await mount();
    act(() => seen.seekTo(2));
    await act(async () => {
      addFakeTake(arrangement, 'a', 'starting');
      await seen.play();
    });
    expect(plays(adapter)).toEqual([[2, undefined]]);
    expect(seen.phase).toBe('playing');
  });

  it('play(position) at the cursor plays', async () => {
    const { arrangement, adapter } = await mount();
    act(() => seen.seekTo(2));
    act(() => void addFakeTake(arrangement, 'a', 'starting'));
    await act(async () => void (await seen.play(seen.currentTime)));
    expect(plays(adapter)).toEqual([[2, undefined]]);
  });

  it('play() while its playback runs does nothing', async () => {
    const { adapter } = await overdub();
    const calls = adapter.calls.length;
    await act(async () => void (await seen.play()));
    expect(adapter.calls).toHaveLength(calls);
  });
});

describe('the playhead cannot be moved during a take', () => {
  const moves: [string, () => void | Promise<void>][] = [
    ['seekTo()', () => seen.seekTo(8)],
    ['setSelection()', () => seen.setSelection(8, 12)],
    ['play() elsewhere', () => seen.play(8)],
    ['play() of an annotation', () => seen.playAnnotation(ANNOTATION)],
    ['the key 0', () => void fireEvent.keyDown(window, { key: '0' })],
    ['Rewind', () => void fireEvent.click(button('Rewind'))],
  ];
  it.each(moves)('%s does nothing, with playback or without', async (_name, move) => {
    for (const withPlayback of [true, false]) {
      const { arrangement, adapter } = await mount(createAnnotationStore([ANNOTATION]));
      act(() => seen.seekTo(2));
      await act(async () => {
        addFakeTake(arrangement, 'a');
        if (withPlayback) await seen.play();
      });
      vi.mocked(console.warn).mockClear();
      const { phase } = seen;
      const calls = adapter.calls.length;
      const before = { time: seen.currentTime, start: seen.selectionStart, end: seen.selectionEnd };
      await act(async () => void (await move()));
      expect(adapter.calls.slice(calls)).toEqual([]);
      expect(seen.phase).toBe(phase);
      expect(seen.activeAnnotationId).toBeNull();
      expect({
        time: seen.currentTime,
        start: seen.selectionStart,
        end: seen.selectionEnd,
      }).toEqual(before);
      // Silent.
      expect(vi.mocked(console.warn).mock.calls).toEqual([]);
      cleanup();
    }
  });

  it('the cursor buttons are unavailable for the take, and keep focus', async () => {
    const { take } = await overdub();
    const names = ['Rewind', 'Fast Forward', 'Skip Backward', 'Skip Forward'];
    for (const name of names) {
      expect(button(name).getAttribute('aria-disabled')).toBe('true');
      expect((button(name) as HTMLButtonElement).disabled).toBe(false);
    }
    act(() => take.end());
    for (const name of names) expect(button(name).getAttribute('aria-disabled')).toBeNull();
    act(() => seen.seekTo(9));
    expect(seen.engine().getCurrentTime()).toBe(9);
  });

  it('clips, annotation edges and the loop region are edited; the take and playback go on', async () => {
    const store = createAnnotationStore([ANNOTATION]);
    const { arrangement, adapter, take } = await overdub(store);
    adapter.calls.length = 0;
    await act(async () => {
      arrangement.moveClip('clip', 1);
      arrangement.trimClip('clip', 'right', -2);
      store.update((all) => all.map((one) => ({ ...one, end: 7 })));
      seen.setLoopRegion(1, 4);
      seen.setLoopEnabled(true);
    });
    expect(arrangement.getTracks()[0].clips[0]).toMatchObject({ start: 1, duration: 18 });
    expect(store.getAnnotations()[0].end).toBe(7);
    expect(seen.engine().getState()).toMatchObject({ loopStart: 1, loopEnd: 4 });
    expect(take.stop).not.toHaveBeenCalled();
    expect(seen.phase).toBe('playing');
    const moving = adapter.calls.filter((c) =>
      ['play', 'seek', 'pause', 'stop'].includes(c.method)
    );
    expect(moving).toEqual([]);
    expect(seen.engine().getCurrentTime()).toBe(5);
  });

  it('a loop does not wrap during the take, and its setting stays', async () => {
    const { arrangement, adapter } = await mount();
    act(() => {
      seen.setLoopRegion(1, 4);
      seen.setLoopEnabled(true);
    });
    adapter.calls.length = 0;
    let take!: ReturnType<typeof addFakeTake>;
    await act(async () => {
      take = addFakeTake(arrangement, 'a');
      await seen.play();
    });
    const loops = () => adapter.calls.filter((c) => c.method === 'setLoop').map((c) => c.args[0]);
    expect(loops()).not.toContain(true);
    expect(seen.engine().getState().isLoopEnabled).toBe(true);
    act(() => take.end());
    await act(async () => void (await seen.play()));
    expect(loops().slice(-1)).toEqual([true]);
  });
});
