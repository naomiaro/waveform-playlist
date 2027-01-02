/**
 * #783: a play the browser refuses (the page started it, with no click) is
 * reported at once, in both editors, and the first press of Play then plays.
 * The browser itself refuses here: it leaves the `resume()` of the audio
 * context pending and says nothing.
 *
 * Until the refusal has come nothing may be asked of the page through
 * Playwright: an evaluation counts as a user's gesture, and so does a locator.
 * The page presses its own button and tells what happens on its console.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** Opens the page, which presses Play by itself; resolves with what it was told of it. */
async function openAndPlayWithoutClick(page: Page, url: string): Promise<string> {
  await page.addInitScript(() => {
    const buttonsIn = (root: ParentNode): HTMLButtonElement[] =>
      [...root.querySelectorAll('*')].flatMap((element) => [
        ...(element instanceof HTMLButtonElement ? [element] : []),
        ...(element.shadowRoot ? buttonsIn(element.shadowRoot) : []),
      ]);
    document.addEventListener('daw-error', (event) => {
      const { operation, error } = (event as CustomEvent).detail;
      console.log(`told: daw-error ${operation} ${error.name}`);
    });
    // As text: in Firefox Playwright does not read the name of a logged error.
    const { warn } = console;
    console.warn = (...args) => {
      warn(...args);
      if (String(args[0]).includes('Playback failed')) console.log(`told: ${args.join(' ')}`);
    };
    const press = setInterval(() => {
      const play = buttonsIn(document).find((button) => button.textContent?.trim() === 'Play');
      if (!play || play.disabled || play.getAttribute('aria-disabled') === 'true') return;
      clearInterval(press);
      play.click();
    }, 100);
  });
  const told = page.waitForEvent('console', {
    predicate: (message) => /^told: .*NotAllowedError/.test(message.text()),
    timeout: 30000,
  });
  await page.goto(url);
  return (await told).text();
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

async function expectAtRest(page: Page): Promise<void> {
  await expect(button(page, 'Play')).toBeEnabled();
  await expect(button(page, 'Pause')).toHaveCount(0);
  await expect(button(page, 'Stop')).toHaveAttribute('aria-disabled', 'true');
}

test(
  'React: a play the browser refuses is reported, and the first press plays',
  {
    tag: '@react',
  },
  async ({ page, baseURL }) => {
    const told = await openAndPlayWithoutClick(page, `${baseURL}/examples/minimal`);
    expect(told).toContain('Playback failed');
    await expectAtRest(page);
    const position = page.getByLabel('Audio position');
    await expect(position).toHaveText('00:00:00.000');

    await button(page, 'Play').click();
    await expect(position).not.toHaveText('00:00:00.000', { timeout: 10000 });
    await expect(button(page, 'Pause')).toBeEnabled();
  }
);

test(
  'dawcore: a play the browser refuses is reported, and the first press plays',
  {
    tag: '@webcomponents',
  },
  async ({ page }) => {
    const errors: string[] = [];
    page.on('console', (message) => {
      if (message.text().startsWith('told: daw-error')) errors.push(message.text());
    });
    await openAndPlayWithoutClick(page, `${BASE}/basic.html`);
    await expectAtRest(page);
    expect(errors).toEqual(['told: daw-error play NotAllowedError']);

    await button(page, 'Play').click();
    const time = () =>
      page.evaluate(
        () =>
          (document.querySelector('daw-editor') as unknown as { currentTime: number }).currentTime
      );
    await expect.poll(time).toBeGreaterThan(0);
    await expect(button(page, 'Pause')).toBeEnabled();
  }
);
