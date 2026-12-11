// @vitest-environment jsdom
//
// #740: the annotation list (`AnnotationList` since #686) renders at every annotation boundary during
// playback. What it hands to the list must keep its identity across that
// render, or every memoized row of the list renders again: the options object
// in particular is a dependency of a handler each row holds.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { TestProvider } from './helpers/arrangementProvider';
import { usePlaybackControls, useTimeline } from '../contexts/providerContexts';
import {
  AnnotationIntegrationContext,
  type AnnotationIntegration,
  type AnnotationTextIntegrationProps,
} from '../AnnotationIntegrationContext';
import { AnnotationList } from '../components/AnnotationList';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

const TRACKS: ClipTrack[] = [
  {
    kind: 'audio',
    id: 't1',
    name: 't1',
    clips: [
      {
        id: 'c1',
        start: 0,
        duration: 4,
        offset: 0,
      } as AudioClip,
    ],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ClipTrack,
];

const ANNOTATION_STORE = createAnnotationStore([
  { id: 'n1', start: 0, end: 1, lines: ['one'] },
  { id: 'n2', start: 1, end: 2, lines: ['two'] },
]);

// Where the fake adapter says playback is, for the provider's loop.
let adapterNow = 0;

function createFakeAdapter(): PlayoutAdapter {
  adapterNow = 0;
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
    seek(time: number) {
      adapterNow = time;
    },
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

let listProps: AnnotationTextIntegrationProps[] = [];

const FakeAnnotationText: React.FC<AnnotationTextIntegrationProps> = (props) => {
  listProps.push(props);
  return null;
};

const INTEGRATION = { AnnotationText: FakeAnnotationText } as unknown as AnnotationIntegration;

let probe: {
  controls: ReturnType<typeof usePlaybackControls>;
  data: ReturnType<typeof useTimeline>;
};

const ProbeChild: React.FC = () => {
  probe = {
    controls: usePlaybackControls(),
    data: useTimeline(),
  };
  return null;
};

async function mount() {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  listProps = [];
  const adapter = createFakeAdapter();
  const createAdapter = () => adapter;
  render(
    <AnnotationIntegrationContext value={INTEGRATION}>
      <TestProvider
        tracks={TRACKS}
        sampleRate={SAMPLE_RATE}
        createAdapter={createAdapter}
        annotationStore={ANNOTATION_STORE}
      >
        <ProbeChild />
        <AnnotationList />
      </TestProvider>
    </AnnotationIntegrationContext>
  );
  await waitFor(() => expect(probe.data.isReady).toBe(true));
  await act(async () => {});
}

const last = () => listProps[listProps.length - 1];

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('AnnotationList under WebAudioProvider (#740)', () => {
  it('an active-annotation change reaches the list and changes nothing else it is given', async () => {
    await mount();
    const before = last();

    await act(async () => {
      probe.controls.setActiveAnnotationId('n2');
    });

    const after = last();
    expect(after).not.toBe(before);
    expect(after.activeAnnotationId).toBe('n2');
    // The union of keys: a prop that was dropped counts as changed too.
    const keys = Array.from(
      new Set([...Object.keys(before), ...Object.keys(after)])
    ) as (keyof AnnotationTextIntegrationProps)[];
    const changed = keys.filter((key) => after[key] !== before[key]);
    // The selected row is the grid's Tab stop (#723).
    expect(changed).toEqual(['activeAnnotationId', 'tabStopId']);
  });

  // #1080: this is the change that happens at every annotation boundary.
  it('playback entering an annotation reaches the list and changes nothing else it is given', async () => {
    await mount();
    const before = last();

    await act(async () => {
      await probe.controls.play(0.5);
    });
    adapterNow = 0.5;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 60));
    });

    const after = last();
    expect(after.playingAnnotationId).toBe('n1');
    const keys = Array.from(
      new Set([...Object.keys(before), ...Object.keys(after)])
    ) as (keyof AnnotationTextIntegrationProps)[];
    expect(keys.filter((key) => after[key] !== before[key])).toEqual(['playingAnnotationId']);
  });

  it('the options follow link endpoints and continuous play', async () => {
    await mount();
    expect(last().annotationListConfig).toEqual({ linkEndpoints: false, continuousPlay: false });
    const before = last().annotationListConfig;

    await act(async () => {
      probe.controls.setLinkEndpoints(true);
    });
    expect(last().annotationListConfig).toEqual({ linkEndpoints: true, continuousPlay: false });
    expect(last().annotationListConfig).not.toBe(before);

    await act(async () => {
      probe.controls.setContinuousPlay(true);
    });
    expect(last().annotationListConfig).toEqual({ linkEndpoints: true, continuousPlay: true });
  });
});
