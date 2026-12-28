/**
 * dawcore: tracks load through the editor's arrangement (#848 PR 2).
 *
 * Loading no longer clears the undo history, and the page's own tracks are
 * not undo steps. A track whose audio failed stays in the editor, drawn
 * failed, until retryTrack loads it.
 *
 * Runs against the dawcore-native Vite example (see dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TRACK_COUNT = 7;
const KICK = '/media/audio/AlbertKader_Ubiquitous/01_Kick.opus';

interface EditorProbe {
  canUndo: boolean;
  tracks: Array<{ trackId: string; name: string; volume: number }>;
  shadowRoot: ShadowRoot | null;
  engine: { getState(): { tracks: ReadonlyArray<{ id: string; name: string }> } } | null;
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  addTrack(config: unknown, options?: { undoable?: boolean }): Promise<string>;
  updateTrack(trackId: string, partial: unknown): void;
  retryTrack(trackId: string): void;
}

const names = (page: Page) =>
  page.evaluate(() =>
    (document.querySelector('daw-editor') as unknown as EditorProbe).tracks.map((t) => t.name)
  );

const canUndo = (page: Page) =>
  page.evaluate(() => (document.querySelector('daw-editor') as unknown as EditorProbe).canUndo);

const volumeOf = (page: Page, name: string) =>
  page.evaluate(
    (trackName) =>
      (document.querySelector('daw-editor') as unknown as EditorProbe).tracks.find(
        (t) => t.name === trackName
      )?.volume,
    name
  );

/** Undo with the keyboard, focus on the page body (the shortcuts listen on document). */
async function pressUndo(page: Page) {
  await page.locator('body').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('ControlOrMeta+z');
}

