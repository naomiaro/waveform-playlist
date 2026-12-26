// What `<daw-player>` tells a screen reader: what React's
// `MediaElementProvider` says of the same steps (browser's
// `announcements.test.tsx`), in the same regions as `<daw-editor>`. The words
// and the timing are core's (`announcer.test.ts`).
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DawPlayerElement } from '../elements/daw-player';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';

const audio = () => FakeAudio.last;

beforeAll(async () => {
  await import('../elements/daw-player');
});
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  FakeAudio.isRefusing = false;
  vi.stubGlobal('Audio', FakeAudio);
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const pause = (ms = 220) => new Promise((resolve) => setTimeout(resolve, ms));
const regions = (player: DawPlayerElement) =>
  [...player.shadowRoot!.querySelectorAll('.announcements > div')] as HTMLElement[];
const said = (player: DawPlayerElement) =>
  regions(player).map((r) => [...r.children].map((c) => c.textContent));

function make(src = 'a.mp3'): DawPlayerElement {
  const player = document.createElement('daw-player');
  player.src = src;
  document.body.append(player);
  return player;
}

/** A player whose audio has loaded, and what it said of that is over. */
async function mount() {
  const player = make();
  await player.updateComplete;
  audio().emit('loadedmetadata');
  await pause();
  expect(said(player)).toEqual([['Untitled loaded'], []]);
  /** What it said since: polite, then assertive. */
  const news = () => {
    const [polite, assertive] = said(player);
    return [polite.slice(1), assertive];
  };
  const playTo = async (seconds: number) => {
    player.play();
    await pause(20);
    audio().currentTime = seconds;
  };
  const load = async (src: string) => {
    player.src = src;
    await player.updateComplete;
    audio().emit('loadedmetadata');
  };
  return { player, news, playTo, load };
}

