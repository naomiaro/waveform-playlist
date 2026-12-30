// @vitest-environment jsdom
//
// The time readout and the playing mark show what is heard, as the playhead
// does and as <daw-editor> does. An adapter that schedules ahead (Tone.js) is
// `lookAhead` seconds in front of the sound; a play's end and the place a pause
// leaves the cursor at are still the adapter's own position.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, it, expect } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore } from '@waveform-playlist/core';
import type { ClipTrack } from '@waveform-playlist/core';
import { recordingAdapter, testArrangement, TestProvider } from './helpers/arrangementProvider';
import type { RecordingAdapter } from './helpers/arrangementProvider';
import { installManualFrames, LIST, plays, runFrame } from './helpers/annotationPlayers';
import { AudioPosition } from '../components/ContextualControls';
import {
  useActiveAnnotation,
  useEditorControls,
  useIsPlaying,
  usePlaybackControls,
} from '../contexts/providerContexts';

installManualFrames();

const TRACK = {
  kind: 'audio',
  id: 't',
  name: 't',
  clips: [{ id: 'c', start: 0, duration: 20, offset: 0 }],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
} as unknown as ClipTrack;

let probe: {
  canPlay: boolean;
  isPlaying: boolean;
  mark: string | null;
  controls: ReturnType<typeof usePlaybackControls>;
};
const Probe: React.FC = () => {
  const { canPlay, isPlaying } = useIsPlaying();
  probe = {
    canPlay,
    isPlaying,
    mark: useActiveAnnotation().playingAnnotationId,
    controls: usePlaybackControls(),
  };
  return null;
};
let loop: ReturnType<typeof useEditorControls>;
const LoopProbe: React.FC = () => {
  loop = useEditorControls();
  return null;
};

/** The readout in seconds (`hh:mm:ss.sss`). */
const readout = () =>
  screen
    .getByRole('timer')
    .textContent!.split(':')
    .reduce((sum, part) => sum * 60 + Number(part), 0);
const store = createAnnotationStore(LIST);

function tree(adapter: RecordingAdapter, readoutName = 'Audio position') {
  return (
    <TestProvider
      arrangement={arrangement}
      sampleRate={48000}
      createAdapter={createAdapterOf(adapter)}
      annotationStore={store}
    >
      <Probe />
      <LoopProbe />
      <AudioPosition aria-label={readoutName} />
    </TestProvider>
  );
}
const arrangement = testArrangement([TRACK]);
const factories = new Map<RecordingAdapter, () => RecordingAdapter>();
const createAdapterOf = (adapter: RecordingAdapter) => {
  const factory = factories.get(adapter) ?? (() => adapter);
  factories.set(adapter, factory);
  return factory;
};

/** `a` is 2 to 6 and `b` 10 to 12; the adapter is 0.1 s in front of the sound. */
async function mount() {
  const adapter = recordingAdapter();
  Object.assign(adapter, { lookAhead: 0.1 });
  const view = render(tree(adapter));
  await act(async () => {});
  expect(probe.canPlay).toBe(true);
  /** The clock and the position go on together. */
  const goTo = async (seconds: number, elapsed = 0) => {
    (adapter.audioContext as { currentTime: number }).currentTime += elapsed;
    adapter.setTime(seconds);
    await runFrame();
  };
  return { adapter, goTo, view };
}

describe('WebAudioProvider shows the heard position', () => {
  it('the readout: held at the start until it is heard, then behind the adapter', async () => {
    const { adapter, goTo, view } = await mount();
    await act(async () => probe.controls.play(1));
    await goTo(1.05);
    expect(readout()).toBeCloseTo(1, 3);
    await goTo(1.9);
    expect(readout()).toBeCloseTo(1.8, 3);
    // Drawn again by React during the play, not only by a frame.
    view.rerender(tree(adapter, 'Position'));
    expect(readout()).toBeCloseTo(1.8, 3);
  });

  it('a pause and a stop: the readout is where the cursor is', async () => {
    const { adapter, goTo } = await mount();
    await act(async () => probe.controls.play(1));
    await goTo(3);
    expect(readout()).toBeCloseTo(2.9, 3);
    await act(async () => probe.controls.pause());
    expect(readout()).toBeCloseTo(3, 3); // where Play goes on
    await act(async () => probe.controls.play());
    expect(plays(adapter)[1][0]).toBe(3);
    await runFrame();
    expect(readout()).toBeCloseTo(3, 3); // no step back when it goes on
    await act(async () => probe.controls.stop());
    expect(readout()).toBeCloseTo(3, 3);
  });

  it('the playing mark: on an annotation once it is heard', async () => {
    const { goTo } = await mount();
    await act(async () => probe.controls.play(1));
    await goTo(2.05);
    expect(probe.mark).toBeNull();
    await goTo(2.15);
    expect(probe.mark).toBe('a');
    await goTo(6.05);
    expect(probe.mark).toBe('a');
    await goTo(6.15);
    expect(probe.mark).toBeNull();
  });

  it('at a loop wrap both stay at the end of the loop until it is heard', async () => {
    const { goTo } = await mount();
    await act(async () => {
      loop.setLoopRegion(1, 6);
      loop.setLoopEnabled(true);
    });
    await act(async () => probe.controls.play(5));
    await goTo(5.98, 0.98);
    await goTo(1.02, 0.04);
    expect(readout()).toBeCloseTo(5.92, 3);
    expect(probe.mark).toBe('a');
    await goTo(1.12, 0.1);
    expect(readout()).toBeCloseTo(1.02, 3);
    expect(probe.mark).toBeNull();
  });

  it('a play of an annotation still ends by the position of the adapter', async () => {
    const { goTo } = await mount();
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    await goTo(5.99);
    expect(probe.isPlaying).toBe(true);
    await goTo(6);
    expect(probe.isPlaying).toBe(false);
  });
});
