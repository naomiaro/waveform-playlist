// #1297: the page can pause or stop the engine itself (`editor.engine`), not
// only through `pause()` and `stop()`. The editor follows it to the same
// state, as the React editor does (engineInitiatedStopMirror.test.tsx).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const frames = (count: number) =>
  new Promise<void>((resolve) => {
    const next = (left: number) =>
      left === 0 ? resolve() : requestAnimationFrame(() => next(left - 1));
    next(count);
  });

/** The editor's playback events, each with what the editor says while it is sent. */
function recordEvents(editor: DawEditorElement): string[] {
  const seen: string[] = [];
  for (const name of ['daw-play', 'daw-pause', 'daw-stop']) {
    editor.addEventListener(name, () => {
      const state = editor.isPlaying ? 'playing' : editor.isPaused ? 'paused' : 'stopped';
      seen.push(`${name}: ${state}`);
    });
  }
  return seen;
}

async function setup(html?: string) {
  const fake = makeFakeAdapter();
  const editor = await mountEditor({ adapter: fake.adapter, html });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  /** The fake adapter's clock is where it was last sought. */
  const clockAt = (seconds: number) => (fake.adapter.seek as (time: number) => void)(seconds);
  return { editor, adapter: fake.adapter, clockAt, seen: recordEvents(editor) };
}

/** Plays from 2, and the clock has come to 5. */
async function playing() {
  const s = await setup();
  await s.editor.play(2);
  s.clockAt(5);
  return s;
}

describe('daw-editor: the page pauses the engine itself (#1297)', () => {
  it('is paused where the engine is, with one daw-pause', async () => {
    const { editor, seen } = await playing();
    editor.engine!.pause();
    expect(seen).toEqual(['daw-play: playing', 'daw-pause: paused']);
    expect(editor.isPlaying).toBe(false);
    expect(editor.isPaused).toBe(true);
    expect(editor.currentTime).toBe(5);

    // As after its own pause, Stop returns to where the play began.
    editor.stop();
    expect(editor.isPaused).toBe(false);
    expect(editor.currentTime).toBe(2);
  });

  it('stops the playhead and turns the transport buttons', async () => {
    const { editor, clockAt } = await playing();
    editor.id = 'editor';
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'editor');
    transport.innerHTML =
      '<daw-play-pause-button></daw-play-pause-button><daw-stop-button></daw-stop-button>';
    document.body.append(transport);
    await frames(3);
    const label = () =>
      transport
        .querySelector('daw-play-pause-button')!
        .shadowRoot!.querySelector('slot')!
        .getAttribute('name');
    expect(label()).toBe('pause');

    editor.engine!.pause();
    const times: number[] = [];
    editor.addEventListener('daw-timeupdate', (e) =>
      times.push((e as CustomEvent<{ time: number }>).detail.time)
    );
    clockAt(9); // a playhead that still ran would show it
    await frames(3);
    expect(times).toEqual([]);
    expect(label()).toBe('play');
    const stop = transport.querySelector('daw-stop-button')!.shadowRoot!.querySelector('button')!;
    expect(stop.getAttribute('aria-disabled')).not.toBe('true');
  });

  it('carries on a play of an annotation with the next Play, as after pause()', async () => {
    const { editor, adapter, clockAt } = await setup(
      `<daw-annotation-track id="s">
        <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      </daw-annotation-track>`
    );
    const track = editor.querySelector('daw-annotation-track') as DawAnnotationTrackElement;
    track.activeAnnotationId = 'a';
    track.playActive();
    await tick(2);
    clockAt(4);
    editor.engine!.pause();
    await editor.play();
    expect(adapter.play).toHaveBeenLastCalledWith(4, 6);
  });

  it('changes nothing while nothing plays', async () => {
    const { editor, clockAt, seen } = await setup();
    editor.seekTo(3);
    clockAt(7);
    editor.engine!.pause();
    expect(seen).toEqual([]);
    expect(editor.isPaused).toBe(false);
    expect(editor.currentTime).toBe(3);
  });

  it('leaves pause() at one daw-pause', async () => {
    const { editor, seen } = await playing();
    editor.pause();
    expect(seen).toEqual(['daw-play: playing', 'daw-pause: paused']);
  });
});

describe('daw-editor: the page stops the engine itself (#1297)', () => {
  it('is stopped after a pause, not still paused', async () => {
    const { editor, seen } = await playing();
    editor.pause();
    editor.engine!.stop();
    expect(seen).toEqual(['daw-play: playing', 'daw-pause: paused', 'daw-stop: stopped']);
    expect(editor.isPaused).toBe(false);
    expect(editor.currentTime).toBe(2);
  });

  it('is stopped already when daw-stop is sent during a play', async () => {
    const { editor, seen } = await playing();
    editor.engine!.stop();
    expect(seen).toEqual(['daw-play: playing', 'daw-stop: stopped']);
    expect(editor.currentTime).toBe(2);
  });
});
