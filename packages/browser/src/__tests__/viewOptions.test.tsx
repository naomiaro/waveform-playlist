// @vitest-environment jsdom
//
// #689: the options that only affect how a view draws (`waveHeight`,
// `barWidth`, `barGap`, `roundedBars`, `progressBarWidth`)
// have one home, `<WaveformViewOptions>`, under both providers. The roots
// resolve them and publish them once, in ui-components' `WaveformViewInfoContext`.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { TestProvider } from './helpers/arrangementProvider';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type {
  WaveformDataObject,
  ClipTrack,
  AudioClip,
  SpectrogramConfig,
} from '@waveform-playlist/core';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { useWaveformViewInfo } from '@waveform-playlist/ui-components';
import { resetPartWarnings } from '../components/partWarnings';
import { useResolvedViewOptions } from '../components/WaveformViewOptions';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
import * as api from '../index';
import {
  WaveformTimescale,
  WaveformTracks,
  WaveformPlayhead,
  WaveformViewOptions,
  useAudioSettings,
} from '../index';
import {
  Waveform,
  WaveformEditor,
  WaveformRoot,
  WaveformLoopRegion,
  WaveformTrackControls,
  useTimeline,
} from '../web-audio';
import {
  MediaElementProvider,
  MediaElementWaveform,
  MediaElementWaveformRoot,
} from '../media-element';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeTrack(id: string): ClipTrack {
  const data: number[] = [];
  for (let i = 0; i < 400; i++) data.push(-(i % 100), i % 100);
  const clip = {
    id: `${id}-clip`,
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 2,
    gain: 1,
    waveformData: WaveformData.create({
      version: 2,
      channels: 1,
      sample_rate: SAMPLE_RATE,
      samples_per_pixel: 256,
      bits: 16,
      length: 400,
      data,
    }),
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
const TRACKS = [makeTrack('t1'), makeTrack('t2')];

function createFakeAdapter() {
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: 0,
    } as unknown as AudioContext,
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
  };
}

type Info = ReturnType<typeof useWaveformViewInfo>;
/** Records what the drawing primitives are told, per `name`. */
const seen: Record<string, Info> = {};
const renders: Record<string, number> = {};
const InfoProbe: React.FC<{ name?: string }> = ({ name = 'view' }) => {
  seen[name] = useWaveformViewInfo();
  renders[name] = (renders[name] ?? 0) + 1;
  return null;
};

let ready = false;
let view: ReturnType<typeof useAudioSettings>;
let viewReaderRenders = 0;
const ProviderProbe: React.FC = () => {
  ready = useTimeline().isReady;
  return null;
};
/** Reads the provider's audio settings value only, as a `sampleRate` reader does. */
const ViewReader = React.memo(function ViewReader() {
  view = useAudioSettings();
  viewReaderRenders++;
  return null;
});

async function mountMultitrack(
  tree: () => React.ReactElement,
  providerProps: Record<string, unknown> = {}
) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter as unknown as PlayoutAdapter;
  const ui = () => (
    <TestProvider
      tracks={TRACKS}
      sampleRate={SAMPLE_RATE}
      createAdapter={createAdapter}
      // One channel per row, so a row is one `waveHeight` tall.
      mono
      {...providerProps}
    >
      <ProviderProbe />
      <ViewReader />
      {tree()}
    </TestProvider>
  );
  ready = false;
  const result = render(ui());
  await waitFor(() => expect(ready).toBe(true));
  await act(async () => {});
  return { warn, rerender: () => result.rerender(ui()) };
}

const ME_RATE = 44100;
const ME_LENGTH = (8 * ME_RATE) / 441;
const ME_TRACK = {
  source: 'test.mp3',
  name: 'Test',
  waveformData: WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: ME_RATE,
    samples_per_pixel: 441,
    bits: 8,
    length: ME_LENGTH,
    data: Array.from({ length: ME_LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
  }) as unknown as WaveformDataObject,
};

