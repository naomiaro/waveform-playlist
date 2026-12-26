/**
 * dawcore: `<daw-player>` on the dawcore-native Vite example's player page.
 *
 * An emptied `src` (`src = ''`, #1124) ends the play as a new `src` does, and the audio
 * element fails to load the empty source, reported as any failed `src`; a
 * play then is refused, reported as `daw-error` with `operation: 'play'`.
 * A stop sends `daw-stop` only: the element's `pause` event that follows it
 * sends no `daw-pause`. Removing the `src` attribute changes nothing, as on
 * `<audio>`; setting `src`, to the same value too, starts a new load.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface PlayerProbe extends HTMLElement {
  src: string;
  isPlaying: boolean;
  isPaused: boolean;
  duration: number;
  audioElement: HTMLAudioElement | null;
  currentTime: number;
  play(): void;
  stop(): void;
  seekTo(time: number): void;
}

type Seen = { seen: string[] };

/** Opens the player page and plays the scrubber player until its audio moves. */
async function playScrubber(page: Page) {
  await page.goto(`${BASE}/player.html`);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        const player = document.getElementById('player-scrubber') as PlayerProbe;
        if (player.duration > 0) resolve();
        else player.addEventListener('daw-ready', () => resolve(), { once: true });
      })
  );
  await page.locator('#play-scrubber').click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (document.getElementById('player-scrubber') as PlayerProbe).audioElement!.currentTime
      )
    )
    .toBeGreaterThan(0.2);
}

/** Records the player's events from here on, with `daw-error`'s operation. */
async function recordEvents(page: Page) {
  await page.evaluate(() => {
    const player = document.getElementById('player-scrubber') as PlayerProbe;
    const seen: string[] = [];
    (window as unknown as Seen).seen = seen;
    for (const name of [
      'daw-play',
      'daw-pause',
      'daw-stop',
      'daw-ended',
      'daw-error',
      'daw-ready',
    ]) {
      player.addEventListener(name, (e) => {
        const detail = (e as CustomEvent<{ operation?: string } | undefined>).detail;
        seen.push(detail?.operation ? `${name}:${detail.operation}` : name);
      });
    }
  });
}

const seenEvents = (page: Page) => page.evaluate(() => [...(window as unknown as Seen).seen]);

