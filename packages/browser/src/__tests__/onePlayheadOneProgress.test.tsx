// @vitest-environment jsdom
//
// #688, part 3. One playhead, one progress overlay, one custom-playhead
// wrapper and one selection overlay serve both providers; the MediaElement
// copies are gone. What that changes for a consumer:
//
// - a `renderPlayhead` function receives the same seven props under either
//   provider (a plain object: the removed props are simply absent;
//   `currentTimeRef` went in #1032, the hook's ref of that name stays);
// - under MediaElementProvider the resting playhead is hidden while a
//   range is highlighted, as it always was under WebAudioProvider;
// - two visualizations under one WebAudioProvider each animate their
//   playhead (they used to share one frame-callback id).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import React from 'react';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import WaveformData from 'waveform-data';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { PlayheadProps, WaveformTheme } from '@waveform-playlist/ui-components';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { FORCED_SYSTEM_COLORS } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

import { MediaElementProvider } from '../MediaElementProvider';
import { TestProvider } from './helpers/arrangementProvider';
import { MediaElementWaveformRoot } from '../components/MediaElementWaveformRoot';
import { WaveformPlayhead } from '../components/VisualizationOverlays';
import { WaveformViewOptions } from '../components/WaveformViewOptions';
import { ComposedMediaElementWaveform } from './testCompositions';
import { ComposedWaveform } from './testCompositions';
import {
  usePlaybackControls,
  usePlaybackRefs,
  useTimeline,
  useZoom,
} from '../contexts/providerContexts';

const SHARED_PROPS = [
  'color',
  'edgeColor',
  'isPlaying',
  'position',
  'sampleRate',
  'samplesPerPixel',
  'visualTimeRef',
];
const REMOVED_PROPS = [
  'currentTimeRef',
  'playbackStartTimeRef',
  'audioStartPositionRef',
  'getAudioContextTime',
  'getPlaybackTime',
  'controlsOffset',
];

// ---------------------------------------------------------------- frames

let frames: Map<number, FrameRequestCallback>;
let nextFrameId: number;
let originalRAF: typeof requestAnimationFrame;
let originalCAF: typeof cancelAnimationFrame;
const runFrame = () =>
  act(() => {
    const pending = [...frames.values()];
    frames.clear();
    for (const cb of pending) cb(performance.now());
  });

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  frames = new Map();
  nextFrameId = 1;
  originalRAF = globalThis.requestAnimationFrame;
  originalCAF = globalThis.cancelAnimationFrame;
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) => {
    const id = nextFrameId++;
    frames.set(id, cb);
    return id;
  };
  globalThis.cancelAnimationFrame = (id: number) => {
    frames.delete(id);
  };
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  globalThis.requestAnimationFrame = originalRAF;
  globalThis.cancelAnimationFrame = originalCAF;
  vi.restoreAllMocks();
});

let controls: ReturnType<typeof usePlaybackControls>;
const ControlsProbe: React.FC = () => {
  controls = usePlaybackControls();
  return null;
};

// The hook's refs: `currentTimeRef` is read from here, not from the playhead's
// props.
let playbackRefs: ReturnType<typeof usePlaybackRefs>;
const RefsProbe: React.FC = () => {
  playbackRefs = usePlaybackRefs();
  return null;
};

// ---------------------------------------------------------- MediaElement

const ME_RATE = 44100;
const ME_SOURCE_SCALE = 441;
const ME_SPP = 882; // 50 px per second
const ME_SECONDS = 8;
const ME_LENGTH = (ME_SECONDS * ME_RATE) / ME_SOURCE_SCALE;
const ME_TRACK = {
  source: 'test.mp3',
  name: 'Test',
  waveformData: WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: ME_RATE,
    samples_per_pixel: ME_SOURCE_SCALE,
    bits: 8,
    length: ME_LENGTH,
    data: Array.from({ length: ME_LENGTH * 2 }, (_, i) => (i % 2 === 0 ? -10 : 10)),
  }),
};
const ME_PX_PER_SECOND = ME_RATE / ME_SPP;

function createFakePlayout() {
  const listeners = new Map<string, Set<(...args: unknown[]) => void>>();
  const fake = {
    time: 0,
    addTrack: vi.fn(),
    getTrack: () => undefined,
    setOnPlaybackComplete() {},
    on(event: string, listener: (...args: unknown[]) => void) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event)!.add(listener);
    },
    off() {},
    emit(event: string, ...args: unknown[]) {
      listeners.get(event)?.forEach((listener) => listener(...args));
    },
    play: vi.fn((_when?: number, offset?: number) => {
      fake.time = offset ?? 0;
    }),
    pause: vi.fn(),
    stop: vi.fn(),
    seekTo: vi.fn((time: number) => {
      fake.time = time;
    }),
    setPlaybackRate() {},
    getCurrentTime: () => fake.time,
    dispose: vi.fn(),
  };
  return fake;
}

