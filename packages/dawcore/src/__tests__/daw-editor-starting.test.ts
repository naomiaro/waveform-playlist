// #1341: a play that waits for the audio context can be seen and cancelled.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { takenBeforeAnnotationKeys } from '@waveform-playlist/core';
import { makeFakeAdapter, mountEditor, suspendAudio, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function waiting() {
  const { adapter } = makeFakeAdapter();
  const audio = suspendAudio(adapter);
  const editor = await mountEditor({ adapter });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const events: string[] = [];
  for (const type of ['daw-starting', 'daw-play', 'daw-pause', 'daw-stop', 'daw-error']) {
    editor.addEventListener(type, () =>
      events.push(type + (editor.isStarting ? ' (starting)' : ''))
    );
  }
  const played = editor.play(3);
  await tick(1);
  return { editor, adapter, audio, events, played };
}

describe('daw-editor: a play that waits for the audio context', () => {
  it('is starting, at its place, until it plays', async () => {
    const { editor, adapter, audio, events, played } = await waiting();
    expect(editor.isStarting).toBe(true);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(3);
    expect(events).toEqual(['daw-starting (starting)']);

    audio.resume();
    await played;

    expect(editor.isStarting).toBe(false);
    expect(editor.isPlaying).toBe(true);
    expect(events).toEqual(['daw-starting (starting)', 'daw-play']);
    expect(adapter.play).toHaveBeenCalledExactlyOnceWith(3, undefined);
  });

  it('play() resolves only once the play has started', async () => {
    const { audio, played } = await waiting();
    const settled = vi.fn();
    void played.then(settled);
    await tick(2);
    expect(settled).not.toHaveBeenCalled();
    audio.resume();
    await played;
    expect(settled).toHaveBeenCalledTimes(1);
  });

  it.each(['pause', 'stop', 'togglePlayPause'] as const)('%s() cancels it', async (method) => {
    const { editor, adapter, audio, events, played } = await waiting();
    editor[method]();
    expect(editor.isStarting).toBe(false);
    expect(events).toEqual(['daw-starting (starting)', 'daw-stop']);
    await played;
    audio.resume();
    await tick(2);
    expect(adapter.play).not.toHaveBeenCalled();
    expect(editor.isPlaying).toBe(false);
  });

  it('Stop goes before an annotation key while it waits, and takes it back', async () => {
    const { editor, adapter, audio } = await waiting();
    const shortcuts = document.createElement('daw-keyboard-shortcuts');
    shortcuts.playback = true;
    editor.append(shortcuts);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
    expect(takenBeforeAnnotationKeys(editor, escape)).toBe(true);
    document.body.dispatchEvent(escape);
    expect(editor.isStarting).toBe(false);
    expect(takenBeforeAnnotationKeys(editor, escape)).toBe(false);
    audio.resume();
    await tick();
    expect(adapter.play).not.toHaveBeenCalled();
  });

  it('a second play while it waits is told of once', async () => {
    const { editor, adapter, audio, events } = await waiting();
    const second = editor.play(5);
    await tick(1);
    audio.resume();
    await second;
    expect(events).toEqual(['daw-starting (starting)', 'daw-play']);
    expect(adapter.play).toHaveBeenCalledExactlyOnceWith(5, undefined);
  });

  it('refused by the audio context: daw-stop, then daw-error', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, audio, events, played } = await waiting();
    audio.refuse(new Error('no audio'));
    await played;
    expect(events).toEqual(['daw-starting (starting)', 'daw-stop', 'daw-error']);
    expect(editor.isStarting).toBe(false);
    expect(editor.currentTime).toBe(3);
  });

  it('a play on running audio starts inside the call and never waits', async () => {
    const { editor, audio, events, played } = await waiting();
    audio.resume();
    await played;
    editor.stop();
    events.length = 0;
    void editor.play(1);
    expect(events).toEqual(['daw-play']);
  });
});
