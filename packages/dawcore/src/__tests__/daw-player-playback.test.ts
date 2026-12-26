// `<daw-player>` runs on core's play state, as `MediaElementProvider` does
// (#1341): where the cursor goes, and which events tell of it. The rules are
// core's (`createPlayback.test.ts`), and `playSequences.test.ts` compares the
// two at random.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DawPlayerElement } from '../elements/daw-player';
import { FakeAudio } from '../../../../scripts/testing/fake-audio.mjs';

const audio = () => FakeAudio.last;
const tasks = () => new Promise((resolve) => setTimeout(resolve, 5));

beforeAll(async () => {
  await import('../index');
});
let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  FakeAudio.isRefusing = false;
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  vi.stubGlobal('cancelAnimationFrame', () => {});
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const EVENTS = ['play', 'pause', 'stop', 'ended', 'error', 'starting'];

async function mount() {
  const player = document.createElement('daw-player');
  player.src = 'a.mp3';
  document.body.append(player);
  await player.updateComplete;
  audio().emit('loadedmetadata');
  let seen: string[] = [];
  for (const name of EVENTS) {
    player.addEventListener('daw-' + name, (event) => {
      const detail = (event as CustomEvent<{ operation?: string } | null>).detail;
      seen.push(name + (detail?.operation ? ':' + detail.operation : ''));
    });
  }
  /** The events since the last look, after the audio element's own have come. */
  const events = async () => {
    await tasks();
    const told = seen;
    seen = [];
    return told;
  };
  const playFrom = async (from: number, to = from) => {
    player.seekTo(from);
    player.play();
    await tasks();
    audio().currentTime = to;
  };
  return { player, events, playFrom };
}