async function mountMediaElement(
  playlist: React.ReactElement = <ComposedMediaElementWaveform />,
  theme?: Partial<WaveformTheme>
) {
  const fake = createFakePlayout();
  const createPlayout = () => fake as unknown as MediaElementPlayout;
  const view = render(
    <MediaElementProvider
      track={ME_TRACK}
      samplesPerPixel={ME_SPP}
      createPlayout={createPlayout}
      theme={theme}
    >
      {playlist}
      <ControlsProbe />
      <RefsProbe />
    </MediaElementProvider>
  );
  await waitFor(() => expect(fake.addTrack).toHaveBeenCalled());
  await act(async () => {
    fake.emit('loadedmetadata');
  });
  return { fake, view };
}

// -------------------------------------------------------------- WebAudio

const WA_RATE = 48000;

function makeClip(id: string): AudioClip {
  return {
    id,
    start: 0,
    duration: 4,
    offset: 0,
    sourceDuration: 4,
    gain: 1,
  } as AudioClip;
}

const WA_TRACKS: ClipTrack[] = [
  {
    id: 't1',
    name: 't1',
    kind: 'audio',
    clips: [makeClip('a')],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  },
];

function createFakeAdapter() {
  let now = 0;
  return {
    audioContext: {
      currentTime: 0,
      sampleRate: WA_RATE,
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
    seek(time: number) {
      now = time;
    },
    getCurrentTime: () => now,
    isPlaying: () => false,
    setMasterVolume() {},
    setTrackVolume() {},
    setTrackMute() {},
    setTrackSolo() {},
    setTrackPan() {},
    setLoop() {},
    dispose() {},
    setNow(seconds: number) {
      now = seconds;
    },
  };
}

let isReady = false;
let waSamplesPerPixel = 0;
const ReadyProbe: React.FC = () => {
  isReady = useTimeline().isReady;
  waSamplesPerPixel = useZoom().samplesPerPixel;
  return null;
};
const waPx = (seconds: number) => (seconds * WA_RATE) / waSamplesPerPixel;

async function mountWebAudio(children: React.ReactNode) {
  isReady = false;
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter as unknown as PlayoutAdapter;
  const view = render(
    <TestProvider tracks={WA_TRACKS} sampleRate={WA_RATE} createAdapter={createAdapter}>
      <ControlsProbe />
      <RefsProbe />
      <ReadyProbe />
      {children}
    </TestProvider>
  );
  await waitFor(() => expect(isReady).toBe(true));
  await act(async () => {});
  return { adapter, view };
}

// ----------------------------------------------------------------- tests

function capturePlayhead() {
  const calls: PlayheadProps[] = [];
  const renderPlayhead = (props: PlayheadProps) => {
    calls.push(props);
    return <div data-custom-playhead />;
  };
  return { calls, renderPlayhead, last: () => calls[calls.length - 1] };
}

function expectRemovedPropsToBeAbsent(props: PlayheadProps) {
  const loose = props as unknown as Record<string, unknown>;
  for (const name of REMOVED_PROPS) {
    // A plain object: a leftover read is `undefined`, not an error.
    expect(name in loose, name).toBe(false);
    expect(loose[name], name).toBeUndefined();
  }
}

describe('a custom playhead gets the same props under both providers', () => {
  it('MediaElementProvider: the seven shared props, visualTimeRef included', async () => {
    const { calls, renderPlayhead, last } = capturePlayhead();
    await mountMediaElement(<ComposedMediaElementWaveform renderPlayhead={renderPlayhead} />);
    expect(calls.length).toBeGreaterThan(0);
    expect(Object.keys(last()).sort()).toEqual(SHARED_PROPS);
    // The prop is the hook's ref. No output latency to compensate for: under
    // this provider one ref serves as the hook's `currentTimeRef` too.
    expect(last().visualTimeRef).toBe(playbackRefs.visualTimeRef);
    expect(last().visualTimeRef).toBe(playbackRefs.currentTimeRef);

    act(() => controls.seekTo(2));
    expect(last().position).toBe(2 * ME_PX_PER_SECOND);
    expect(last().visualTimeRef.current).toBe(2);
    expect(last().isPlaying).toBe(false);
    expect(last().sampleRate).toBe(ME_RATE);
    expect(last().samplesPerPixel).toBe(ME_SPP);
  });

  it('WebAudioProvider: the same seven', async () => {
    const { calls, renderPlayhead, last } = capturePlayhead();
    await mountWebAudio(<ComposedWaveform renderPlayhead={renderPlayhead} />);
    expect(calls.length).toBeGreaterThan(0);
    expect(Object.keys(last()).sort()).toEqual(SHARED_PROPS);
    expect(last().visualTimeRef).toBe(playbackRefs.visualTimeRef);
    expect(last().visualTimeRef).not.toBe(playbackRefs.currentTimeRef);

    act(() => controls.seekTo(1.5));
    expect(last().position).toBe(waPx(1.5));
    expect(last().visualTimeRef.current).toBe(1.5);
  });

  it('isPlaying follows playback, under either provider', async () => {
    const mediaElement = capturePlayhead();
    await mountMediaElement(
      <ComposedMediaElementWaveform renderPlayhead={mediaElement.renderPlayhead} />
    );
    expect(mediaElement.last().isPlaying).toBe(false);
    await act(async () => {
      await controls.play();
    });
    expect(mediaElement.last().isPlaying).toBe(true);
    act(() => controls.pause());
    expect(mediaElement.last().isPlaying).toBe(false);
    await act(async () => {
      cleanup();
    });

    const webAudio = capturePlayhead();
    await mountWebAudio(<ComposedWaveform renderPlayhead={webAudio.renderPlayhead} />);
    expect(webAudio.last().isPlaying).toBe(false);
    await act(async () => {
      await controls.play(0);
    });
    expect(webAudio.last().isPlaying).toBe(true);
    act(() => controls.pause());
    expect(webAudio.last().isPlaying).toBe(false);
  });

  it('the removed props are not passed, under either provider', async () => {
    const mediaElement = capturePlayhead();
    await mountMediaElement(
      <ComposedMediaElementWaveform renderPlayhead={mediaElement.renderPlayhead} />
    );
    expectRemovedPropsToBeAbsent(mediaElement.last());
    await act(async () => {
      cleanup();
    });

    const webAudio = capturePlayhead();
    await mountWebAudio(<ComposedWaveform renderPlayhead={webAudio.renderPlayhead} />);
    expectRemovedPropsToBeAbsent(webAudio.last());
  });
});

// #1140: in forced colours the browser forces a background to the page
// colour, which hid the line. The rule that takes it out of that is read
// from the injected style text (jsdom evaluates no media query).
describe('the default playhead in forced colours', () => {
  it("opts out of the forced background and takes core's playhead colour", async () => {
    const { view } = await mountMediaElement();
    const line = view.container.querySelector<HTMLElement>('[data-playhead]')!;
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    const forcedRule = [...line.classList]
      .map((c) =>
        css.match(new RegExp(`@media \\(forced-colors: active\\)\\{\\.${c}\\{([^}]*)\\}`))
      )
      .find(Boolean);
    expect(forcedRule?.[1]).toBe(
      `forced-color-adjust:none;background:${FORCED_SYSTEM_COLORS.playhead};`
    );
  });

  // Outside forced colours the line keeps the theme's colour, from the class
  // rule: an inline style would win over the forced-colours rule above.
  it("draws the theme's playhead colour from its class rule, not an inline style", async () => {
    // A colour that is neither the default theme's nor the line's own fallback
    // (both red), so the theme is what reaches the line.
    const { view } = await mountMediaElement(undefined, { playheadColor: '#123456' });
    const line = view.container.querySelector<HTMLElement>('[data-playhead]')!;
    expect(line.style.background).toBe('');
    expect(line.style.backgroundColor).toBe('');
    expect(getComputedStyle(line).backgroundColor).toBe('rgb(18, 52, 86)');
  });
});

// #1342: a black or white edge on each side of the line, on whole device pixels.
describe('the playhead edge', () => {
  const edgeRule = (container: HTMLElement) => {
    const line = container.querySelector<HTMLElement>('[data-playhead]')!;
    const css = [...document.querySelectorAll('style')].map((s) => s.textContent).join('\n');
    return [...line.classList]
      .map((c) => css.match(new RegExp(`\\.${c}::before,\\.${c}::after\\{([^}]*)\\}`))?.[1] ?? '')
      .join('');
  };

  it('is black or white by the theme colour of the line, when the theme names none', async () => {
    const { view } = await mountMediaElement(undefined, { playheadColor: '#123456' });
    expect(edgeRule(view.container)).toContain(
      'border-left:1px solid color(from #123456 srgb-linear'
    );
  });

  it("is the theme's playheadEdgeColor, which a custom playhead gets too", async () => {
    const theme = { playheadEdgeColor: '#abcdef' };
    const { view } = await mountMediaElement(undefined, theme);
    expect(edgeRule(view.container)).toContain('border-left:1px solid #abcdef');
    await act(async () => {
      cleanup();
    });

    const custom = capturePlayhead();
    await mountMediaElement(
      <ComposedMediaElementWaveform renderPlayhead={custom.renderPlayhead} />,
      theme
    );
    expect(custom.last().edgeColor).toBe('#abcdef');
  });

  it('is on a whole device pixel of the ratio the page changes to, at rest and in playback', async () => {
    const changes: (() => void)[] = [];
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('matchMedia', () => ({
      matches: false,
      addEventListener: (_: string, listener: () => void) => changes.push(listener),
      removeEventListener: () => {},
    }));
    const setRatio = (ratio: number) =>
      act(async () => {
        vi.stubGlobal('devicePixelRatio', ratio);
        for (const change of changes.splice(0)) change();
      });
    try {
      const { fake, view } = await mountMediaElement();
      const line = view.container.querySelector<HTMLElement>('[data-playhead]')!;
      act(() => controls.seekTo(2.347)); // 117.35 px
      expect(line.style.transform).toBe('translate3d(117px, 0, 0)');
      expect(line.style.width).toBe('1px');
      await setRatio(1.25);
      expect(line.style.width).toBe('0.8px');
      await setRatio(2);
      expect(line.style.transform).toBe('translate3d(117.5px, 0, 0)');

      await act(async () => {
        await controls.play(1);
      });
      fake.time = 3.347; // 167.35 px
      await runFrame();
      expect(line.style.transform).toBe('translate3d(167.5px, 0, 0)');
      await setRatio(1);
      await runFrame();
      expect(line.style.transform).toBe('translate3d(167px, 0, 0)');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('follows a new progressBarWidth, which is in the style sheet too', async () => {
    const createPlayout = () => createFakePlayout() as unknown as MediaElementPlayout;
    const at = (progressBarWidth: number) => (
      <WaveformViewOptions progressBarWidth={progressBarWidth}>
        <MediaElementProvider
          track={ME_TRACK}
          samplesPerPixel={ME_SPP}
          createPlayout={createPlayout}
        >
          <MediaElementWaveformRoot>
            <WaveformPlayhead />
          </MediaElementWaveformRoot>
        </MediaElementProvider>
      </WaveformViewOptions>
    );
    const { container, rerender } = render(at(1));
    const line = container.querySelector<HTMLElement>('[data-playhead]')!;
    expect(line.style.width).toBe('1px');
    await act(async () => rerender(at(3)));
    expect(container.querySelector('[data-playhead]')).toBe(line);
    expect(line.style.width).toBe('3px');
    line.style.width = '';
    expect(getComputedStyle(line).width).toBe('3px');
  });

  // A server does not know the ratio, and hydration keeps a mismatched style.
  it.each([
    [1.25, 0.8],
    [1.5, 1.333],
  ])('is whole device pixels wide after hydration at a ratio of %d', async (ratio, width) => {
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = createFakePlayout();
    const element = (
      <MediaElementProvider
        track={ME_TRACK}
        samplesPerPixel={ME_SPP}
        createPlayout={() => fake as unknown as MediaElementPlayout}
      >
        <MediaElementWaveformRoot>
          <WaveformPlayhead />
        </MediaElementWaveformRoot>
      </MediaElementProvider>
    );
    const container = document.createElement('div');
    try {
      vi.stubGlobal('devicePixelRatio', 1);
      container.innerHTML = renderToString(element);
      const served = container.querySelector<HTMLElement>('[data-playhead]')!;
      vi.stubGlobal('devicePixelRatio', ratio);
      const root = await act(async () => hydrateRoot(container, element));
      expect(container.querySelector('[data-playhead]')).toBe(served);
      expect(parseFloat(served.style.width)).toBeCloseTo(width, 3);
      expect(errors).not.toHaveBeenCalled();
      await act(async () => root.unmount());
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

// Always drawn, a selected range or not, playing, paused or stopped: as in
// `<daw-editor>`.
describe.each([
  ['MediaElementProvider', ComposedMediaElementWaveform, (at: number) => at * ME_PX_PER_SECOND],
  ['WebAudioProvider', ComposedWaveform, waPx],
] as const)('the playhead with a range selected, under %s', (name, Composed, px) => {
  async function mount(renderPlayhead?: (props: PlayheadProps) => React.ReactElement) {
    const view = <Composed renderPlayhead={renderPlayhead} />;
    if (name === 'WebAudioProvider') {
      const { adapter, view: mounted } = await mountWebAudio(view);
      return { container: mounted.container, setTime: adapter.setNow };
    }
    const { fake, view: mounted } = await mountMediaElement(view);
    const setTime = (time: number) => {
      fake.time = time;
    };
    return { container: mounted.container, setTime };
  }
  // On a whole device pixel (#1342); the ratio is 1 here.
  const at = (seconds: number) => `translate3d(${Math.round(px(seconds))}px, 0, 0)`;

  it('is drawn at rest, in playback, paused and stopped, one line all along', async () => {
    const { container, setTime } = await mount();
    const line = container.querySelector<HTMLElement>('[data-playhead]')!;
    act(() => controls.setSelection(2, 4));
    expect(line.style.transform).toBe(at(2));
    expect(getComputedStyle(line).pointerEvents).toBe('none');

    await act(async () => {
      await controls.play(2, 2);
    });
    setTime(2.5);
    await runFrame();
    expect(line.style.transform).toBe(at(2.5));
    // Paused inside the range: the mark of where it stopped.
    act(() => controls.pause());
    expect(line.style.transform).toBe(at(2.5));
    act(() => controls.stop());
    expect(line.style.transform).toBe(at(2));
    expect(container.querySelector('[data-playhead]')).toBe(line);
  });

  it('a custom playhead too, and it is not called for a selection that leaves the cursor', async () => {
    const { calls, renderPlayhead, last } = capturePlayhead();
    const { container } = await mount(renderPlayhead);
    const custom = container.querySelector('[data-custom-playhead]');
    act(() => controls.setSelection(2, 3));
    expect(last().position).toBe(px(2));
    // The moves of a drag to the right.
    const before = calls.length;
    act(() => controls.setSelection(2, 3.5));
    act(() => controls.setSelection(2, 4));
    expect(calls).toHaveLength(before);
    expect(custom).not.toBeNull();
    expect(container.querySelector('[data-custom-playhead]')).toBe(custom);
  });
});

describe('two visualizations under one WebAudioProvider', () => {
  it('each animates its own playhead', async () => {
    const { adapter, view } = await mountWebAudio(
      <>
        <ComposedWaveform />
        <ComposedWaveform />
      </>
    );
    const playheads = () =>
      Array.from(view.container.querySelectorAll<HTMLElement>('[data-playhead]'));
    expect(playheads()).toHaveLength(2);

    await act(async () => {
      await controls.play(0);
    });
    adapter.setNow(1);
    await runFrame();
    const at = `translate3d(${Math.round(waPx(1))}px, 0, 0)`;
    expect(playheads().map((el) => el.style.transform)).toEqual([at, at]);

    adapter.setNow(2);
    await runFrame();
    const later = `translate3d(${Math.round(waPx(2))}px, 0, 0)`;
    expect(playheads().map((el) => el.style.transform)).toEqual([later, later]);
  });
});

describe('the MediaElement copies are gone', () => {
  const components = resolve(__dirname, '../components');

  it('there is one file for each part', () => {
    expect(existsSync(resolve(components, 'AnimatedPlayhead.tsx'))).toBe(true);
    expect(existsSync(resolve(components, 'ChannelWithProgress.tsx'))).toBe(true);
    expect(existsSync(resolve(components, 'AnimatedMediaElementPlayhead.tsx'))).toBe(false);
    expect(existsSync(resolve(components, 'ChannelWithMediaElementProgress.tsx'))).toBe(false);
  });

  it('MediaElementWaveform defines no playhead wrapper, selection overlay or stub ref of its own', () => {
    const source = readFileSync(resolve(components, 'MediaElementWaveform.tsx'), 'utf8');
    expect(source).not.toMatch(/ZERO_REF/);
    expect(source).not.toMatch(/CustomMediaElementPlayhead/);
    expect(source).not.toMatch(/MediaElementSelectionOverlay/);
    expect(source).not.toMatch(/useSelection\b/);
    expect(source).not.toMatch(/useCurrentTime\b/);
  });
});
