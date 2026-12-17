/**
 * A <daw-editor> inside another <daw-editor> is refused (#1226): it warns,
 * registers nothing and builds nothing, and the outer editor does not take
 * its <daw-track> children. Moved out, it works again.
 *
 * Why a browser run as well: `moveBefore()`, which happy-dom does not have.
 * The editor defines no `connectedMoveCallback`, so a `moveBefore()` runs
 * its disconnect and connect, where the check is made.
 *
 * Runs against the dawcore-native Vite example (started by
 * `playwright.config.ts`, port 5273 by default): `basic.html`, used only for
 * its element definitions; the editors are built by the test.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const NESTED_WARNING = 'a <daw-editor> inside another <daw-editor> is ignored';

interface Names {
  outer: string[];
  other: string[];
}

async function open(page: Page, warnings: string[]): Promise<void> {
  page.on('console', (m) => {
    if (m.type() === 'warning') warnings.push(m.text());
  });
  await page.goto(`${BASE}/basic.html`);
  await page.waitForFunction(
    () =>
      customElements.get('daw-editor') !== undefined &&
      customElements.get('daw-track') !== undefined
  );
  // An outer editor with track A, and a second editor with track S beside it.
  await page.evaluate(() => {
    const outer = document.createElement('daw-editor');
    outer.id = 'outer';
    outer.innerHTML = '<daw-track name="A" kind="midi"></daw-track>';
    const other = document.createElement('daw-editor');
    other.id = 'other';
    other.innerHTML = '<daw-track name="S" kind="midi"></daw-track>';
    document.body.append(outer, other);
  });
}

/** The track names each editor lists, once its children are registered. */
async function names(page: Page): Promise<Names> {
  return page.evaluate(async () => {
    await new Promise((r) => setTimeout(r, 50));
    const list = (id: string) =>
      (document.getElementById(id) as HTMLElement & { tracks: { name: string }[] }).tracks.map(
        (t) => t.name
      );
    return { outer: list('outer'), other: list('other') };
  });
}

test.describe(
  'dawcore: a <daw-editor> inside another is refused (#1226)',
  { tag: '@webcomponents' },
  () => {
    test('moveBefore() into another editor refuses it; moveBefore() out makes it work again', async ({
      page,
    }) => {
      const warnings: string[] = [];
      await open(page, warnings);
      expect(await names(page)).toEqual({ outer: ['A'], other: ['S'] });
      expect(warnings.filter((w) => w.includes(NESTED_WARNING))).toHaveLength(0);

      await page.evaluate(() => {
        const outer = document.getElementById('outer') as Element & {
          moveBefore(node: Node, child: Node | null): void;
        };
        outer.moveBefore(document.getElementById('other')!, null);
      });
      // A track appended to the nested editor now enters neither editor. The
      // nested one keeps the arrangement it had, as an editor out of the page.
      await page.evaluate(() => {
        const added = document.createElement('daw-track');
        added.setAttribute('name', 'T');
        added.setAttribute('kind', 'midi');
        document.getElementById('other')!.appendChild(added);
      });
      expect(await names(page)).toEqual({ outer: ['A'], other: ['S'] });
      expect(warnings.filter((w) => w.includes(NESTED_WARNING))).toHaveLength(1);

      // Moved out, it works again: it registers the track appended meanwhile.
      await page.evaluate(() => {
        const body = document.body as HTMLElement & {
          moveBefore(node: Node, child: Node | null): void;
        };
        body.moveBefore(document.getElementById('other')!, null);
      });
      expect(await names(page)).toEqual({ outer: ['A'], other: ['S', 'T'] });
      expect(warnings.filter((w) => w.includes(NESTED_WARNING))).toHaveLength(1);
    });

    test('a <daw-track> moved with moveBefore() from the editor into a nested editor leaves the editor', async ({
      page,
    }) => {
      const warnings: string[] = [];
      await open(page, warnings);
      expect(await names(page)).toEqual({ outer: ['A'], other: ['S'] });
      await page.evaluate(() => {
        type Mover = Element & { moveBefore(node: Node, child: Node | null): void };
        const outer = document.getElementById('outer') as Mover;
        const other = document.getElementById('other') as Mover;
        outer.moveBefore(other, null);
        other.moveBefore(outer.querySelector('daw-track[name="A"]')!, null);
      });
      const after = await names(page);
      expect(after.outer).toEqual([]);
      // The refused editor registers nothing new: A is not one of its tracks.
      expect(after.other).toEqual(['S']);
    });
  }
);
