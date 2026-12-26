// @vitest-environment jsdom
//
// #1341: random sequences of what a user, an app and the engine can do to
// playback, run on both providers and on core's play state beside them. After
// every step the two agree on what plays, where the cursor is and what was
// refused. dawcore's test of this name runs the same sequences.
import './jsdom-polyfills'; // must be first — sets globals the import graph needs
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render } from '@testing-library/react';
import React from 'react';
import { createAnnotationStore, createPlayback, createValueSource } from '@waveform-playlist/core';
import type { AnnotationData, ArrangementTrack } from '@waveform-playlist/core';
import type { TakePhase } from '@waveform-playlist/engine';
import { MediaElementPlayout } from '@waveform-playlist/media-element-playout';
import {
  comparePlayers,
  createModelPlayer,
  createSequenceAudio,
  playSequence,
  SEQUENCE_ANNOTATIONS,
} from '../../../../scripts/testing/play-sequences.mjs';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';
import type { ModelPlayer, PlayStep } from '../../../../scripts/testing/play-sequences.mjs';
import { recordingAdapter, renderWithArrangement } from './helpers/arrangementProvider';
import { MediaElementProvider } from '../MediaElementProvider';
import {
  useActiveAnnotation,
  useEditorControls,
  useEngineRefs,
  useIsPlaying,
  usePlaybackControls,
  usePlaybackPhaseContext,
  usePlaybackRefs,
} from '../contexts/providerContexts';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';

type Steps = Readonly<Record<string, (step: PlayStep) => unknown>>;

const ANNOTATIONS: AnnotationData[] = Object.entries(SEQUENCE_ANNOTATIONS).map(
  ([id, { start, end }]) => ({ id, start, end, lines: [id] })
);

let frames = new Map<number, FrameRequestCallback>();
const runFrame = () => {
  const pending = [...frames.values()];
  frames.clear();
  for (const callback of pending) callback(0);
};

