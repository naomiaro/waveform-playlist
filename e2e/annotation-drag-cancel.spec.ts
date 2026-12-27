/**
 * The edge of an annotation held by the pointer, in both editors, when the zoom
 * changes or the page hides the view: everything goes back, as with Escape and as
 * for a held clip (`clip-drag-cancel.spec.ts`), and the next press drags again.
 */
import { test, expect, type Page } from '@playwright/test';

const NATIVE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface Side {
  open(page: Page, baseURL: string): Promise<void>;
  /** The boxes of the lane. */
  boxes: string;
  edges: string;
  /** Runs in the page. */
  zoomOut: string;
  editableOff: string;
  view: string;
}

const EDITOR = "document.getElementById('editor')";
const SIDES: Record<'react' | 'dawcore', Side> = {
  react: {
    async open(page, baseURL) {
      await page.goto(`${baseURL}/examples/annotations`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    },
    boxes: '[data-scroll-container] [role="option"]',
    edges: '[data-scroll-container] [data-edge]',
    // `click()` moves no pointer: the press goes on.
    zoomOut:
      "[...document.querySelectorAll('button')].find((b) => b.textContent === 'Zoom Out').click()",
    editableOff:
      "[...document.querySelectorAll('input')].find((i) => i.labels?.[0]?.textContent.includes('Editable')).click()",
    view: "document.querySelector('[data-scroll-container]')",
  },
  dawcore: {
    async open(page) {
      await page.goto(`${NATIVE}/annotations.html`);
      await page.waitForFunction(`${EDITOR}?.engine?.getState().tracks.length === 2`);
    },
    boxes: '#editor .annotation-box',
    edges: '#editor .annotation-boundary',
    zoomOut: `${EDITOR}.samplesPerPixel *= 2`,
    editableOff:
      "document.querySelectorAll('daw-annotation-track').forEach((t) => (t.editable = false))",
    view: EDITOR,
  },
};

const CAUSES = [
  { does: 'the zoom changes', make: (side: Side) => side.zoomOut, undo: () => '0' },
  {
    does: 'the page hides the view',
    make: ({ view }: Side) => `${view}.style.display = 'none'`,
    undo: ({ view }: Side) => `${view}.style.display = ''`,
  },
];

for (const [name, side] of Object.entries(SIDES)) {
  const tag = [name === 'react' ? '@react' : '@webcomponents', '@annotations'];
  test.describe(`${name}: the edge of an annotation is held`, { tag }, () => {
    /** The names of the boxes: each says its times. */
    const names = (page: Page) =>
      page
        .locator(side.boxes)
        .evaluateAll((boxes) => boxes.map((box) => box.getAttribute('aria-label')));

    /** Holds the end of the first box `px` further on, until it is drawn there. */
    async function hold(page: Page, px: number) {
      const before = await names(page);
      const box = page.locator(side.boxes).first();
      const { x, y, width, height } = (await box.boundingBox())!;
      await page.mouse.move(x + width, y + height / 2);
      await page.mouse.down();
      await page.mouse.move(x + width + px, y + height / 2, { steps: 8 });
      // Its last move, not the first that is drawn: two readings alike.
      let last = before[0];
      await expect(async () => {
        const read = last;
        [last] = await names(page);
        expect(last).not.toBe(before[0]);
        expect(last).toBe(read);
      }).toPass({ intervals: [100], timeout: 5000 });
    }

    for (const { does, make, undo } of CAUSES) {
      test(`${does}: everything goes back`, async ({ page, baseURL }) => {
        await side.open(page, baseURL!);
        await expect(page.locator(side.boxes).first()).toBeVisible();
        const before = await names(page);
        const at = (await page.locator(side.boxes).first().boundingBox())!;
        await hold(page, -10);

        await page.evaluate(make(side));
        // As Escape does it: with the button still down.
        if (does === 'the zoom changes') await expect.poll(() => names(page)).toEqual(before);
        await page.mouse.move(at.x + at.width - 20, at.y + at.height / 2, { steps: 4 });
        await page.mouse.up();
        await page.evaluate(undo(side));
        await expect(page.locator(side.boxes).first()).toBeVisible();
        await page.waitForTimeout(200);
        expect(await names(page)).toEqual(before);

        await hold(page, -10);
        const held = await names(page);
        await page.mouse.up();
        await page.waitForTimeout(200);
        expect(await names(page)).toEqual(held);
      });
    }

    // It takes the edge out of the page, not the box.
    test('`editable` goes off: the drag goes on, and its release is stored', async ({
      page,
      baseURL,
    }) => {
      await side.open(page, baseURL!);
      await expect(page.locator(side.edges).first()).toBeAttached();
      await hold(page, -10);
      const held = await names(page);
      await page.evaluate(side.editableOff);
      await expect(page.locator(side.edges)).toHaveCount(0);
      await page.mouse.up();
      await page.waitForTimeout(200);
      expect(await names(page)).toEqual(held);
    });
  });
}
