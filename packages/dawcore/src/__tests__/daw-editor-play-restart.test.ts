// editor.play(t) while playing starts again at t (#723: Enter on another
// annotation while one plays). The native transport ignores play() while it
// plays; the adapter below does the same.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { makeFakeAdapter, mountEditor } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

async function playingEditor() {
  const fake = makeFakeAdapter();
  let playing = false;
  let playedFrom: number | null = null;
  (fake.adapter.play as Mock).mockImplementation((start: number) => {
    if (playing) return;
    playing = true;
    playedFrom = start;
  });
  (fake.adapter.stop as Mock).mockImplementation(() => {
    playing = false;
  });
  const editor = await mountEditor({ adapter: fake.adapter });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  return { editor, playing: () => playing, playedFrom: () => playedFrom };
}

describe('daw-editor: play() while playing restarts', () => {
  it('the adapter plays from the new position, with no daw-stop', async () => {
    const { editor, playing, playedFrom } = await playingEditor();
    const events: string[] = [];
    editor.addEventListener('daw-stop', () => events.push('stop'));
    editor.addEventListener('daw-play', () => events.push('play'));
    await editor.play(1, 2);
    await editor.play(5, 6);
    expect(playing()).toBe(true);
    expect(playedFrom()).toBe(5);
    expect(events).toEqual(['play', 'play']);
    // Stop returns to where the running play began.
    editor.stop();
    expect(editor.currentTime).toBe(5);
  });
});