beforeEach(() => {
  let nextId = 1;
  frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    frames.set(nextId, callback);
    return nextId++;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => frames.delete(id));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const settle = (turns = 1) =>
  act(async () => {
    for (let i = 0; i < turns; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });

let probe: {
  playing: ReturnType<typeof useIsPlaying>;
  phase: string;
  active: ReturnType<typeof useActiveAnnotation>;
  controls: ReturnType<typeof usePlaybackControls>;
  refs: ReturnType<typeof usePlaybackRefs>;
};
const Probe: React.FC = () => {
  probe = {
    playing: useIsPlaying(),
    phase: usePlaybackPhaseContext().phase,
    active: useActiveAnnotation(),
    controls: usePlaybackControls(),
    refs: usePlaybackRefs(),
  };
  // Space is the toggle of React.
  usePlaybackShortcuts();
  return null;
};
let editor: ReturnType<typeof useEditorControls>;
let engineRefs: ReturnType<typeof useEngineRefs>;
const EditorProbe: React.FC = () => {
  editor = useEditorControls();
  engineRefs = useEngineRefs();
  return null;
};

function commonSteps(store: ReturnType<typeof createAnnotationStore>): Steps {
  return {
    play: ({ from }) => void probe.controls.play(from as number | undefined),
    playRange: ({ from, end }) =>
      void probe.controls.play(from as number, (end as number) - (from as number)),
    playAnnotation: ({ id }) =>
      probe.controls.playAnnotation(store.getAnnotations().find((a) => a.id === id)!),
    toggle: () =>
      document.body.dispatchEvent(
        new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
      ),
    pause: () => probe.controls.pause(),
    stop: () => probe.controls.stop(),
    seek: ({ to }) => probe.controls.seekTo(to as number),
    select: ({ start, end }) => probe.controls.setSelection(start as number, end as number),
    editAnnotation: ({ end }) =>
      store.update((list) => list.map((a) => (a.id === 'a' ? { ...a, end: end as number } : a))),
    continuous: ({ on }) => probe.controls.setContinuousPlay(on as boolean),
  };
}

/** `run` and `look` of a mounted provider; React tells only of a refused play. */
function playerOf(
  steps: Steps,
  refusals: { take(): readonly string[] },
  audio: () => { isAudible: boolean; end: number | undefined },
  takes: () => number
) {
  let thrown: readonly string[] = [];
  return {
    async run(step: PlayStep) {
      await act(async () => {
        try {
          await steps[step.name](step);
        } catch (error) {
          thrown = [...thrown, 'threw: ' + String(error)];
        }
      });
      await settle(step.name === 'replace' ? 4 : 1);
    },
    look() {
      const news = [...refusals.take(), ...thrown];
      thrown = [];
      return {
        state: {
          isPlaying: probe.playing.isPlaying,
          isPaused: probe.phase === 'paused',
          isStarting: probe.playing.isStarting,
          time: probe.refs.currentTimeRef.current,
          ...audio(),
          takes: takes(),
        },
        news,
      };
    },
  };
}

function refusalLog() {
  let news: readonly string[] = [];
  return {
    onPlayRefused: () => {
      news = [...news, 'refused'];
    },
    take() {
      const told = news;
      news = [];
      return told;
    },
  };
}

async function createWebAudioPlayer() {
  const audio = createSequenceAudio(() => recordingAdapter(undefined, { movesEnd: true }));
  const store = createAnnotationStore(ANNOTATIONS);
  const refusals = refusalLog();
  const track = {
    kind: 'audio',
    id: 't',
    name: 't',
    clips: [],
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  } satisfies ArrangementTrack;
  const view = renderWithArrangement([track], {
    createAdapter: () => audio.newAdapter(),
    annotationStore: store,
    onPlayRefused: refusals.onPlayRefused,
    children: (
      <>
        <Probe />
        <EditorProbe />
      </>
    ),
  });
  await settle(4);
  expect(probe.playing.canPlay).toBe(true);
  const { arrangement } = view;
  let endTake = () => {};
  const engine = () => engineRefs.playoutRef.current!;
  const steps: Steps = {
    ...commonSteps(store),
    advance: ({ by }) => {
      audio.advance(by as number);
      runFrame();
    },
    suspend: () => audio.suspend(),
    answer: () => audio.answer(),
    refuse: () => audio.refuse(),
    enginePlay: ({ from }) => engine().play(from as number),
    enginePause: () => engine().pause(),
    engineStop: () => engine().stop(),
    throwNext: ({ on }) => audio.arm(on as string),
    takeBegin: () => {
      const phase = createValueSource<TakePhase>('recording');
      let remove = () => {};
      remove = arrangement.addTake({
        trackId: 't',
        phase: phase.source,
        captureStart: () => null,
        stop: async () => {
          phase.publish('stopping');
          remove();
        },
      });
      endTake = remove;
    },
    takeEnd: () => endTake(),
    loop: ({ on }) => {
      editor.setLoopRegion(20, 30);
      editor.setLoopEnabled(on as boolean);
    },
    replace: () => view.update({ createAdapter: () => audio.newAdapter() }),
  };
  return playerOf(steps, refusals, audio.look, () => arrangement.takes.length);
}

const MEDIA_STEPS = [
  'play',
  'playRange',
  'playAnnotation',
  'toggle',
  'pause',
  'stop',
  'seek',
  'select',
  'advance',
  'enginePlay',
  'outsidePlay',
  'outsideSeek',
  'outsideLoad',
  'outsideLoadPlay',
  'enginePause',
  'editAnnotation',
  'continuous',
  'replace',
];

async function createMediaElementPlayer() {
  const store = createAnnotationStore(ANNOTATIONS);
  const refusals = refusalLog();
  vi.stubGlobal('Audio', FakeAudio);
  const waveformData = { sample_rate: 48000, duration: 60 } as never;
  const ui = (name: string) => (
    <MediaElementProvider
      track={{ source: 'test.mp3', waveformData, name }}
      createPlayout={() => new MediaElementPlayout()}
      annotationStore={store}
      onPlayRefused={refusals.onPlayRefused}
    >
      <Probe />
    </MediaElementProvider>
  );
  const view = render(ui('0'));
  await settle(4);
  let mounts = 0;
  const steps: Steps = {
    ...commonSteps(store),
    advance: ({ by }) => {
      if (!FakeAudio.last.paused) FakeAudio.last.currentTime += by as number;
      runFrame();
    },
    // The page, or a media key, on the audio element.
    enginePlay: ({ from }) => {
      FakeAudio.last.currentTime = from as number;
      void FakeAudio.last.play();
    },
    outsidePlay: () => void FakeAudio.last.play(),
    outsideSeek: async ({ to }) => {
      FakeAudio.last.currentTime = to as number;
      await new Promise((resolve) => setTimeout(resolve, 0));
      runFrame();
    },
    outsideLoad: () => FakeAudio.last.load(),
    outsideLoadPlay: () => {
      FakeAudio.last.src += '?';
      void FakeAudio.last.play();
    },
    enginePause: () => FakeAudio.last.pause(),
    replace: () => view.rerender(ui(String(++mounts))),
  };
  return playerOf(
    steps,
    refusals,
    () => ({ isAudible: !FakeAudio.last.paused, end: undefined }),
    () => 0
  );
}

/** The model as an app that uses React sees it: `end` only where the player is given one. */
function seenBy(model: ModelPlayer, { hasEnd }: { hasEnd: boolean }): ModelPlayer {
  return {
    ...model,
    // An audio element that plays is not told to play again by the page.
    run: (step) =>
      !(!hasEnd && step.name === 'enginePlay' && model.playback.getSnapshot().kind === 'playing') &&
      model.run(step),
    look() {
      const { state, news } = model.look();
      return {
        state: { ...state, end: hasEnd ? state.end : undefined },
        news: news.filter((what) => what === 'refused'),
      };
    },
  };
}

// PLAY_SEQUENCES=2000 PLAY_SEED=5000 for a longer run by hand.
const RUNS = Number(process.env.PLAY_SEQUENCES ?? 100);
const FIRST = Number(process.env.PLAY_SEED ?? 1);

describe('the providers and the shared play state (#1341)', { timeout: 600_000 }, () => {
  it.each([
    {
      name: 'WebAudioProvider',
      create: createWebAudioPlayer,
      replaced: 'playerReplaced' as const,
      only: undefined,
    },
    {
      name: 'MediaElementProvider',
      create: createMediaElementPlayer,
      replaced: 'playerSwapped' as const,
      only: MEDIA_STEPS,
    },
  ])('$name agrees after every step of a random sequence', async (provider) => {
    const all = [];
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
      const player = await provider.create();
      const model = seenBy(
        createModelPlayer(createPlayback, {
          replaced: provider.replaced,
          endsAtSelection: provider.only !== undefined,
        }),
        {
          hasEnd: provider.only === undefined,
        }
      );
      const sequence = playSequence(seed, { only: provider.only });
      const differences = await comparePlayers(sequence, model, player);
      all.push(...differences.map((difference) => ({ seed, ...difference })));
      cleanup();
    }
    expect(all).toEqual([]);
  });
});
