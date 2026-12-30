// @vitest-environment jsdom
//
// What the two React providers say to a screen reader (#482): the regions are
// in the page before a message, each message is an element that is added, and
// nothing is left behind. The words and the timing are core's
// (`announcer.test.ts`), what an arrangement says is the engine's
// (`announceArrangement.test.ts`).
import { mountMediaElement, mountWebAudio, probe, ready } from './helpers/annotationPlayers';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { renderToString } from 'react-dom/server';
import { createTrack } from '@waveform-playlist/core';
import type { AnnouncementText } from '@waveform-playlist/core';
import type { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import WaveformData from 'waveform-data';
import {
  recordingAdapter,
  renderWithArrangement,
  testArrangement,
  TestProvider,
} from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import { useAnnounce, usePlaybackControls } from '../contexts/providerContexts';
import { useExportWav } from '../hooks/useExportWav';

const regions = (root: ParentNode = document) =>
  [...root.querySelectorAll('[data-announcements] > div')] as HTMLElement[];
const said = (root?: ParentNode) =>
  regions(root).map((r) => [...r.children].map((c) => c.textContent));
const pause = (ms = 220) => act(async () => new Promise((resolve) => setTimeout(resolve, ms)));

let announce: ReturnType<typeof useAnnounce>;
let exporter: ReturnType<typeof useExportWav>;
const Probe: React.FC = () => {
  announce = useAnnounce();
  exporter = useExportWav();
  return null;
};

let controls: ReturnType<typeof usePlaybackControls>;
const PlayProbe: React.FC = () => {
  controls = usePlaybackControls();
  return null;
};

beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const track = (id: string) => ({ ...createTrack({ name: id, clips: [] }), id });

describe('the live regions of a provider', () => {
  it('are in the first render, empty, a polite and an assertive one', () => {
    renderWithArrangement([track('A')]);
    expect(regions().map((r) => r.getAttribute('aria-live'))).toEqual(['polite', 'assertive']);
    // Only what is added is read, not the messages still there from before.
    expect(regions().map((r) => r.getAttribute('aria-atomic'))).toEqual(['false', 'false']);
    expect(said()).toEqual([[], []]);
  });

  it('are in the page a server renders, empty', () => {
    const page = document.createElement('div');
    page.innerHTML = renderToString(<TestProvider tracks={[track('A')]} />);
    expect(said(page)).toEqual([[], []]);
  });

  it('stay the same elements when a message comes', async () => {
    const { arrangement } = renderWithArrangement([track('A')]);
    const before = regions();
    act(() => arrangement.removeTrack('A'));
    expect(said()).toEqual([[], []]);
    await pause();
    expect(regions()).toEqual(before);
    expect(said()).toEqual([['Track A removed'], []]);
  });

  it('say each thing once under StrictMode', async () => {
    const { arrangement } = renderWithArrangement([track('A')], { wrapper: StrictMode });
    act(() => arrangement.removeTrack('A'));
    await pause();
    expect(said()).toEqual([['Track A removed'], []]);
  });

  it('stop following an arrangement whose provider is gone', async () => {
    const view = renderWithArrangement([track('A')]);
    await pause();
    const { arrangement } = view;
    const read = vi.spyOn(arrangement, 'getTracks');
    view.unmount();
    read.mockClear();
    arrangement.removeTrack('A');
    expect(read).not.toHaveBeenCalled();
  });

  it('are the own ones of each provider on a page', async () => {
    const first = renderWithArrangement([track('A')]);
    renderWithArrangement([track('B')]);
    act(() => first.arrangement.removeTrack('A'));
    await pause();
    expect(said()).toEqual([['Track A removed'], [], [], []]);
  });

  it('say nothing of an engine that is built again, and go on after it', async () => {
    const view = renderWithArrangement([track('A')]);
    await pause();
    const next = recordingAdapter();
    view.update({ createAdapter: () => next });
    await pause();
    expect(said()).toEqual([[], []]);
    act(() => view.arrangement.removeTrack('A'));
    await pause();
    expect(said()).toEqual([['Track A removed'], []]);
  });

  it('say nothing of an engine that could not be built, nor of a play without one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    const view = renderWithArrangement([track('A')], { children: <PlayProbe />, onError });
    await pause();
    const broken = Object.assign(recordingAdapter(), {
      setTracks: () => {
        throw new Error('no tracks');
      },
    });
    view.update({ createAdapter: () => broken });
    await pause();
    expect(onError).toHaveBeenCalledTimes(1);
    await act(async () => {
      await Promise.race([controls.play(0), Promise.resolve()]);
    });
    await pause();
    expect(said()).toEqual([[], []]);
    act(() => view.arrangement.removeTrack('A'));
    await pause();
    expect(said()).toEqual([['Track A removed'], []]);
  });

  it('stay for another arrangement, with what the app announces as it hands it in', async () => {
    const view = renderWithArrangement([track('A')], { children: <Probe /> });
    await pause();
    const before = regions();
    act(() => {
      view.arrangement.removeTrack('A');
      announce('Opened B');
      view.update({ arrangement: testArrangement([track('B')]) });
    });
    await pause();
    expect(regions()).toEqual(before);
    expect(said()).toEqual([['Opened B'], []]);
  });

  it.each(['playing', 'paused', 'stopped'] as const)(
    'say nothing of playback for another arrangement while %s, but a stop from before it',
    async (phase) => {
      const next = testArrangement([track('B')]);
      const tree = (arrangement?: typeof next) => (
        <TestProvider tracks={arrangement ? undefined : [track('A')]} arrangement={arrangement}>
          <PlayProbe />
          <Probe />
        </TestProvider>
      );
      const view = render(tree());
      await pause();
      await act(async () => controls.play(3));
      if (phase !== 'playing') act(() => controls.pause());
      await pause();
      const before = said()[0].length;
      act(() => {
        if (phase === 'stopped') controls.stop();
        announce('Opened B');
        view.rerender(tree(next));
      });
      await pause();
      expect(said()[0].slice(before)).toEqual(
        phase === 'stopped' ? ['Stopped at 3 seconds', 'Opened B'] : ['Opened B']
      );
    }
  );

  it('render none of the components below for a message', async () => {
    let renders = 0;
    const Counted: React.FC = () => {
      announce = useAnnounce();
      renders++;
      return null;
    };
    renderWithArrangement([track('A')], { children: <Counted /> });
    await pause();
    const before = renders;
    act(() => announce('Hello'));
    await pause();
    expect(said()).toEqual([['Hello'], []]);
    expect(renders).toBe(before);
  });
});

