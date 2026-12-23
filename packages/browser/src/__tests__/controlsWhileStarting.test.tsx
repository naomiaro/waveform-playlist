// @vitest-environment jsdom
//
// #1341: a play that waits (here for the audio context, or for the player) is
// one a press can take back: Play/Pause says Pause, Stop is available, and
// Space and Escape act on it. The same in <daw-editor>
// (`daw-editor-starting.test.ts`).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { takenBeforeAnnotationKeys } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { recordingAdapter, renderWithArrangement } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import { PlayPauseButton, StopButton } from '../components/PlaybackControls';
import { KeyboardShortcuts } from '../components/KeyboardShortcuts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';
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
  refs: ReturnType<typeof usePlaybackRefs>;
  controls: ReturnType<typeof usePlaybackControls>;
};
const Probe: React.FC = () => {
  probe = {
    playing: useIsPlaying(),
    phase: usePlaybackPhaseContext().phase,
    refs: usePlaybackRefs(),
    controls: usePlaybackControls(),
  };
  return null;
};
const HookShortcuts: React.FC = () => {
  usePlaybackShortcuts();
  return null;
};

interface Mounted {
  /** The wait ends: what is still waited for starts. */
  answer(): Promise<void>;
  plays(): number;
}

const controls = (shortcuts: React.ReactNode) => (
  <>
    <Probe />
    <PlayPauseButton />
    <StopButton />
    {shortcuts}
  </>
);

async function mountWebAudio(shortcuts: React.ReactNode): Promise<Mounted> {
  const adapter = recordingAdapter();
  let resume = () => {};
  adapter.init = () => new Promise<void>((resolve) => (resume = resolve));
  renderWithArrangement([], { createAdapter: () => adapter, children: controls(shortcuts) });
  await waitFor(() => expect(probe.playing.canPlay).toBe(true));
  return { answer: async () => act(async () => resume()), plays: () => adapter.count('play') };
}

async function mountMediaElement(shortcuts: React.ReactNode): Promise<Mounted> {
  let arrive!: (playout: MediaElementPlayout) => void;
  const player = new Promise<MediaElementPlayout>((resolve) => (arrive = resolve));
  let plays = 0;
  const playout = {
    playbackRate: 1,
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play: () => void plays++,
    pause() {},
    seekTo() {},
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose() {},
  } as unknown as MediaElementPlayout;
  render(
    <MediaElementProvider
      track={{
        source: 'test.mp3',
        waveformData: { sample_rate: 48000, duration: 20 } as never,
        name: 'Test',
      }}
      // The provider awaits what the factory returns.
      createPlayout={() => player as unknown as MediaElementPlayout}
    >
      {controls(shortcuts)}
    </MediaElementProvider>
  );
  return { answer: async () => act(async () => arrive(playout)), plays: () => plays };
}

const isUnavailable = (name: string) =>
  screen.getByRole('button', { name }).getAttribute('aria-disabled') === 'true';
const press = (name: string) =>
  act(async () => void fireEvent.click(screen.getByRole('button', { name })));
const key = (value: string) => act(async () => void fireEvent.keyDown(window, { key: value }));
const goesFirst = (value: string) =>
  takenBeforeAnnotationKeys(
    probe.refs.currentTimeRef,
    new KeyboardEvent('keydown', { key: value })
  );

describe.each([
  ['WebAudioProvider', mountWebAudio],
  ['MediaElementProvider', mountMediaElement],
])('%s: the controls while a play waits', (_name, mount) => {
  it('Play/Pause says Pause, and a press takes the play back', async () => {
    const player = await mount(null);
    expect(isUnavailable('Stop')).toBe(true);
    await press('Play');
    expect(probe.playing).toMatchObject({ isPlaying: false, isStarting: true });
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();

    await press('Pause');
    expect(probe.playing.isStarting).toBe(false);
    expect(screen.queryByRole('button', { name: 'Pause' })).toBeNull();
    await player.answer();
    expect(player.plays()).toBe(0);
  });

  it('Stop is available and takes it back too, to the cursor', async () => {
    const player = await mount(null);
    act(() => probe.controls.seekTo(3));
    await press('Play');
    expect(isUnavailable('Stop')).toBe(false);
    await press('Stop');
    expect(probe.playing.isStarting).toBe(false);
    expect(isUnavailable('Stop')).toBe(true);
    expect(probe.refs.currentTimeRef.current).toBe(3);
    await player.answer();
    expect(player.plays()).toBe(0);
  });

  it('left alone it plays, and the label stays', async () => {
    const player = await mount(null);
    await press('Play');
    await player.answer();
    expect(player.plays()).toBe(1);
    expect(probe.playing).toMatchObject({ isPlaying: true, isStarting: false });
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  it.each([
    ['<KeyboardShortcuts playback />', <KeyboardShortcuts key="k" playback />],
    ['usePlaybackShortcuts()', <HookShortcuts key="k" />],
  ])('%s: Space takes it back, and Stop goes before an annotation key', async (_title, keys) => {
    const player = await mount(keys);
    expect(goesFirst('Escape')).toBe(false);
    await key(' ');
    expect(probe.playing.isStarting).toBe(true);
    expect(goesFirst('Escape')).toBe(true);
    await key(' ');
    expect(probe.playing.isStarting).toBe(false);
    expect(goesFirst('Escape')).toBe(false);

    await key(' ');
    await key('Escape');
    expect(probe.playing.isStarting).toBe(false);
    expect(probe.phase).toBe('stopped');
    await player.answer();
    expect(player.plays()).toBe(0);
  });
});
