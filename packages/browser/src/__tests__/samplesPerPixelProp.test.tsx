// @vitest-environment jsdom
//
// #934: `samplesPerPixel` only decides how the timeline is drawn, so a value
// that is not a finite number above 0 draws the default, 1024, with one
// warning, under both providers (the rule `<daw-editor samples-per-pixel>`
// follows). Before, `WebAudioProvider` drew at the value (clips of no width
// or of `NaNpx`) and its engine build failed; `MediaElementProvider` drew
// nothing at `NaN` and `Infinity` and took 0 and -1 silently for the
// waveform data's own resolution.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';

vi.mock('../playout/resolveMediaElementPlayout', () => ({
  resolveMediaElementPlayout: async () => ({
    addTrack: vi.fn(),
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate: vi.fn(),
    getCurrentTime: () => 0,
    dispose: vi.fn(),
  }),
}));

import { MediaElementProvider } from '../MediaElementProvider';
import { TestProvider, recordingAdapter } from './helpers/arrangementProvider';
import { useTimeline, useZoom } from '../contexts/providerContexts';
import { drawnSamplesPerPixel, resetSamplesPerPixelWarnings } from '../utils/samplesPerPixelProp';

const DATA_SPP = 441;
const waveformData = WaveformData.create({
  version: 2,
  channels: 1,
  sample_rate: 44100,
  samples_per_pixel: DATA_SPP,
  bits: 8,
  length: 800,
  data: Array.from({ length: 1600 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
});
const TRACK = { source: 'test.mp3', waveformData, name: 'Test' };

let zoom: ReturnType<typeof useZoom> | null = null;
let isReady = false;
const ZoomProbe: React.FC = () => {
  zoom = useZoom();
  return null;
};
const ReadyProbe: React.FC = () => {
  isReady = useTimeline().isReady;
  return null;
};

/** The warnings about the prop, as written. */
function propWarnings(warn: { mock: { calls: unknown[][] } }): string[] {
  return warn.mock.calls.map((call) => String(call[0])).filter((m) => /samplesPerPixel/.test(m));
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
  resetSamplesPerPixelWarnings();
  zoom = null;
  isReady = false;
});

const INVALID: Array<[string, unknown, string]> = [
  ['0', 0, '0'],
  ['-1', -1, '-1'],
  ['NaN', NaN, 'NaN'],
  ['Infinity', Infinity, 'Infinity'],
  ['the text "abc"', 'abc', 'the string "abc"'],
  ['an object', {}, 'a value of type object'],
];

describe('drawnSamplesPerPixel', () => {
  it.each([1, 0.5, 441, 1024, 1e6])('takes %s as given, without a warning', (value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnSamplesPerPixel(value, 'WebAudioProvider')).toBe(value);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each([
    ['512', 512],
    ['512px', 512],
    [' 2.5', 2.5],
  ])(
    "reads the text %j by HTML's float rules, as <daw-editor samples-per-pixel>: %s (#1183)",
    (value, expected) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      expect(drawnSamplesPerPixel(value, 'WebAudioProvider')).toBe(expected);
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it.each([undefined, null])('takes %s as not given: 1024, without a warning', (value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnSamplesPerPixel(value, 'WebAudioProvider')).toBe(1024);
    expect(warn).not.toHaveBeenCalled();
  });

  it.each(INVALID)('draws 1024 for %s and warns once', (_name, value, shown) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(drawnSamplesPerPixel(value, 'WebAudioProvider')).toBe(1024);
    expect(drawnSamplesPerPixel(value, 'WebAudioProvider')).toBe(1024);
    expect(propWarnings(warn)).toEqual([
      `[waveform-playlist] <WebAudioProvider> samplesPerPixel ${shown} is invalid — 1024 is used`,
    ]);
  });
});

describe('WebAudioProvider samplesPerPixel', () => {
  it.each(INVALID)('%s: the zoom is 1024, the engine is built, one warning', async (_n, value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    render(
      <TestProvider
        samplesPerPixel={value as number}
        onError={onError}
        createAdapter={() => recordingAdapter()}
      >
        <ZoomProbe />
        <ReadyProbe />
      </TestProvider>
    );
    await waitFor(() => expect(isReady).toBe(true));
    expect(zoom!.samplesPerPixel).toBe(1024);
    expect(zoom!.canZoomIn).toBe(true);
    expect(onError).not.toHaveBeenCalled();
    expect(propWarnings(warn)).toHaveLength(1);
  });

  it('a positive number that is not one of the zoom levels is drawn, and the build fails as before', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    render(
      <TestProvider samplesPerPixel={7} onError={onError} createAdapter={() => recordingAdapter()}>
        <ZoomProbe />
        <ReadyProbe />
      </TestProvider>
    );
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    expect(String(onError.mock.calls[0][0])).toMatch(/samplesPerPixel 7 is not in zoomLevels/);
    expect(zoom!.samplesPerPixel).toBe(7);
    expect(isReady).toBe(false);
    expect(propWarnings(warn)).toEqual([]);
  });
});