describe('useAnnounce and announcementText', () => {
  it('says a message of the app, twice when asked twice, and an assertive one apart', async () => {
    renderWithArrangement([], { children: <Probe /> });
    const first = announce;
    act(() => announce('Saved'));
    await pause();
    act(() => announce('Saved'));
    act(() => announce('Upload failed', { assertive: true }));
    await pause(400);
    expect(said()).toEqual([['Saved', 'Saved\u00a0'], ['Upload failed']]);
    expect(announce).toBe(first);
  });

  it('throws outside a provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Outside: React.FC = () => {
      useAnnounce();
      return null;
    };
    expect(() => render(<Outside />)).toThrow(/useAnnounce must be used within/);
  });

  it('reads the texts of the latest render, and silences with an empty one', async () => {
    const say = (word: string): Partial<AnnouncementText> => ({
      trackRemoved: ({ track: name }) => (word ? `${word}: ${name}` : ''),
    });
    const view = renderWithArrangement([track('A'), track('B')], { announcementText: say('One') });
    view.update({ announcementText: say('Zwei') });
    act(() => view.arrangement.removeTrack('A'));
    await pause();
    expect(said()).toEqual([['Zwei: A'], []]);
    view.update({ announcementText: say('') });
    act(() => view.arrangement.removeTrack('B'));
    await pause();
    expect(said()).toEqual([['Zwei: A'], []]);
  });

  it('warns once of a text function that throws, and says the English text', async () => {
    const view = renderWithArrangement([track('A'), track('B')], {
      announcementText: {
        trackRemoved: () => {
          throw new Error('bad');
        },
      },
    });
    act(() => view.arrangement.removeTrack('A'));
    act(() => view.arrangement.removeTrack('B'));
    await pause();
    expect(said()).toEqual([['Track A removed', 'Track B removed'], []]);
    const warnings = vi
      .mocked(console.warn)
      .mock.calls.filter(([m]) => String(m).includes('announcementText.trackRemoved'));
    expect(warnings).toHaveLength(1);
  });
});

describe('an export', () => {
  it('that fails interrupts', async () => {
    renderWithArrangement([], { children: <Probe /> });
    await act(async () => {
      await expect(exporter.exportWav([], [])).rejects.toThrow('No tracks to export');
    });
    await pause();
    expect(said()).toEqual([[], ['Export failed: No tracks to export']]);
  });
});

describe.each([
  ['WebAudioProvider', () => mountWebAudio()],
  ['MediaElementProvider', mountMediaElement],
])('%s: playback', (_name, mount) => {
  it('says where a pause and a stop left the cursor, and nothing of a play', async () => {
    mount();
    await ready();
    await pause();
    const before = said()[0].length;
    await act(async () => probe.controls.play(3));
    await pause();
    expect(said()[0].slice(before)).toEqual([]);
    await act(async () => probe.controls.pause());
    await pause();
    expect(said()[0].slice(before)).toEqual(['Paused at 3 seconds']);
    await act(async () => probe.controls.stop());
    await pause();
    expect(said()[0][before + 1]).toMatch(/^Stopped at /);
  });
});

