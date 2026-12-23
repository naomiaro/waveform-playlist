// @vitest-environment jsdom
//
// The multitrack view's side of the selection drag (the rules are the hook's,
// see selectionDragDuringPlayback.test.tsx): what `WaveformRoot` adds on a
// press, and that it gives the hook what it needs (the preview for the
// highlight, the automatic-scroll flag).
//
// 50 pixels per second; the click overlay is given a 2000 px wide rectangle,
// because jsdom lays nothing out.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, cleanup, fireEvent, waitFor } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import {
  useSelectedTrackId,
  useSelection,
  useCurrentTime,
  useIsPlaying,
  usePlaybackControls,
  useEngineRefs,
} from '../contexts/providerContexts';
import { Waveform } from '../components/Waveform';
import { WaveformViewOptions } from '../components/WaveformViewOptions';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;
const SAMPLES_PER_PIXEL = 960;
const ZOOM_LEVELS = [480, 960, 1920];
const WAVE_HEIGHT = 80;
const SECONDS = 20;

function makeTrack(id: string): ClipTrack {
  const clip = {
    id: id + '-clip',
    start: 0,
    duration: SECONDS,
    offset: 0,
    sourceDuration: SECONDS,
  } as AudioClip;
  return {
    id,
    name: id,
    kind: 'audio',
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } as ClipTrack;
}

function createFakeAdapter() {
  const play = vi.fn();
  let position = 0;
  // The clock the provider reads: a test moves it by hand.
  const audioContext = {
    currentTime: 0,
    sampleRate: SAMPLE_RATE,
    state: 'running',
    outputLatency: 0,
  };
  const adapter = {
    audioContext: audioContext as unknown as AudioContext,
    ppqn: 960,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play,
    pause() {},
    stop() {},
    seek(time: number) {
      position = time;
    },
    getCurrentTime: () => position,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
  } as unknown as PlayoutAdapter;
  return { adapter, play, audioContext };
}

let probe: {
  selectedTrackId: string | null;
  selection: { selectionStart: number; selectionEnd: number };
  currentTime: number;
  isPlaying: boolean;
  controls: ReturnType<typeof usePlaybackControls>;
  engineRefs: ReturnType<typeof useEngineRefs>;
};

const Probe: React.FC = () => {
  probe = {
    selectedTrackId: useSelectedTrackId().selectedTrackId,
    selection: useSelection(),
    currentTime: useCurrentTime().currentTime,
    isPlaying: useIsPlaying().isPlaying,
    controls: usePlaybackControls(),
    engineRefs: useEngineRefs(),
  };
  return null;
};

/** The overlay that takes presses on the tracks: the sibling laid over the rows. */
function clickOverlay(): HTMLElement {
  let element: Element | null = document.querySelector('[data-track-row]');
  while (element && element.parentElement) {
    const last = element.parentElement.lastElementChild;
    if (last && last !== element && !last.contains(element) && last.childElementCount === 0) {
      return last as HTMLElement;
    }
    element = element.parentElement;
  }
  throw new Error('click overlay not found');
}

async function mount({ automaticScroll = false } = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const { adapter, play, audioContext } = createFakeAdapter();
  const createAdapter = () => adapter;
  const tracks = [makeTrack('one'), makeTrack('two')];
  render(
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SAMPLES_PER_PIXEL}
      zoomLevels={ZOOM_LEVELS}
      createAdapter={createAdapter}
      automaticScroll={automaticScroll}
    >
      <Probe />
      <WaveformViewOptions waveHeight={WAVE_HEIGHT}>
        <Waveform />
      </WaveformViewOptions>
    </TestProvider>
  );
  await waitFor(() => {
    expect(document.querySelectorAll('[data-track-row]').length).toBe(2);
    expect(document.querySelector('[data-waveform-state="ready"]')).not.toBeNull();
  });
  const overlay = clickOverlay();
  overlay.getBoundingClientRect = () =>
    ({ left: 0, top: 0, right: 2000, bottom: 160, width: 2000, height: 160 }) as DOMRect;
  return { overlay, play, audioContext };
}

