// #1341: a page that acts inside a listener, of the editor or of its engine:
// what it is told, the buttons and the audio end where the play state is.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createValueSource } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import type { TakePhase } from '@waveform-playlist/engine';
import { playSequence } from '../../../../scripts/testing/play-sequences.mjs';
import { makeFakeAdapter, mountEditor, suspendAudio, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const PLAY_EVENTS = ['daw-starting', 'daw-play', 'daw-pause', 'daw-stop', 'daw-ended'];

async function setup() {
  const { adapter } = makeFakeAdapter({ movesEnd: true });
  const editor = await mountEditor({ adapter });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  editor.id = 'e';
  const transport = document.createElement('daw-transport');
  transport.setAttribute('for', 'e');
  const stopButton = document.createElement('daw-stop-button');
  const playButton = document.createElement('daw-play-pause-button');
  transport.append(stopButton, playButton);
  document.body.append(transport);
  // They draw, and find the editor, one frame after they connect.
  await new Promise((resolve) => setTimeout(resolve, 40));
  const events: string[] = [];
  for (const type of PLAY_EVENTS) editor.addEventListener(type, () => events.push(type));
  /** What the buttons show: Play or Pause, and whether Stop is available. */
  const buttons = async () => {
    await tick(2);
    const inner = (host: HTMLElement) => host.shadowRoot!.querySelector('button')!;
    return {
      play: inner(playButton).textContent!.trim(),
      canStop: inner(stopButton).getAttribute('aria-disabled') !== 'true',
    };
  };
  return { editor, adapter, events, buttons };
}

/** `act` runs once, inside the first `daw-timeupdate` that `when` accepts. */
function onceAt(editor: DawEditorElement, when: () => boolean, act: () => void) {
  let isDone = false;
  editor.addEventListener('daw-timeupdate', () => {
    if (isDone || !when()) return;
    isDone = true;
    act();
  });
}

describe('a page that acts on daw-timeupdate', () => {
  it('and stops a play that has just been asked for: told of the play, then of the stop', async () => {
    const { editor, events, buttons } = await setup();
    onceAt(
      editor,
      () => editor.currentTime >= 10,
      () => editor.stop()
    );
    await editor.play(12);
    await tick(2);
    expect(editor.isPlaying || editor.isStarting).toBe(false);
    expect(events[events.length - 1]).toBe('daw-stop');
    expect(await buttons()).toEqual({ play: 'Play', canStop: false });
  });

  it('and plays when at rest: told of the stop, then of the play', async () => {
    const { editor, events, buttons } = await setup();
    await editor.play(5);
    events.length = 0;
    onceAt(
      editor,
      () => !editor.isPlaying,
      () => void editor.play(2)
    );
    editor.stop();
    expect(editor.isPlaying).toBe(true);
    expect(events).toEqual(['daw-stop', 'daw-play']);
    expect(await buttons()).toEqual({ play: 'Pause', canStop: true });
  });

  it('and stops while a pause is told: told of the pause, then of the stop', async () => {
    const { editor, adapter, events, buttons } = await setup();
    await editor.play(5);
    (adapter.seek as (time: number) => void)(6);
    events.length = 0;
    onceAt(
      editor,
      () => editor.isPaused,
      () => editor.stop()
    );
    editor.pause();
    expect(events).toEqual(['daw-pause', 'daw-stop']);
    expect(await buttons()).toEqual({ play: 'Play', canStop: false });
  });
});

describe('a page that calls the engine inside its own event', () => {
  it.each([
    ['play', 'pause', () => {}, 'paused'],
    ['play', 'stop', () => {}, 'stopped'],
    ['pause', 'play', (editor: DawEditorElement) => editor.pause(), 'playing'],
  ] as const)('on %s, engine.%s()', async (event, method, then, phase) => {
    const { editor, adapter } = await setup();
    // The first play waits for `init()`; the ones after it start inside the call.
    await editor.play(1);
    if (event === 'play') editor.stop();
    let isDone = false;
    editor.engine!.on(event, () => {
      if (isDone) return;
      isDone = true;
      editor.engine![method]();
    });
    if (event === 'play') void editor.play(3);
    then(editor);
    const shown = editor.isPlaying ? 'playing' : editor.isPaused ? 'paused' : 'stopped';
    expect(shown).toBe(phase);
    expect((adapter.isPlaying as () => boolean)()).toBe(phase === 'playing');
  });
});

describe('a page that asks the editor and its engine in one listener', () => {
  type Act = (editor: DawEditorElement) => void;
  const both = (editor: DawEditorElement) => ({
    engine: editor.engine!.getState().isPlaying,
    editor: editor.isPlaying,
  });
  it.each<[string, Act]>([
    ['play(5), engine.stop()', (e) => (void e.play(5), e.engine!.stop())],
    ['pause(), engine.play(4)', (e) => (e.pause(), e.engine!.play(4))],
    ['stop(), engine.play(4)', (e) => (e.stop(), e.engine!.play(4))],
  ])('%s: what it says is what is heard', async (_name, act) => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    editor.stop();
    let isDone = false;
    editor.engine!.on('play', () => {
      if (isDone) return;
      isDone = true;
      act(editor);
    });
    await editor.play(3);
    await tick(2);
    const isAudible = (adapter.isPlaying as () => boolean)();
    expect(both(editor)).toEqual({ engine: isAudible, editor: isAudible });
    editor.stop();
    expect((adapter.isPlaying as () => boolean)()).toBe(false);
  });

  it.each<[string, 'play' | 'stop', Act]>([
    ['engine.play(4) on stop', 'stop', (e) => e.engine!.play(4)],
    ['engine.stop(), engine.play(4) on play', 'play', (e) => (e.engine!.stop(), e.engine!.play(4))],
  ])('%s: plays from there', async (_name, event, act) => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    if (event === 'play') editor.stop();
    let isDone = false;
    editor.engine!.on(event, () => {
      if (isDone) return;
      isDone = true;
      act(editor);
    });
    if (event === 'play') void editor.play(3);
    else editor.stop();
    expect(editor.isPlaying).toBe(true);
    expect((adapter.getCurrentTime as () => number)()).toBe(4);
    expect(editor.currentTime).toBe(4);
  });
});