// The fallback is the default, as when the prop is left out: it is not
// fitted to `zoomLevels`. Levels without 1024 fail the build either way,
// with the same message.
describe('WebAudioProvider samplesPerPixel with zoomLevels that lack 1024', () => {
  const LEVELS = [256, 512, 2048];
  const build = async (value: unknown) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    render(
      <TestProvider
        samplesPerPixel={value as number}
        zoomLevels={LEVELS}
        onError={onError}
        createAdapter={() => recordingAdapter()}
      >
        <ZoomProbe />
        <ReadyProbe />
      </TestProvider>
    );
    await waitFor(() => expect(onError).toHaveBeenCalledTimes(1));
    return { message: String(onError.mock.calls[0][0]), warnings: propWarnings(warn) };
  };

  it('an invalid value fails the build as a prop that is left out does', async () => {
    const invalid = await build(0);
    expect(invalid.message).toMatch(/samplesPerPixel 1024 is not in zoomLevels \[256, 512, 2048\]/);
    expect(invalid.warnings).toHaveLength(1);
    expect(zoom!.samplesPerPixel).toBe(1024);
    expect(isReady).toBe(false);
    await act(async () => {
      cleanup();
    });
    vi.restoreAllMocks();
    const omitted = await build(undefined);
    expect(omitted.message).toBe(invalid.message);
    expect(omitted.warnings).toEqual([]);
  });
});

// The prop is the level the provider STARTS at: it is read once. A later
// value, valid or not, changes nothing and says nothing.
describe('WebAudioProvider reads samplesPerPixel once', () => {
  it('a re-render with an invalid value keeps the zoom and does not warn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const createAdapter = () => recordingAdapter();
    const ui = (value: number) => (
      <TestProvider samplesPerPixel={value} createAdapter={createAdapter}>
        <ZoomProbe />
        <ReadyProbe />
      </TestProvider>
    );
    const view = render(ui(2048));
    await waitFor(() => expect(isReady).toBe(true));
    view.rerender(ui(NaN));
    view.rerender(ui(0));
    await act(async () => {});
    expect(zoom!.samplesPerPixel).toBe(2048);
    expect(propWarnings(warn)).toEqual([]);
  });
});

describe('MediaElementProvider samplesPerPixel', () => {
  const ui = (value: unknown) => (
    <MediaElementProvider track={TRACK} samplesPerPixel={value as number}>
      <ZoomProbe />
    </MediaElementProvider>
  );

  it.each(INVALID)('%s: the zoom is 1024, one warning over two renders', async (_n, value) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const view = render(ui(value));
    await act(async () => {});
    expect(zoom!.samplesPerPixel).toBe(1024);
    view.rerender(ui(value));
    expect(zoom!.samplesPerPixel).toBe(1024);
    expect(propWarnings(warn)).toHaveLength(1);
    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual(propWarnings(warn));
  });

  it('a positive number finer than the waveform data is still its resolution, without a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    render(ui(7));
    await act(async () => {});
    expect(zoom!.samplesPerPixel).toBe(DATA_SPP);
    expect(warn).not.toHaveBeenCalled();
  });
});
