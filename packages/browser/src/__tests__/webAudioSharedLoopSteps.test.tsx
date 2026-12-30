// @vitest-environment jsdom
//
// #769: the steps of the WebAudioProvider animation loop that now come
// from the shared provider internals, seen through the real provider: frame
// callbacks get the frame's two times, automatic scroll follows the visual
// time from the first frame when the prop is set, and an annotation that
// plays to its end with continuous play off returns the cursor to where
// playback started. Also #1086: a pause while nothing plays keeps the
// cursor where a click or a seek put it (MediaElement's twin is in
// mediaElementSharedLoop.test.tsx).
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import {
  usePlaybackControls,
  useEditorControls,
  useTimeline,
  useEngineRefs,
  usePlaybackRefs,
  useIsPlaying,
  useCurrentTime,
  useActiveAnnotation,
  type FrameData,
} from '../contexts/providerContexts';
import type { ClipTrack, AudioClip, AnnotationData } from '@waveform-playlist/core';
import { createAnnotationStore, SCROLL_CONTENT_ATTRIBUTE } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;
const SAMPLES_PER_PIXEL = 512; // 93.75 px per second
const OUTPUT_LATENCY = 0.25;

const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [
      {
        id: 'c1',
        start: 0,
        duration: 20,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

const ANNOTATIONS: AnnotationData[] = [
  { id: 'a', start: 1, end: 2, lines: ['a'] },
  { id: 'b', start: 2, end: 3, lines: ['b'] },
];
const ANNOTATION_STORE = createAnnotationStore(ANNOTATIONS);

function createFakeAdapter() {
  let now = 0;
  const adapter = {
    audioContext: {
      currentTime: 0,
      sampleRate: SAMPLE_RATE,
      state: 'running',
      outputLatency: OUTPUT_LATENCY,
    } as unknown as AudioContext,
    async init() {},
    setTracks() {},
    addTrack() {},
    removeTrack() {},
    updateTrack() {},
    play(_when: number, offset?: number) {
      now = offset ?? 0;
    },
    pause() {},
    stop: vi.fn(),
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
  return adapter as typeof adapter & PlayoutAdapter;
}

let probe: {
  isPlaying: boolean;
  isReady: boolean;
  currentTime: number;
  activeAnnotationId: string | null;
  playingAnnotationId: string | null;
  controls: ReturnType<typeof usePlaybackControls>;
  editor: ReturnType<typeof useEditorControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
  engineRefs: ReturnType<typeof useEngineRefs>;
};

const ProbeChild: React.FC = () => {
  probe = {
    isPlaying: useIsPlaying().isPlaying,
    isReady: useTimeline().isReady,
    currentTime: useCurrentTime().currentTime,
    activeAnnotationId: useActiveAnnotation().activeAnnotationId,
    playingAnnotationId: useActiveAnnotation().playingAnnotationId,
    controls: usePlaybackControls(),
    editor: useEditorControls(),
    refs: usePlaybackRefs(),
    engineRefs: useEngineRefs(),
  };
  return null;
};

async function mount(automaticScroll = false, tracks: ClipTrack[] = TRACKS) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  render(
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      samplesPerPixel={SAMPLES_PER_PIXEL}
      zoomLevels={[SAMPLES_PER_PIXEL, SAMPLES_PER_PIXEL * 2]}
      createAdapter={createAdapter}
      annotationStore={ANNOTATION_STORE}
      automaticScroll={automaticScroll}
    >
      <ProbeChild />
    </TestProvider>
  );
  await waitFor(() => expect(probe.isReady).toBe(true));
  return adapter;
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('WebAudioProvider loop, shared steps', () => {
  const moveCursor = {
    setSelection: () => probe.controls.setSelection(4, 4),
    seekTo: () => probe.controls.seekTo(4),
  };

  it.each(['setSelection', 'seekTo'] as const)(
    'keeps the cursor %s put there when paused while stopped (#1086)',
    async (move) => {
      const adapter = await mount();
      act(() => moveCursor[move]());
      expect(probe.currentTime).toBe(4);
      // The engine stands elsewhere: the app moved it itself.
      act(() => probe.engineRefs.playoutRef.current!.seek(1));
      expect(adapter.getCurrentTime()).toBe(1);

      act(() => probe.controls.pause());

      expect(probe.currentTime).toBe(4);
      expect(probe.refs.currentTimeRef.current).toBe(4);
      expect(probe.refs.visualTimeRef.current).toBe(4);
    }
  );

  it('keeps the cursor a seek put there when paused again while paused (#1086)', async () => {
    const adapter = await mount();
    await act(async () => {
      await probe.controls.play(0);
    });
    expect(probe.isPlaying).toBe(true);
    act(() => probe.controls.pause());
    expect(probe.isPlaying).toBe(false);
    act(() => probe.controls.seekTo(4));
    act(() => probe.engineRefs.playoutRef.current!.seek(1));
    expect(adapter.getCurrentTime()).toBe(1);

    act(() => probe.controls.pause());

    expect(probe.currentTime).toBe(4);
    expect(probe.refs.currentTimeRef.current).toBe(4);
    expect(probe.refs.visualTimeRef.current).toBe(4);
  });

  it('calls registered frame callbacks with the raw and the visual time of the frame', async () => {
    const adapter = await mount();
    const seen: FrameData[] = [];
    probe.refs.registerFrameCallback('test', (data) => seen.push(data));

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => adapter.setNow(5));
    await waitFor(() => expect(seen.some((frame) => frame.time === 5)).toBe(true));

    const frame = seen.find((f) => f.time === 5)!;
    expect(frame.axis.sampleRate).toBe(SAMPLE_RATE);
    expect(frame.axis.samplesPerPixel).toBe(SAMPLES_PER_PIXEL);
    // The visual time is behind the raw time by the output latency.
    expect(frame.visualTime).toBeCloseTo(5 - OUTPUT_LATENCY, 5);
    expect(probe.refs.visualTimeRef.current).toBeCloseTo(5 - OUTPUT_LATENCY, 5);

    probe.refs.unregisterFrameCallback('test');
    const count = seen.length;
    act(() => adapter.setNow(6));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(6));
    expect(seen.length).toBe(count);
    await act(async () => probe.controls.stop());
  });

  it('automatic scroll from the prop centres the VISUAL time, in whole pixels', async () => {
    const adapter = await mount(true);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 201 });
    probe.controls.registerScrollContainer(container);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => adapter.setNow(5.013));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5.013));
    // (5.013 - 0.25) s * 93.75 px/s = 446.53 px, drawn at 447; minus 100, half the view
    expect(container.scrollLeft).toBe(347);
    await act(async () => probe.controls.stop());
  });

  it('automatic scroll follows a zoom made during playback', async () => {
    const adapter = await mount(true);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 201 });
    probe.controls.registerScrollContainer(container);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => probe.editor.zoomOut());
    act(() => adapter.setNow(5.013));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5.013));
    // (5.013 - 0.25) s * 46.875 px/s = 223.27 px, drawn at 223; minus 100
    expect(container.scrollLeft).toBe(123);
    await act(async () => probe.controls.stop());
  });

  it('automatic scroll centres the playhead in every view, each in its own width (#803)', async () => {
    const adapter = await mount(true);
    const narrow = document.createElement('div');
    const wide = document.createElement('div');
    Object.defineProperty(narrow, 'clientWidth', { value: 201 });
    Object.defineProperty(wide, 'clientWidth', { value: 401 });
    probe.controls.registerScrollContainer(narrow);
    probe.controls.registerScrollContainer(wide);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => adapter.setNow(5.013));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5.013));
    // Drawn at 447 px: minus 100, and minus 200
    expect(narrow.scrollLeft).toBe(347);
    expect(wide.scrollLeft).toBe(247);
    await act(async () => probe.controls.stop());
  });

  it('automatic scroll goes on in the other view when one is removed mid-play (#803)', async () => {
    const adapter = await mount(true);
    const first = document.createElement('div');
    const second = document.createElement('div');
    Object.defineProperty(first, 'clientWidth', { value: 201 });
    Object.defineProperty(second, 'clientWidth', { value: 201 });
    const removeFirst = probe.controls.registerScrollContainer(first);
    probe.controls.registerScrollContainer(second);

    await act(async () => {
      await probe.controls.play(0);
    });
    removeFirst?.();
    act(() => adapter.setNow(5.013));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5.013));
    expect(second.scrollLeft).toBe(347);
    expect(first.scrollLeft).toBe(0);
    await act(async () => probe.controls.stop());
  });

  it('automatic scroll follows the playhead on an empty timeline too (#851)', async () => {
    const adapter = await mount(true, [
      { id: 't1', name: 't1', clips: [] } as unknown as ClipTrack,
    ]);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 201 });
    probe.controls.registerScrollContainer(container);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => adapter.setNow(5.013));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5.013));
    // As with audio: (5.013 - 0.25) s * 93.75 px/s = 446.53 px, drawn at 447; minus 100
    expect(container.scrollLeft).toBe(347);
    await act(async () => probe.controls.stop());
  });

  describe('on a dense screen, the part of a pixel automatic scroll adds', () => {
    const playInMarkedView = async () => {
      vi.stubGlobal('devicePixelRatio', 2);
      const adapter = await mount(true);
      const container = document.createElement('div');
      const content = container.appendChild(document.createElement('div'));
      content.setAttribute(SCROLL_CONTENT_ATTRIBUTE, '');
      // As WebKit: a scroll position is a whole CSS pixel.
      let scrollLeft = 0;
      Object.defineProperties(container, {
        clientWidth: { value: 200 },
        scrollWidth: { value: 2000 },
        scrollLeft: {
          get: () => scrollLeft,
          set: (x: number) => {
            scrollLeft = Math.floor(x);
          },
        },
      });
      const remove = probe.controls.registerScrollContainer(container);
      await act(async () => {
        await probe.controls.play(0);
      });
      // (5.013 - 0.25) s * 93.75 px/s = 446.53 px, drawn at 446.5; minus 100
      const at = async (time: number) => {
        act(() => adapter.setNow(time));
        await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(time));
      };
      await at(5.013);
      expect(container.scrollLeft).toBe(346);
      expect(content.style.translate).toBe('-0.5px');
      return { content, remove, at };
    };
    afterEach(() => vi.unstubAllGlobals());

    it('goes at a pause', async () => {
      const { content } = await playInMarkedView();
      await act(async () => probe.controls.pause());
      expect(content.style.translate).toBe('');
      await act(async () => probe.controls.stop());
    });

    it('goes when automatic scroll is switched off, while playback goes on', async () => {
      const { content, at } = await playInMarkedView();
      act(() => probe.controls.setAutomaticScroll(false));
      await at(5.1);
      expect(content.style.translate).toBe('');
      await act(async () => probe.controls.stop());
    });

    it('goes from a view that is taken away, and not from one attached again at once', async () => {
      const { content, remove } = await playInMarkedView();
      const container = content.parentElement!;
      remove?.();
      const removeAgain = probe.controls.registerScrollContainer(container);
      await act(async () => {});
      expect(content.style.translate).toBe('-0.5px');
      removeAgain?.();
      await act(async () => {});
      expect(content.style.translate).toBe('');
      await act(async () => probe.controls.stop());
    });
  });

  it('automatic scroll stays off when the prop is not set', async () => {
    const adapter = await mount(false);
    const container = document.createElement('div');
    Object.defineProperty(container, 'clientWidth', { value: 201 });
    probe.controls.registerScrollContainer(container);

    await act(async () => {
      await probe.controls.play(0);
    });
    act(() => adapter.setNow(5));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(5));
    expect(container.scrollLeft).toBe(0);

    // Switched on while playing: the running loop sees it on its next frame.
    act(() => probe.controls.setAutomaticScroll(true));
    act(() => adapter.setNow(6));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(6));
    expect(container.scrollLeft).toBe(439); // 5.75 s * 93.75 = 539.06, drawn at 539; minus 100
    await act(async () => probe.controls.stop());
  });

  it('continuous play off: an annotation that reaches its end stops and the cursor returns to its start', async () => {
    const adapter = await mount();
    await act(async () => {
      probe.controls.playAnnotation(ANNOTATIONS[0]);
    });
    expect(probe.isPlaying).toBe(true);
    act(() => adapter.setNow(1.5));
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));

    act(() => adapter.setNow(2.01));
    await waitFor(() => expect(probe.isPlaying).toBe(false));
    expect(adapter.stop).toHaveBeenCalled();
    expect(probe.currentTime).toBe(1);
    expect(probe.refs.currentTimeRef.current).toBe(1);
    // It stays selected; nothing is playing.
    expect(probe.activeAnnotationId).toBe('a');
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('continuous play off: a plain play is not cut by the selected annotation, and Stop keeps the selection (#1080)', async () => {
    const adapter = await mount();
    await act(async () => {
      probe.controls.setActiveAnnotationId('a');
      await probe.controls.play(1);
    });

    // Past the end of the selected annotation: playing on, selection as it was.
    act(() => adapter.setNow(2.5));
    await waitFor(() => expect(probe.refs.currentTimeRef.current).toBe(2.5));
    expect(probe.isPlaying).toBe(true);
    expect(probe.activeAnnotationId).toBe('a');

    await act(async () => probe.controls.stop());
    expect(probe.isPlaying).toBe(false);
    expect(probe.activeAnnotationId).toBe('a');
    expect(probe.playingAnnotationId).toBeNull();
  });

  it('the playing annotation follows the playhead and never writes the selection (#1080)', async () => {
    const adapter = await mount();
    await act(async () => {
      probe.controls.setActiveAnnotationId(ANNOTATIONS[ANNOTATIONS.length - 1].id);
      await probe.controls.play(1);
    });
    act(() => adapter.setNow(1.5));
    await waitFor(() => expect(probe.playingAnnotationId).toBe('a'));
    expect(probe.activeAnnotationId).toBe(ANNOTATIONS[ANNOTATIONS.length - 1].id);

    // A pause keeps both.
    await act(async () => probe.controls.pause());
    expect(probe.playingAnnotationId).toBe('a');
    expect(probe.activeAnnotationId).toBe(ANNOTATIONS[ANNOTATIONS.length - 1].id);
    await act(async () => probe.controls.stop());
  });
});
