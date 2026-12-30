// #1341: random sequences of what a user, a page and the engine can do to
// playback, run on `<daw-editor>` and on `<daw-player>`, and on core's play state
// beside it. After
// every step the two agree on what plays, where the cursor is and what is told.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createPlayback, createValueSource } from '@waveform-playlist/core';
import type { RecordingTake, TakePhase } from '@waveform-playlist/engine';
import {
  comparePlayers,
  createModelPlayer,
  createSequenceAudio,
  playSequence,
  SEQUENCE_ANNOTATIONS,
} from '../../../../scripts/testing/play-sequences.mjs';
import type { ModelPlayer, PlayStep } from '../../../../scripts/testing/play-sequences.mjs';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const NEWS: Readonly<Record<string, string>> = {
  'daw-starting': 'starting',
  'daw-play': 'playing',
  'daw-pause': 'paused',
  'daw-stop': 'stopped',
  'daw-seek': 'seeked',
  'daw-error': 'refused',
};

async function createEditorPlayer() {
  const audio = createSequenceAudio(() => makeFakeAdapter({ movesEnd: true }).adapter);
  const { a, b } = SEQUENCE_ANNOTATIONS;
  const editor = await mountEditor({
    adapter: audio.newAdapter(),
    html: `<daw-annotation-track id="s">
      <daw-annotation id="a" start="${a.start}" end="${a.end}">A</daw-annotation>
      <daw-annotation id="b" start="${b.start}" end="${b.end}">B</daw-annotation>
    </daw-annotation-track>`,
  });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
  const { arrangement } = editor;
  const trackId = arrangement.getTracks()[0].id;
  let news: readonly string[] = [];
  for (const [name, what] of Object.entries(NEWS)) {
    editor.addEventListener(name, () => {
      news = [...news, what];
    });
  }
  let endTake = () => {};
  const beginTake = () => {
    const phase = createValueSource<TakePhase>('recording');
    let remove = () => {};
    const take: RecordingTake = {
      trackId,
      phase: phase.source,
      captureStart: () => null,
      stop: async () => {
        phase.publish('stopping');
        remove();
      },
    };
    remove = arrangement.addTake(take);
    endTake = remove;
  };

  const steps: Readonly<Record<string, (step: PlayStep) => unknown>> = {
    play: ({ from }) => void editor.play(from as number | undefined),
    playRange: ({ from, end }) => void editor.play(from as number, end as number),
    playAnnotation: ({ id }) => {
      track.activeAnnotationId = id as string;
      track.playActive();
    },
    toggle: () => editor.togglePlayPause(),
    pause: () => editor.pause(),
    stop: () => editor.stop(),
    seek: ({ to }) => editor.seekTo(to as number),
    select: ({ start, end }) => editor.setSelection(start as number, end as number),
    advance: ({ by }) => audio.advance(by as number),
    suspend: () => audio.suspend(),
    answer: () => audio.answer(),
    refuse: () => audio.refuse(),
    enginePlay: ({ from }) => editor.engine!.play(from as number),
    enginePause: () => editor.engine!.pause(),
    engineStop: () => editor.engine!.stop(),
    throwNext: ({ on }) => audio.arm(on as string),
    takeBegin: beginTake,
    takeEnd: () => endTake(),
    editAnnotation: ({ end }) =>
      editor.querySelector('daw-annotation#a')!.setAttribute('end', String(end)),
    continuous: ({ on }) => {
      track.continuousPlay = on as boolean;
    },
    loop: ({ on }) => {
      editor.engine!.setLoopRegion(20, 30);
      editor.engine!.setLoopEnabled(on as boolean);
    },
    replace: async () => {
      editor.remove();
      editor.adapter = audio.newAdapter() as unknown as typeof editor.adapter;
      document.body.append(editor);
      await tick(2);
    },
  };

  return {
    async run(step: PlayStep) {
      try {
        await steps[step.name](step);
      } catch (error) {
        news = [...news, 'threw: ' + String(error)];
      }
      await tick();
    },
    look() {
      const told = news;
      news = [];
      return {
        state: {
          isPlaying: editor.isPlaying,
          isPaused: editor.isPaused,
          isStarting: (editor as unknown as { isStarting?: boolean }).isStarting ?? false,
          time: editor.currentTime,
          ...audio.look(),
          takes: arrangement.takes.length,
        },
        news: told,
      };
    },
  };
}

