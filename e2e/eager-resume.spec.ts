/**
 * `<daw-editor eager-resume>` lets the audio run at the first tap. Chromium
 * counts a finger as a gesture when it is lifted, not when it goes down: a
 * `resume()` called at its `pointerdown` stays pending.
 *
 * As in refused-play.spec.ts, nothing may be asked of the page through Playwright
 * before the tap: an evaluation counts as a gesture, and so does a locator. The
 * page tells the state of its audio on its console.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

test.use({ hasTouch: true });

test(
  'a tap resumes the audio of an editor with eager-resume',
  { tag: ['@webcomponents'] },
  async ({ page }) => {
    const states: string[] = [];
    page.on('console', (message) => {
      const [, state] = /^audio: (.+)$/.exec(message.text()) ?? [];
      if (state) states.push(state);
    });
    await page.addInitScript(() => {
      // Before the element is defined: it reads the attribute when it connects.
      new MutationObserver((_records, observer) => {
        const editor = document.querySelector('daw-editor');
        if (!editor) return;
        editor.setAttribute('eager-resume', 'document');
        observer.disconnect();
      }).observe(document, { childList: true, subtree: true });

      let last = '';
      setInterval(() => {
        const editor = document.querySelector('daw-editor') as
          | (HTMLElement & { adapter?: { audioContext: AudioContext } | null })
          | null;
        const state = editor?.adapter?.audioContext.state ?? last;
        if (state !== last) console.log(`audio: ${state}`);
        last = state;
      }, 300);
    });
    await page.goto(`${BASE}/record.html`);
    await expect.poll(() => states, { timeout: 30000 }).toEqual(['suspended']);

    // Later than the frame in which the editor starts to listen.
    await new Promise((resolve) => setTimeout(resolve, 1000));
    await page.touchscreen.tap(5, 5);
    await expect.poll(() => states, { timeout: 5000 }).toEqual(['suspended', 'running']);
  }
);