describe('another arrangement', () => {
  it.each(['playing', 'paused'] as const)(
    'given while %s, with a page that plays on each daw-stop: silent, and its take goes on',
    async (state) => {
      const { editor, adapter, events } = await setup();
      await editor.play(1);
      if (state === 'paused') editor.pause();
      events.length = 0;
      let mayPlay = 20;
      editor.addEventListener('daw-stop', () => {
        if (mayPlay-- > 0) void editor.play(5);
      });
      const other = createArrangement();
      const stop = vi.fn(async () => {});
      const phase = createValueSource<TakePhase>('recording');
      other.addTake({ trackId: 'elsewhere', phase: phase.source, captureStart: () => null, stop });
      editor.arrangement = other;
      await tick(3);
      expect(events).toEqual(['daw-stop']);
      expect(editor.isStarting || editor.isPlaying || editor.isPaused).toBe(false);
      expect((adapter.isPlaying as () => boolean)()).toBe(false);
      expect(stop).not.toHaveBeenCalled();
    }
  );

  it('the engine of the arrangement that went plays nothing, and stops nothing', async () => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    const engine = editor.engine!;
    const sounds = () => (adapter.isPlaying as () => boolean)();
    editor.arrangement = createArrangement();
    await tick(3);
    engine.play(4);
    expect(sounds()).toBe(false);
    await editor.play(2);
    engine.stop();
    expect(sounds()).toBe(true);
    expect(editor.isPlaying).toBe(true);
  });

  it('given while a page plays the engine again on its stop: silent, and its take goes on', async () => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    const engine = editor.engine!;
    engine.on('stop', () => engine.play(4));
    const other = createArrangement();
    const stop = vi.fn(async () => {});
    const phase = createValueSource<TakePhase>('recording');
    other.addTake({ trackId: 'elsewhere', phase: phase.source, captureStart: () => null, stop });
    editor.arrangement = other;
    await tick(3);
    expect(editor.isPlaying).toBe(false);
    expect((adapter.isPlaying as () => boolean)()).toBe(false);
    expect(stop).not.toHaveBeenCalled();
  });

  it.each(['stopped', 'starting', 'playing', 'paused'] as const)(
    'given while %s: nothing plays on it, and its take goes on',
    async (state) => {
      const { editor, adapter, events } = await setup();
      const audio = state === 'starting' ? suspendAudio(adapter) : null;
      const played = state === 'stopped' ? Promise.resolve() : editor.play(1);
      if (state !== 'starting') await played;
      if (state === 'paused') editor.pause();
      events.length = 0;

      const other = createArrangement();
      const stop = vi.fn(async () => {});
      const phase = createValueSource<TakePhase>('recording');
      other.addTake({ trackId: 'elsewhere', phase: phase.source, captureStart: () => null, stop });
      editor.arrangement = other;
      expect(editor.isStarting || editor.isPlaying || editor.isPaused).toBe(false);
      audio?.resume();
      await played;
      await tick(3);

      expect(stop).not.toHaveBeenCalled();
      expect(other.takes).toHaveLength(1);
      expect(editor.isStarting || editor.isPlaying || editor.isPaused).toBe(false);
      expect((adapter.isPlaying as () => boolean)()).toBe(false);
      expect(events).toEqual(state === 'stopped' ? [] : ['daw-stop']);
    }
  );
});