test.describe('dawcore <daw-player>', { tag: '@webcomponents' }, () => {
  test('emptying src while playing stops the audio, sends daw-stop and daw-error (#1124)', async ({
    page,
  }) => {
    await playScrubber(page);
    await recordEvents(page);
    await page.evaluate(() => {
      (document.getElementById('player-scrubber') as PlayerProbe).src = '';
    });

    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-error:load']);
    const state = await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      return {
        isPlaying: player.isPlaying,
        isPaused: player.isPaused,
        duration: player.duration,
        paused: player.audioElement!.paused,
      };
    });
    expect(state).toEqual({ isPlaying: false, isPaused: false, duration: 0, paused: true });

    // The audio has stopped: its position no longer moves on.
    const position = () =>
      page.evaluate(
        () => (document.getElementById('player-scrubber') as PlayerProbe).audioElement!.currentTime
      );
    const before = await position();
    await page.waitForTimeout(500);
    expect(await position()).toBe(before);
    // No daw-pause came after the stop.
    expect(await seenEvents(page)).toEqual(['daw-stop', 'daw-error:load']);

    // A play now is refused by the audio element, and reported.
    await page.evaluate(() => (document.getElementById('player-scrubber') as PlayerProbe).play());
    await expect
      .poll(() => seenEvents(page))
      .toEqual(['daw-stop', 'daw-error:load', 'daw-error:play']);
    expect(
      await page.evaluate(
        () => (document.getElementById('player-scrubber') as PlayerProbe).isPlaying
      )
    ).toBe(false);
  });

  test('removing the src attribute while playing changes nothing, as on <audio>, also after a move (#1124)', async ({
    page,
  }) => {
    await playScrubber(page);
    await recordEvents(page);
    const position = () =>
      page.evaluate(
        () => (document.getElementById('player-scrubber') as PlayerProbe).audioElement!.currentTime
      );
    await page.evaluate(() =>
      (document.getElementById('player-scrubber') as PlayerProbe).removeAttribute('src')
    );
    const before = await position();
    // The audio plays on.
    await expect.poll(position).toBeGreaterThan(before + 0.2);
    expect(
      await page.evaluate(
        () => (document.getElementById('player-scrubber') as PlayerProbe).isPlaying
      )
    ).toBe(true);
    expect(await seenEvents(page)).toEqual([]);

    // A move after it keeps the audio, as an <audio> keeps its source: the
    // move stops the play, the audio is loaded again (daw-ready, as after
    // any move), and Play plays it.
    await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      player.parentNode!.insertBefore(player, player.nextSibling);
    });
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-ready']);
    await page.locator('#play-scrubber').click();
    await expect.poll(position).toBeGreaterThan(0.2);
    expect(await seenEvents(page)).toEqual(['daw-stop', 'daw-ready', 'daw-play']);
  });

  test('a src that failed to load is not loaded or reported again after a move, as on <audio> (#1124)', async ({
    page,
  }) => {
    await page.goto(`${BASE}/player.html`);
    // Its first src has loaded, so its daw-ready is not in the log.
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          const player = document.getElementById('player-scrubber') as PlayerProbe;
          if (player.duration > 0) resolve();
          else player.addEventListener('daw-ready', () => resolve(), { once: true });
        })
    );
    await recordEvents(page);
    // Not audio (the dev server answers an unknown path with its HTML page).
    await page.evaluate(() => {
      (document.getElementById('player-scrubber') as PlayerProbe).src =
        '/media/audio/no-such-file-1124.mp3';
    });
    await expect.poll(() => seenEvents(page)).toEqual(['daw-error:load']);
    await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      player.parentNode!.insertBefore(player, player.nextSibling);
    });
    await page.waitForTimeout(500);
    expect(await seenEvents(page)).toEqual(['daw-error:load']);
    // A play then is refused, as the audio element refuses a failed source.
    await page.evaluate(() => (document.getElementById('player-scrubber') as PlayerProbe).play());
    await expect.poll(() => seenEvents(page)).toEqual(['daw-error:load', 'daw-error:play']);
    // Setting the same src again starts a new load, as on <audio>: it fails again.
    await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      const url = player.src; // the failed one (set as the property; src does not reflect)
      player.src = url;
    });
    await expect
      .poll(() => seenEvents(page))
      .toEqual(['daw-error:load', 'daw-error:play', 'daw-error:load']);
  });

  test('setting the same src on a playing player loads it again: daw-stop, then daw-ready (#1124)', async ({
    page,
  }) => {
    await playScrubber(page);
    await recordEvents(page);
    await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      const url = player.src;
      player.src = url;
    });
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-ready']);
    const state = await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      return { playing: player.isPlaying, time: player.audioElement!.currentTime };
    });
    expect(state).toEqual({ playing: false, time: 0 });
    await page.waitForTimeout(300);
    expect(await seenEvents(page)).toEqual(['daw-stop', 'daw-ready']);
  });

  test('a player whose first src is empty reports it, as <audio src=""> does; a move does not again (#1124)', async ({
    page,
  }) => {
    await page.goto(`${BASE}/player.html`);
    await page.evaluate(() => {
      const seen: string[] = [];
      (window as unknown as Seen).seen = seen;
      const host = document.createElement('div');
      host.innerHTML = '<daw-player id="player-empty" src=""></daw-player>';
      const player = host.firstElementChild!;
      for (const name of ['daw-play', 'daw-stop', 'daw-error', 'daw-ready']) {
        player.addEventListener(name, (e) => {
          const detail = (e as CustomEvent<{ operation?: string; error?: unknown } | undefined>)
            .detail;
          // A MediaError has no name: its constructor's name stands in.
          const error = detail?.error as { name?: string } | undefined;
          const kind = error ? (error.name ?? error.constructor.name) : '';
          seen.push(detail?.operation ? `${name}:${detail.operation}:${kind}` : name);
        });
      }
      document.body.appendChild(host);
    });
    await expect.poll(() => seenEvents(page)).toEqual(['daw-error:load:MediaError']);
    await page.evaluate(() => (document.getElementById('player-empty') as PlayerProbe).play());
    await expect
      .poll(() => seenEvents(page))
      .toEqual(['daw-error:load:MediaError', 'daw-error:play:NotSupportedError']);
    await page.evaluate(() => {
      const player = document.getElementById('player-empty')!;
      player.parentNode!.appendChild(player); // a move
    });
    await page.waitForTimeout(500);
    expect(await seenEvents(page)).toEqual([
      'daw-error:load:MediaError',
      'daw-error:play:NotSupportedError',
    ]);
  });

  test('Stop and the end of the audio return the cursor to where the play began (#1341)', async ({
    page,
  }) => {
    await playScrubber(page);
    const player = page.locator('#player-scrubber');
    const time = () => player.evaluate((el: PlayerProbe) => el.currentTime);
    await player.evaluate((el: PlayerProbe) => el.seekTo(5));
    await expect.poll(time).toBeGreaterThan(5.2);
    await recordEvents(page);
    await page.locator('#stop-scrubber').click();
    expect(await time()).toBe(5);
    await player.evaluate((el: PlayerProbe) => el.seekTo(el.duration - 0.5));
    const origin = await time();
    await page.locator('#play-scrubber').click();
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-play', 'daw-ended']);
    expect(await time()).toBeCloseTo(origin, 3);
    // The element's late events of all this send nothing more.
    await page.waitForTimeout(300);
    expect(await seenEvents(page)).toEqual(['daw-stop', 'daw-play', 'daw-ended']);
  });

  test('follows a pause and a play made on the audio element (#1341)', async ({ page }) => {
    await playScrubber(page);
    await recordEvents(page);
    const player = page.locator('#player-scrubber');
    const look = () => player.evaluate((el: PlayerProbe) => [el.isPlaying, el.isPaused]);
    await player.evaluate((el: PlayerProbe) => el.audioElement!.pause());
    await expect.poll(look).toEqual([false, true]);
    await player.evaluate((el: PlayerProbe) => void el.audioElement!.play());
    await expect.poll(look).toEqual([true, false]);
    await page.waitForTimeout(300);
    expect(await seenEvents(page)).toEqual(['daw-pause', 'daw-play']);
  });

  test("the example's buttons follow the player, also when the audio element pauses it", async ({
    page,
  }) => {
    const unavailable = () =>
      page.evaluate(() =>
        ['play', 'pause', 'stop'].filter(
          (action) =>
            document.getElementById(`${action}-scrubber`)!.getAttribute('aria-disabled') === 'true'
        )
      );
    await page.goto(`${BASE}/player.html`);
    expect(await unavailable()).toEqual(['pause', 'stop']);
    await playScrubber(page);
    expect(await unavailable()).toEqual(['play']);
    const player = page.locator('#player-scrubber');
    // As a media key does.
    await player.evaluate((el: PlayerProbe) => el.audioElement!.pause());
    await expect.poll(unavailable).toEqual(['pause']);
    await player.evaluate((el: PlayerProbe) => void el.audioElement!.play());
    await expect.poll(unavailable).toEqual(['play']);
    // A press on an unavailable button does nothing: a second play() would send `daw-play`.
    await recordEvents(page);
    await page.locator('#play-scrubber').click({ force: true });
    await page.waitForTimeout(300);
    expect(await seenEvents(page)).toEqual([]);
    await page.locator('#stop-scrubber').click();
    await expect.poll(unavailable).toEqual(['pause', 'stop']);
    await expect(page.locator('#stop-scrubber')).toBeFocused();
    // The end of the audio.
    await player.evaluate((el: PlayerProbe) => el.seekTo(el.duration - 0.5));
    await page.locator('#play-scrubber').click();
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-play', 'daw-ended']);
    expect(await unavailable()).toEqual(['pause', 'stop']);
  });

  test('a play and a stop in one task leave the player stopped (#1341)', async ({ page }) => {
    await playScrubber(page);
    await page.locator('#stop-scrubber').click();
    await recordEvents(page);
    const player = page.locator('#player-scrubber');
    await player.evaluate((el: PlayerProbe) => {
      el.play();
      el.stop();
    });
    await page.waitForTimeout(500);
    expect(await seenEvents(page)).toEqual(['daw-play', 'daw-stop']);
    expect(
      await player.evaluate((el: PlayerProbe) => [
        el.isPlaying,
        el.isPaused,
        el.audioElement!.paused,
      ])
    ).toEqual([false, false, true]);
  });

  test('a play in the task of a new src plays that src (#1341)', async ({ page }) => {
    await playScrubber(page);
    await recordEvents(page);
    const player = page.locator('#player-scrubber');
    await player.evaluate((el: PlayerProbe) => {
      const url = el.src;
      el.src = url;
      el.play();
    });
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop', 'daw-play', 'daw-ready']);
    await expect
      .poll(() => player.evaluate((el: PlayerProbe) => el.currentTime))
      .toBeGreaterThan(0.2);
    expect(await player.evaluate((el: PlayerProbe) => el.isPlaying)).toBe(true);
  });

  test('stop() while playing sends daw-stop and no daw-pause (#1124)', async ({ page }) => {
    await playScrubber(page);
    await recordEvents(page);
    await page.locator('#stop-scrubber').click();
    await expect.poll(() => seenEvents(page)).toEqual(['daw-stop']);
    // The element's pause event of the stop arrives as a task after it.
    await expect
      .poll(() =>
        page.evaluate(
          () => (document.getElementById('player-scrubber') as PlayerProbe).audioElement!.paused
        )
      )
      .toBe(true);
    await page.waitForTimeout(300);
    expect(await seenEvents(page)).toEqual(['daw-stop']);
  });
});
