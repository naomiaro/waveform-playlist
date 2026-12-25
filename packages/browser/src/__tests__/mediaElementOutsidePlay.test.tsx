// @vitest-environment jsdom
/**
 * A media key, or the page on the audio element, pauses and plays what a
 * `MediaElementProvider` plays: it follows, as `<daw-player>` does. The real
 * engine tells such a call from its own; `playSequences.test.tsx` runs both at
 * random.
 */
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore } from '@waveform-playlist/core';
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';

const ANNOTATION = { id: 'a', start: 2, end: 6, lines: ['a'] };
const waveformData = { sample_rate: 48000, duration: 60 } as never;
const audio = () => FakeAudio.last;

let probe: {
  phase: string;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    phase: usePlaybackPhaseContext().phase,
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  return null;
};

const settle = (ms = 0) =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ms));
  });
const look = () => [probe.phase, probe.refs.currentTimeRef.current];

beforeEach(async () => {
  FakeAudio.isRefusing = false;
  FakeAudio.lag = 0;
  FakeAudio.rounded = (time) => time;
  FakeAudio.seekingDelay = 0;
  vi.stubGlobal('Audio', FakeAudio);
  vi.spyOn(console, 'warn').mockImplementation(() => {}); // the made-up peaks
  const store = createAnnotationStore([ANNOTATION]);
  render(
    <MediaElementProvider
      track={{ source: 'a.mp3', waveformData, name: 'A' }}
      createPlayout={() => new MediaElementPlayout()}
      annotationStore={store}
    >
      <Probe />
    </MediaElementProvider>
  );
  await settle(5);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const at = (time: number) => {
  audio().currentTime = time;
  audio().emit('timeupdate');
};

it('follows a pause and a play, and says the pause', async () => {
  await act(async () => void probe.controls.play(3));
  await settle();
  at(5);
  audio().pause();
  await settle();
  expect(look()).toEqual(['paused', 5]);
  await settle(300);
  expect(document.body.textContent).toContain('Paused at 5 seconds');
  void audio().play();
  await settle();
  expect(probe.phase).toBe('playing');
  // The sound was not started a second time, which would be heard.
  expect(audio().currentTime).toBe(5);
  act(() => probe.controls.stop());
  expect(audio().paused).toBe(true);
});

it.each([
  ['pause', 'paused'],
  ['stop', 'stopped'],
] as const)('a play and a %s in one task end %s, as asked', async (how, phase) => {
  await act(async () => {
    void probe.controls.play(3);
    await Promise.resolve();
    probe.controls[how]();
  });
  await settle(5);
  expect(look()).toEqual([phase, 3]);
  expect(audio().paused).toBe(true);
});

it('a paused play of an annotation keeps its end', async () => {
  await act(async () => void probe.controls.playAnnotation(ANNOTATION));
  await settle();
  at(4);
  audio().pause();
  await settle();
  void audio().play();
  await settle();
  act(() => at(5.9));
  expect(probe.phase).toBe('playing');
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2]);
  expect(audio().paused).toBe(true);
});

// Measured in Chromium: `play` arrives with the clock 0.06 s on, and a time
// the element is given comes back rounded.
it.each(['the provider', 'the element'])(
  'a play of an annotation paused on %s keeps its end, though the clock has run',
  async (who) => {
    FakeAudio.lag = 0.0623;
    await act(async () => void probe.controls.playAnnotation(ANNOTATION));
    await settle();
    act(() => at(4));
    if (who === 'the element') audio().pause();
    else act(() => probe.controls.pause());
    await settle();
    void audio().play();
    await settle();
    expect(probe.phase).toBe('playing');
    act(() => at(6.1));
    expect(look()).toEqual(['stopped', 2]);
  }
);

it('a selection played from its start on the element has its end, however the element rounds', async () => {
  FakeAudio.rounded = (time) => time - 2e-6;
  act(() => probe.controls.setSelection(2.1234567, 6));
  await settle();
  void audio().play();
  await settle();
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2.1234567]);
});

// As the Play button would, at that moment.
it.each<[string, () => void, number | null]>([
  ['stops at the end of the selection', () => {}, 6],
  ['of a selection moved while paused', () => probe.controls.setSelection(4, 9), 9],
  ['no longer has the end of one that was cleared', () => probe.controls.setSelection(4, 4), null],
  ['has none past the selection', () => probe.controls.seekTo(7), null],
])('a paused play of a selection, played on from outside: %s', async (_name, change, end) => {
  act(() => probe.controls.setSelection(2, 6));
  await act(async () => void probe.controls.play(2, 4));
  await settle();
  at(4);
  audio().pause();
  await settle();
  act(change);
  void audio().play();
  await settle();
  act(() => at((end ?? 30) - 0.1));
  expect(probe.phase).toBe('playing');
  act(() => at((end ?? 30) + 0.1));
  expect(probe.phase).toBe(end === null ? 'playing' : 'stopped');
  if (end !== null) expect(probe.refs.currentTimeRef.current).toBe(end === 9 ? 4 : 2);
});

it('a media key after the selection has played plays it again, to its end', async () => {
  act(() => probe.controls.setSelection(2, 6));
  void audio().play();
  await settle();
  expect(look()).toEqual(['playing', 2]);
  act(() => at(6.1));
  expect(look()).toEqual(['stopped', 2]);
});

it('the end of the audio is an end, not a pause', async () => {
  await act(async () => void probe.controls.play(3));
  await settle();
  act(() => audio().end());
  await settle();
  expect(look()).toEqual(['stopped', 3]);
  await settle(300);
  expect(document.body.textContent).toContain('Playback ended');
  expect(document.body.textContent).not.toContain('Paused');
});