async function mountMediaElement(
  tree: () => React.ReactElement,
  providerProps: Record<string, unknown> = {}
) {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const fake = {
    addTrack: vi.fn(),
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on() {},
    off() {},
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seekTo: vi.fn(),
    setPlaybackRate() {},
    getCurrentTime: () => 0,
    dispose: vi.fn(),
  };
  const createPlayout = () => fake as unknown as MediaElementPlayout;
  const ui = () => (
    <MediaElementProvider
      track={ME_TRACK}
      samplesPerPixel={1000}
      createPlayout={createPlayout}
      {...providerProps}
    >
      <ViewReader />
      {tree()}
    </MediaElementProvider>
  );
  const result = render(ui());
  await waitFor(() => expect(fake.addTrack).toHaveBeenCalled());
  await act(async () => {});
  return { warn, rerender: () => result.rerender(ui()) };
}

const MOUNTS = [
  ['WebAudioProvider', mountMultitrack, WaveformRoot],
  ['MediaElementProvider', mountMediaElement, MediaElementWaveformRoot],
] as const;

const rowHeights = (within: ParentNode = document) =>
  [...within.querySelectorAll('[data-track-row]')].map(
    // The row positions itself; its first child is as tall as its channels.
    (row) => (row.firstElementChild as HTMLElement).style.height
  );
const playheadWidth = () =>
  (document.querySelector('[data-playhead]') as HTMLElement | null)?.style.width;
const tracksWidth = () =>
  (document.querySelector('[data-scroll-container]')?.firstElementChild as HTMLElement).style.width;

const DRAWN = ['waveHeight', 'barWidth', 'barGap', 'roundedBars', 'progressBarWidth'] as const;
const drawn = (info: Info) => Object.fromEntries(DRAWN.map((key) => [key, info[key]]));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetPartWarnings();
  for (const key of Object.keys(seen)) delete seen[key];
  for (const key of Object.keys(renders)) delete renders[key];
  viewReaderRenders = 0;
});

