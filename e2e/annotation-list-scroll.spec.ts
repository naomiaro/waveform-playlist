/**
 * The annotation list follows the selected row by scrolling itself: the page
 * stays where it is, in both editors. Firefox ignores `container: 'nearest'` of
 * `scrollIntoView()` and moved the page (#1347): the option is taken away here,
 * so that Chromium does as Firefox does.
 */
import { expect, test, type Locator, type Page } from '@playwright/test';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

function withoutContainerOption() {
  const scrollIntoView = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (arg?: boolean | ScrollIntoViewOptions) {
    if (typeof arg !== 'object') return scrollIntoView.call(this, arg);
    const { behavior, block, inline } = arg;
    scrollIntoView.call(this, { behavior, block, inline });
  };
}

/** Selects the last box shown, with the list as a small scroll box below the screen. */
async function selectWithListBelow(page: Page, list: Locator, boxes: Locator) {
  await expect(boxes.nth(2)).toBeVisible({ timeout: 30000 });
  await list.evaluate((el) => {
    Object.assign((el as HTMLElement).style, {
      height: '60px',
      maxHeight: '60px',
      overflowY: 'auto',
      marginTop: '900px',
    });
  });
  const box = boxes.nth(2);
  await box.evaluate((el) => {
    const { top } = el.getBoundingClientRect();
    window.scrollTo({ top: window.scrollY + top - 300, behavior: 'instant' });
  });
  const before = await page.evaluate(() => window.scrollY);
  // The page could go down to the list.
  expect(
    await list.evaluate((el) => el.getBoundingClientRect().top - window.innerHeight)
  ).toBeGreaterThan(0);
  expect(await list.evaluate((el) => el.scrollTop)).toBe(0);

  const { x, y, width, height } = (await box.boundingBox())!;
  await page.mouse.click(x + width / 2, y + height / 2);
  await expect(box).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
  // A smooth scroll of the page would be under way.
  await page.waitForTimeout(500);
  expect(await page.evaluate(() => window.scrollY)).toBe(before);
}

test.beforeEach(({ page }) => page.addInitScript(withoutContainerOption));

test(
  'React: a selected annotation scrolls the list and not the page',
  { tag: ['@react', '@annotations'] },
  async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    const boxes = page.locator('[data-scroll-container] [role="option"]');
    await selectWithListBelow(page, page.getByRole('grid').first(), boxes);
  }
);

test(
  '<daw-annotation-list>: a selected annotation scrolls the list and not the page',
  { tag: ['@webcomponents', '@annotations'] },
  async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/annotations.html`);
    // Before that a click selects nothing.
    await page.waitForFunction(
      () => (document.querySelector('daw-editor') as { canPlay?: boolean } | null)?.canPlay === true
    );
    const boxes = page.locator('daw-editor .annotation-box');
    await selectWithListBelow(page, page.locator('daw-annotation-list'), boxes);
  }
);
