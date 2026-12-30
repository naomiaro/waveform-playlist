/**
 * A clip held by the pointer, at an edge or to move it, in both editors, when the
 * app switches clip editing off, or hides or removes the view: the drag is
 * cancelled, as with Escape. Nothing is stored, and a later drag works.
 *
 * The React half runs on a fixture page of the dawcore-native Vite example, as in
 * `spectrogram-held-trim.spec.ts`.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';
const SAMPLES_PER_PIXEL = 400;
const CLIP = { start: 2, offset: 1, duration: 4, sourceDuration: 9 };

type Editor = 'react' | 'dawcore';

/** Puts one clip on the page; `window.arrangement` is what holds it. */
async function open(page: Page, editor: Editor) {
  await page.goto(
    `${BASE}/${editor === 'react' ? 'react-spectrogram-fixture' : 'spectrogram'}.html`
  );
  await page.waitForFunction(
    (editor) => (editor === 'react' ? 'mountClip' in window : customElements.get('daw-editor')),
    editor
  );
  await page.evaluate(
    async ({ editor, src, samplesPerPixel, times }) => {
      const sampleRate = 48000;
      const length = times.sourceDuration * sampleRate;
      const audioBuffer = new AudioBuffer({ numberOfChannels: 1, sampleRate, length });
      const clip = { id: 'c', name: 'c', gain: 1, ...times, audioBuffer };
      if (editor === 'react') {
        const config = { fftSize: 64, hopSize: 16 };
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const arrangement = (window as any).mountClip({ clip, samplesPerPixel, config });
        Object.assign(window, { arrangement });
        return;
      }
      const { NativePlayoutAdapter } = await import(
        /* @vite-ignore */ `${src}/transport/src/index.ts`
      );
      const element = Object.assign(document.createElement('daw-editor'), {
        samplesPerPixel,
        interactiveClips: true,
        clipHeaders: true,
        adapter: new NativePlayoutAdapter(new AudioContext({ sampleRate })),
      });
      document.body.replaceChildren(element);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = element as any;
      await api.ready();
      const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
      api.arrangement.addTrack({ id: 't', name: 't', clips: [clip], ...mix });
      Object.assign(window, { arrangement: api.arrangement });
    },
    { editor, src: SRC, samplesPerPixel: SAMPLES_PER_PIXEL, times: CLIP }
  );
  await expect(page.locator(PARTS.move).first()).toBeVisible();
}

const PARTS = {
  trim: '[data-boundary-edge="left"]',
  move: '[data-clip-id]:not([data-boundary-edge], .clip-container)',
};
const BOX = '.clip-container, [data-clip-container]';

/** What the arrangement holds. */
const stored = (page: Page) =>
  page.evaluate(() => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { arrangement } = window as any;
    const { start, offset, duration } = arrangement.getTracks()[0].clips[0];
    return { start, offset, duration, canUndo: arrangement.canUndo };
  });

interface Change {
  does: string;
  /** Runs in the page. */
  make: string;
  /** Takes it back; left out when the view is gone for good. */
  undo?: string;
}

const EDITOR = "document.querySelector('daw-editor')";
const page = (part: string) => `setPage((page) => ({ ...page, ${part} }))`;
const style = (element: string, css: string) => `${element}.setAttribute('style', '${css}')`;
const CHANGES: Record<Editor, Change[]> = {
  react: [
    {
      does: 'clip editing is switched off',
      make: page('enabled: false'),
      undo: page('enabled: true'),
    },
    {
      does: 'the page hides the view by a style',
      make: style('root', 'display: none'),
      undo: style('root', ''),
    },
    {
      does: 'an Activity hides the view',
      make: page("view: 'hidden'"),
      undo: page("view: 'visible'"),
    },
    { does: 'an Activity hides the provider', make: "setApp('hidden')", undo: "setApp('visible')" },
    { does: 'the view is removed', make: page('removed: true'), undo: page('removed: false') },
    { does: 'the provider is removed', make: 'unmount()' },
  ],
  dawcore: [
    {
      does: 'clip editing is switched off',
      make: `${EDITOR}.interactiveClips = false`,
      undo: `${EDITOR}.interactiveClips = true`,
    },
    {
      does: 'the page hides the editor by a style',
      make: style(EDITOR, 'display: none'),
      undo: style(EDITOR, ''),
    },
    { does: 'the editor is removed', make: `${EDITOR}.remove()` },
  ],
};

for (const editor of ['react', 'dawcore'] as const) {
  // `@webcomponents` for React too: the area whose server its page is on.
  test.describe(`${editor}: a clip is held`, { tag: ['@webcomponents'] }, () => {
    for (const what of ['trim', 'move'] as const) {
      for (const { does, make, undo } of CHANGES[editor]) {
        test(`${does}: the ${what} is cancelled`, async ({ page }) => {
          await open(page, editor);
          const before = await stored(page);
          const place = await page.locator(BOX).first().boundingBox();
          const box = (await page.locator(PARTS[what]).first().boundingBox())!;
          const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.7];
          const press = async (dx: number) => {
            await page.mouse.move(x, y);
            await page.mouse.down();
            await page.mouse.move(x + dx, y, { steps: 6 });
            // Drawn there: a drag reaches the clip some frames after the pointer.
            const left = async () => (await page.locator(BOX).first().boundingBox())!.x;
            await expect.poll(left).toBeCloseTo(place!.x + dx, 0);
          };
          await press(60);
          await page.evaluate(make);
          await page.waitForTimeout(100);
          // As Escape does it: back in its place with the button still down.
          if (does.endsWith('switched off')) {
            expect(await page.locator(BOX).first().boundingBox()).toEqual(place);
          }
          await page.mouse.move(x + 90, y, { steps: 3 });
          await page.mouse.up();
          await page.waitForTimeout(100);
          expect(await stored(page)).toEqual(before);
          if (undo === undefined) return;

          await page.evaluate(undo);
          await expect(page.locator(PARTS[what]).first()).toBeVisible();
          await expect.poll(() => page.locator(BOX).first().boundingBox()).toEqual(place);
          await press(60);
          await page.mouse.up();
          await expect
            .poll(async () => (await stored(page)).start)
            .toBeCloseTo(CLIP.start + 0.5, 2);
        });
      }

      for (const { does, make } of CHANGES[editor]) {
        test(`${does}, after the press: no ${what} begins`, async ({ page }) => {
          await open(page, editor);
          const before = await stored(page);
          const box = (await page.locator(PARTS[what]).first().boundingBox())!;
          const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.7];
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.evaluate(make);
          await page.waitForTimeout(100);
          await page.mouse.move(x + 60, y, { steps: 6 });
          await page.mouse.up();
          await page.waitForTimeout(100);
          expect(await stored(page)).toEqual(before);
        });
      }
    }
  });
}