describe('<daw-player> on the shared play state', () => {
  it('Stop returns to where the play began, and so does the end of the audio', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(7, 20);
    player.stop();
    expect(player.currentTime).toBe(7);
    expect(await events()).toEqual(['play', 'stop']);
    await playFrom(9);
    audio().end();
    expect(player.currentTime).toBe(9);
    expect([player.isPlaying, player.isPaused]).toEqual([false, false]);
    expect(await events()).toEqual(['play', 'ended']);
  });

  it('a seek moves where Stop returns to, held to the length of the audio', async () => {
    const { player, playFrom } = await mount();
    await playFrom(2);
    player.seekTo(30);
    audio().currentTime = 40;
    player.stop();
    expect(player.currentTime).toBe(30);
    await playFrom(2);
    player.seekTo(Infinity);
    player.stop();
    expect(player.currentTime).toBe(120);
  });

  it('tells the time it rests at before the event', async () => {
    const { player, playFrom } = await mount();
    await playFrom(7, 20);
    const told: unknown[] = [];
    player.addEventListener('daw-timeupdate', (e) =>
      told.push((e as CustomEvent<{ time: number }>).detail.time)
    );
    player.addEventListener('daw-stop', () => told.push('stop'));
    player.stop();
    expect(told).toEqual([7, 'stop']);
  });

  it('a Stop with nothing playing or paused does nothing', async () => {
    const { player, events } = await mount();
    player.seekTo(5);
    player.stop();
    expect(player.currentTime).toBe(5);
    expect(await events()).toEqual([]);
  });

  it('a play and a stop, or a pause, in one task end as asked', async () => {
    const { player, events } = await mount();
    player.play();
    player.stop();
    expect(await events()).toEqual(['play', 'stop']);
    expect([player.isPlaying, player.isPaused]).toEqual([false, false]);
    player.play();
    player.pause();
    expect(await events()).toEqual(['play', 'pause']);
    expect([player.isPlaying, player.isPaused]).toEqual([false, true]);
    player.play();
    player.pause();
    player.play();
    expect(await events()).toEqual(['play', 'pause', 'play']);
    expect([player.isPlaying, audio().paused]).toEqual([true, false]);
  });

  it('audio that fails while it plays ends the play, where it was', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(1, 6);
    audio().emit('error');
    expect(player.isPlaying).toBe(false);
    expect(player.currentTime).toBe(6);
    expect(audio().paused).toBe(true);
    expect(await events()).toEqual(['play', 'stop', 'error:load']);
  });

  it('audio that fails while paused leaves the pause', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(1, 6);
    player.pause();
    audio().emit('error');
    expect(player.isPaused).toBe(true);
    expect(await events()).toEqual(['play', 'pause', 'error:load']);
  });

  it('a play the browser refuses rests where it was to start, with one daw-stop and the error', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(3, 8);
    player.pause();
    await events();
    FakeAudio.isRefusing = true;
    const times = vi.fn();
    player.addEventListener('daw-timeupdate', times);
    player.play();
    expect(await events()).toEqual(['play', 'stop', 'error:play']);
    // Rests once, and the refusal is warned of once: by the engine.
    expect(times).toHaveBeenCalledTimes(1);
    expect(
      warn.mock.calls.filter((call: unknown[]) => String(call[0]).includes('failed'))
    ).toHaveLength(1);
    expect(player.currentTime).toBe(8);
    expect([player.isPlaying, player.isPaused]).toEqual([false, false]);
  });

  it('a source the element cannot play is refused at once, with no daw-play', async () => {
    const { player, events } = await mount();
    audio().error = { code: 4, message: 'no' };
    audio().emit('error');
    player.play();
    expect(await events()).toEqual(['error:load', 'error:play']);
  });

  it('follows a pause and a play made on the audio element (a media key, the page)', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(0, 4);
    player.audioElement!.pause();
    expect(await events()).toEqual(['play', 'pause']);
    expect(player.isPaused).toBe(true);
    void player.audioElement!.play();
    expect(await events()).toEqual(['play']);
    expect(player.isPlaying).toBe(true);
    player.stop();
    expect(player.currentTime).toBe(4);
  });

  it('plays from where the page put the audio element', async () => {
    const { player } = await mount();
    player.audioElement!.currentTime = 12;
    player.play();
    expect(audio().currentTime).toBe(12);
  });

  it('plays a src that was set in the same task', async () => {
    const player = document.createElement('daw-player');
    document.body.append(player);
    await player.updateComplete;
    player.src = 'a.mp3';
    player.play();
    const first = audio();
    await tasks();
    expect(first.src).toBe('a.mp3');
    expect([player.isPlaying, first.paused, audio() === first]).toEqual([true, false, true]);
  });

  it('a play that a daw-stop listener starts for a new src is the new audio, from 0', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(5, 9);
    player.addEventListener('daw-stop', () => player.play(), { once: true });
    player.src = 'b.mp3';
    expect(await events()).toEqual(['play', 'stop', 'play']);
    expect(audio().src).toBe('b.mp3');
    expect([player.isPlaying, player.currentTime]).toEqual([true, 0]);
  });

  it.each(['playing', 'paused'])(
    'a new src or a move while %s: one daw-stop, at 0',
    async (was) => {
      const { player, events, playFrom } = await mount();
      for (const change of [
        () => void (player.src = 'b.mp3'),
        () => document.body.append(player),
        () => player.remove(),
      ]) {
        await playFrom(5, 9);
        if (was === 'paused') player.pause();
        await events();
        change();
        expect(await events()).toEqual(['stop']);
        expect([player.isPlaying, player.isPaused, player.currentTime]).toEqual([false, false, 0]);
        audio().emit('loadedmetadata');
      }
    }
  );

  it('a play in a daw-stop listener of a removal does nothing', async () => {
    const { player, events, playFrom } = await mount();
    await playFrom(5);
    player.addEventListener('daw-stop', () => player.play());
    await events();
    player.remove();
    expect(await events()).toEqual(['stop']);
    expect(player.isPlaying).toBe(false);
  });

  it('a player with no src does not play, with a warning', async () => {
    const player = document.createElement('daw-player');
    document.body.append(player);
    await player.updateComplete;
    const onEvent = vi.fn();
    player.addEventListener('daw-play', onEvent);
    player.addEventListener('daw-error', onEvent);
    player.play();
    expect(player.isPlaying).toBe(false);
    expect(onEvent).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('keeps a seek made before the audio has loaded, in the task of its src too', async () => {
    const { player } = await mount();
    player.src = 'b.mp3';
    // A real load() empties the length until the new metadata arrives.
    audio().duration = NaN;
    player.seekTo(30);
    await player.updateComplete;
    expect([audio().src, player.currentTime]).toEqual(['b.mp3', 30]);
    const playhead = player.shadowRoot!.querySelector('daw-playhead')!;
    const setPosition = vi.spyOn(playhead, 'setPosition');
    audio().duration = 120;
    audio().emit('loadedmetadata');
    await player.updateComplete;
    expect(setPosition).toHaveBeenCalled();
    player.play();
    expect(audio().currentTime).toBe(30);
  });

  it('out of the page a play loads and plays nothing, with a warning', async () => {
    const player = document.createElement('daw-player');
    player.src = 'a.mp3';
    player.seekTo(3);
    player.play();
    expect([player.audioElement, player.isPlaying]).toEqual([null, false]);
    expect(warn).toHaveBeenCalledTimes(1);
    document.body.append(player);
    await player.updateComplete;
    player.play();
    expect(audio().src).toBe('a.mp3');
    expect(player.isPlaying).toBe(true);
  });

  it('refuses a time that is no number, with a warning', async () => {
    const { player, playFrom } = await mount();
    await playFrom(5);
    player.seekTo(NaN);
    player.seekTo('8' as unknown as number);
    expect(audio().currentTime).toBe(5);
    expect(player.isPlaying).toBe(true);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a seek before the player is in the page is kept, for its first audio only', async () => {
    const player = document.createElement('daw-player');
    player.src = 'a.mp3';
    player.seekTo(5);
    document.body.append(player);
    await player.updateComplete;
    expect([player.currentTime, audio().currentTime]).toEqual([5, 5]);
    player.src = 'b.mp3';
    await player.updateComplete;
    expect(player.currentTime).toBe(0);
  });
});

