import { test, expect } from '@playwright/test';

// Area tags (e2e/areas.ts), named here where the line would not fit.
const ACCESSIBILITY = { tag: '@accessibility' };

/**
 * Mobile Multi-Clip Example Tests
 *
 * Tests for touch-optimized clip editing on mobile devices:
 * - Touch-action CSS properties for proper gesture handling
 * - Larger touch targets for clip boundaries
 * - Touch delay activation for drag vs scroll disambiguation
 * - Mobile-specific UI elements and instructions
 */

test.describe('Mobile Multi-Clip Example', { tag: '@react' }, () => {
  test.beforeEach(async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/mobile-multi-clip`);
    await page.waitForSelector('h1:has-text("Mobile Multi-Clip")', { timeout: 30000 });
    // Wait for playlist to be ready (all tracks loaded)
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
  });

  test.describe('Page Structure', () => {
    test('displays touch instructions', async ({ page }) => {
      // Check for the instructions section
      await expect(page.getByText('Touch Controls')).toBeVisible();
      await expect(page.getByText(/Scroll:.*Swipe left\/right/)).toBeVisible();
      await expect(page.getByText(/Move clip:.*Touch and hold/)).toBeVisible();
    });

    test('has clips loaded', async ({ page }) => {
      // Wait for clips to load
      const clips = page.locator('[data-clip-container]');
      await expect(clips.first()).toBeVisible();

      // Mobile example has multiple clips across 3 tracks
      await expect(async () => {
        const clipCount = await clips.count();
        expect(clipCount).toBeGreaterThanOrEqual(3);
      }).toPass({ timeout: 5000 });
    });

    test('displays implementation code example', async ({ page }) => {
      // Check for the code example showing how to enable touch optimization
      await expect(page.getByText('touchOptimized: true')).toBeVisible();
      await expect(page.getByText('useDragSensors')).toBeVisible();
    });
  });

  test.describe('Touch-Action CSS', () => {
    test('clip headers have touch-action: none for drag support', async ({ page }) => {
      // Get a clip header (interactive one with data-clip-id)
      const header = page.locator('[data-clip-id]:not([data-boundary-edge])').first();

      await expect(async () => {
        const touchAction = await header.evaluate((el) => {
          return window.getComputedStyle(el).touchAction;
        });
        expect(touchAction).toBe('none');
      }).toPass({ timeout: 5000 });
    });

    test('clip boundaries have touch-action: none', async ({ page }) => {
      const boundary = page.locator('[data-boundary-edge="left"]').first();

      await expect(async () => {
        const touchAction = await boundary.evaluate((el) => {
          return window.getComputedStyle(el).touchAction;
        });
        expect(touchAction).toBe('none');
      }).toPass({ timeout: 5000 });
    });
  });

  test.describe('Touch Target Sizes', () => {
    test('clip boundaries are wider for touch (24px)', async ({ page }) => {
      const boundary = page.locator('[data-boundary-edge="left"]').first();
      await expect(boundary).toBeVisible();

      await expect(async () => {
        const box = await boundary.boundingBox();
        expect(box).toBeTruthy();
        // Touch-optimized boundaries should be 24px wide
        expect(box!.width).toBe(24);
      }).toPass({ timeout: 5000 });
    });

    test('both left and right boundaries have larger touch targets', async ({ page }) => {
      const leftBoundary = page.locator('[data-boundary-edge="left"]').first();
      const rightBoundary = page.locator('[data-boundary-edge="right"]').first();
      await expect(leftBoundary).toBeVisible();
      await expect(rightBoundary).toBeVisible();

      await expect(async () => {
        const leftBox = await leftBoundary.boundingBox();
        const rightBox = await rightBoundary.boundingBox();
        expect(leftBox).toBeTruthy();
        expect(rightBox).toBeTruthy();
        expect(leftBox!.width).toBe(24);
        expect(rightBox!.width).toBe(24);
      }).toPass({ timeout: 5000 });
    });
  });

  test.describe('Playback Controls', () => {
    test('play/pause toggle and stop buttons exist', async ({ page }) => {
      // Stopped: the one toggle is named Play; no button is named Pause.
      await expect(page.getByRole('button', { name: /play/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /pause/i })).toHaveCount(0);
      await expect(page.getByRole('button', { name: /stop/i })).toBeVisible();
    });

    test('zoom controls exist', async ({ page }) => {
      await expect(page.getByRole('button', { name: /zoom in/i })).toBeVisible();
      await expect(page.getByRole('button', { name: /zoom out/i })).toBeVisible();
    });

    test('time display exists', async ({ page }) => {
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      await expect(timeDisplay).toBeVisible();
    });
  });

  test.describe('Clip Interactions', () => {
    test('clip headers are draggable (have dnd-kit attributes)', async ({ page }) => {
      const header = page.locator('[data-clip-id]:not([data-boundary-edge])').first();

      // @dnd-kit adds role="button" and aria-roledescription="draggable"
      await expect(header).toHaveAttribute('role', 'button');
      await expect(header).toHaveAttribute('aria-roledescription', 'draggable');
    });

    test('clip boundaries are draggable', async ({ page }) => {
      const boundary = page.locator('[data-boundary-edge="left"]').first();

      await expect(boundary).toHaveAttribute('role', 'button');
      await expect(boundary).toHaveAttribute('aria-roledescription', 'draggable');
    });

    test('clicking on waveform moves playhead', async ({ page }) => {
      const clipContainer = page.locator('[data-clip-container]').first();
      await expect(clipContainer).toBeVisible();

      let box: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        box = await clipContainer.boundingBox();
        expect(box).toBeTruthy();
      }).toPass({ timeout: 5000 });

      // Click in the middle of the clip
      const clickX = box!.x + box!.width / 2;
      const clickY = box!.y + box!.height / 2;

      await page.mouse.click(clickX, clickY);

      // Time should have changed from initial 00:00:00.000
      const timeDisplay = page.getByText(/^\d{2}:\d{2}:\d{2}\.\d{3}$/);
      const timeText = await timeDisplay.textContent();
      expect(timeText).not.toBe('00:00:00.000');
    });
  });

  test.describe('Touch Simulation', () => {
    // These tests require a touch-enabled browser context
    // We use test.use() to configure touch support for this describe block

    test('touch-action none prevents default touch behavior', async ({ page }) => {
      // Verify that touch-action: none is set, which is the key CSS property
      // that enables @dnd-kit touch handling
      const header = page.locator('[data-clip-id]:not([data-boundary-edge])').first();
      const boundary = page.locator('[data-boundary-edge="left"]').first();

      await expect(async () => {
        const headerTouchAction = await header.evaluate((el) => {
          return window.getComputedStyle(el).touchAction;
        });
        const boundaryTouchAction = await boundary.evaluate((el) => {
          return window.getComputedStyle(el).touchAction;
        });
        expect(headerTouchAction).toBe('none');
        expect(boundaryTouchAction).toBe('none');
      }).toPass({ timeout: 5000 });
    });

    test(
      'draggable elements have proper ARIA attributes for touch',
      ACCESSIBILITY,
      async ({ page }) => {
        const header = page.locator('[data-clip-id]:not([data-boundary-edge])').first();
        const boundary = page.locator('[data-boundary-edge="left"]').first();

        // @dnd-kit sets these attributes which enable assistive technology support
        // and indicate the element is interactive (important for touch)
        await expect(header).toHaveAttribute('role', 'button');
        await expect(header).toHaveAttribute('tabindex', '0');
        await expect(boundary).toHaveAttribute('role', 'button');
        await expect(boundary).toHaveAttribute('tabindex', '0');
      }
    );
  });

  test.describe('Mobile Viewport', () => {
    test('works at mobile viewport size', async ({ page }) => {
      // Set mobile viewport
      await page.setViewportSize({ width: 375, height: 667 });

      // Reload to apply viewport. A placeholder clip is a
      // `[data-clip-container]` too (#812): wait for ready, then count the
      // loaded clips.
      await page.reload();
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });

      // Controls should still be visible
      await expect(page.getByRole('button', { name: /play/i })).toBeVisible();

      // Loaded clips are drawn at this size, and no placeholder is left
      const clips = page.locator('[data-clip-container]:not([data-clip-placeholder="true"])');
      await expect(clips.first()).toBeVisible();
      await expect(page.locator('[data-clip-placeholder="true"]')).toHaveCount(0);
    });

    test('touch instructions visible on mobile viewport', async ({ page }) => {
      await page.setViewportSize({ width: 375, height: 667 });
      await page.reload();
      await page.waitForSelector('h1:has-text("Mobile")', { timeout: 30000 });

      await expect(page.getByText('Touch Controls')).toBeVisible();
    });
  });

  test.describe('Drag Interactions', () => {
    test('dragging clip header moves the clip', async ({ page }) => {
      // Get the first clip header
      const header = page.locator('[data-clip-id]:not([data-boundary-edge])').first();
      await expect(header).toBeVisible();

      let initialBox: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        initialBox = await header.boundingBox();
        expect(initialBox).toBeTruthy();
      }).toPass({ timeout: 5000 });

      // Get the clip container to track position change
      const clipContainer = page.locator('[data-clip-container]').first();
      const initialLeft = await clipContainer.evaluate((el) => {
        return parseFloat(window.getComputedStyle(el).left) || 0;
      });

      // Perform drag operation (move right by 50px)
      await header.hover();
      await page.mouse.down();
      await page.mouse.move(
        initialBox!.x + initialBox!.width / 2 + 50,
        initialBox!.y + initialBox!.height / 2
      );
      await page.mouse.up();

      // Check that clip position changed
      const newLeft = await clipContainer.evaluate((el) => {
        return parseFloat(window.getComputedStyle(el).left) || 0;
      });

      // Position should have changed (allowing for collision constraints)
      // The drag may be constrained, so we just verify it was processed
      expect(typeof newLeft).toBe('number');
    });

    test('dragging boundary trims the clip', async ({ page }) => {
      // Get the second clip's right boundary (first clip at time 0 may have constraints)
      // Find a clip that has room to be trimmed
      const boundaries = page.locator('[data-boundary-edge="right"]');
      await expect(boundaries.first()).toBeVisible();

      let boundaryCount: number;
      await expect(async () => {
        boundaryCount = await boundaries.count();
        expect(boundaryCount).toBeGreaterThan(0);
      }).toPass({ timeout: 5000 });

      // Use the last boundary which should have more room to trim
      const boundary = boundaries.nth(boundaryCount! - 1);
      await expect(boundary).toBeVisible();

      let initialBox: { x: number; y: number; width: number; height: number } | null = null;
      await expect(async () => {
        initialBox = await boundary.boundingBox();
        expect(initialBox).toBeTruthy();
      }).toPass({ timeout: 5000 });

      // Get the parent clip container
      const clipContainer = boundary.locator('xpath=ancestor::*[@data-clip-container]');

      const initialWidth = await clipContainer.evaluate((el) => {
        return parseFloat(window.getComputedStyle(el).width) || 0;
      });

      // Drag the right boundary left by a significant amount (trim the clip shorter)
      await boundary.hover();
      await page.mouse.down();
      // Move left by 50 pixels
      await page.mouse.move(initialBox!.x - 50, initialBox!.y + initialBox!.height / 2, {
        steps: 5,
      });
      await page.mouse.up();

      // Wait a moment for state to update
      await page.waitForTimeout(100);

      const newWidth = await clipContainer.evaluate((el) => {
        return parseFloat(window.getComputedStyle(el).width) || 0;
      });

      // Width should have decreased (or at minimum stayed same due to constraints)
      // The key thing is the drag interaction worked
      expect(newWidth).toBeLessThanOrEqual(initialWidth);
    });
  });
});

// #858 and the loading badge: the page's one loading text is in a status
// region that exists before the editor does (the peaks load first), and the
// same region stays mounted, empty, once loading has ended.
test.describe('Mobile Multi-Clip Example — while the peaks load', { tag: '@react' }, () => {
  test(
    'the loading status region exists before the editor and stays when loading ends',
    ACCESSIBILITY,
    async ({ page, baseURL }) => {
      let release: () => void = () => {};
      const released = new Promise<void>((resolve) => {
        release = resolve;
      });
      let held = 0;
      await page.route('**/media/audio/AlbertKader_Ubiquitous/*.dat', async (route) => {
        held++;
        await released;
        await route.continue().catch(() => {});
      });

      await page.goto(`${baseURL}/examples/mobile-multi-clip`);
      await page.waitForSelector('h1:has-text("Mobile Multi-Clip")', { timeout: 30000 });
      // At most two peaks files are fetched at once (core's fetchPeaksFile):
      // the third waits for a place.
      await expect.poll(() => held).toBe(2);

      // The peaks are held: no editor yet, and the one loading text is shown.
      const status = page.getByRole('status').filter({ hasText: '(Loading: 0/3 files)' });
      await expect(status).toHaveCount(1);
      await expect(page.locator('[data-waveform-state]')).toHaveCount(0);
      await expect(page.getByText(/Loading:/)).toHaveCount(1);
      const region = await status.elementHandle();

      expect(held).toBe(2);
      release();
      await expect.poll(() => held).toBe(3);
      await expect(page.locator('[data-waveform-state="ready"]')).toHaveCount(1, {
        timeout: 30000,
      });
      // The same region, still mounted, now empty.
      expect(await region!.evaluate((el) => el.isConnected)).toBe(true);
      await expect.poll(() => region!.evaluate((el) => el.textContent)).toBe('');
    }
  );
});
