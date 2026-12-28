// @vitest-environment jsdom
//
// `<WaveformGrid />`: a marker of the tracks part that draws the timeline grid
// under the rows. The grid is drawn in time mode always, in beats mode only
// with a tempo, and never under `MediaElementProvider` (its one clip fills the
// row). While it is drawn the rows are transparent so the lines show, and the
// selected row takes `gridSelectedTrackBackground`. The empty tracks area is
// `<WaveformViewOptions emptyTracksHeight>` tall, grid or not.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { giveScrollAreasAWidth } from './helpers/scrollAreaWidth';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import WaveformData from 'waveform-data';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import type { WaveformDataObject, ClipTrack, AudioClip, MidiClip } from '@waveform-playlist/core';
import { DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

const seen = vi.hoisted(() => ({
  grids: [] as { durationMs: number; width: number; height: number }[],
  /** The render mode of each channel drawn, by clip id. */
  channelModes: new Map<string, string | undefined>(),
}));

vi.mock('@waveform-playlist/ui-components', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/ui-components')>();
  const { createElement } = await import('react');
  return {
    ...actual,
    SmartGrid: (props: React.ComponentProps<typeof actual.SmartGrid>) => {
      seen.grids.push({ durationMs: props.durationMs, width: props.width, height: props.height });
      return createElement(actual.SmartGrid, props);
    },
    SmartChannel: (props: React.ComponentProps<typeof actual.SmartChannel>) => {
      const { spectrogramClipId, renderMode } = props as {
        spectrogramClipId?: string;
        renderMode?: string;
      };
      if (spectrogramClipId) seen.channelModes.set(spectrogramClipId, renderMode);
      return createElement(actual.SmartChannel, props);
    },
  };
});

import {
  BeatsAndBarsProvider,
  defaultTheme,
  type WaveformTheme,
} from '@waveform-playlist/ui-components';
import { TestProvider } from './helpers/arrangementProvider';
import { resetPartWarnings } from '../components/partWarnings';
import type { WaveformRecordingState } from '../components/visualizationLayout';
import {
  SpectrogramIntegrationContext,
  type SpectrogramIntegration,
} from '../SpectrogramIntegrationContext';
import * as api from '../index';
import { WaveformGrid, WaveformTracks, WaveformViewOptions } from '../index';
import {
  Waveform,
  WaveformEditor,
  WaveformRecordingPreview,
  WaveformRoot,
  useEditorControls,
  useTimeline,
} from '../web-audio';
import { MediaElementProvider, MediaElementWaveformRoot } from '../media-element';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function audioTrack(id: string): ClipTrack {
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
    id,
    kind: 'audio',
    name: id,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

function midiTrack(id: string): ClipTrack {
  const clip = {
    id: `${id}-clip`,
    start: 0,
    duration: 1,
    offset: 0,
    sourceDuration: 1,
    midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }],
  } satisfies MidiClip;
  return {
    id,
    kind: 'midi',
    name: id,
    clips: [clip],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  };
}

const TRACKS = [audioTrack('t1'), audioTrack('t2'), midiTrack('m1')];

function createFakeAdapter() {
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
  };
}

let ready = false;
let controls: ReturnType<typeof useEditorControls> | null = null;
const ProviderProbe: React.FC = () => {
  ready = useTimeline().isReady;
  controls = useEditorControls();
  return null;
};

