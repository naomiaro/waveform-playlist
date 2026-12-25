import type { Page } from '@playwright/test';

/** Even, so a toggle that follows every repeat ends where it began. */
const HELD_KEYDOWNS = 4;

/** Presses and holds Enter: one keydown, then repeats (`event.repeat`). */
export async function repeatEnter(page: Page) {
  for (let i = 0; i < HELD_KEYDOWNS; i++) {
    await page.keyboard.down('Enter');
    // A redraw and the focus it moves land between two repeats.
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(done)));
  }
}

/**
 * A held Enter, then its keyup. `during` runs while it is down, between two
 * runs of repeats.
 */
export async function holdEnter(page: Page, during?: () => Promise<void>) {
  await repeatEnter(page);
  if (during) {
    await during();
    await repeatEnter(page);
  }
  await page.keyboard.up('Enter');
}
