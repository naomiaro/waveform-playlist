// @vitest-environment jsdom
//
// #1341: the play state lives as long as the provider, not as long as an
// engine: React runs an effect's cleanup and setup again (StrictMode, a hidden
// `<Activity>` shown again), which lets the engine go and builds another.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, render, waitFor } from '@testing-library/react';
import React, { Activity, StrictMode } from 'react';
import { createSequenceAudio } from '../../../../scripts/testing/play-sequences.mjs';
import { recordingAdapter, testArrangement } from './helpers/arrangementProvider';
import type { RecordingAdapter } from './helpers/arrangementProvider';
import { WebAudioProvider } from '../WebAudioProvider';
import {
  useIsPlaying,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';

afterEach(cleanup);

let probe: {
  playing: ReturnType<typeof useIsPlaying>;
  phase: string;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    playing: useIsPlaying(),
    phase: usePlaybackPhaseContext().phase,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  return null;
};

const settle = () =>
  act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });

/** Adapters that throw on a `play()` before their own `init()`, as Tone's does. */
async function mount() {
  const audio = createSequenceAudio(() => recordingAdapter(undefined, { movesEnd: true }));
  const adapters: RecordingAdapter[] = [];
  const createAdapter = () => {
    const adapter = audio.newAdapter();
    adapters.push(adapter);
    return adapter;
  };
  const arrangement = testArrangement([]);
  const ui = (mode: 'visible' | 'hidden') => (
    <StrictMode>
      <Activity mode={mode}>
        <WebAudioProvider
          arrangement={arrangement}
          sampleRate={48000}
          createAdapter={createAdapter}
        >
          <Probe />
        </WebAudioProvider>
      </Activity>
    </StrictMode>
  );
  const view = render(ui('visible'));
  await waitFor(() => expect(probe.playing.canPlay).toBe(true));
  await settle();
  return {
    audio,
    adapters,
    async show(mode: 'visible' | 'hidden') {
      await act(async () => view.rerender(ui(mode)));
      await settle();
    },
  };
}

describe('WebAudioProvider: playback across an engine that React takes away', () => {
  it('under StrictMode the first play starts', async () => {
    const { audio } = await mount();
    await act(async () => probe.controls.play(3));
    expect(probe.playing).toMatchObject({ isPlaying: true, isStarting: false });
    expect(audio.look().isAudible).toBe(true);
  });

  it('hidden it is silent, and shown again it plays on from where it was', async () => {
    const { audio, adapters, show } = await mount();
    await act(async () => probe.controls.play(3, 6));
    audio.advance(1);
    const before = adapters.length;
    await show('hidden');
    expect(audio.look().isAudible).toBe(false);
    await show('visible');
    expect(adapters.length).toBeGreaterThan(before);
    expect(probe.playing.isPlaying).toBe(true);
    expect(audio.look()).toEqual({ isAudible: true, end: 9 });
    expect(adapters[adapters.length - 1].getCurrentTime()).toBe(4);
  });

  it('a pause is kept, and Play goes on from it', async () => {
    const { audio, adapters, show } = await mount();
    await act(async () => probe.controls.play(3));
    audio.advance(1);
    await act(async () => probe.controls.pause());
    await show('hidden');
    await show('visible');
    expect(probe.phase).toBe('paused');
    expect(audio.look().isAudible).toBe(false);
    await act(async () => probe.controls.play());
    expect(audio.look().isAudible).toBe(true);
    expect(adapters[adapters.length - 1].getCurrentTime()).toBe(4);
  });

  it('a play that waits for the audio context waits on, for the new engine', async () => {
    const { audio, show } = await mount();
    audio.suspend();
    await act(async () => void probe.controls.play(3));
    await show('hidden');
    await show('visible');
    expect(probe.playing).toMatchObject({ isPlaying: false, isStarting: true });
    await act(async () => audio.answer());
    await settle();
    expect(probe.playing).toMatchObject({ isPlaying: true, isStarting: false });
    expect(audio.look().isAudible).toBe(true);
  });
});