async function startPlayback() {
  await act(async () => {
    await probe.controls.play();
  });
  expect(probe.isPlaying).toBe(true);
}

const highlights = () => document.querySelectorAll('[data-selection]').length;

async function press(overlay: HTMLElement, x: number, y: number) {
  await act(async () => {
    fireEvent.mouseDown(overlay, { button: 0, clientX: x, clientY: y });
  });
}
async function move(x: number) {
  await act(async () => {
    fireEvent.mouseMove(window, { buttons: 1, clientX: x, clientY: 10 });
  });
}
async function release(x: number) {
  await act(async () => {
    fireEvent.mouseUp(window, { button: 0, clientX: x, clientY: 10 });
  });
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

it("a press on the view's ruler seeks, a drag there selects, and no track is selected (#1257)", async () => {
  await mount();
  const ruler = document.querySelector('[data-ruler]') as HTMLElement;
  ruler.getBoundingClientRect = () => ({ left: 0, top: 0, width: 2000 }) as DOMRect;
  const selected = probe.selectedTrackId;

  await press(ruler, 250, 10);
  await release(250);
  expect(probe.currentTime).toBe(5);

  await press(ruler, 100, 10);
  await move(200);
  await release(200);
  expect(probe.selection).toEqual({ selectionStart: 2, selectionEnd: 4 });
  expect(probe.selectedTrackId).toBe(selected);
});

describe('a press on the tracks of the multitrack view', () => {
  it('while stopped: moves the cursor there; the release selects the row that was pressed (#1257)', async () => {
    const { overlay } = await mount();

    await press(overlay, 250, WAVE_HEIGHT * 1.5);
    const before = probe.selectedTrackId;
    expect(before).not.toBe('two');
    expect(probe.currentTime).toBe(5);
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 5 });
    // The pointer is over the first row by now.
    await release(250);
    expect(probe.selectedTrackId).toBe('two');
    expect(probe.currentTime).toBe(5);
  });

  it('a drag selects the row that was pressed, at its release (#1257)', async () => {
    const { overlay } = await mount();
    await press(overlay, 250, WAVE_HEIGHT * 1.5);
    await move(350);
    expect(probe.selectedTrackId).not.toBe('two');
    await release(350);
    expect(probe.selectedTrackId).toBe('two');
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 7 });
  });

  it('a press that ends without a release selects no track (#1257)', async () => {
    const { overlay } = await mount();
    const before = probe.selectedTrackId;
    await press(overlay, 250, WAVE_HEIGHT * 1.5);
    await move(350);
    await act(async () => {
      fireEvent.blur(window);
    });
    expect(probe.selectedTrackId).toBe(before);
  });

  it('while stopped, moved and released a little to the left: a click where it was pressed', async () => {
    const { overlay } = await mount();

    // 50 px per second: 3 px are 0.06 s, under the 0.1 s that makes a drag.
    await press(overlay, 250, 10);
    await move(247);
    await release(247);
    expect(probe.currentTime).toBe(5);
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 5 });
  });

  it('while playing: changes nothing; the release selects the row and seeks once', async () => {
    const { overlay, play } = await mount();
    await startPlayback();
    const playsBefore = play.mock.calls.length;
    const cursorBefore = probe.currentTime;

    await press(overlay, 250, WAVE_HEIGHT * 1.5);
    expect(probe.selectedTrackId).not.toBe('two');
    expect(probe.currentTime).toBe(cursorBefore);
    expect(probe.selection).toEqual({ selectionStart: 0, selectionEnd: 0 });
    expect(play.mock.calls.length).toBe(playsBefore);

    // The one seek comes with the release.
    await release(250);
    expect(probe.selectedTrackId).toBe('two');
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 5 });
    expect(probe.currentTime).toBe(5);
    expect(play.mock.calls.length).toBe(playsBefore + 1);
    // From the press, open-ended.
    expect(play.mock.lastCall).toEqual([5, undefined]);
    expect(probe.isPlaying).toBe(true);
  });
});