describe('an adapter that throws when it is asked where it is', () => {
  it.each(['stop', 'pause'] as const)('can be silenced with %s()', async (method) => {
    const { editor, adapter } = await setup();
    await editor.play(1);
    adapter.getCurrentTime = () => {
      throw new Error('no clock');
    };
    editor[method]();
    expect(editor.isPlaying).toBe(false);
    expect((adapter.isPlaying as () => boolean)()).toBe(false);
  });
});

it('a seek that is refused leaves the cursor of a press', async () => {
  const { editor } = await setup();
  editor._dragRestingCursor(4);
  editor.seekTo(NaN);
  expect(editor.currentTime).toBe(4);
  // Where the cursor rested before the press: it goes back there.
  editor.seekTo(0);
  expect(editor.currentTime).toBe(0);
});

describe('a page whose listeners act at random', { timeout: 60_000 }, () => {
  it('is told what leads to where the editor is', async () => {
    const act: Record<string, (editor: DawEditorElement, to: number) => void> = {
      play: (editor, to) => void editor.play(to),
      pause: (editor) => editor.pause(),
      stop: (editor) => editor.stop(),
      toggle: (editor) => editor.togglePlayPause(),
      seek: (editor, to) => editor.seekTo(to),
    };
    const only = Object.keys(act);
    const faults: string[] = [];
    for (let seed = 1; seed <= 60; seed++) {
      const { editor, adapter, events } = await setup();
      const inner = [...playSequence(seed + 1000, { length: 40, only })];
      const log: string[] = [];
      let mayAct = 0;
      const run = ({ name, from, to }: { name: string; [key: string]: unknown }) => {
        log.push(name);
        act[name](editor, Number(from ?? to ?? 0));
      };
      for (const type of [...PLAY_EVENTS, 'daw-timeupdate', 'daw-seek']) {
        editor.addEventListener(type, () => {
          if (mayAct-- <= 0 || inner.length === 0) return;
          log.push('in ' + type);
          run(inner.shift()!);
        });
      }
      for (const step of playSequence(seed, { length: 10, only })) {
        mayAct = 2;
        run(step);
        await tick();
        const last = events[events.length - 1] ?? 'daw-stop';
        const shown = editor.isPlaying ? 'daw-play' : editor.isPaused ? 'daw-pause' : 'daw-stop';
        const isAudible = (adapter.isPlaying as () => boolean)();
        if (last !== shown || isAudible !== editor.isPlaying) {
          faults.push(seed + ': ' + log.join('; ') + ' | told ' + last + ', is ' + shown);
          break;
        }
      }
      document.body.innerHTML = '';
    }
    expect(faults).toEqual([]);
  });
});
