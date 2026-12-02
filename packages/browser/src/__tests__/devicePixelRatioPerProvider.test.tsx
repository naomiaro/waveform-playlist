// @vitest-environment jsdom
//
// #998: each app provider mounts the DevicePixelRatioProvider, so anything
// under it (the view, SpectrogramProvider above the view, an app's own canvas)
// reads one ratio and follows its changes. Without the provider the hook falls
// back to the ratio at render and hears of no change.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import { useDevicePixelRatio } from '@waveform-playlist/ui-components';
import { MediaElementProvider } from '../MediaElementProvider';
import { TestProvider } from './helpers/arrangementProvider';

let listeners: Set<() => void>;

function changeRatio(value: number) {
  vi.stubGlobal('devicePixelRatio', value);
  [...listeners].forEach((listener) => listener());
}

let seen: number[];
const Reader: React.FC = () => {
  seen.push(useDevicePixelRatio());
  return null;
};

beforeEach(() => {
  listeners = new Set();
  seen = [];
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  }));
});

afterEach(async () => {
  await act(async () => cleanup());
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const SAMPLE_RATE = 44100;
const LENGTH = 400;
const TRACK = {
  source: 'test.mp3',
  name: 'Test',
  waveformData: WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: SAMPLE_RATE,
    samples_per_pixel: 441,
    bits: 8,
    length: LENGTH,
    data: Array.from({ length: LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
  }),
};

function createPlayout() {
  return {
    addTrack() {},
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play() {},
    pause() {},
    stop() {},
    seekTo() {},
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose() {},
  } as unknown as MediaElementPlayout;
}

describe('one device pixel ratio per app provider (#998)', () => {
  it('under WebAudioProvider, a reader outside the view follows a change', async () => {
    render(
      <TestProvider>
        <Reader />
      </TestProvider>
    );
    await act(async () => {});

    await act(async () => changeRatio(1.5));
    expect(seen[seen.length - 1]).toBe(1.5);
  });

  it('under MediaElementProvider, a reader outside the view follows a change', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(
      <MediaElementProvider track={TRACK} samplesPerPixel={441} createPlayout={createPlayout}>
        <Reader />
      </MediaElementProvider>
    );
    await act(async () => {});

    await act(async () => changeRatio(2));
    expect(seen[seen.length - 1]).toBe(2);
  });
});
