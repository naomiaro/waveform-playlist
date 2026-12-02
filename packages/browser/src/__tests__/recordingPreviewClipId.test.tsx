// @vitest-environment jsdom
//
// #934: the recording preview is drawn by `Clip`, which registers three
// draggables under ids built from the track id and the clip id. Its clip id
// was the literal `recording-preview`: a real clip with that id on the track
// being recorded into lost its draggables to the preview's disabled ones, and
// had none left once the preview was gone. The preview's id now comes from
// `useId()`. Read back from the REAL dnd-kit registry.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import React from 'react';
import { DragDropProvider } from '@dnd-kit/react';
import { DragDropManager } from '@dnd-kit/dom';
import { createValueSource, type AudioClip, type ClipTrack } from '@waveform-playlist/core';
import { TestProvider, recordingAdapter } from './helpers/arrangementProvider';
import { useTimeline } from '../contexts/providerContexts';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';
import { ComposedWaveform } from './testCompositions';
import type { WaveformRecordingState } from '../components/visualizationLayout';

if (typeof globalThis.requestAnimationFrame === 'undefined') {
  globalThis.requestAnimationFrame = (cb: FrameRequestCallback) =>
    setTimeout(() => cb(performance.now()), 16) as unknown as number;
  globalThis.cancelAnimationFrame = (id: number) => clearTimeout(id);
}

const SAMPLE_RATE = 48000;

function makeClip(id: string): AudioClip {
  return {
    id,
    startSample: 0,
    durationSamples: SAMPLE_RATE,
    offsetSamples: 0,
    sampleRate: SAMPLE_RATE,
    sourceDurationSamples: SAMPLE_RATE * 2,
    gain: 1,
  } as AudioClip;
}

function makeTrack(id: string, clips: AudioClip[]): ClipTrack {
  return { id, name: id, clips, muted: false, soloed: false, volume: 1, pan: 0 } as ClipTrack;
}

let isReady = false;
const Probe: React.FC = () => {
  isReady = useTimeline().isReady;
  return null;
};

/** The take: half a second of peaks, so the preview is drawn. */
function recording(isRecording: boolean): WaveformRecordingState {
  const { source } = createValueSource({
    duration: 0.5,
    peaks: [new Int16Array(40).fill(100)],
  });
  return {
    isRecording,
    trackId: 't1',
    startSample: SAMPLE_RATE * 2,
    progress: source,
    bits: 16,
    latencyOffset: 0,
  };
}

async function mount(clipId: string) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  const manager = new DragDropManager();
  const adapter = recordingAdapter(SAMPLE_RATE);
  const tree = (state: WaveformRecordingState) => (
    <DragDropProvider manager={manager}>
      <TestProvider
        tracks={[makeTrack('t1', [makeClip(clipId)])]}
        sampleRate={SAMPLE_RATE}
        createAdapter={() => adapter}
      >
        <Probe />
        <ClipInteractionOptions enabled>
          <ComposedWaveform showClipHeaders recordingState={state} />
        </ClipInteractionOptions>
      </TestProvider>
    </DragDropProvider>
  );
  const view = render(tree(recording(true)));
  await waitFor(() => expect(isReady).toBe(true));
  await act(async () => {});
  /** `id enabled|disabled`, of every draggable whose id names `clipId`. */
  const draggablesOfClip = () =>
    [...manager.registry.draggables]
      .filter((d) => String(d.id).endsWith('/' + encodeURIComponent(clipId)))
      .map((d) => `${String(d.id)} ${d.disabled ? 'disabled' : 'enabled'}`)
      .sort();
  const stopRecording = async () => {
    view.rerender(tree(recording(false)));
    await act(async () => {});
  };
  return { view, manager, errors, draggablesOfClip, stopRecording };
}

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  vi.restoreAllMocks();
});

describe('the recording preview and a clip with a look-alike id', () => {
  it('a real clip with the id `recording-preview` keeps its three draggables, during the take and after it', async () => {
    const { view, manager, draggablesOfClip, stopRecording } = await mount('recording-preview');
    const own = [
      'clip-boundary-left/t1/recording-preview enabled',
      'clip-boundary-right/t1/recording-preview enabled',
      'clip/t1/recording-preview enabled',
    ];
    // The clip and the preview are both drawn: two clips, six draggables.
    expect(view.container.querySelectorAll('[data-clip-container]')).toHaveLength(2);
    expect([...manager.registry.draggables]).toHaveLength(6);
    expect(draggablesOfClip()).toEqual(own);

    await stopRecording();
    expect(view.container.querySelectorAll('[data-clip-container]')).toHaveLength(1);
    expect(draggablesOfClip()).toEqual(own);
  });

  it('the preview puts no clip id in the DOM (its header and edges are not handles)', async () => {
    const { view } = await mount('a');
    expect(view.container.querySelectorAll('[data-clip-container]')).toHaveLength(2);
    const ids = [...view.container.querySelectorAll('[data-clip-id]')].map((el) =>
      el.getAttribute('data-clip-id')
    );
    // The real clip's header and its two edges.
    expect(ids).toEqual(['a', 'a', 'a']);
  });

  it('a clip whose id is `<trackId>-recording` shares no React key with the preview', async () => {
    const { view, errors } = await mount('t1-recording');
    expect(view.container.querySelectorAll('[data-clip-container]')).toHaveLength(2);
    const keyWarnings = errors.mock.calls.filter((call) => /same key/.test(String(call[0])));
    expect(keyWarnings).toEqual([]);
  });
});
