/**
 * The controls in a <daw-transport> show the element that `for` names, also
 * when it comes later than they do, is replaced, or `for` changes (#499).
 *
 * Why a browser run as well: the order in which a real browser upgrades,
 * connects and reports a mutation. Nothing here hovers or focuses a control:
 * either one makes it read its target again.
 *
 * Runs against the dawcore-native Vite example: `basic.html`, used only for
 * its element definitions; the editors and the transport are built by the test.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

async function open(page: Page): Promise<void> {
  await page.goto(`${BASE}/basic.html`);
  await page.waitForFunction(
    () =>
      customElements.get('daw-editor') !== undefined &&
      customElements.get('daw-transport') !== undefined
  );
  await page.evaluate(() => {
    document.body.innerHTML =
      '<daw-transport for="late"><daw-time-display></daw-time-display>' +
      '<daw-time-format></daw-time-format></daw-transport>';
  });
  // Past the controls' first frame: a target that comes before it is no late one.
  await expect(page.locator('daw-time-display')).toHaveText('--:--:--');
  await page.evaluate(
    () => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  );
}

async function addEditor(page: Page, id: string, format: string): Promise<void> {
  await page.evaluate(
    ([id, format]) =>
      document.body.insertAdjacentHTML(
        'beforeend',
        `<daw-editor id="${id}" time-format="${format}"></daw-editor>`
      ),
    [id, format]
  );
}

test.describe(
  'dawcore: the controls of a <daw-transport> follow its target (#499)',
  { tag: '@webcomponents' },
  () => {
    test('one that comes late, a new `for`, and one that leaves', async ({ page }) => {
      await open(page);
      const readout = page.locator('daw-time-display');
      const format = page.locator('daw-time-format').locator('select');
      await expect(readout).toHaveText('--:--:--');

      await addEditor(page, 'late', 'seconds');
      await expect(format).toHaveValue('seconds');
      await expect(readout).toHaveText('0.000');

      await addEditor(page, 'other', 'hh:mm:ss');
      await page.locator('daw-transport').evaluate((el) => el.setAttribute('for', 'other'));
      await expect(format).toHaveValue('hh:mm:ss');
      await expect(readout).toHaveText('00:00:00');

      await page.locator('#other').evaluate((el) => el.remove());
      await expect(readout).toHaveText('--:--:--');
    });

    test('a pick changes the target, and the readout with it', async ({ page }) => {
      await open(page);
      await addEditor(page, 'late', 'hh:mm:ss');
      const format = page.locator('daw-time-format').locator('select');
      await expect(format).toHaveValue('hh:mm:ss');
      await format.selectOption('seconds');
      await expect(page.locator('daw-time-display')).toHaveText('0.000');
      await expect(format).toHaveValue('seconds');
      expect(
        await page
          .locator('#late')
          .evaluate((el: HTMLElement & { timeFormat?: string }) => el.timeFormat)
      ).toBe('seconds');
    });
  }
);