async function mountMultitrack(
  tree: () => React.ReactElement,
  tracks: readonly ClipTrack[] = TRACKS,
  theme?: Partial<WaveformTheme>
) {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter as unknown as PlayoutAdapter;
  const ui = () => (
    <TestProvider
      tracks={tracks}
      sampleRate={SAMPLE_RATE}
      createAdapter={createAdapter}
      theme={theme}
      mono
    >
      <ProviderProbe />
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

async function mountMediaElement(tree: () => React.ReactElement) {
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
  render(
    <MediaElementProvider track={ME_TRACK} samplesPerPixel={1000} createPlayout={createPlayout}>
      {tree()}
    </MediaElementProvider>
  );
  await waitFor(() => expect(fake.addTrack).toHaveBeenCalled());
  await act(async () => {});
  return { warn };
}

const MEDIA_ELEMENT_WARNING =
  '<WaveformGrid> draws nothing under MediaElementProvider: its one clip fills the row.';

/** `transparent` as jsdom computes it. */
const TRANSPARENT = 'rgba(0, 0, 0, 0)';
const grid = () => document.querySelector('[data-waveform-grid]');
/** The tracks area that `<WaveformTracks>` draws. */
const tracksLayout = () => document.querySelector('[data-waveform-tracks]') as HTMLElement;
/** The element of a row that paints its background (`Track`'s channel container). */
const rowBackground = (trackId: string) => {
  const row = document.querySelector(`[data-track-row][data-track-id="${trackId}"]`);
  const channels = row?.firstElementChild?.firstElementChild as HTMLElement;
  return getComputedStyle(channels).backgroundColor;
};
/** The background of a clip's box (header and body) in a row. */
const clipBackground = (trackId: string) => {
  const clip = document.querySelector(
    `[data-track-row][data-track-id="${trackId}"] [data-clip-container]`
  ) as HTMLElement;
  return getComputedStyle(clip).backgroundColor;
};
const warned = (warn: { mock: { calls: unknown[][] } }, text: string) =>
  warn.mock.calls.some((call) => String(call[0]).includes(text));

/** `#rrggbb` or `rgba(…)` as jsdom computes it. */
function computed(color: string): string {
  const probe = document.createElement('div');
  probe.style.backgroundColor = color;
  return probe.style.backgroundColor;
}

beforeEach(() => {
  // A 2D context whose every method does nothing: the grid draws in effects.
  const ctx = new Proxy(
    { canvas: null as unknown },
    {
      get: (target, key) =>
        key in target ? target[key as keyof typeof target] : () => ({ width: 0 }),
      set: () => true,
    }
  );
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    ctx as unknown as CanvasRenderingContext2D
  );
});

// jsdom lays nothing out: the scroll area gets the width the viewport starts from.
beforeEach(() => giveScrollAreasAWidth());

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  resetPartWarnings();
  seen.grids.length = 0;
  seen.channelModes.clear();
  controls = null;
});