test.describe('dawcore loading through the arrangement (#848)', { tag: '@webcomponents' }, () => {
  test.beforeEach(async ({ page }) => {
    await page.goto(`${BASE}/multiclip.html`);
    // Every page track entered and every source settled.
    await page.waitForFunction(
      (count) => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe | null;
        return (
          !!editor?.engine &&
          editor.engine.getState().tracks.length === count &&
          !editor._arrangement.sources.getSnapshot().isLoading
        );
      },
      TRACK_COUNT,
      { timeout: 30000 }
    );
  });

  test('Undo right after load changes nothing', async ({ page }) => {
    const before = await names(page);
    expect(before).toHaveLength(TRACK_COUNT);
    expect(await canUndo(page)).toBe(false);
    await pressUndo(page);
    expect(await names(page)).toEqual(before);
  });

  test("after a volume change and a user's addTrack({ undoable: true }), Undo takes back the track, then the volume", async ({
    page,
  }) => {
    await page.evaluate(() => {
      const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
      const kick = editor.tracks.find((t) => t.name === 'Kick')!;
      editor.updateTrack(kick.trackId, { volume: 0.5 });
    });
    await page.evaluate(
      (src) =>
        // #994: an add from the page's script is no undo step unless asked; a
        // user's "Add track" asks for one.
        (document.querySelector('daw-editor') as unknown as EditorProbe).addTrack(
          { name: 'Added', clips: [{ src, duration: 2 }] },
          { undoable: true }
        ),
      KICK
    );
    expect(await names(page)).toContain('Added');
    expect(await volumeOf(page, 'Kick')).toBe(0.5);

    await pressUndo(page);
    await expect.poll(() => names(page)).not.toContain('Added');
    expect(await volumeOf(page, 'Kick')).toBe(0.5);

    await pressUndo(page);
    await expect.poll(() => volumeOf(page, 'Kick')).toBe(1);
  });

  test('a loading clip dims its body and keeps its header at full opacity (#1110)', async ({
    page,
  }) => {
    let release: () => void = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = 0;
    await page.route('**/held.opus', async (route) => {
      held++;
      await released;
      // The test may end while this answers: a "Test ended" here is not a failure.
      try {
        const response = await route.fetch({ url: new URL(KICK, BASE).href });
        await route.fulfill({ response });
      } catch {
        /* the page or the test is gone */
      }
    });
    await page.evaluate(() => {
      document
        .querySelector('daw-editor')!
        .insertAdjacentHTML(
          'beforeend',
          '<daw-track name="Held"><daw-audio-clip src="/held.opus" duration="3"></daw-audio-clip></daw-track>'
        );
    });
    await expect.poll(() => held).toBeGreaterThan(0);
    const drawn = () =>
      page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
        const clip = editor.shadowRoot?.querySelector('.clip-container.placeholder:not(.failed)');
        if (!clip) return null;
        // The opacity a part is drawn at: its own times every ancestor's,
        // across the shadow boundary.
        const effective = (el: Element) => {
          let opacity = 1;
          let at: Element | null = el;
          while (at) {
            opacity *= Number(getComputedStyle(at).opacity);
            const root = at.parentNode;
            at = root instanceof ShadowRoot ? root.host : at.parentElement;
          }
          return opacity;
        };
        const header = clip.querySelector(':scope > .clip-header');
        const body = clip.querySelector(':scope > .placeholder-body');
        if (!header || !body) throw new Error('the loading clip has no header or no body');
        return {
          header: effective(header),
          name: header.textContent?.trim(),
          body: effective(body),
        };
      });
    await expect.poll(drawn).not.toBeNull();
    expect(await drawn()).toEqual({ header: 1, name: 'Held', body: 0.5 });
    release();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  });

  test('a track whose audio failed stays, drawn failed, and retryTrack loads it', async ({
    page,
  }) => {
    let serve = false;
    let hits = 0;
    await page.route('**/missing.opus', async (route) => {
      hits++;
      if (!serve) {
        await route.fulfill({ status: 404, body: 'not here' });
        return;
      }
      const response = await route.fetch({ url: new URL(KICK, BASE).href });
      await route.fulfill({ response });
    });
    const trackId = await page.evaluate(
      () =>
        new Promise<string>((resolve) => {
          const editor = document.querySelector('daw-editor') as unknown as HTMLElement;
          editor.addEventListener(
            'daw-track-error',
            (e) => resolve((e as CustomEvent<{ trackId: string }>).detail.trackId),
            { once: true }
          );
          editor.insertAdjacentHTML(
            'beforeend',
            '<daw-track name="Missing"><daw-audio-clip src="/missing.opus" start="1" duration="3"></daw-audio-clip></daw-track>'
          );
        })
    );
    expect(hits).toBeGreaterThan(0);
    expect(await names(page)).toContain('Missing');
    const failedBox = (id: string) =>
      page.evaluate(
        (trackId) =>
          !!(
            document.querySelector('daw-editor') as unknown as EditorProbe
          ).shadowRoot?.querySelector(
            `.track-row[data-track-id="${trackId}"] .clip-container.placeholder.failed`
          ),
        id
      );
    await expect.poll(() => failedBox(trackId)).toBe(true);
    // A failed clip is not dimmed, and only the container's failed tint shows (#1110).
    const failedBody = await page.evaluate((id) => {
      const editor = document.querySelector('daw-editor') as unknown as EditorProbe;
      const box = editor.shadowRoot?.querySelector(
        `.track-row[data-track-id="${id}"] .clip-container.placeholder.failed`
      );
      const body = box?.querySelector(':scope > .placeholder-body');
      if (!box || !body) throw new Error('the failed clip has no body');
      const style = getComputedStyle(body);
      return {
        container: getComputedStyle(box).opacity,
        body: style.opacity,
        background: style.backgroundColor,
      };
    }, trackId);
    expect(failedBody).toEqual({ container: '1', body: '1', background: 'rgba(0, 0, 0, 0)' });

    serve = true;
    const ready = page.evaluate(
      (id) =>
        new Promise<void>((resolve) => {
          const editor = document.querySelector('daw-editor') as unknown as HTMLElement;
          editor.addEventListener('daw-track-ready', (e) => {
            if ((e as CustomEvent<{ trackId: string }>).detail.trackId === id) resolve();
          });
          (editor as unknown as EditorProbe).retryTrack(id);
        }),
      trackId
    );
    await ready;
    await expect.poll(() => failedBox(trackId)).toBe(false);
  });
});
