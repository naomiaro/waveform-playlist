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

/** Presses ArrowDown through a list that goes on below the window: the focused row stays in it. */
async function arrowDownKeepsRowInWindow(
  page: Page,
  list: Locator,
  cells: Locator,
  height: string
) {
  await expect(cells.nth(3)).toBeAttached({ timeout: 30000 });
  const setTop = () =>
    list.evaluate((el) => {
      const { top } = el.getBoundingClientRect();
      window.scrollTo({ top: window.scrollY + top - window.innerHeight + 60, behavior: 'instant' });
    });
  await list.evaluate((el, px) => {
    Object.assign((el as HTMLElement).style, { height: px, maxHeight: 'none', overflowY: 'auto' });
    document.body.style.paddingBottom = '900px';
  }, height);
  await setTop();
  await cells.first().evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  // With nothing selected the first press selects the focused row.
  await page.keyboard.press('ArrowDown');
  for (let n = 1; n <= 3; n++) {
    await page.keyboard.press('ArrowDown');
    await expect(cells.nth(n)).toBeFocused();
    await expect(cells.nth(n)).toBeInViewport({ ratio: 0.99 });
  }
}

/** Plays with Space from a row that kept the focus, after the reader scrolled away from the list. */
async function playbackLeavesPage(page: Page, list: Locator, cells: Locator) {
  await expect(cells.nth(2)).toBeAttached({ timeout: 30000 });
  await list.evaluate((el) => {
    (el as HTMLElement).style.marginTop = '1500px';
    document.body.style.paddingBottom = '900px';
  });
  const cell = cells.first();
  await cell.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.keyboard.press('Space');
  await expect(cell).toHaveAttribute('aria-current', 'true', { timeout: 10000 });
  await expect(cell).toBeFocused();
  // A scroll of the page would be under way.
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
}

test(
  'React: playback that enters the row with the focus leaves the page where it is',
  { tag: ['@react', '@annotations'] },
  async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/annotations`);
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    const list = page.getByRole('grid').first();
    await playbackLeavesPage(page, list, list.getByRole('gridcell'));
  }
);

test(
  '<daw-annotation-list>: playback that enters the row with the focus leaves the page where it is',
  { tag: ['@webcomponents', '@annotations'] },
  async ({ page }) => {
    await page.goto(`${DAWCORE_BASE}/annotations.html`);
    await page.waitForFunction(
      () => (document.querySelector('daw-editor') as { canPlay?: boolean } | null)?.canPlay === true
    );
    const list = page.locator('daw-annotation-list');
    await playbackLeavesPage(page, list, list.getByRole('gridcell'));
  }
);

for (const [what, reactHeight, dawcoreHeight] of [
  ['shows all its rows', 'auto', 'auto'],
  ['scrolls', '300px', '100px'],
]) {
  test(
    `React: an arrow key in a list that ${what} keeps the focused row in the window`,
    { tag: ['@react', '@annotations', '@accessibility'] },
    async ({ page, baseURL }) => {
      await page.goto(`${baseURL}/examples/annotations`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      const list = page.getByRole('grid').first();
      await arrowDownKeepsRowInWindow(page, list, list.getByRole('gridcell'), reactHeight);
    }
  );

  test(
    `<daw-annotation-list>: an arrow key in a list that ${what} keeps the focused row in the window`,
    { tag: ['@webcomponents', '@annotations', '@accessibility'] },
    async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/annotations.html`);
      const list = page.locator('daw-annotation-list');
      await arrowDownKeepsRowInWindow(page, list, list.getByRole('gridcell'), dawcoreHeight);
    }
  );
}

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
