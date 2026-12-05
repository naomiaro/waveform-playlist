/**
 * dawcore: `<daw-editor>`'s timeline has no end (#851). An empty editor
 * fills its area and is drawn past it, and scrolling to the end of what is
 * drawn finds more timeline, without the browser pulling the scroll position
 * back.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** The visible width of the scroll area and the drawn width of the timeline. */
const measure = (page: Page) =>
  page.evaluate(() => {
    const root = document.querySelector('daw-editor')!.shadowRoot!;
    const area = root.querySelector('.scroll-area') as HTMLElement;
    const timeline = root.querySelector('.timeline') as HTMLElement;
    return {
      visible: area.clientWidth,
      drawn: Math.round(timeline.getBoundingClientRect().width),
      scrollLeft: area.scrollLeft,
    };
  });

test.describe('dawcore: no end of the timeline (#851)', { tag: '@webcomponents' }, () => {
  test('an empty editor is drawn past its area and grows as it is scrolled to the end', async ({
    page,
  }) => {
    await page.goto(`${BASE}/record.html`);
    await page.waitForFunction(() => {
      const root = document.querySelector('daw-editor')?.shadowRoot;
      const area = root?.querySelector('.scroll-area') as HTMLElement | null;
      return !!area && area.clientWidth > 300 && !!root?.querySelector('.timeline');
    });

    // At the start the right edge is one width in: three widths are drawn.
    await expect(async () => {
      const { visible, drawn } = await measure(page);
      expect(drawn).toBe(3 * visible);
    }).toPass();

    const { visible, drawn: before } = await measure(page);
    const scrolledTo = await page.evaluate(() => {
      const area = document
        .querySelector('daw-editor')!
        .shadowRoot!.querySelector('.scroll-area') as HTMLElement;
      area.scrollLeft = area.scrollWidth - area.clientWidth;
      return area.scrollLeft;
    });
    // The reach is now the old end: three widths, so the end is five.
    expect(scrolledTo + visible).toBe(before);
    await expect(async () => {
      const after = await measure(page);
      expect(after.drawn).toBe(before + 2 * visible);
      expect(after.scrollLeft).toBe(scrolledTo);
    }).toPass();
  });
});
