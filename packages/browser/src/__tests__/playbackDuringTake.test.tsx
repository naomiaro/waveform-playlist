// @vitest-environment jsdom
//
// #1294: while a take runs (`arrangement.takes`), Play, Pause and Stop act on
// it together with playback, whoever asks (a button, a key, the app, the
// engine), and nothing moves the playhead. `<daw-editor>` does the same
// (daw-editor-take-transport.test.ts).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore, takenBeforeAnnotationKeys } from '@waveform-playlist/core';
import type { AnnotationStore, ArrangementTrack } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';
import { renderWithArrangement } from './helpers/arrangementProvider';
import type { RecordingAdapter } from './helpers/arrangementProvider';
import { addFakeTake } from './helpers/fakeTake';
import {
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
  Pick<
    ReturnType<typeof useEditorControls>,
    'setCurrentTime' | 'setLoopRegion' | 'setLoopEnabled'
  > & {
    phase: ReturnType<typeof usePlaybackPhaseContext>['phase'];
    isReady: boolean;
    currentTime: number;
    activeAnnotationId: string | null;
    engine: () => EditorEngine;
    shortcutsEditor: object | null;
    cursor: () => number;
  };
let seen: Seen;

const Probe: React.FC = () => {
  const controls = usePlaybackControls();
  const { setCurrentTime, setLoopRegion, setLoopEnabled } = useEditorControls();
  const selection = useSelection();
  const { phase } = usePlaybackPhaseContext();
  const { isReady } = useTimeline();
  const { currentTime } = useCurrentTime();
  const { activeAnnotationId } = useActiveAnnotation();
  const { playoutRef } = useEngineRefs();
  const { currentTimeRef } = usePlaybackRefs();
  seen = {
    ...controls,
    ...selection,
    setCurrentTime,
    setLoopRegion,
    setLoopEnabled,
    phase,
    isReady,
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
  shortcuts = <KeyboardShortcuts playback />
) {
  const view = renderWithArrangement([TRACK], {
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
  return { arrangement: view.arrangement, adapter: view.factory.latest() };
}

/** An overdub: the take and playback began at 2, and the clock has come to 5. */
async function overdub(annotationStore?: AnnotationStore) {
  const { arrangement, adapter } = await mount(annotationStore);
  act(() => seen.seekTo(2));
  let take!: ReturnType<typeof addFakeTake>;
  await act(async () => {
    take = addFakeTake(arrangement, 'a');
    await seen.play();
  });
  expect(seen.phase).toBe('playing');
  adapter.setTime(5);
  return { arrangement, adapter, take };
}

const button = (name: string) => screen.getByRole('button', { name });
const press = (name: string) => act(async () => void fireEvent.click(button(name)));
const key = (value: string) => act(async () => void fireEvent.keyDown(window, { key: value }));
const phaseOf = (take: ReturnType<typeof addFakeTake>) => take.phase.getSnapshot();
const plays = (adapter: RecordingAdapter) =>
  adapter.calls.filter((call) => call.method === 'play').map((call) => call.args);

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('pause and play during an overdub', () => {
  const ways: [string, () => Promise<void>, () => Promise<void>][] = [
    ['the button', () => press('Pause'), () => press('Play')],
    ['Space', () => key(' '), () => key(' ')],
    [
      'pause() and play()',
      () => act(async () => seen.pause()),
      () => act(async () => void (await seen.play())),
    ],
    [
      'the engine',
      () => act(async () => seen.engine().pause()),
      () => act(async () => seen.engine().play()),
    ],
  ];
  it.each(ways)('%s: the take pauses and goes on with playback', async (_name, pause, resume) => {
    const { adapter, take } = await overdub();
    await pause();
    expect(phaseOf(take)).toBe('paused');
    expect(seen.phase).toBe('paused');
    expect(seen.currentTime).toBe(5);
    expect(button('Play')).toBeTruthy();

    await resume();
    expect(phaseOf(take)).toBe('recording');
    expect(seen.phase).toBe('playing');
    expect(plays(adapter)).toHaveLength(2);
    expect(plays(adapter)[1][0] ?? 5).toBe(5);
    expect(button('Pause')).toBeTruthy();
  });

  it('goes on from the cursor, not from a selection that is highlighted', async () => {
    const { arrangement, adapter } = await mount();
    act(() => seen.setSelection(2, 9));
    await act(async () => {
      addFakeTake(arrangement, 'a');
      await seen.play();
    });
    adapter.setTime(5);
    await key(' ');
    await key(' ');
    expect(plays(adapter)[1]).toEqual([5, undefined]);
  });

  it('Stop after a pause and a resume returns to where the playback of the take began', async () => {
    const { adapter, take } = await overdub();
    await press('Pause');
    await press('Play');
    adapter.setTime(8);
    await press('Stop');
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
    expect(adapter.getCurrentTime()).toBe(2);
  });

  it.each<[string, () => Promise<void>]>([
    ['play() while it plays', () => act(async () => void (await seen.play()))],
    [
      'a pause and a play of the engine',
      () =>
        act(async () => {
          seen.engine().pause();
          seen.engine().play();
        }),
    ],
  ])('%s keeps where a Stop returns to', async (_name, goOn) => {
    await overdub();
    // The cursor has followed the clock.
    await waitFor(() => expect(seen.cursor()).toBe(5));
    await goOn();
    expect(seen.phase).toBe('playing');
    await press('Stop');
    expect(seen.currentTime).toBe(2);
  });

  it('a take begun under a play of an annotation: paused and resumed, it is a plain play', async () => {
    const { arrangement, adapter } = await mount(createAnnotationStore([ANNOTATION]));
    await act(async () => void (await seen.playAnnotation(ANNOTATION)));
    adapter.setTime(4);
    act(() => void addFakeTake(arrangement, 'a'));
    await act(async () => seen.pause());
    await act(async () => void (await seen.play()));
    expect(plays(adapter)).toEqual([
      [3, 6],
      [4, undefined],
    ]);
  });
});

describe('the end of a take', () => {
  it.each<[string, () => Promise<void>]>([
    ['the button', () => press('Stop')],
    ['Escape', () => key('Escape')],
    ['stop()', () => act(async () => seen.stop())],
    ['the engine', () => act(async () => seen.engine().stop())],
  ])('%s ends the take once and stops playback', async (_name, stop) => {
    const { arrangement, take } = await overdub();
    await stop();
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(arrangement.takes).toEqual([]);
    expect(seen.phase).toBe('stopped');
    expect(seen.currentTime).toBe(2);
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
});

describe('a take alone, with playback at rest', () => {
  it('the button pauses and resumes the take; Stop is available and ends it', async () => {
    const { arrangement, adapter } = await mount();
    expect(button('Stop').getAttribute('aria-disabled')).toBe('true');
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a');
    });
    await press('Pause');
    expect(phaseOf(take)).toBe('paused');
    await press('Play');
    expect(phaseOf(take)).toBe('recording');
    expect(plays(adapter)).toEqual([]);
    expect(button('Stop').getAttribute('aria-disabled')).toBeNull();
    await press('Stop');
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(button('Stop').getAttribute('aria-disabled')).toBe('true');
  });

  it('pause(), play() and stop() act on the take', async () => {
    const { arrangement, adapter } = await mount();
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a');
    });
    act(() => seen.pause());
    expect(phaseOf(take)).toBe('paused');
    await act(async () => void (await seen.play()));
    expect(phaseOf(take)).toBe('recording');
    expect(plays(adapter)).toEqual([]);
    act(() => seen.stop());
    expect(take.stop).toHaveBeenCalledTimes(1);
  });

  it('stop() ends it also while no engine is attached', () => {
    const { arrangement } = renderWithArrangement([TRACK], { children: <Probe /> });
    expect(seen.engine()).toBeNull();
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
  ])('%s: Escape goes before the annotation keys, also paused', async (_name, shortcuts) => {
    const { arrangement } = await mount(undefined, shortcuts);
    const escape = new KeyboardEvent('keydown', { key: 'Escape' });
    const goesFirst = () => takenBeforeAnnotationKeys(seen.shortcutsEditor, escape);
    expect(goesFirst()).toBe(false);
    let take!: ReturnType<typeof addFakeTake>;
    act(() => {
      take = addFakeTake(arrangement, 'a');
    });
    expect(goesFirst()).toBe(true);
    await press('Pause');
    expect(goesFirst()).toBe(true);
    act(() => take.end());
    expect(goesFirst()).toBe(false);
  });

  it('started where playback was paused: Stop leaves the cursor where the take began', async () => {
    const { arrangement, adapter } = await mount();
    await act(async () => void (await seen.play(2)));
    adapter.setTime(5);
    await press('Pause');
    act(() => void addFakeTake(arrangement, 'a'));
    await press('Stop');
    expect(seen.currentTime).toBe(5);
    expect(adapter.getCurrentTime()).toBe(5);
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

  it('play(position) at the cursor plays; Space plays from the cursor, not the selection', async () => {
    const { arrangement, adapter } = await mount();
    act(() => seen.setSelection(1, 9));
    act(() => seen.setCurrentTime(2));
    act(() => void addFakeTake(arrangement, 'a', 'starting'));
    await key(' ');
    expect(plays(adapter)).toEqual([[2, undefined]]);
    await press('Stop');
    act(() => void addFakeTake(arrangement, 'a', 'starting'));
    await act(async () => void (await seen.play(seen.currentTime)));
    expect(plays(adapter)).toHaveLength(2);
  });
});

describe('the playhead cannot be moved during a take', () => {
  const moves: [string, () => void | Promise<void>][] = [
    ['seekTo()', () => seen.seekTo(8)],
    ['setSelection()', () => seen.setSelection(8, 12)],
    ['setCurrentTime()', () => seen.setCurrentTime(8)],
    ['play() elsewhere', () => seen.play(8)],
    ['play() of an annotation', () => seen.playAnnotation(ANNOTATION)],
    ['the key 0', () => void fireEvent.keyDown(window, { key: '0' })],
    ['Rewind', () => void fireEvent.click(button('Rewind'))],
  ];
  it.each(moves)('%s does nothing, playing or paused', async (_name, move) => {
    const { adapter, take } = await overdub(createAnnotationStore([ANNOTATION]));
    vi.mocked(console.warn).mockClear();
    for (const phase of ['playing', 'paused']) {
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
      if (phase === 'playing') await press('Pause');
    }
    expect(phaseOf(take)).toBe('paused');
    // Silent.
    expect(vi.mocked(console.warn).mock.calls).toEqual([]);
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
    expect(loops().slice(-1)).toEqual([true]);
  });
});