/** What a user, a page and the audio element do to `<daw-player>`. */
const PLAYER_STEPS = [
  'play',
  'toggle',
  'pause',
  'stop',
  'seek',
  'advance',
  'enginePlay',
  'outsidePlay',
  'outsideSeek',
  'outsideLoad',
  'outsideLoadPlay',
  'enginePause',
  'replace',
];

async function createAudioPlayer() {
  document.body.innerHTML = `<daw-player id="p" src="a.mp3"></daw-player>
    <daw-transport for="p"><daw-play-pause-button></daw-play-pause-button></daw-transport>`;
  const player = document.querySelector('daw-player')!;
  await player.updateComplete;
  await tick();
  let news: readonly string[] = [];
  for (const [name, what] of Object.entries(NEWS)) {
    player.addEventListener(name, () => {
      news = [...news, what];
    });
  }
  const loaded = async () => {
    await player.updateComplete;
    FakeAudio.last.emit('loadedmetadata');
  };
  await loaded();
  let replaces = 0;
  const steps: Readonly<Record<string, (step: PlayStep) => unknown>> = {
    play: () => player.play(),
    toggle: () =>
      document.querySelector('daw-play-pause-button')!.shadowRoot!.querySelector('button')!.click(),
    pause: () => player.pause(),
    stop: () => player.stop(),
    seek: ({ to }) => player.seekTo(to as number),
    advance: ({ by }) => {
      if (!FakeAudio.last.paused) FakeAudio.last.currentTime += by as number;
    },
    enginePlay: ({ from }) => {
      FakeAudio.last.currentTime = from as number;
      void FakeAudio.last.play();
    },
    outsidePlay: () => void FakeAudio.last.play(),
    outsideSeek: ({ to }) => {
      FakeAudio.last.currentTime = to as number;
    },
    outsideLoad: () => FakeAudio.last.load(),
    outsideLoadPlay: () => {
      FakeAudio.last.src += '?';
      void FakeAudio.last.play();
    },
    enginePause: () => FakeAudio.last.pause(),
    // A move, and other audio.
    replace: () => {
      if (++replaces % 2 === 0) player.src = replaces + '.mp3';
      else {
        player.remove();
        document.body.prepend(player);
      }
      return loaded();
    },
  };
  return {
    async run(step: PlayStep) {
      await steps[step.name](step);
      await tick(2);
    },
    look() {
      const told = news;
      news = [];
      return {
        state: {
          isPlaying: player.isPlaying,
          isPaused: player.isPaused,
          isStarting: false,
          time: player.currentTime,
          isAudible: !FakeAudio.last.paused,
          end: undefined,
          takes: 0,
        },
        news: told,
      };
    },
  };
}

/**
 * The model as a page sees `<daw-player>`: nothing is waited for, a seek has no
 * event of its own, and an element that plays is not told to play by the page.
 */
function asAudioPlayer(model: ModelPlayer): ModelPlayer {
  return {
    ...model,
    run: (step) =>
      !(step.name === 'enginePlay' && model.playback.getSnapshot().kind === 'playing') &&
      model.run(step),
    look() {
      const { state, news } = model.look();
      return { state, news: news.filter((what) => what !== 'starting' && what !== 'seeked') };
    },
  };
}

// PLAY_SEQUENCES=2000 PLAY_SEED=5000 for a longer run by hand.
const RUNS = Number(process.env.PLAY_SEQUENCES ?? 150);
const FIRST = Number(process.env.PLAY_SEED ?? 1);

describe('daw-editor and the shared play state (#1341)', { timeout: 600_000 }, () => {
  it('agree after every step of a random sequence', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const all = [];
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
      const player = await createEditorPlayer();
      const model = createModelPlayer(createPlayback);
      all.push(...(await comparePlayers(playSequence(seed), model, player)));
      document.body.innerHTML = '';
    }
    expect(all).toEqual([]);
  });
});

describe('daw-player and the shared play state (#1341)', { timeout: 600_000 }, () => {
  it('agree after every step of a random sequence', async () => {
    vi.stubGlobal('Audio', FakeAudio);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const all = [];
    for (let seed = FIRST; seed < FIRST + RUNS; seed++) {
      const player = await createAudioPlayer();
      const model = asAudioPlayer(createModelPlayer(createPlayback, { replaced: 'audioChanged' }));
      // `play()` of the player takes no time.
      const sequence = playSequence(seed, { only: PLAYER_STEPS }).map((step) =>
        step.name === 'play' ? { name: 'play' } : step
      );
      const differences = await comparePlayers(sequence, model, player);
      all.push(...differences.map((difference) => ({ seed, ...difference })));
      document.body.innerHTML = '';
    }
    expect(all).toEqual([]);
  });
});