it('WebAudioProvider says nothing of a play the engine failed to start', async () => {
  mountWebAudio((adapter) => {
    adapter.play = () => {
      throw new Error('no output');
    };
  });
  await ready();
  await pause();
  const before = said()[0].length;
  await act(async () => probe.controls.play(3));
  await pause();
  expect(said()[0].slice(before)).toEqual([]);
});

describe('MediaElementProvider: the audio', () => {
  type Listener = (detail?: unknown) => void;
  const data = WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: 48000,
    samples_per_pixel: 4800,
    bits: 8,
    length: 10,
    data: new Array(20).fill(0),
  });

  function mount() {
    const players: Array<Map<string, Listener>> = [];
    let isRefused = false;
    const createPlayout = () => {
      if (isRefused) throw new Error('no player');
      const listeners = new Map<string, Listener>();
      players.push(listeners);
      const nothing = () => {};
      return {
        on: (event: string, listener: Listener) => listeners.set(event, listener),
        addTrack: nothing,
        off: nothing,
        play: nothing,
        pause: nothing,
        stop: nothing,
        seekTo: nothing,
        setPlaybackRate: nothing,
        setOnPlaybackComplete: nothing,
        getTrack: () => undefined,
        getCurrentTime: () => 0,
        dispose: nothing,
      } as unknown as MediaElementPlayout;
    };
    const ui = (source: string, name = 'Talk') => (
      <MediaElementProvider
        track={{ source, waveformData: data, name }}
        createPlayout={createPlayout}
      >
        <PlayProbe />
      </MediaElementProvider>
    );
    const view = render(ui('a.mp3'));
    const refuseNext = () => {
      isRefused = true;
    };
    const emit = async (event: string, ms?: number) => {
      await act(async () => {});
      act(() => players[players.length - 1].get(event)?.(null));
      await pause(ms);
    };
    return {
      emit,
      refuseNext,
      show: (source: string, name?: string) => view.rerender(ui(source, name)),
    };
  }

  it('says once that it has loaded, not for each player of it', async () => {
    const { emit, show } = mount();
    await emit('loadedmetadata');
    expect(said()).toEqual([['Talk loaded'], []]);
    show('a.mp3', 'Talk 2');
    await emit('loadedmetadata');
    expect(said()).toEqual([['Talk loaded'], []]);
    show('b.mp3', 'Next');
    await emit('loadedmetadata');
    expect(said()).toEqual([['Talk loaded', 'Next loaded'], []]);
  });

  it.each([
    ['loadedmetadata', ['Next loaded'], []],
    ['error', [], ['Next could not be loaded']],
  ])('names the audio that %s was about, also when the next is there', async (event, ...want) => {
    const { emit, show } = mount();
    // The new audio and its name, in one render.
    show('b.mp3', 'Next');
    await emit(event, 0);
    show('c.mp3', 'After next');
    await pause();
    expect(said()).toEqual(want);
  });

  it.each(['playing', 'paused', 'stopped'] as const)(
    'says nothing of playback for new audio while %s, but a stop from before it',
    async (phase) => {
      const { emit, show } = mount();
      await emit('loadedmetadata');
      await act(async () => controls.play(3));
      if (phase !== 'playing') act(() => controls.pause());
      await pause();
      const before = said()[0].length;
      act(() => {
        if (phase === 'stopped') controls.stop();
        show('b.mp3', 'Next');
      });
      await emit('loadedmetadata');
      expect(said()[0].slice(before)).toEqual(
        phase === 'stopped' ? ['Stopped at 3 seconds', 'Next loaded'] : ['Next loaded']
      );
      // The next stop is the user's again.
      await act(async () => controls.play(2));
      act(() => controls.stop());
      await pause();
      expect(said()[0].slice(-1)[0]).toBe('Stopped at 2 seconds');
    }
  );

  it('interrupts when it could not be loaded', async () => {
    const { emit } = mount();
    await emit('error');
    expect(said()).toEqual([[], ['Talk could not be loaded']]);
  });

  it('interrupts when its player could not be made, and says it when it loads after all', async () => {
    const { emit, refuseNext, show } = mount();
    await emit('loadedmetadata');
    await emit('error');
    show('a.mp3', 'Talk 2');
    await emit('loadedmetadata');
    expect(said()).toEqual([['Talk loaded', 'Talk 2 loaded'], ['Talk could not be loaded']]);
    refuseNext();
    show('b.mp3', 'Next');
    await pause();
    expect(said()[1]).toEqual(['Talk could not be loaded', 'Next could not be loaded']);
  });
});