describe('a drag on the tracks of the multitrack view during playback', () => {
  it('automatic scroll off: the range is highlighted while it is drawn and becomes the selection on the release', async () => {
    const { overlay, play } = await mount();
    await startPlayback();
    const playsBefore = play.mock.calls.length;

    await press(overlay, 250, 10);
    await move(350);
    expect(highlights()).toBe(1);
    expect(probe.selection).toEqual({ selectionStart: 0, selectionEnd: 0 });
    expect(play.mock.calls.length).toBe(playsBefore);

    await release(350);
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 7 });
    expect(highlights()).toBe(1);
    expect(play.mock.calls.length).toBe(playsBefore + 1);
    // The range, from its start to its end.
    expect(play.mock.lastCall).toEqual([5, 7]);
    expect(probe.isPlaying).toBe(true);
  });

  it('automatic scroll on: nothing is highlighted, and the release seeks to where the press landed', async () => {
    const { overlay, play } = await mount({ automaticScroll: true });
    await startPlayback();
    const playsBefore = play.mock.calls.length;

    await press(overlay, 250, 10);
    await move(350);
    expect(highlights()).toBe(0);
    expect(play.mock.calls.length).toBe(playsBefore);

    await release(350);
    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 5 });
    expect(highlights()).toBe(0);
    expect(play.mock.calls.length).toBe(playsBefore + 1);
    expect(play.mock.lastCall).toEqual([5, undefined]);
    expect(probe.isPlaying).toBe(true);
  });
});

// `useEngineRefs()` hands out when and where the running play started, for a
// consumer's own readout or playhead. Every restart must keep them true, not
// only `play()`: the release of a click or a drag restarts through
// `setSelection`.
describe('the timing refs of useEngineRefs() after a restart during playback', () => {
  it('a click: the play started at the click, at the clock time of the restart', async () => {
    const { overlay, audioContext } = await mount();
    await startPlayback();
    audioContext.currentTime = 3;

    await press(overlay, 250, 10);
    await release(250);

    expect(probe.engineRefs.audioStartPositionRef.current).toBe(5);
    expect(probe.engineRefs.playbackStartTimeRef.current).toBe(3);
  });

  it('a drag: the play started at the start of the range', async () => {
    const { overlay, audioContext } = await mount();
    await startPlayback();
    audioContext.currentTime = 4;

    await press(overlay, 350, 10);
    await move(250);
    await release(250);

    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 7 });
    expect(probe.engineRefs.audioStartPositionRef.current).toBe(5);
    expect(probe.engineRefs.playbackStartTimeRef.current).toBe(4);
  });

  it('setSelection from code (as SelectionTimeInputs does) during playback', async () => {
    const { audioContext } = await mount();
    await startPlayback();
    audioContext.currentTime = 6;

    await act(async () => {
      probe.controls.setSelection(2, 4);
    });

    expect(probe.engineRefs.audioStartPositionRef.current).toBe(2);
    expect(probe.engineRefs.playbackStartTimeRef.current).toBe(6);
  });
});

describe('a press made while playing, released after playback has stopped', () => {
  it('collapses the selection at the press, so an old range does not stay selected', async () => {
    const { overlay } = await mount();
    await act(async () => {
      probe.controls.setSelection(1, 2);
    });
    await startPlayback();

    await press(overlay, 250, 10);
    expect(probe.selection).toEqual({ selectionStart: 1, selectionEnd: 2 });
    await act(async () => {
      probe.controls.stop();
    });
    expect(probe.isPlaying).toBe(false);
    await release(250);

    expect(probe.selection).toEqual({ selectionStart: 5, selectionEnd: 5 });
    expect(probe.currentTime).toBe(5);
  });
});