// `mediaElementOutsidePlay.test.tsx` has the same rows for `MediaElementProvider`.
describe('what the engine reports, in each state of the player', () => {
  /** Stopped at 1, or a play from 3 that is at 5. */
  const bring = async (phase: string) => {
    const test = await mount();
    const { player, events, playFrom } = test;
    if (phase === 'stopped') player.seekTo(1);
    else {
      await playFrom(3, 5);
      if (phase === 'paused') player.pause();
    }
    await events();
    const look = () => [
      player.isPlaying ? 'playing' : player.isPaused ? 'paused' : 'stopped',
      player.currentTime,
    ];
    return { ...test, look };
  };

  it.each(['stopped', 'paused'])('a seek of the page while %s moves the cursor', async (phase) => {
    const { player, events, look } = await bring(phase);
    const times: number[] = [];
    player.addEventListener('daw-timeupdate', (e) =>
      times.push((e as CustomEvent<{ time: number }>).detail.time)
    );
    const seeks = vi.fn();
    audio().addEventListener('seeking', seeks);
    audio().currentTime = 7;
    expect(await events()).toEqual([]);
    expect([look(), times]).toEqual([[phase, 7], [7]]);
    // The element is there: it is not told to seek once more.
    expect(seeks).toHaveBeenCalledTimes(1);
    player.play();
    player.stop();
    expect(look()).toEqual(['stopped', 7]);
  });

  it('a paused player that the page has moved returns there on Stop', async () => {
    const { player, events, look } = await bring('paused');
    audio().currentTime = 7;
    await events();
    player.stop();
    expect(look()).toEqual(['stopped', 7]);
  });

  it('a seek of the page during a play does not make another play of it', async () => {
    const { player, events, look } = await bring('playing');
    audio().currentTime = 9;
    expect(await events()).toEqual([]);
    expect(look()).toEqual(['playing', 9]);
    player.stop();
    expect(look()).toEqual(['stopped', 3]);
  });

  it.each(['stopped', 'paused'])(
    'the clock while %s, which may settle, moves nothing',
    async (phase) => {
      const { events, look } = await bring(phase);
      const before = look();
      audio()._time -= 0.2;
      audio().emit('timeupdate');
      expect([await events(), look()]).toEqual([[], before]);
    }
  );

  it.each([
    ['load()', 'playing', ['stop']],
    ['load()', 'paused', ['stop']],
    ['load()', 'stopped', []],
    ['another src', 'playing', ['stop']],
    ['another src', 'paused', ['stop']],
  ])('%s of the page while %s: stopped at 0, and not said', async (how, phase, told) => {
    const { player, events, look } = await bring(phase);
    const said = vi.spyOn(player._announcements, 'playback');
    const times = vi.fn();
    player.addEventListener('daw-timeupdate', times);
    if (how === 'load()') audio().load();
    else audio().src = 'page.mp3';
    expect(await events()).toEqual(told);
    expect(look()).toEqual(['stopped', 0]);
    // The playhead is drawn there, once.
    expect(times).toHaveBeenCalledTimes(1);
    expect(said.mock.calls.filter(([news]) => news.what !== 'seeked')).toEqual([]);
    player.play();
    expect(audio().currentTime).toBe(0);
  });

  it.each(['playing', 'paused'])(
    'a load of the page while %s that it plays at once is another play',
    async (phase) => {
      const { player, events, look } = await bring(phase);
      audio().src = 'page.mp3';
      void audio().play();
      expect(await events()).toEqual(['stop', 'play']);
      expect(audio().paused).toBe(false);
      player.stop();
      expect(look()).toEqual(['stopped', 0]);
      expect(audio().paused).toBe(true);
    }
  );

  it.each([
    ['seekTo', (player: DawPlayerElement) => player.seekTo(6), 6],
    ['playbackRate', (player: DawPlayerElement) => player.setPlaybackRate(2), 0],
  ] as const)(
    '%s in the task of a load of the page does not play on',
    async (_name, call, time) => {
      const { player, events, look } = await bring('playing');
      for (const load of [() => audio().load(), () => void (audio().src += '?')]) {
        player.play();
        await events();
        load();
        call(player);
        expect(await events()).toEqual(['stop']);
        expect([look(), audio().paused]).toEqual([['stopped', time], true]);
      }
    }
  );

  it('a seek in the task of a pause made on the element does not play on', async () => {
    const { player, events, look } = await bring('playing');
    audio().pause();
    player.seekTo(6);
    expect(await events()).toEqual(['pause']);
    expect([look(), audio().paused]).toEqual([['paused', 6], true]);
  });

  it('a seek after a play of the player in the task of a load moves that play', async () => {
    const { player, look } = await bring('playing');
    audio().load();
    player.play();
    player.seekTo(6);
    await tasks();
    expect([look(), audio().paused]).toEqual([['playing', 6], false]);
  });

  it('a seek as the audio reaches its end is no pause', async () => {
    const { player, events, look } = await bring('playing');
    audio().addEventListener('timeupdate', () => player.seekTo(5), { once: true });
    audio().end();
    expect(await events()).toEqual(['ended']);
    expect(look()).toEqual(['stopped', 5]);
  });

  it('two loads of the page in one task put the speed back too', async () => {
    const { player } = await bring('stopped');
    player.setPlaybackRate(2);
    await tasks();
    audio().src = 'page.mp3';
    audio().load();
    await tasks();
    expect([audio().playbackRate, player.playbackRate]).toEqual([1, 1]);
  });

  it('a src of the page that fails: daw-stop, then daw-error', async () => {
    const { player, events } = await bring('playing');
    audio().src = 'bad.mp3';
    await tasks();
    audio().emit('error');
    expect(await events()).toEqual(['stop', 'error:load']);
    expect([player.isPlaying, player.isPaused]).toEqual([false, false]);
  });

  it('a pause made in the task of a new src of the player stands', async () => {
    const { player, events, look } = await bring('playing');
    player.src = 'b.mp3';
    player.play();
    player.pause();
    expect(await events()).toEqual(['stop', 'play', 'pause']);
    expect(look()).toEqual(['paused', 0]);
    // The load of the page after it is not that one.
    audio().load();
    expect(await events()).toEqual(['stop']);
  });

  it('the load of a page in the task of a new src ends the play of both', async () => {
    const { player, events, look } = await bring('playing');
    player.src = 'b.mp3';
    player.play();
    audio().load();
    expect(await events()).toEqual(['stop', 'play', 'stop']);
    expect(look()).toEqual(['stopped', 0]);
  });

  it.each([
    ['paused', 5],
    ['stopped', 1],
  ])('an end reported while %s ends nothing', async (phase, time) => {
    const { events, look } = await bring(phase);
    audio().emit('ended');
    expect([await events(), look()]).toEqual([[], [phase, time]]);
  });

  it('a refusal of a play that is paused already is not told', async () => {
    const { player, events } = await bring('stopped');
    FakeAudio.isRefusing = true;
    player.play();
    player.pause();
    expect(await events()).toEqual(['play', 'pause']);
  });

  it.each(['playing', 'paused', 'stopped'])(
    'the speed of the element is followed while %s',
    async (phase) => {
      const { player, events } = await bring(phase);
      audio().playbackRate = 2;
      await events();
      expect(player.playbackRate).toBe(2);
      audio().load();
      await events();
      expect(player.playbackRate).toBe(1);
    }
  );

  it('an element it has let go of is not followed any more', async () => {
    const { player, events } = await bring('playing');
    const old = audio();
    document.body.append(player);
    player.seekTo(4);
    player.play();
    player.pause();
    await events();
    old.load();
    expect(await events()).toEqual([]);
    expect([player.isPaused, player.currentTime]).toEqual([true, 4]);
  });

  it('a move after a new src leaves nothing of its load to wait for', async () => {
    const { player, events } = await bring('playing');
    player.src = 'b.mp3';
    await player.updateComplete;
    document.body.append(player);
    player.play();
    player.pause();
    await events();
    audio().load();
    expect(await events()).toEqual(['stop']);
  });
});
