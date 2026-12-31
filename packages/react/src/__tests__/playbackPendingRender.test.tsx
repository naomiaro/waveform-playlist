// @vitest-environment jsdom
//
// Playback reads the annotation store and the continuous-play option at each frame.
// A render with other ones that is not finished (a transition that a child holds open)
// is not on the screen, and playback must not read them yet.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import React, { startTransition, use, useState } from 'react';
import { createAnnotationStore, type AnnotationStore } from '@waveform-playlist/core';
import {
  LIST,
  Probe,
  installManualFrames,
  probe,
  ready,
  runFrame,
} from './helpers/annotationPlayers';
import { TestProvider, recordingAdapter, testArrangement } from './helpers/arrangementProvider';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';

installManualFrames();

const never = new Promise<void>(() => {});
const Unfinished = () => {
  use(never);
  return null;
};

interface Given {
  store: AnnotationStore;
  isContinuousPlay: boolean;
}

/** Plays with `shown`; `change()` begins a render with `coming` that stays unfinished, or ends. */
async function mount(shown: Given, coming: Given, isFinished: boolean) {
  const adapter = recordingAdapter();
  const clip = createClipFromSeconds({ start: 0, duration: 20, sourceDuration: 20 });
  const arrangement = testArrangement([createTrack({ name: 't', clips: [clip] })]);
  const createAdapter = () => adapter;
  let change!: () => void;
  let hasRendered = false;
  const Holder = ({ isComing }: { isComing: boolean }) => {
    hasRendered ||= isComing;
    return isComing && !isFinished ? <Unfinished /> : null;
  };
  const App = () => {
    const [isComing, setIsComing] = useState(false);
    change = () => setIsComing(true);
    const { store, isContinuousPlay } = isComing ? coming : shown;
    return (
      <TestProvider
        arrangement={arrangement}
        createAdapter={createAdapter}
        annotationStore={store}
        annotationList={{ isContinuousPlay }}
      >
        <Probe />
        <Holder isComing={isComing} />
      </TestProvider>
    );
  };
  render(<App />);
  await ready();
  return {
    adapter,
    change: async () => {
      await act(async () => startTransition(change));
      expect(hasRendered).toBe(true);
    },
  };
}

describe.each([
  [false, 'is unfinished'],
  [true, 'has been drawn'],
])('while a render with other options (finished: %s)', (isFinished, what) => {
  it(`with another store ${what}, the mark is of the store on the screen`, async () => {
    const store = createAnnotationStore(LIST);
    const other = createAnnotationStore([{ ...LIST[0], id: 'other' }]);
    const given = { isContinuousPlay: false };
    const player = await mount({ store, ...given }, { store: other, ...given }, isFinished);
    await act(async () => probe.controls.play(0));
    await player.change();
    player.adapter.setTime(3);
    await runFrame();
    expect(probe.playingAnnotationId).toBe(isFinished ? 'other' : 'a');
  });

  it(`with continuous play ${what}, a play ends as the option on the screen says`, async () => {
    const store = createAnnotationStore(LIST);
    const player = await mount(
      { store, isContinuousPlay: false },
      { store, isContinuousPlay: true },
      isFinished
    );
    await player.change();
    await act(async () => probe.controls.playAnnotation(LIST[0]));
    player.adapter.setTime(6.5);
    await runFrame();
    expect(probe.phase).toBe(isFinished ? 'playing' : 'stopped');
  });
});
