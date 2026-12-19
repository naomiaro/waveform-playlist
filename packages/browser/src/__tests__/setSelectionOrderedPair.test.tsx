// @vitest-environment jsdom
//
// #825. `setSelection(start, end)` under WebAudioProvider takes its
// two times in either order (`SelectionTimeInputs` passes typed times as
// they are, so a start typed after the end arrives reversed). The selection
// state ordered them; the cursor, the play-start position and a restarted
// play used the arguments as given, so the cursor sat at the far end of the
// highlight and a play during playback went on open-ended from there.
//
// Each time is held at 0 or later, and NOT at the end of the audio
// (maintainer, 2026-11-28): a drag in a view that fills its container already
// selects past the audio, and a click there puts the cursor past it too.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { renderWithArrangement, type ArrangementRender } from './helpers/arrangementProvider';
import {
  useCurrentTime,
  useEditorControls,
  useEngineRefs,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackRefs,
  useTimeline,
  useSelection,
} from '../contexts/providerContexts';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import type { EditorEngine } from '@waveform-playlist/engine';

const AUDIO_SECONDS = 10;

function makeTrack(id: string): ClipTrack {
  const clip = {
    id: `${id}-clip`,
    start: 0,
    duration: AUDIO_SECONDS,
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

interface Probe {
  selection: ReturnType<typeof useSelection>;
  currentTime: number;
  /** What Play and Space start from (`usePlayFromSelectionOrCursor`). */
  currentTimeRef: () => number;
  /** Where the running play started, handed to consumers by `useEngineRefs()`. */
  audioStartPosition: () => number;
  isPlaying: boolean;
  isReady: boolean;
  controls: Pick<ReturnType<typeof usePlaybackControls>, 'setSelection' | 'play' | 'stop'>;
  setCurrentTime: (time: number) => void;
  engine: () => EditorEngine | null;
}

let probe: Probe;

const ProbeChild: React.FC = () => {
  const selection = useSelection();
  const { currentTime } = useCurrentTime();
  const isPlaying = useIsPlaying();
  const { isReady } = useTimeline();
  const { setSelection, play, stop } = usePlaybackControls();
  const { setCurrentTime } = useEditorControls();
  const { playoutRef, audioStartPositionRef } = useEngineRefs();
  const { currentTimeRef } = usePlaybackRefs();
  probe = {
    selection,
    currentTime,
    currentTimeRef: () => currentTimeRef.current,
    audioStartPosition: () => audioStartPositionRef.current,
    isPlaying: isPlaying.isPlaying,
    isReady,
    controls: { setSelection, play, stop },
    setCurrentTime,
    engine: () => playoutRef.current,
  };
  return null;
};

async function mountReady(): Promise<ArrangementRender> {
  const view = renderWithArrangement([makeTrack('track-a')], { children: <ProbeChild /> });
  await waitFor(() => expect(probe.isReady).toBe(true));
  return view;
}

/** The arguments of the last `method` call the current adapter was given. */
function lastCall(view: ArrangementRender, method: string): unknown[] | undefined {
  const calls = view.adapters[view.adapters.length - 1].calls;
  const matching = calls.filter((call) => call.method === method);
  return matching[matching.length - 1]?.args;
}
const lastPlay = (view: ArrangementRender) => lastCall(view, 'play');

describe('setSelection under WebAudioProvider uses the ordered pair (#825)', () => {
  afterEach(async () => {
    await act(async () => {
      cleanup();
    });
    vi.restoreAllMocks();
  });

  it('a reversed pair while stopped: the cursor goes to the smaller time', async () => {
    await mountReady();
    act(() => probe.controls.setSelection(3, 1));
    expect(probe.selection).toEqual({ selectionStart: 1, selectionEnd: 3 });
    expect(probe.currentTime).toBe(1);
    // The ref too: Play and Space start from it (with looping on, from the
    // cursor), and it was the larger time before the fix.
    expect(probe.currentTimeRef()).toBe(1);
  });

  it('a reversed pair while stopped: Stop returns the cursor to the smaller time', async () => {
    await mountReady();
    act(() => probe.controls.setSelection(3, 1));
    // Moves the cursor and nothing else, so what Stop returns to is still
    // the start setSelection recorded.
    act(() => probe.setCurrentTime(2));
    act(() => probe.controls.stop());
    expect(probe.currentTime).toBe(1);
  });

  it('a reversed pair during playback plays the range, from the smaller time to the larger', async () => {
    const view = await mountReady();
    await act(async () => {
      await probe.controls.play(0);
    });
    expect(probe.isPlaying).toBe(true);

    act(() => probe.controls.setSelection(3, 1));
    // The seek between the engine's stop and play: what the position reads
    // in that window.
    expect(lastCall(view, 'seek')).toEqual([1]);
    expect(lastPlay(view)).toEqual([1, 3]);
    expect(probe.currentTime).toBe(1);
    expect(probe.audioStartPosition()).toBe(1);

    // The play it started is a selection play: Stop returns to its start.
    act(() => probe.controls.stop());
    expect(probe.currentTime).toBe(1);
  });

  it('a time before 0 is held at 0, in the highlight, the cursor and the engine', async () => {
    await mountReady();
    act(() => probe.controls.setSelection(2, -1.5));
    expect(probe.selection).toEqual({ selectionStart: 0, selectionEnd: 2 });
    expect(probe.currentTime).toBe(0);
    expect(probe.engine()!.getState()).toMatchObject({ selectionStart: 0, selectionEnd: 2 });

    act(() => probe.controls.setSelection(-3, -1));
    expect(probe.selection).toEqual({ selectionStart: 0, selectionEnd: 0 });
    expect(probe.currentTime).toBe(0);
  });

  it('a time that is not finite is refused with a warning: nothing changes', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = await mountReady();
    act(() => probe.controls.setSelection(1, 2));
    act(() => probe.controls.setSelection(3, NaN));
    act(() => probe.controls.setSelection(NaN, 3));
    act(() => probe.controls.setSelection(3, Infinity));
    act(() => probe.controls.setSelection(-Infinity, 3));
    // From plain JavaScript: values that do not convert to a number.
    act(() => probe.controls.setSelection(3, undefined as unknown as number));
    act(() => probe.controls.setSelection('abc' as unknown as number, 3));
    const refusals = warn.mock.calls.filter(([text]) => String(text).includes('setSelection('));
    expect(refusals).toHaveLength(6);
    expect(refusals[2][0]).toContain('setSelection(3, Infinity): not two finite numbers');
    expect(probe.selection).toEqual({ selectionStart: 1, selectionEnd: 2 });
    expect(probe.currentTime).toBe(1);
    expect(probe.engine()!.getState()).toMatchObject({ selectionStart: 1, selectionEnd: 2 });

    await act(async () => {
      await probe.controls.play(0);
    });
    const playsBefore = view.adapters[0].calls.filter((call) => call.method === 'play').length;
    act(() => probe.controls.setSelection(3, NaN));
    const playsAfter = view.adapters[0].calls.filter((call) => call.method === 'play').length;
    expect(playsAfter).toBe(playsBefore);
    expect(probe.isPlaying).toBe(true);
  });

  it('a range past the end of the audio is kept as given (not held to the audio)', async () => {
    const view = await mountReady();
    act(() => probe.controls.setSelection(AUDIO_SECONDS + 4, AUDIO_SECONDS - 2));
    expect(probe.selection).toEqual({
      selectionStart: AUDIO_SECONDS - 2,
      selectionEnd: AUDIO_SECONDS + 4,
    });
    expect(probe.currentTime).toBe(AUDIO_SECONDS - 2);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => probe.controls.setSelection(AUDIO_SECONDS + 6, AUDIO_SECONDS + 1));
    expect(lastPlay(view)).toEqual([AUDIO_SECONDS + 1, AUDIO_SECONDS + 6]);
  });
});