describe('<daw-player> announcements', () => {
  it('has a polite and an assertive region from the first render, empty', async () => {
    const player = make();
    await player.updateComplete;
    expect(regions(player).map((r) => r.getAttribute('aria-live'))).toEqual([
      'polite',
      'assertive',
    ]);
    expect(said(player)).toEqual([[], []]);
  });

  it('says a message of the page, without rendering the player for it', async () => {
    const { player, news } = await mount();
    const render = vi.spyOn(player, 'render');
    player.announce('Saved');
    player.announce('Upload failed', { assertive: true });
    await pause(400);
    expect(news()).toEqual([['Saved'], ['Upload failed']]);
    expect(render).not.toHaveBeenCalled();
  });

  it('uses announcementText, silences with an empty text, and falls back with one warning', async () => {
    const { player, news, playTo, load } = await mount();
    player.announcementText = {
      untitledTrack: 'Folge 1',
      paused: ({ position }) => `Pause bei ${position}`,
      stopped: () => '',
      tracksLoaded: () => 5 as unknown as string,
    };
    await playTo(3);
    player.pause();
    await pause();
    player.stop();
    await pause();
    await load('b.mp3');
    await pause();
    await load('c.mp3');
    await pause();
    expect(news()).toEqual([['Pause bei 3', 'Folge 1 loaded', 'Folge 1 loaded\u00a0'], []]);
    const about = warn.mock.calls.filter(([m]: unknown[]) =>
      String(m).includes('announcementText.tracksLoaded')
    );
    expect(about).toHaveLength(1);
  });

  it('interrupts for audio that could not be loaded, and says it when it loads after all', async () => {
    const player = make();
    await player.updateComplete;
    audio().emit('error');
    await pause();
    expect(said(player)).toEqual([[], ['Untitled could not be loaded']]);
    player.src = 'a.mp3';
    await player.updateComplete;
    audio().emit('loadedmetadata');
    await pause();
    expect(said(player)).toEqual([['Untitled loaded'], ['Untitled could not be loaded']]);
  });

  it('names its audio by the name attribute, as it was when the audio loaded or failed', async () => {
    const { player, news, load } = await mount();
    player.setAttribute('name', 'Episode 12');
    await pause();
    // A new name alone is not news.
    expect(news()).toEqual([[], []]);
    expect(player.name).toBe('Episode 12');
    // The new audio and its name, in one task.
    player.src = 'b.mp3';
    player.name = ' Episode 13 ';
    await player.updateComplete;
    audio().emit('loadedmetadata');
    // The next name, for the next audio, before the message is said.
    player.name = 'Episode 14';
    await pause();
    player.name = ' Episode 13 ';
    audio().emit('error');
    player.name = 'Episode 14';
    await pause();
    expect(news()).toEqual([['Episode 13 loaded'], ['Episode 13 could not be loaded']]);
    player.name = '  ';
    await load('c.mp3');
    await pause();
    expect(news()[0][1]).toBe('Untitled loaded');
  });

  it('says the same audio again when it failed in between', async () => {
    const { news } = await mount();
    audio().emit('error');
    await pause();
    audio().emit('loadedmetadata');
    await pause();
    // Core ends a text that the region had last in a no-break space.
    expect(news()).toEqual([['Untitled loaded\u00a0'], ['Untitled could not be loaded']]);
  });

  it('says nothing of the same audio that is loaded again', async () => {
    const { player, news, load } = await mount();
    await load('a.mp3');
    await pause();
    document.body.append(player);
    await player.updateComplete;
    audio().emit('loadedmetadata');
    await pause();
    expect(news()).toEqual([[], []]);
  });

  it('says where a pause and a stop left the playhead, and nothing of a play', async () => {
    const { player, news, playTo } = await mount();
    await playTo(3);
    await pause();
    expect(news()).toEqual([[], []]);
    player.pause();
    await pause();
    player.stop();
    await pause();
    expect(news()).toEqual([['Paused at 3 seconds', 'Stopped at 0 seconds'], []]);
  });

  it('says a pause in the task of its play', async () => {
    const { player, news } = await mount();
    player.play();
    player.pause();
    await pause();
    expect(news()).toEqual([['Paused at 0 seconds'], []]);
  });

  it('says nothing of a pause or a stop with nothing played, a seek or a speed', async () => {
    const { player, news, playTo } = await mount();
    player.pause();
    player.stop();
    await pause();
    expect(news()).toEqual([[], []]);
    player.seekTo(4);
    await playTo(5);
    player.seekTo(9);
    player.setPlaybackRate(2);
    await pause();
    expect(news()).toEqual([[], []]);
  });

  it('says where the playhead is when it is moved right after a pause', async () => {
    const { player, news, playTo } = await mount();
    await playTo(4);
    player.pause();
    player.seekTo(1);
    await pause();
    expect(news()).toEqual([['Paused at 1 second'], []]);
  });

  it('says nothing of a pause that a play follows at once', async () => {
    const { player, news, playTo } = await mount();
    await playTo(4);
    player.pause();
    player.play();
    await pause();
    expect(news()).toEqual([[], []]);
  });

  it('says that a play stopped where its audio failed, then that it failed', async () => {
    const { news, playTo } = await mount();
    await playTo(3);
    audio().emit('error');
    await pause(400);
    expect(news()).toEqual([['Stopped at 3 seconds'], ['Untitled could not be loaded']]);
  });

  it('says a stop in the task of its play', async () => {
    const { player, news } = await mount();
    player.play();
    player.stop();
    await pause();
    expect(news()).toEqual([['Stopped at 0 seconds'], []]);
  });

  it('says a second pause and a second stop only once', async () => {
    const { player, news, playTo } = await mount();
    await playTo(3);
    for (const press of ['pause', 'pause', 'stop', 'stop'] as const) {
      player[press]();
      await pause();
    }
    expect(news()).toEqual([['Paused at 3 seconds', 'Stopped at 0 seconds'], []]);
  });

  it('says nothing of a pause that a play took back before new audio came', async () => {
    const { player, news, playTo, load } = await mount();
    await playTo(3);
    player.pause();
    await playTo(3);
    await load('b.mp3');
    await pause();
    expect(news()).toEqual([['Untitled loaded\u00a0'], []]);
  });

  it('says nothing of a stop that a refused play follows at once', async () => {
    const { player, news, playTo } = await mount();
    await playTo(3);
    player.stop();
    FakeAudio.isRefusing = true;
    player.play();
    await pause();
    expect(news()).toEqual([[], []]);
  });

  it('says nothing of the stop by a move that a play of a failed source follows', async () => {
    const { player, news, playTo } = await mount();
    const onError = vi.fn();
    await playTo(3);
    audio().emit('error');
    await pause();
    player.addEventListener('daw-error', onError);
    document.body.append(player);
    player.play();
    await pause();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(news()).toEqual([[], ['Untitled could not be loaded']]);
  });

  it('says that a move in the page stopped it, as <daw-editor> does', async () => {
    const { player, news, playTo } = await mount();
    await playTo(3);
    document.body.append(player);
    await pause();
    expect(news()).toEqual([['Stopped at 0 seconds'], []]);
    document.body.append(player);
    await pause();
    expect(news()).toEqual([['Stopped at 0 seconds'], []]);
  });

  it('says that playback ended, and where the cursor is: where the play began', async () => {
    const { player, news, playTo } = await mount();
    player.seekTo(2);
    await playTo(5);
    audio().end();
    await pause();
    expect(news()).toEqual([['Playback ended, cursor at 2 seconds'], []]);
  });

  it.each(['playing', 'paused', 'stopped'] as const)(
    'says nothing of playback for new audio while %s, but a stop from before it',
    async (phase) => {
      const { player, news, playTo, load } = await mount();
      await playTo(3);
      if (phase !== 'playing') player.pause();
      await pause();
      const before = news()[0].length;
      if (phase === 'stopped') player.stop();
      await load('b.mp3');
      await pause();
      // A repeat only where nothing was said since the first audio loaded.
      const loaded = 'Untitled loaded' + (phase === 'playing' ? '\u00a0' : '');
      expect(news()[0].slice(before)).toEqual(
        phase === 'stopped' ? ['Stopped at 0 seconds', loaded] : [loaded]
      );
    }
  );

  it('still says where a pause was that new audio followed at once', async () => {
    const { player, news, playTo, load } = await mount();
    await playTo(3);
    player.pause();
    await load('b.mp3');
    await pause();
    expect(news()).toEqual([['Paused at 3 seconds', 'Untitled loaded'], []]);
  });

  it('says nothing of a play the browser refuses, nor of the pause just before it', async () => {
    const { player, news, playTo } = await mount();
    const onError = vi.fn();
    player.addEventListener('daw-error', onError);
    FakeAudio.isRefusing = true;
    player.play();
    await pause();
    FakeAudio.isRefusing = false;
    await playTo(3);
    player.pause();
    FakeAudio.isRefusing = true;
    player.play();
    await pause();
    expect(onError).toHaveBeenCalledTimes(2);
    expect(news()).toEqual([[], []]);
  });
});
