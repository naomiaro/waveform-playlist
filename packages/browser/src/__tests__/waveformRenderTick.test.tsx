// @vitest-environment jsdom
//
// Timescale label callbacks on <Waveform> (#714). `renderTick` receives the
// formatted label and its pixel position. The deprecated `renderTimestamp`,
// which was documented as receiving milliseconds but received the minutes part
// of the label, is removed.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { giveScrollAreasAWidth } from './helpers/scrollAreaWidth';
import { render, act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import { ComposedWaveform } from './testCompositions';
import { WaveformTimescale } from '../components/waveformParts';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;
const SAMPLES_PER_PIXEL = 4096;
const DURATION_SECONDS = 150;

const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 'track-1',
    name: 'track-1',
    clips: [
      {
        id: 'clip-1',
        start: 0,
        duration: DURATION_SECONDS,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

function createFakeAdapter(): PlayoutAdapter {
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
    ppqn: 960,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play() {},
    pause() {},
    stop() {},
    seek() {},
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
  } as unknown as PlayoutAdapter;
}

// jsdom lays nothing out: the scroll area gets the width the viewport starts from.
beforeEach(() => giveScrollAreasAWidth());

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

const adapter = createFakeAdapter();
const createAdapter = () => adapter;

function mount(waveform: React.ReactElement) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return render(
    <TestProvider
      tracks={TRACKS}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SAMPLES_PER_PIXEL}
      createAdapter={createAdapter}
    >
      {waveform}
    </TestProvider>
  );
}

/** The conversion the upgrade guide gives for code that used `renderTimestamp`. */
function labelToMs(label: string): number {
  const [minutes, seconds] = label.split(':').map(Number);
  return (minutes * 60 + seconds) * 1000;
}

describe('<WaveformTimescale> label callbacks', () => {
  it('renderTick receives the formatted label and its pixel position', async () => {
    const calls = new Map<string, number>();
    mount(
      <ComposedWaveform
        renderTick={(label, pixelPosition) => {
          calls.set(label, pixelPosition);
          return <span data-tick={label}>{label}</span>;
        }}
      />
    );
    await waitFor(() => expect(calls.size).toBeGreaterThan(0));

    // At 48000 Hz and 4096 samples per pixel (11.72 px/s) core's time table
    // gives major 60 s, minor 15 s, minorMinor 5 s: the labelled ticks are the
    // minor ones, and the 5 s ticks in between carry no label.
    expect([...calls.keys()].slice(0, 4)).toEqual(['0:00', '0:15', '0:30', '0:45']);
    expect(calls.has('1:00')).toBe(true);
    expect(calls.has('2:15')).toBe(true);

    // The label parses to the real time, and the pixel position agrees with it:
    // the pixel of the label's sample (#722), here floor(seconds * sampleRate /
    // samplesPerPixel), as the labelled times are whole seconds.
    for (const [label, pixelPosition] of calls) {
      const ms = labelToMs(label);
      expect(pixelPosition).toBe(Math.floor((ms * SAMPLE_RATE) / (1000 * SAMPLES_PER_PIXEL)));
    }
    expect(labelToMs('1:00')).toBe(60000);
    expect(labelToMs('2:15')).toBe(135000);
  });

  it('labelCharWidth spaces the labels, and a change of it redraws them', async () => {
    // At 48000 Hz and 4096 samples per pixel minor labels are 15 s (175.8 px)
    // apart and major labels 60 s (703 px). At 50 px a character '0:15' is
    // 208 px wide: the minor labels are left out, the major ones stay.
    let labels = new Set<string>();
    // One function for both renders: only labelCharWidth changes.
    const renderTick = (label: string) => {
      labels.add(label);
      return null;
    };
    const tree = (labelCharWidth?: number) => (
      <TestProvider
        tracks={TRACKS}
        sampleRate={SAMPLE_RATE}
        samplesPerPixel={SAMPLES_PER_PIXEL}
        createAdapter={createAdapter}
      >
        <ComposedWaveform labelCharWidth={labelCharWidth} renderTick={renderTick} />
      </TestProvider>
    );
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(tree());
    await waitFor(() => expect(labels.has('0:15')).toBe(true));

    labels = new Set();
    view.rerender(tree(50));
    await waitFor(() => expect(labels.has('1:00')).toBe(true));
    expect(labels.has('0:15')).toBe(false);
    expect(labels.has('0:00')).toBe(true);
  });

  it('renderTimestamp is no longer a prop', () => {
    // The guard is the directive: `pnpm typecheck` covers this file, and an
    // unused @ts-expect-error (the prop coming back) fails it. vitest does not
    // typecheck, so the assertion below only keeps the element in use.
    // @ts-expect-error -- removed in #714; use renderTick
    const element = <WaveformTimescale renderTimestamp={() => null} />;
    expect(element.type).toBe(WaveformTimescale);
  });
});
