// #1341: random sequences of what a user, a page and the engine can do to
// playback, run on `<daw-editor>` and on core's play state beside it. After
// every step the two agree on what plays, where the cursor is and what is told.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { createPlayback, createValueSource } from '@waveform-playlist/core';
import type { RecordingTake, TakePhase } from '@waveform-playlist/engine';
import {
  comparePlayers,
  createModelPlayer,
  playSequence,
  SEQUENCE_ANNOTATIONS,
} from '../../../../scripts/testing/play-sequences.mjs';
import type { PlayStep } from '../../../../scripts/testing/play-sequences.mjs';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const NEWS: Readonly<Record<string, string>> = {
  'daw-starting': 'starting',
  'daw-play': 'playing',
  'daw-pause': 'paused',
  'daw-stop': 'stopped',
  'daw-seek': 'seeked',
  'daw-error': 'refused',
};

/** The audio behind the editor, kept when the editor gets another adapter. */
function createAudio() {
  let position = 0;
  let isAudible = false;
  let end: number | undefined;
  let isInitialised = false;
  let armed: string | null = null;
  let waits: readonly { resolve(): void; reject(error: Error): void }[] = [];
  let onEnded: (() => void) | null = null;
  const context = { state: 'running' };
  const mayThrow = (call: string) => {
    if (armed !== call) return;
    armed = null;
    throw new Error('the adapter threw on ' + call);
  };
  const newAdapter = () => {
    const { adapter } = makeFakeAdapter({ movesEnd: true });
    isInitialised = false;
    isAudible = false;
    armed = null;
    waits = [];
    position = 0;
    const audioContext = adapter.audioContext as unknown as Record<string, unknown>;
    Object.defineProperty(audioContext, 'state', { get: () => context.state });
    return Object.assign(adapter, {
      init: () => {
        if (context.state === 'running') {
          isInitialised = true;
          return Promise.resolve();
        }
        return new Promise<void>((resolve, reject) => {
          waits = [...waits, { resolve, reject }];
        });
      },
      play: (from: number, to?: number) => {
        // As Tone's adapter does.
        if (!isInitialised) throw new Error('play() before init()');
        mayThrow('play');
        isAudible = true;
        position = from;
        end = to;
      },
      setPlayEnd: (to?: number) => {
        end = to;
      },
      pause: () => {
        isAudible = false;
        mayThrow('pause');
      },
      stop: () => {
        isAudible = false;
        mayThrow('stop');
      },
      seek: (to: number) => {
        if (isAudible) mayThrow('seek');
        position = to;
      },
      getCurrentTime: () => position,
      isPlaying: () => isAudible,
      onPlaybackEnded: (callback: (() => void) | null) => {
        onEnded = callback;
      },
    });
  };
  return {
    newAdapter,
    look: () => ({ isAudible, end: isAudible ? end : undefined }),
    advance(by: number) {
      if (!isAudible) return;
      position = end === undefined ? position + by : Math.min(position + by, end);
      if (position !== end) return;
      isAudible = false;
      // The engine stops itself for this, where nobody could catch a throw.
      if (armed === 'stop') armed = null;
      onEnded?.();
    },
    suspend() {
      context.state = 'suspended';
    },
    answer() {
      context.state = 'running';
      if (waits.length > 0) isInitialised = true;
      for (const wait of waits) wait.resolve();
      waits = [];
    },
    refuse() {
      for (const wait of waits) wait.reject(new Error('the context refused'));
      waits = [];
    },
    arm(call: string) {
      armed = call;
    },
  };
}

async function createEditorPlayer() {
  const audio = createAudio();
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
