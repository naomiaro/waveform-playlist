/**
 * The timeline's scroll area in both editors (#1122): a region named by the
 * page (else `Timeline`) and a Tab stop while it has something to scroll,
 * `tabindex="-1"` otherwise (core's `timelineTabIndex`). Chromium already
 * stops on a scroller with nothing focusable in it, Firefox on any scroller
 * that overflows, WebKit on none: the attribute makes every engine stop.
 *
 * The multitrack timeline runs past its container in both editors (the
 * endless timeline, #851), so a zoom never makes it fit: the tests change the
 * width the area has (React, a MediaElement view as long as its audio) or the
 * width of its content (dawcore) and read the tabindex follow.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const REACT_TAGS = { tag: ['@react', '@accessibility'] };
const DAWCORE_TAGS = { tag: ['@webcomponents', '@accessibility'] };

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/**
 * Starts the Tab sequence inside the docs page's `<main>`, once the site's
 * search index has loaded. A focus on the search box while the index loads
 * makes the search plugin focus the box again when loading ends (#1244),
 * which takes focus off the area mid-test; a focus that came back to the
 * page some other way (a re-render) can Tab through the box. Hovering the
 * box loads the index without that focus.
 */
async function startInMain(page: Page) {
  const search = page.locator('input.navbar__search-input');
  await search.hover();
  // Loaded: the plugin has wrapped the input in its own element.
  await expect
    .poll(() => search.evaluate((input) => !input.parentElement?.matches('.navbar__search')), {
      timeout: 30000,
    })
    .toBe(true);
  await page.locator('main').evaluate((main) => {
    main.tabIndex = -1;
    main.focus();
    main.addEventListener('blur', () => main.removeAttribute('tabindex'), { once: true });
  });
}

/** Presses Tab until `area` has focus, at most `limit` times; returns whether it did. */
async function tabTo(page: Page, area: Locator, limit = 80): Promise<boolean> {
  for (let i = 0; i < limit; i++) {
    await page.keyboard.press('Tab');
    if (await area.evaluate((el) => el.matches(':focus'))) return true;
  }
  return false;
}

/** The browser's own focus ring is drawn on the focused area (no project ring, #1108). */
async function expectBrowserRing(area: Locator) {
  await expect(area).toBeFocused();
  await expect(area).toHaveCSS('outline-style', /^(auto|solid)$/);
}

test.describe('React: the timeline scroll area is a region and a Tab stop', REACT_TAGS, () => {
  test('a multitrack view: reached by Tab, named Timeline, scrolled by the arrow keys', async ({
    page,
    baseURL,
  }) => {
    await page.goto(`${baseURL}/examples/recording`);
    await startInMain(page);
    const area = page.getByRole('region', { name: 'Timeline', exact: true });
    await expect(area).toHaveAttribute('data-scroll-container', 'true');
    // The endless timeline runs past the container: a Tab stop.
    await expect(area).toHaveAttribute('tabindex', '0');
    expect(await tabTo(page, area)).toBe(true);
    await expectBrowserRing(area);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });

  test('the ring is still drawn in forced colours', async ({ page, baseURL }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.goto(`${baseURL}/examples/recording`);
    await startInMain(page);
    const area = page.getByRole('region', { name: 'Timeline', exact: true });
    expect(await tabTo(page, area)).toBe(true);
    await expectBrowserRing(area);
  });

  test('two views on a page have their own names', async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multiple-views`);
    await expect(page.getByRole('region', { name: 'View 1 timeline', exact: true })).toBeVisible();
    await expect(page.getByRole('region', { name: 'View 2 timeline', exact: true })).toBeVisible();
  });

  test('a view that fits is out of the Tab order, and a Tab stop once it overflows', async ({
    page,
    baseURL,
  }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.goto(`${baseURL}/examples/fades`);
    const area = page.getByRole('region', { name: 'Linear Fade', exact: true });
    await expect(area).toBeVisible();
    await expect(area).toHaveAttribute('tabindex', '-1');
    // Narrower than the audio: it scrolls now.
    await page.setViewportSize({ width: 360, height: 900 });
    await expect(area).toHaveAttribute('tabindex', '0');
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(area).toHaveAttribute('tabindex', '-1');
  });
});

test.describe('dawcore: the timeline scroll area is a region and a Tab stop', DAWCORE_TAGS, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${DAWCORE}/multiclip.html`);
    await page.waitForFunction(
      () => {
        const editor = document.querySelector('daw-editor') as unknown as {
          tracks?: unknown[];
        } | null;
        return (editor?.tracks?.length ?? 0) >= 4;
      },
      null,
      { timeout: 30000 }
    );
  });

  test('reached by Tab, named Timeline, scrolled by the arrow keys', async ({ page }) => {
    const area = page.getByRole('region', { name: 'Timeline', exact: true });
    await expect(area).toHaveClass(/scroll-area/);
    await expect(area).toHaveAttribute('tabindex', '0');
    expect(await tabTo(page, area)).toBe(true);
    await expectBrowserRing(area);
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => area.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  });

  test('the ring is still drawn in forced colours', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    const area = page.getByRole('region', { name: 'Timeline', exact: true });
    expect(await tabTo(page, area)).toBe(true);
    await expectBrowserRing(area);
  });

  test('timeline-label names it', async ({ page }) => {
    await page.evaluate(() =>
      document.querySelector('daw-editor')!.setAttribute('timeline-label', 'Session')
    );
    await expect(page.getByRole('region', { name: 'Session', exact: true })).toBeVisible();
  });

  test('its tabindex follows the width of its content', async ({ page }) => {
    const area = page.getByRole('region', { name: 'Timeline', exact: true });
    await expect(area).toHaveAttribute('tabindex', '0');
    // Content narrower than the area: everything fits (the endless timeline
    // never does by itself, so its width is set here).
    await page.evaluate(() => {
      const root = document.querySelector('daw-editor')!.shadowRoot!;
      const sheet = new CSSStyleSheet();
      sheet.replaceSync('.timeline { width: 10px !important; }');
      root.adoptedStyleSheets = [...root.adoptedStyleSheets, sheet];
      (window as unknown as { __narrow: CSSStyleSheet }).__narrow = sheet;
    });
    await expect(area).toHaveAttribute('tabindex', '-1');
    await page.evaluate(() => {
      const root = document.querySelector('daw-editor')!.shadowRoot!;
      const sheet = (window as unknown as { __narrow: CSSStyleSheet }).__narrow;
      root.adoptedStyleSheets = root.adoptedStyleSheets.filter((s) => s !== sheet);
    });
    await expect(area).toHaveAttribute('tabindex', '0');
  });
});
