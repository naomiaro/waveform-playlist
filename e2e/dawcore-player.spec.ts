/**
 * dawcore: `<daw-player>` on the dawcore-native Vite example's player page.
 *
 * An emptied `src` (#1124) ends the play as a new `src` does, and the audio
 * element fails to load the empty source, reported as any failed `src`.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface PlayerProbe extends HTMLElement {
  src: string;
  isPlaying: boolean;
  isPaused: boolean;
  duration: number;
  audioElement: HTMLAudioElement | null;
}

test.describe('dawcore <daw-player>', { tag: '@webcomponents' }, () => {
  test('emptying src while playing stops the audio, sends daw-stop and daw-error (#1124)', async ({
    page,
  }) => {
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
    // Playing: the element's position moves on.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (document.getElementById('player-scrubber') as PlayerProbe).audioElement!.currentTime
        )
      )
      .toBeGreaterThan(0.2);

    await page.evaluate(() => {
      const player = document.getElementById('player-scrubber') as PlayerProbe;
      const seen: string[] = [];
      (window as unknown as { seen: string[] }).seen = seen;
      for (const name of ['daw-stop', 'daw-error', 'daw-ready']) {
        player.addEventListener(name, (e) => {
          const detail = (e as CustomEvent<{ operation?: string } | undefined>).detail;
          seen.push(detail?.operation ? `${name}:${detail.operation}` : name);
        });
      }
      player.src = '';
    });

    await expect
      .poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen))
      .toEqual(['daw-stop', 'daw-error:load']);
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
  });
});
