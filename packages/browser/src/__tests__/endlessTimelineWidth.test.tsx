// @vitest-environment jsdom
//
// The multitrack timeline has no end (#851): it is drawn one to two container
// widths past the further of the visible right edge and the playhead, in steps
// of one container width (core's `endlessTimelineEnd`), and never narrower than
// the audio. The container width is tracked with a ResizeObserver and the right
// edge with scroll events, never read from the DOM during render.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, act, cleanup, waitFor } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import { Waveform } from '../components/Waveform';
import { usePlaybackControls } from '../contexts/providerContexts';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { AnnotationStore, ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;
const SAMPLES_PER_PIXEL = 1000;

// One second of audio: 48 px at 1000 samples per pixel.
const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 'track-1',
    name: 'track-1',
    clips: [
      {
        id: 'clip-1',
        start: 0,
        duration: 1,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

// What the fake transport's clock says; the provider's frames read it.
let adapterNow = 0;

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
    getCurrentTime: () => adapterNow,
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

// The scroll container's width, as jsdom would report it if it did layout.
let containerWidth = 0;
let clientWidthReads = 0;
const observers = new Set<ControllableResizeObserver>();

class ControllableResizeObserver {
  readonly targets = new Set<Element>();
  constructor(private readonly callback: ResizeObserverCallback) {
    observers.add(this);
  }
  observe(target: Element) {
    this.targets.add(target);
  }
  unobserve(target: Element) {
    this.targets.delete(target);
  }
  disconnect() {
    this.targets.clear();
    observers.delete(this);
  }
  fire() {
    this.callback([], this as unknown as ResizeObserver);
  }
}

const isScrollContainer = (el: Element) => el.getAttribute('data-scroll-container') === 'true';

function resizeContainerTo(width: number) {
  containerWidth = width;
  act(() => {
    for (const observer of [...observers]) {
      if ([...observer.targets].some(isScrollContainer)) observer.fire();
    }
  });
}

let originalResizeObserver: typeof ResizeObserver;
let originalClientWidth: PropertyDescriptor | undefined;

beforeEach(() => {
  containerWidth = 0;
  clientWidthReads = 0;
  observers.clear();
  originalResizeObserver = globalThis.ResizeObserver;
  globalThis.ResizeObserver = ControllableResizeObserver as unknown as typeof ResizeObserver;
  originalClientWidth = Object.getOwnPropertyDescriptor(Element.prototype, 'clientWidth');
  Object.defineProperty(Element.prototype, 'clientWidth', {
    configurable: true,
    get(this: Element) {
      if (!isScrollContainer(this)) return 0;
      clientWidthReads++;
      return containerWidth;
    },
  });
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  globalThis.ResizeObserver = originalResizeObserver;
  if (originalClientWidth) {
    Object.defineProperty(Element.prototype, 'clientWidth', originalClientWidth);
  }
  vi.restoreAllMocks();
});

const adapter = createFakeAdapter();
const createAdapter = () => adapter;

let seekTo: (time: number) => void = () => {};
let play: (start?: number) => Promise<void> = async () => {};
const SeekProbe: React.FC = () => {
  ({ seekTo, play } = usePlaybackControls());
  return null;
};

const App: React.FC<{ tick?: number; annotationStore?: AnnotationStore }> = ({
  annotationStore,
}) => (
  <TestProvider
    tracks={TRACKS}
    sampleRate={SAMPLE_RATE}
    samplesPerPixel={SAMPLES_PER_PIXEL}
    annotationStore={annotationStore}
    zoomLevels={[SAMPLES_PER_PIXEL]}
    createAdapter={createAdapter}
  >
    <SeekProbe />
    <Waveform />
  </TestProvider>
);

/** One second is 48 px here (1000 samples per pixel at 48000). */
const secondsAt = (px: number) => (px * SAMPLES_PER_PIXEL) / SAMPLE_RATE;

function scrollTo(container: HTMLElement, scrollLeft: number) {
  const scroll = container.querySelector('[data-scroll-container]') as HTMLElement;
  Object.defineProperty(scroll, 'scrollLeft', { configurable: true, value: scrollLeft });
  act(() => {
    scroll.dispatchEvent(new Event('scroll'));
  });
}

/** Width of the tracks area: the first descendant of the scroll container that sets one. */
function tracksWidth(container: HTMLElement): string {
  const scroll = container.querySelector('[data-scroll-container]') as HTMLElement;
  const sized = [...scroll.querySelectorAll<HTMLElement>('*')].find((el) => el.style.width);
  return sized?.style.width ?? '';
}

describe('the endless timeline width (#851)', () => {
  it('runs two widths past the visible right edge, and follows a container resize', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    const { container } = render(<App />);
    // The right edge (800 px) is one width in: the end is three widths.
    await waitFor(() => expect(tracksWidth(container)).toBe('2400px'));

    resizeContainerTo(1200);
    await waitFor(() => expect(tracksWidth(container)).toBe('3600px'));

    // Narrower than the audio still runs past it, in steps of the width.
    resizeContainerTo(20);
    await waitFor(() => expect(tracksWidth(container)).toBe('60px'));
  });

  it('grows a step when the right edge crosses one, and shrinks back off screen', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    const { container } = render(<App />);
    await waitFor(() => expect(tracksWidth(container)).toBe('2400px'));

    // Right edge at 1500 px: still in the step that ends at 2400 px.
    scrollTo(container, 700);
    expect(tracksWidth(container)).toBe('2400px');
    // Right edge at 2500 px: floor(2500 / 800) = 3, so five widths.
    scrollTo(container, 1700);
    await waitFor(() => expect(tracksWidth(container)).toBe('4000px'));
    // Back at the start: the part past the screen goes again.
    scrollTo(container, 0);
    await waitFor(() => expect(tracksWidth(container)).toBe('2400px'));
  });

  it('runs past the playhead, also where it rests after a seek past the audio', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    const { container } = render(<App />);
    await waitFor(() => expect(tracksWidth(container)).toBe('2400px'));

    // The playhead at 1920 px: floor(1920 / 800) = 2, so four widths.
    act(() => seekTo(secondsAt(1920)));
    await waitFor(() => expect(tracksWidth(container)).toBe('3200px'));
  });

  it('runs past the playhead while it plays, a step at a time', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    adapterNow = 0;
    const { container } = render(<App />);
    await waitFor(() => expect(tracksWidth(container)).toBe('2400px'));
    await act(async () => {
      await play(0);
    });
    // The playhead at 1920 px on the provider's frames: four widths.
    adapterNow = secondsAt(1920);
    await waitFor(() => expect(tracksWidth(container)).toBe('3200px'));
    adapterNow = 0;
  });

  it('widens to the end of the furthest annotation, and follows an edit of it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    // 100 s is 4800 px: past the three widths the right edge asks for.
    const store = createAnnotationStore([{ id: 'a', start: 90, end: 100, lines: ['a'] }]);
    const { container } = render(<App annotationStore={store} />);
    await waitFor(() => expect(tracksWidth(container)).toBe('4800px'));
    act(() => store.update((list) => list.map((a) => ({ ...a, end: 120 }))));
    await waitFor(() => expect(tracksWidth(container)).toBe('5760px'));
  });

  it('does not read the container width while rendering', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    containerWidth = 800;
    const { rerender } = render(<App />);
    const readsAfterMount = clientWidthReads;
    for (let tick = 0; tick < 5; tick++) rerender(<App tick={tick} />);
    expect(clientWidthReads).toBe(readsAfterMount);
  });
});