describe('WaveformViewOptions (#689)', () => {
  it('is exported', () => {
    expect(typeof api.WaveformViewOptions).toBe('function');
  });

  describe.each(MOUNTS)('under %s', (_name, mount, Root) => {
    it('with no options the view is drawn with the defaults, the same under both providers', async () => {
      await mount(() => (
        <Root>
          <WaveformTracks />
          <WaveformPlayhead />
          <InfoProbe />
        </Root>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: DEFAULT_WAVE_HEIGHT,
        barWidth: 1,
        barGap: 0,
        roundedBars: false,
        progressBarWidth: 1,
      });
      expect(new Set(rowHeights())).toEqual(new Set([`${DEFAULT_WAVE_HEIGHT}px`]));
      expect(playheadWidth()).toBe('1px');
    });

    it('the options above a root reach what is drawn in it', async () => {
      await mount(() => (
        <WaveformViewOptions
          waveHeight={64}
          barWidth={4}
          barGap={2}
          roundedBars
          progressBarWidth={3}
        >
          <Root>
            <WaveformTracks />
            <WaveformPlayhead />
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: 64,
        barWidth: 4,
        barGap: 2,
        roundedBars: true,
        progressBarWidth: 3,
      });
      expect(new Set(rowHeights())).toEqual(new Set(['64px']));
      expect(playheadWidth()).toBe('3px');
    });

    it('the playhead is 1 px whatever the bars are, as <daw-playhead> (#1164)', async () => {
      await mount(() => (
        <WaveformViewOptions barWidth={3} barGap={2}>
          <Root>
            <WaveformPlayhead />
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view.progressBarWidth).toBe(1);
      expect(playheadWidth()).toBe('1px');
    });

    it('a prop left out is taken from the options above; one given wins, also `false` and 0', async () => {
      await mount(() => (
        <WaveformViewOptions
          waveHeight={50}
          barWidth={4}
          barGap={2}
          roundedBars
          progressBarWidth={7}
        >
          <WaveformViewOptions barGap={0} roundedBars={false}>
            <Root>
              <InfoProbe />
            </Root>
          </WaveformViewOptions>
        </WaveformViewOptions>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: 50,
        barWidth: 4,
        barGap: 0,
        roundedBars: false,
        progressBarWidth: 7,
      });
    });

    it('options that say nothing about a value pass it on from above', async () => {
      await mount(() => (
        <WaveformViewOptions
          waveHeight={50}
          barWidth={4}
          barGap={2}
          roundedBars
          progressBarWidth={7}
        >
          <WaveformViewOptions>
            <Root>
              <InfoProbe />
            </Root>
          </WaveformViewOptions>
        </WaveformViewOptions>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: 50,
        barWidth: 4,
        barGap: 2,
        roundedBars: true,
        progressBarWidth: 7,
      });
    });

    it('each of the options can be overridden below', async () => {
      await mount(() => (
        <WaveformViewOptions waveHeight={50} barWidth={4} barGap={2} progressBarWidth={7}>
          <WaveformViewOptions
            waveHeight={60}
            barWidth={3}
            barGap={1}
            roundedBars
            progressBarWidth={9}
          >
            <Root>
              <InfoProbe />
            </Root>
          </WaveformViewOptions>
        </WaveformViewOptions>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: 60,
        barWidth: 3,
        barGap: 1,
        roundedBars: true,
        progressBarWidth: 9,
      });
    });

    it('two views under one provider are drawn with their own options', async () => {
      await mount(() => (
        <>
          <div data-view="small">
            <WaveformViewOptions waveHeight={24}>
              <Root>
                <WaveformTracks />
                <InfoProbe name="small" />
              </Root>
            </WaveformViewOptions>
          </div>
          <div data-view="large">
            <WaveformViewOptions waveHeight={120} barWidth={4}>
              <Root>
                <WaveformTracks />
                <InfoProbe name="large" />
              </Root>
            </WaveformViewOptions>
          </div>
        </>
      ));
      expect([seen.small.waveHeight, seen.small.barWidth]).toEqual([24, 1]);
      expect([seen.large.waveHeight, seen.large.barWidth]).toEqual([120, 4]);
      const small = document.querySelector('[data-view="small"]') as HTMLElement;
      const large = document.querySelector('[data-view="large"]') as HTMLElement;
      expect(new Set(rowHeights(small))).toEqual(new Set(['24px']));
      expect(new Set(rowHeights(large))).toEqual(new Set(['120px']));
    });

    it('options above the provider apply too', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      render(
        <WaveformViewOptions waveHeight={33}>
          <NestedProvider Root={Root} />
        </WaveformViewOptions>
      );
      await waitFor(() => expect(seen.view?.waveHeight).toBe(33));
      await act(async () => {});
    });

    it('the option props left on the provider are ignored, and the audio settings value does not carry them', async () => {
      await mount(
        () => (
          <Root>
            <WaveformTracks />
            <WaveformPlayhead />
            <InfoProbe />
          </Root>
        ),
        {
          waveHeight: 200,
          barWidth: 9,
          barGap: 9,
          roundedBars: true,
          progressBarWidth: 9,
        }
      );
      expect(drawn(seen.view)).toEqual({
        waveHeight: DEFAULT_WAVE_HEIGHT,
        barWidth: 1,
        barGap: 0,
        roundedBars: false,
        progressBarWidth: 1,
      });
      expect(Object.keys(view).sort()).toEqual(['mono', 'sampleRate']);
    });

    it('a changed option renders the view and not a reader of the provider value', async () => {
      let height = 80;
      const { rerender } = await mount(() => (
        <WaveformViewOptions waveHeight={height}>
          <Root>
            <WaveformTracks />
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      const before = viewReaderRenders;
      height = 90;
      await act(async () => rerender());
      expect(seen.view.waveHeight).toBe(90);
      expect(new Set(rowHeights())).toEqual(new Set(['90px']));
      expect(viewReaderRenders).toBe(before);
    });

    it.each([
      ['barWidth', { barWidth: 3 }, { barWidth: 5 }],
      ['barGap', { barGap: 1 }, { barGap: 3 }],
      ['roundedBars', { roundedBars: false }, { roundedBars: true }],
      ['progressBarWidth', { progressBarWidth: 2 }, { progressBarWidth: 6 }],
    ] as const)('a change of %s alone reaches what is drawn', async (name, first, second) => {
      let options: Record<string, unknown> = first;
      const { rerender } = await mount(() => (
        <WaveformViewOptions {...options}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view[name]).toBe(first[name as keyof typeof first]);
      options = second;
      await act(async () => rerender());
      expect(seen.view[name]).toBe(second[name as keyof typeof second]);
    });

    it('the same options again are the same value: a root given as the same element does not render', async () => {
      // Stands where a root stands: it reads the options as a root does.
      let reads = 0;
      const RootLike = () => {
        useResolvedViewOptions();
        reads++;
        return null;
      };
      const VIEW = <RootLike />;
      const { rerender } = await mount(() => (
        <WaveformViewOptions waveHeight={70} barWidth={2}>
          {VIEW}
        </WaveformViewOptions>
      ));
      await act(async () => {});
      reads = 0;
      await act(async () => rerender());
      expect(reads).toBe(0);
    });

    it('the same options again publish the same value: a parent render does not render a reader', async () => {
      const INFO = <InfoProbe />;
      const { rerender } = await mount(() => (
        <WaveformViewOptions waveHeight={70} barWidth={2}>
          <Root>{INFO}</Root>
        </WaveformViewOptions>
      ));
      const value = seen.view;
      const count = renders.view;
      await act(async () => rerender());
      expect(seen.view).toBe(value);
      expect(renders.view).toBe(count);
    });

    it('bars that cannot be drawn are corrected, with one warning each', async () => {
      const { warn } = await mount(() => (
        <>
          <WaveformViewOptions barWidth={0} barGap={0}>
            <Root>
              <InfoProbe name="zero" />
            </Root>
          </WaveformViewOptions>
          <WaveformViewOptions barWidth={2} barGap={-5}>
            <Root>
              <InfoProbe name="negative" />
            </Root>
          </WaveformViewOptions>
          <WaveformViewOptions barWidth={1} barGap={-1}>
            <Root>
              <InfoProbe name="none" />
            </Root>
          </WaveformViewOptions>
          <WaveformViewOptions barWidth={0.5} barGap={0}>
            <Root>
              <InfoProbe name="thin" />
            </Root>
          </WaveformViewOptions>
          <WaveformViewOptions waveHeight={0}>
            <Root>
              <InfoProbe name="flat" />
            </Root>
          </WaveformViewOptions>
        </>
      ));
      // A bar is at least as wide as nothing can be: the default.
      expect([seen.zero.barWidth, seen.zero.barGap]).toEqual([1, 0]);
      // A negative gap is refused, as <daw-editor bar-gap> refuses it: 0.
      expect([seen.negative.barWidth, seen.negative.barGap]).toEqual([2, 0]);
      expect([seen.none.barWidth, seen.none.barGap]).toEqual([1, 0]);
      // A step under one pixel is drawn: core's barStep steps one pixel. No gap is added.
      expect([seen.thin.barWidth, seen.thin.barGap]).toEqual([0.5, 0]);
      expect(seen.flat.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
      // The playhead's default does not follow the bars (#1164).
      expect(seen.negative.progressBarWidth).toBe(1);
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages.filter((m) => m.includes('barWidth')).length).toBe(1);
      // One per message: the two negative gaps are two messages.
      expect(messages.filter((m) => m.includes('barGap')).length).toBe(2);
      expect(messages.filter((m) => m.includes('waveHeight')).length).toBe(1);
    });
  });

  describe.each(MOUNTS)('values that are no size, under %s', (_name, mount, Root) => {
    it.each([
      ['waveHeight', Number.NaN, DEFAULT_WAVE_HEIGHT],
      ['waveHeight', -5, DEFAULT_WAVE_HEIGHT],
      ['barWidth', Number.NaN, 1],
      ['barWidth', -2, 1],
      ['barGap', Number.NaN, 0],
      // Core's rules, the ones <daw-editor> draws with.
      ['waveHeight', 0.5, DEFAULT_WAVE_HEIGHT],
      ['waveHeight', Number.POSITIVE_INFINITY, DEFAULT_WAVE_HEIGHT],
      ['waveHeight', 2147483648, DEFAULT_WAVE_HEIGHT],
      ['barWidth', Number.POSITIVE_INFINITY, 1],
      ['barGap', -1.5, 0],
      ['barGap', Number.POSITIVE_INFINITY, 0],
    ] as const)('%s of %s becomes the default, with a warning', async (name, value, expected) => {
      const { warn } = await mount(() => (
        <WaveformViewOptions {...{ [name]: value }}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view[name]).toBe(expected);
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages.filter((m) => m.includes(`<WaveformViewOptions ${name}>`)).length).toBe(1);
    });

    it('a refused string is named as a string (#1156)', async () => {
      const { warn } = await mount(() => (
        <WaveformViewOptions barWidth={'wide' as unknown as number}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view.barWidth).toBe(1);
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(messages.some((m) => m.includes('the string "wide" is replaced by 1'))).toBe(true);
    });

    it.each([
      ['waveHeight', '40px', 40],
      ['waveHeight', '64.9', 64],
      ['barWidth', '2', 2],
      ['barWidth', '1.5px', 1.5],
      ['barGap', '1', 1],
      ['progressBarWidth', '3px', 3],
    ] as const)(
      "%s %j is read by HTML's rules, as <daw-editor> reads it: %s, without a warning (#1183)",
      async (name, value, expected) => {
        const { warn } = await mount(() => (
          <WaveformViewOptions {...{ [name]: value }}>
            <Root>
              <InfoProbe />
            </Root>
          </WaveformViewOptions>
        ));
        expect(seen.view[name]).toBe(expected);
        const messages = warn.mock.calls.map((call) => String(call[0]));
        expect(messages.filter((m) => m.includes('<WaveformViewOptions')).length).toBe(0);
      }
    );

    it.each([
      ['waveHeight', 'tall', `the string "tall" is replaced by ${DEFAULT_WAVE_HEIGHT}`],
      ['barGap', 'wide', 'the string "wide" is replaced by 0'],
      ['progressBarWidth', 'wide', 'the string "wide" is replaced by 1'],
      ['untitledTrack', true, 'a value of type boolean is replaced by'],
      ['timelineLabel', 7, ': 7 is replaced by Timeline'],
      ['timelineLabel', false, 'a value of type boolean is replaced by Timeline'],
      ['timelineLabel', { text: 'Takes' }, 'a value of type object is replaced by Timeline'],
    ] as const)('%s of %j is named with shownValue (#1156)', async (name, value, text) => {
      const { warn } = await mount(() => (
        <WaveformViewOptions {...{ [name]: value }}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(
        messages.some((m) => m.includes(`<WaveformViewOptions ${name}>`) && m.includes(text))
      ).toBe(true);
    });

    it('a playhead width that cannot be drawn is the default, 1', async () => {
      await mount(() => (
        <WaveformViewOptions barWidth={4} barGap={2} progressBarWidth={0}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view.progressBarWidth).toBe(1);
    });

    it('a row height is cut to whole pixels, with no warning', async () => {
      const { warn } = await mount(() => (
        <WaveformViewOptions waveHeight={80.9}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(seen.view.waveHeight).toBe(80);
      expect(warn).not.toHaveBeenCalled();
    });

    it('a negative gap with a bar wide enough to step on is refused too', async () => {
      await mount(() => (
        <WaveformViewOptions barWidth={3} barGap={-1.5}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect([seen.view.barWidth, seen.view.barGap]).toEqual([3, 0]);
    });

    it('a gap that is no number is 0, not a gap worked out from the bar', async () => {
      await mount(() => (
        <WaveformViewOptions barWidth={4} barGap={Number.NaN}>
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect([seen.view.barWidth, seen.view.barGap]).toEqual([4, 0]);
    });

    it.each([0, -3, Number.NaN, Number.POSITIVE_INFINITY])(
      'a playhead width of %s becomes the default, 1, with a warning',
      async (width) => {
        const { warn } = await mount(() => (
          <WaveformViewOptions barWidth={3} barGap={2} progressBarWidth={width}>
            <Root>
              <WaveformPlayhead />
              <InfoProbe />
            </Root>
          </WaveformViewOptions>
        ));
        expect(seen.view.progressBarWidth).toBe(1);
        expect(playheadWidth()).toBe('1px');
        const messages = warn.mock.calls.map((call) => String(call[0]));
        expect(
          messages.filter((m) => m.includes('<WaveformViewOptions progressBarWidth>')).length
        ).toBe(1);
      }
    );

    it('`null` for an option (plain JavaScript) means not given: no warning, the default', async () => {
      const { warn } = await mount(() => (
        <WaveformViewOptions
          {...({
            waveHeight: null,
            barWidth: null,
            barGap: null,
            progressBarWidth: null,
          } as object)}
        >
          <Root>
            <InfoProbe />
          </Root>
        </WaveformViewOptions>
      ));
      expect(drawn(seen.view)).toEqual({
        waveHeight: DEFAULT_WAVE_HEIGHT,
        barWidth: 1,
        barGap: 0,
        roundedBars: false,
        progressBarWidth: 1,
      });
      expect(
        warn.mock.calls.filter((call) => String(call[0]).includes('<WaveformViewOptions')).length
      ).toBe(0);
    });

    it('options written inside a root do nothing for it, and say so once', async () => {
      const { warn } = await mount(() => (
        <Root>
          <WaveformViewOptions waveHeight={120}>
            <WaveformTracks />
          </WaveformViewOptions>
          <InfoProbe />
        </Root>
      ));
      expect(seen.view.waveHeight).toBe(DEFAULT_WAVE_HEIGHT);
      const messages = warn.mock.calls.map((call) => String(call[0]));
      expect(
        messages.filter((m) => m.includes('<WaveformViewOptions> inside a waveform root')).length
      ).toBe(1);
    });
  });

  it('a multitrack view is a group named by its aria-label, else Audio editor (#481)', async () => {
    const names = () =>
      [...document.querySelectorAll('[data-waveform-state]')].map((view) => [
        view.getAttribute('role'),
        view.getAttribute('aria-label'),
        view.getAttribute('aria-labelledby'),
      ]);
    await mountMultitrack(() => (
      <>
        <Waveform />
        <Waveform aria-label="Takes" />
        <WaveformEditor aria-label="Mix" />
        <WaveformRoot aria-label="Comping">
          <WaveformTracks />
        </WaveformRoot>
        <Waveform aria-labelledby="heading" />
        <WaveformEditor aria-label="Mix" aria-labelledby="heading" />
        <Waveform aria-labelledby="" />
      </>
    ));
    expect(names()).toEqual([
      ['group', 'Audio editor', null],
      ['group', 'Takes', null],
      ['group', 'Mix', null],
      ['group', 'Comping', null],
      // The heading names it; the default is what is left when the page has none.
      ['group', 'Audio editor', 'heading'],
      ['group', 'Mix', 'heading'],
      ['group', 'Audio editor', ''],
    ]);
    cleanup();
    // One region with nothing beside it, as <daw-player>: no group around it.
    await mountMediaElement(() => <MediaElementWaveform />);
    expect(names()).toEqual([[null, null, null]]);
  });

  it("names each view's scroll area, a region, from timelineLabel, else Timeline (#1122)", async () => {
    const regionNames = () =>
      [...document.querySelectorAll('[data-scroll-container]')].map((area) => [
        area.getAttribute('role'),
        area.getAttribute('aria-label'),
      ]);
    await mountMultitrack(() => <Waveform />);
    expect(regionNames()).toEqual([['region', 'Timeline']]);
    cleanup();
    // Inherited, trimmed, and a nested one names a single view.
    await mountMultitrack(() => (
      <WaveformViewOptions timelineLabel=" Takes ">
        <Waveform />
        <WaveformViewOptions timelineLabel="Comping">
          <Waveform />
        </WaveformViewOptions>
        <WaveformViewOptions waveHeight={50}>
          <Waveform />
        </WaveformViewOptions>
      </WaveformViewOptions>
    ));
    expect(regionNames()).toEqual([
      ['region', 'Takes'],
      ['region', 'Comping'],
      ['region', 'Takes'],
    ]);
    cleanup();
    // Followed after mount.
    let label = 'First';
    const { rerender } = await mountMultitrack(() => (
      <WaveformViewOptions timelineLabel={label}>
        <Waveform />
      </WaveformViewOptions>
    ));
    expect(regionNames()).toEqual([['region', 'First']]);
    label = 'Second';
    rerender();
    expect(regionNames()).toEqual([['region', 'Second']]);
    cleanup();
    await mountMediaElement(() => (
      <WaveformViewOptions timelineLabel="Interview">
        <MediaElementWaveform />
      </WaveformViewOptions>
    ));
    expect(regionNames()).toEqual([['region', 'Interview']]);
    cleanup();
    // A blank text keeps the default, with no warning.
    const { warn } = await mountMediaElement(() => (
      <WaveformViewOptions timelineLabel="  ">
        <MediaElementWaveform />
      </WaveformViewOptions>
    ));
    expect(regionNames()).toEqual([['region', 'Timeline']]);
    expect(warn.mock.calls.filter((call) => String(call[0]).includes('timelineLabel'))).toEqual([]);
  });

  it('the ready-made views take their options from above too', async () => {
    await mountMultitrack(() => (
      <WaveformViewOptions waveHeight={44}>
        <Waveform />
      </WaveformViewOptions>
    ));
    expect(new Set(rowHeights())).toEqual(new Set(['44px']));
    cleanup();
    await mountMediaElement(() => (
      <WaveformViewOptions waveHeight={45}>
        <MediaElementWaveform />
      </WaveformViewOptions>
    ));
    expect(new Set(rowHeights())).toEqual(new Set(['45px']));
  });

  it('the multitrack timeline fills its container and runs past it; the MediaElement timeline is as long as its audio (#851)', async () => {
    const width = vi
      .spyOn(HTMLElement.prototype, 'clientWidth', 'get')
      .mockImplementation(function (this: HTMLElement) {
        return this.hasAttribute('data-scroll-container') ? 1200 : 0;
      });
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks />
      </WaveformRoot>
    ));
    // One second of audio at 1024 samples per pixel is 46 px; the container is
    // 1200, so the right edge is one width in and the end is three widths.
    await waitFor(() => expect(tracksWidth()).toBe('3600px'));
    cleanup();
    await mountMediaElement(() => (
      <MediaElementWaveformRoot>
        <WaveformTracks />
      </MediaElementWaveformRoot>
    ));
    // Eight seconds at 44100 Hz and 1000 samples per pixel.
    expect(tracksWidth()).toBe('352px');
    width.mockRestore();
  });

  it('the rows of a multitrack view are laid out with the row height', async () => {
    await mountMultitrack(() => (
      <WaveformViewOptions waveHeight={50}>
        <WaveformRoot>
          <WaveformTrackControls />
          <WaveformTracks />
        </WaveformRoot>
      </WaveformViewOptions>
    ));
    const rows = [...document.querySelectorAll('[data-track-row]')] as HTMLElement[];
    expect(rows.map((row) => row.style.top)).toEqual(['0px', '50px']);
  });

  it.each<[string, SpectrogramConfig, SpectrogramConfig, string[]]>([
    ["with the provider's `labels`", { labels: true }, { gainDb: 3 }, ['64px']],
    ['with `labels` of its own', { gainDb: 3 }, { labels: true }, ['64px']],
    ['that switches them off', { labels: true }, { labels: false }, []],
  ])(
    'the frequency labels of a spectrogram track %s are as tall as the row',
    async (_case, shared, own, heights) => {
      const spectrogram = {
        spectrogramConfig: shared,
        setTrackRenderMode: () => {},
        setTrackSpectrogramConfig: () => {},
        registerSpectrogramCanvas: () => {},
        unregisterSpectrogramCanvas: () => {},
        getColorMap: () => new Uint8Array(0),
        getFrequencyScale: () => (f: number) => f,
      } as unknown as SpectrogramIntegration;
      vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
      await mountMultitrack(
        () => (
          <SpectrogramIntegrationContext value={spectrogram}>
            <WaveformViewOptions waveHeight={64}>
              <WaveformRoot>
                <WaveformTracks />
              </WaveformRoot>
            </WaveformViewOptions>
          </SpectrogramIntegrationContext>
        ),
        {
          tracks: TRACKS.map((t) =>
            t.id === 't1' ? { ...t, renderMode: 'spectrogram' as const, spectrogramConfig: own } : t
          ),
        }
      );
      // The labels canvas is the one 72 px wide; the channels' canvases are as
      // wide as their clip.
      const labels = [...document.querySelectorAll('canvas')].filter(
        (canvas) => canvas.style.width === '72px'
      );
      expect(labels.map((canvas) => canvas.style.height)).toEqual(heights);
    }
  );

  it('the audio settings value follows `mono` on the provider', async () => {
    let props: Record<string, unknown> = { mono: true };
    const adapter = createFakeAdapter();
    const createAdapter = () => adapter as unknown as PlayoutAdapter;
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ui = () => (
      <TestProvider
        tracks={TRACKS}
        sampleRate={SAMPLE_RATE}
        createAdapter={createAdapter}
        {...props}
      >
        <ProviderProbe />
        <ViewReader />
      </TestProvider>
    );
    ready = false;
    const result = render(ui());
    await waitFor(() => expect(ready).toBe(true));
    expect(view.mono).toBe(true);
    props = { mono: false };
    await act(async () => result.rerender(ui()));
    expect(view.mono).toBe(false);
  });
});

describe('the timescale strip has a height option (#689)', () => {
  const stripHeight = () => seen.view.timeScaleHeight;
  const spacerHeight = () =>
    (
      document.querySelector('[data-scroll-container]')?.parentElement?.previousElementSibling
        ?.firstElementChild as HTMLElement | null
    )?.style.height;

  it('30 px by default, also for a strip that holds only the loop region', async () => {
    let timescale = true;
    const { rerender } = await mountMultitrack(() => (
      <WaveformRoot>
        {timescale ? <WaveformTimescale /> : null}
        <WaveformLoopRegion />
        <WaveformTrackControls />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(30);
    expect(spacerHeight()).toBe('30px');
    timescale = false;
    await act(async () => rerender());
    expect(stripHeight()).toBe(30);
  });

  it('`height` on the timescale part sets the strip, and the gap beside it, under both roots', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTimescale height={44} />
        <WaveformTrackControls />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(44);
    expect(spacerHeight()).toBe('44px');
    cleanup();
    await mountMediaElement(() => (
      <MediaElementWaveformRoot>
        <WaveformTimescale height={20} />
        <WaveformTracks />
        <InfoProbe />
      </MediaElementWaveformRoot>
    ));
    expect(stripHeight()).toBe(20);
  });

  it('`null` for the height (plain JavaScript) means not given', async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTimescale {...({ height: null } as object)} />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(30);
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes('<WaveformTimescale height>'))
        .length
    ).toBe(0);
  });

  it('a fractional height is cut to whole pixels, as core cuts every drawn height', async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTimescale height={44.8} />
        <WaveformTrackControls />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(44);
    expect(spacerHeight()).toBe('44px');
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes('<WaveformTimescale height>'))
        .length
    ).toBe(0);
  });

  it.each([0, -10, Number.NaN, 0.5, Infinity, 2147483648])(
    'a height of %s warns once and draws the default strip',
    async (height) => {
      const { warn } = await mountMultitrack(() => (
        <WaveformRoot>
          <WaveformTimescale height={height} />
          <WaveformTracks />
          <InfoProbe />
        </WaveformRoot>
      ));
      expect(stripHeight()).toBe(30);
      expect(
        warn.mock.calls.filter((call) => String(call[0]).includes('<WaveformTimescale height>'))
          .length
      ).toBe(1);
    }
  );

  it("a height given as text is read by HTML's integer rules, as <canvas height> (#1183)", async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTimescale height={'40px' as unknown as number} />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(40);
    expect(
      warn.mock.calls.filter((call) => String(call[0]).includes('<WaveformTimescale height>'))
        .length
    ).toBe(0);
  });

  it('a height that is not a number is named as a string (#1156)', async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTimescale height={'tall' as unknown as number} />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(30);
    expect(
      warn.mock.calls.some((call) =>
        String(call[0]).includes(
          '<WaveformTimescale height> must be whole pixels from 1 to 2147483647: the string "tall" is replaced by 30'
        )
      )
    ).toBe(true);
  });

  it('the first timescale part says how tall the strip is, also after a loop region', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformLoopRegion />
        <WaveformTimescale height={40} />
        <WaveformTimescale height={60} />
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(40);
  });

  it('no strip without a timescale part', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks />
        <InfoProbe />
      </WaveformRoot>
    ));
    expect(stripHeight()).toBe(0);
  });
});

/** A provider of the kind `Root` belongs to, for a tree that starts above it. */
function NestedProvider({ Root }: { Root: typeof WaveformRoot | typeof MediaElementWaveformRoot }) {
  const adapter = React.useMemo(() => createFakeAdapter(), []);
  const createAdapter = React.useCallback(() => adapter as unknown as PlayoutAdapter, [adapter]);
  const playout = React.useMemo(
    () => ({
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
    }),
    []
  );
  const createPlayout = React.useCallback(
    () => playout as unknown as MediaElementPlayout,
    [playout]
  );
  const tree = (
    <Root>
      <WaveformTracks />
      <InfoProbe />
    </Root>
  );
  return Root === WaveformRoot ? (
    <TestProvider tracks={TRACKS} sampleRate={SAMPLE_RATE} createAdapter={createAdapter}>
      {tree}
    </TestProvider>
  ) : (
    <MediaElementProvider track={ME_TRACK} samplesPerPixel={1000} createPlayout={createPlayout}>
      {tree}
    </MediaElementProvider>
  );
}