describe('<WaveformGrid />', () => {
  it('is exported from the package', () => {
    expect(typeof api.WaveformGrid).toBe('function');
  });

  it('draws no grid without the marker', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks />
      </WaveformRoot>
    ));
    expect(document.querySelector('[data-track-row]')).not.toBeNull();
    expect(grid()).toBeNull();
    expect(seen.grids).toEqual([]);
  });

  it('draws the grid with <WaveformGrid /> in time mode, without a BeatsAndBarsProvider', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks>
          <WaveformGrid />
        </WaveformTracks>
      </WaveformRoot>
    ));
    expect(grid()).not.toBeNull();
    // The first child of the tracks area, under the rows.
    expect(tracksLayout().firstElementChild).toBe(grid());
    const last = seen.grids[seen.grids.length - 1];
    expect(last.height).toBe(parseInt(tracksLayout().style.height, 10));
    expect(last.height).toBeGreaterThan(0);
    // As wide as the rows (`Track` is given the timeline's width).
    const row = document.querySelector('[data-track-row]')!.firstElementChild as HTMLElement;
    expect(last.width).toBe(parseInt(row.style.width, 10));
    expect(last.width).toBeGreaterThan(0);
    expect(last.durationMs).toBeGreaterThan(0);
  });

  it('draws no grid in beats mode without a tempo, and rows keep their background', async () => {
    await mountMultitrack(() => (
      <BeatsAndBarsProvider bpm={0} timeSignature={[4, 4]} scaleMode="beats">
        <WaveformRoot>
          <WaveformTracks>
            <WaveformGrid />
          </WaveformTracks>
        </WaveformRoot>
      </BeatsAndBarsProvider>
    ));
    expect(grid()).toBeNull();
    expect(rowBackground('t1')).toBe(computed('#ffffff'));
  });

  it('rows are transparent only while the grid is drawn', async () => {
    // An audio row, a spectrogram row and a MIDI row.
    const tracks = [
      audioTrack('t1'),
      { ...audioTrack('s1'), renderMode: 'spectrogram' as const },
      midiTrack('m1'),
    ];
    const spectrogram = {
      spectrogramConfig: {},
      setTrackRenderMode: () => {},
      setTrackSpectrogramConfig: () => {},
      registerSpectrogramCanvas: () => {},
      unregisterSpectrogramCanvas: () => {},
      getColorMap: () => new Uint8Array(0),
      getFrequencyScale: () => (f: number) => f,
    } as unknown as SpectrogramIntegration;
    const view = (withGrid: boolean) => () => (
      <SpectrogramIntegrationContext value={spectrogram}>
        <WaveformRoot>
          <WaveformTracks>{withGrid ? <WaveformGrid /> : null}</WaveformTracks>
        </WaveformRoot>
      </SpectrogramIntegrationContext>
    );
    await mountMultitrack(view(true), tracks);
    // The row is drawn as a spectrogram.
    expect(seen.channelModes.get('s1-clip')).toBe('spectrogram');
    expect(rowBackground('t1')).toBe(TRANSPARENT);
    expect(rowBackground('s1')).toBe(TRANSPARENT);
    expect(rowBackground('m1')).toBe(TRANSPARENT);
    // The clips stay solid over the grid, in the colour the row had.
    const audioColor = computed(String(defaultTheme.waveOutlineColor));
    const midiColor = computed(defaultTheme.pianoRollBackgroundColor);
    expect(audioColor).not.toBe(TRANSPARENT);
    expect(clipBackground('t1')).toBe(audioColor);
    expect(clipBackground('s1')).toBe(audioColor);
    expect(clipBackground('m1')).toBe(midiColor);
    cleanup();

    await mountMultitrack(view(false), tracks);
    expect(rowBackground('t1')).toBe(computed(String(defaultTheme.waveOutlineColor)));
    expect(rowBackground('s1')).toBe(computed(String(defaultTheme.waveOutlineColor)));
    expect(rowBackground('m1')).toBe(computed(defaultTheme.pianoRollBackgroundColor));
    // Without the grid a clip box has no background of its own, as before.
    expect(clipBackground('t1')).toBe(TRANSPARENT);
    expect(clipBackground('s1')).toBe(TRANSPARENT);
    expect(clipBackground('m1')).toBe(TRANSPARENT);
  });

  it('a selected row takes gridSelectedTrackBackground while the grid is drawn', async () => {
    await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks>
          <WaveformGrid />
        </WaveformTracks>
      </WaveformRoot>
    ));
    const tint = computed(defaultTheme.gridSelectedTrackBackground!);
    await act(async () => controls!.setSelectedTrackId('t1'));
    // A selected row's clip keeps the look it has without the grid.
    const selectedClip = computed(defaultTheme.selectedTrackBackground);
    const clip = computed(String(defaultTheme.waveOutlineColor));
    expect(rowBackground('t1')).toBe(tint);
    expect(rowBackground('t2')).toBe(TRANSPARENT);
    expect(clipBackground('t1')).toBe(selectedClip);
    expect(clipBackground('t2')).toBe(clip);

    await act(async () => controls!.setSelectedTrackId('t2'));
    expect(rowBackground('t1')).toBe(TRANSPARENT);
    expect(rowBackground('t2')).toBe(tint);
    expect(clipBackground('t1')).toBe(clip);
    expect(clipBackground('t2')).toBe(selectedClip);
  });

  // #1191: the row beside a selected MIDI clip looks like the clip.
  it.each([
    ['the default theme', undefined],
    [
      'a theme with the keys undefined',
      { pianoRollSelectedBackgroundColor: undefined, gridSelectedTrackBackground: undefined },
    ],
    ['a theme with the key empty', { pianoRollSelectedBackgroundColor: '' }],
  ])(
    "a selected MIDI row takes the selected piano roll's background, and so does its clip over the grid (%s)",
    async (_name, theme) => {
      const selected = computed(defaultTheme.pianoRollSelectedBackgroundColor!);
      const unselected = computed(defaultTheme.pianoRollBackgroundColor);
      const view = (withGrid: boolean) => () => (
        <WaveformRoot>
          <WaveformTracks>{withGrid ? <WaveformGrid /> : null}</WaveformTracks>
        </WaveformRoot>
      );
      /** The clip's own background layer, under its notes. */
      const rollBackground = () => {
        const notes = document.querySelector('[data-track-id="m1"] [data-piano-roll]')!;
        const layer = notes.parentElement!.previousElementSibling as HTMLElement;
        return layer.style.background;
      };
      await mountMultitrack(view(false), TRACKS, theme);
      expect([rowBackground('m1'), rollBackground()]).toEqual([unselected, unselected]);
      await act(async () => controls!.setSelectedTrackId('m1'));
      expect([rowBackground('m1'), rollBackground()]).toEqual([selected, selected]);
      cleanup();

      await mountMultitrack(view(true), TRACKS, theme);
      await act(async () => controls!.setSelectedTrackId('m1'));
      expect(rowBackground('m1')).toBe(computed(defaultTheme.gridSelectedTrackBackground!));
      expect(clipBackground('m1')).toBe(selected);
    }
  );

  it("the live take's clip box is solid over the grid, and unset without it", async () => {
    // One snapshot object: a new one per call would re-render without end.
    const snapshot = { duration: 2, peaks: [new Int16Array(2000).fill(100)] };
    const recording: WaveformRecordingState = {
      isRecording: true,
      trackId: 't1',
      startSample: 0,
      progress: {
        subscribe: () => () => {},
        getSnapshot: () => snapshot,
      } as unknown as WaveformRecordingState['progress'],
      bits: 16,
    };
    /** The take is drawn after the track's own clip: the row's last clip box. */
    const takeBackground = () => {
      const boxes = document.querySelectorAll(
        '[data-track-row][data-track-id="t1"] [data-clip-container]'
      );
      expect(boxes).toHaveLength(2);
      return getComputedStyle(boxes[1] as HTMLElement).backgroundColor;
    };
    const view = (withGrid: boolean) => () => (
      <WaveformRoot>
        <WaveformTracks>
          {withGrid ? <WaveformGrid /> : null}
          <WaveformRecordingPreview recordingState={recording} />
        </WaveformTracks>
      </WaveformRoot>
    );
    await mountMultitrack(view(true));
    expect(rowBackground('t1')).toBe(TRANSPARENT);
    expect(takeBackground()).toBe(computed(String(defaultTheme.waveOutlineColor)));
    cleanup();

    await mountMultitrack(view(false));
    expect(takeBackground()).toBe(TRANSPARENT);
  });

  it('switching scaleMode redraws the grid and keeps the rows transparent', async () => {
    let scaleMode: 'beats' | 'temporal' = 'beats';
    const { rerender } = await mountMultitrack(() => (
      <BeatsAndBarsProvider bpm={120} timeSignature={[4, 4]} scaleMode={scaleMode}>
        <WaveformRoot>
          <WaveformTracks>
            <WaveformGrid />
          </WaveformTracks>
        </WaveformRoot>
      </BeatsAndBarsProvider>
    ));
    expect(grid()).not.toBeNull();
    expect(rowBackground('t1')).toBe(TRANSPARENT);
    const before = seen.grids.length;

    scaleMode = 'temporal';
    await act(async () => rerender());
    expect(grid()).not.toBeNull();
    expect(seen.grids.length).toBeGreaterThan(before);
    expect(rowBackground('t1')).toBe(TRANSPARENT);

    scaleMode = 'beats';
    await act(async () => rerender());
    expect(grid()).not.toBeNull();
    expect(rowBackground('t1')).toBe(TRANSPARENT);
  });

  it('warns and draws nothing under MediaElementProvider', async () => {
    const { warn } = await mountMediaElement(() => (
      <MediaElementWaveformRoot>
        <WaveformTracks>
          <WaveformGrid />
        </WaveformTracks>
      </MediaElementWaveformRoot>
    ));
    expect(document.querySelector('[data-track-row]')).not.toBeNull();
    expect(grid()).toBeNull();
    expect(warned(warn, MEDIA_ELEMENT_WARNING)).toBe(true);
    // The row keeps its background (the player's one row is the selected one).
    const id = document.querySelector('[data-track-row]')!.getAttribute('data-track-id')!;
    expect(rowBackground(id)).toBe(computed(defaultTheme.selectedTrackBackground));
  });

  it('gives no MediaElement warning under WebAudioProvider', async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks>
          <WaveformGrid />
        </WaveformTracks>
      </WaveformRoot>
    ));
    expect(warned(warn, 'MediaElementProvider')).toBe(false);
  });

  it('warns when <WaveformGrid /> is rendered outside <WaveformTracks>', async () => {
    const { warn } = await mountMultitrack(() => (
      <WaveformRoot>
        <WaveformTracks />
        <WaveformGrid />
      </WaveformRoot>
    ));
    expect(warned(warn, '<WaveformGrid> does nothing here')).toBe(true);
    expect(grid()).toBeNull();
  });

  describe('an empty view has an empty tracks area emptyTracksHeight tall, grid or not', () => {
    const emptyView =
      (options: Record<string, unknown>, withGrid = false) =>
      () => (
        <WaveformViewOptions {...options}>
          <WaveformRoot>
            <WaveformTracks>{withGrid ? <WaveformGrid /> : null}</WaveformTracks>
          </WaveformRoot>
        </WaveformViewOptions>
      );

    it('200 by default', async () => {
      await mountMultitrack(emptyView({}), []);
      expect(tracksLayout().style.height).toBe('200px');
    });

    it('0 and 120 when given', async () => {
      await mountMultitrack(emptyView({ emptyTracksHeight: 0 }), []);
      expect(tracksLayout().style.height).toBe('0px');
      cleanup();
      await mountMultitrack(emptyView({ emptyTracksHeight: 120 }), []);
      expect(tracksLayout().style.height).toBe('120px');
    });

    it('inherited from an outer <WaveformViewOptions>', async () => {
      await mountMultitrack(
        () => (
          <WaveformViewOptions emptyTracksHeight={120}>
            <WaveformViewOptions waveHeight={50}>
              <WaveformRoot>
                <WaveformTracks />
              </WaveformRoot>
            </WaveformViewOptions>
          </WaveformViewOptions>
        ),
        []
      );
      expect(tracksLayout().style.height).toBe('120px');
    });

    it('the grid is as tall as the empty area', async () => {
      await mountMultitrack(emptyView({}, true), []);
      expect(grid()).not.toBeNull();
      expect(seen.grids[seen.grids.length - 1].height).toBe(200);
    });

    it('a value that cannot be drawn warns and is 200', async () => {
      const first = await mountMultitrack(emptyView({ emptyTracksHeight: -1 }), []);
      expect(tracksLayout().style.height).toBe('200px');
      expect(
        warned(
          first.warn,
          '<WaveformViewOptions emptyTracksHeight> must be whole pixels from 0 to 2147483647: -1 is replaced by 200.'
        )
      ).toBe(true);
      cleanup();
      const second = await mountMultitrack(emptyView({ emptyTracksHeight: 'abc' }), []);
      expect(tracksLayout().style.height).toBe('200px');
      expect(
        warned(second.warn, '<WaveformViewOptions emptyTracksHeight> must be whole pixels')
      ).toBe(true);
    });

    it('a view with tracks is as tall as its rows', async () => {
      await mountMultitrack(emptyView({ emptyTracksHeight: 120 }));
      // Three rows of one channel each.
      expect(tracksLayout().style.height).toBe(`${3 * DEFAULT_WAVE_HEIGHT}px`);
    });
  });

  it('no ready-made composition draws a grid', async () => {
    await mountMultitrack(() => <Waveform />);
    expect(document.querySelector('[data-track-row]')).not.toBeNull();
    expect(grid()).toBeNull();
    cleanup();
    await mountMultitrack(() => <WaveformEditor />);
    expect(document.querySelector('[data-track-row]')).not.toBeNull();
    expect(grid()).toBeNull();
  });
});
