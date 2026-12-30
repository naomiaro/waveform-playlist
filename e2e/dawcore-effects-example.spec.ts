/**
 * The dawcore-native effects page redraws a rack on every change, which
 * replaces the button that was pressed. The focus goes on in the new rack.
 */
import { test, expect } from '@playwright/test';
import { holdEnter } from './hold-enter';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

test.describe(
  'dawcore-native effects page',
  { tag: ['@webcomponents', '@effects', '@accessibility'] },
  () => {
    test('the focus stays in the rack after Bypass and Remove', async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/effects.html`);
      const add = page.locator('#add-compressor');
      await add.click();
      await add.click();
      const rack = page.locator('#master-rack');
      const bypasses = rack.getByRole('button', { name: 'Bypass' });
      const removes = rack.getByRole('button', { name: 'Remove' });
      await expect(removes).toHaveCount(2);

      await bypasses.nth(1).focus();
      await page.keyboard.press('Enter');
      await expect(bypasses.nth(1)).toHaveAttribute('aria-pressed', 'true');
      await expect(bypasses.nth(1)).toBeFocused();

      await removes.first().focus();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(1);
      await expect(removes).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(removes).toHaveCount(0);
      await expect(add).toBeFocused();
    });

    test('a held Enter removes one effect, toggles Bypass once and adds one', async ({ page }) => {
      await page.goto(`${DAWCORE_BASE}/effects.html`);
      const add = page.locator('#add-compressor');
      const rack = page.locator('#master-rack');
      const removes = rack.getByRole('button', { name: 'Remove' });
      const bypass = rack.getByRole('button', { name: 'Bypass' }).first();
      for (let i = 0; i < 3; i++) await add.click();
      await expect(removes).toHaveCount(3);

      await bypass.focus();
      await holdEnter(page);
      await expect(bypass).toHaveAttribute('aria-pressed', 'true');

      await removes.first().focus();
      await holdEnter(page);
      await expect(removes).toHaveCount(2);

      await add.focus();
      await holdEnter(page);
      await expect(removes).toHaveCount(3);
    });
  }
);
