/**
 * A drag ends where the pointer is let go, in both editors: a clip, a clip's edge,
 * an annotation's edge, a track. Also when the release comes before the last move was
 * drawn, and when no `pointermove` told of the place at all.
 */
import { test, expect, type Page } from '@playwright/test';

const NATIVE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';
const SAMPLES_PER_PIXEL = 400;

interface Thing {
  open(page: Page, baseURL: string): Promise<void>;
  /** What is pressed. */
  handle: string;
  /** How far the pointer goes, or the rows of which it passes the middle of the second. */
  by: { x: number; y: number } | { rows: string };
  /** What the drag changes. */
  read(page: Page): Promise<unknown>;
  /** What `read` gives after the drag. */
  after(before: unknown): unknown;
}

/** One clip on the page, from 2 s; `window.arrangement` is what holds it. */
async function openClip(page: Page, isReact: boolean) {
  await page.goto(`${NATIVE}/${isReact ? 'react-spectrogram-fixture' : 'spectrogram'}.html`);
  await page.waitForFunction(
    (isReact) => (isReact ? 'mountClip' in window : customElements.get('daw-editor')),
    isReact
  );
  await page.evaluate(
    async ({ isReact, src, samplesPerPixel }) => {
      const sampleRate = 48000;
      const audioBuffer = new AudioBuffer({ numberOfChannels: 1, sampleRate, length: 432000 });
      const times = { start: 2, offset: 1, duration: 4, sourceDuration: 9 };
      const clip = { id: 'c', name: 'c', gain: 1, ...times, audioBuffer };
      if (isReact) {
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
    { isReact, src: SRC, samplesPerPixel: SAMPLES_PER_PIXEL }
  );
}

const clip = (isReact: boolean, handle: string, isMove: boolean): Thing => ({
  open: (page) => openClip(page, isReact),
  handle,
  by: { x: 60, y: 0 },
  read: (page) =>
    page.evaluate(() => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const { start, offset } = (window as any).arrangement.getTracks()[0].clips[0];
      return [start, offset].map((seconds) => Math.round(seconds * 1000));
    }),
  // 60 px are half a second.
  after: () => [2500, isMove ? 1000 : 1500],
});

const annotation = (open: Thing['open'], box: string, edge: string): Thing => ({
  open,
  handle: edge,
  by: { x: -24, y: 0 },
  read: async (page) => Math.round((await page.locator(box).first().boundingBox())!.width),
  after: (before) => (before as number) - 24,
});

const track = (open: Thing['open'], handle: string, row: string, name: string): Thing => ({
  open,
  handle,
  by: { rows: row },
  read: (page) =>
    page
      .locator(name)
      .evaluateAll((all) =>
        all
          .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
          .map((el) => el.textContent!.trim() || el.getAttribute('data-track-id'))
      ),
  after: (before) => {
    const [first, second, ...rest] = before as string[];
    return [second, first, ...rest];
  },
});

const EDGE = '[data-boundary-edge="left"]';
const HEADER = '[data-clip-id]:not([data-boundary-edge], .clip-container)';

const THINGS: Record<'react' | 'dawcore', Record<string, Thing>> = {
  react: {
    'a clip': clip(true, HEADER, true),
    "a clip's edge": clip(true, EDGE, false),
    "an annotation's edge": annotation(
      async (page, baseURL) => {
        await page.goto(`${baseURL}/examples/annotations`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      },
      '[data-scroll-container] [role="option"]',
      '[data-scroll-container] [data-edge="end"]'
    ),
    'a track': track(
      async (page, baseURL) => {
        await page.goto(`${baseURL}/examples/stem-tracks`);
        await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      },
      'button[aria-label^="Drag to reorder track "]',
      '[data-track-controls]',
      '[data-track-name]'
    ),
  },
  dawcore: {
    'a clip': clip(false, HEADER, true),
    "a clip's edge": clip(false, EDGE, false),
    "an annotation's edge": annotation(
      async (page) => {
        await page.goto(`${NATIVE}/annotations.html`);
        await page.waitForFunction(
          "document.getElementById('editor')?.engine?.getState().tracks.length === 2"
        );
      },
      '#editor .annotation-box',
      '#editor .annotation-boundary[data-edge="end"]'
    ),
    'a track': track(
      async (page) => {
        await page.goto(`${NATIVE}/multiclip.html`);
        await page.waitForFunction(
          "document.querySelector('daw-editor')?.engine?.getState().tracks.length > 1"
        );
      },
      'daw-track-grip button',
      '.controls-row',
      '.controls-row'
    ),
  },
};

const RELEASES = [
  { how: 'right after its last move', begins: true, isTold: true },
  { how: 'with no move there', begins: true, isTold: false },
  { how: 'with no move at all', begins: false, isTold: false },
];

for (const [editor, things] of Object.entries(THINGS)) {
  for (const [name, thing] of Object.entries(things)) {
    const isAnnotation = name.startsWith('an annotation');
    const tag = [editor === 'react' ? '@react' : '@webcomponents'];
    if (isAnnotation) tag.push('@annotations');
    test.describe(`${editor}: ${name} is let go`, { tag }, () => {
      for (const { how, begins, isTold } of RELEASES) {
        test(`${how}: it ends there`, async ({ page, baseURL }) => {
          await page.addInitScript(() => {
            const hide = (event: Event) => {
              if ('hideMoves' in window && event.isTrusted) event.stopImmediatePropagation();
            };
            window.addEventListener('pointermove', hide, true);
          });
          await thing.open(page, baseURL!);
          const handle = page.locator(thing.handle).first();
          await handle.evaluate((el) => el.scrollIntoView({ block: 'center' }));
          await page.waitForTimeout(300);
          const before = await thing.read(page);
          const { x, y, width, height } = (await handle.boundingBox())!;
          const from = { x: x + width / 2, y: y + height * 0.7 };
          let { by } = thing;
          if ('rows' in by) {
            const next = (await page.locator(by.rows).nth(1).boundingBox())!;
            by = { x: 0, y: next.y + next.height / 2 + 8 - from.y };
          }
          await page.mouse.move(from.x, from.y);
          await page.mouse.down();
          if (begins) {
            const step = { x: Math.sign(by.x) * 8, y: Math.sign(by.y) * 8 };
            await page.mouse.move(from.x + step.x, from.y + step.y, { steps: 2 });
            await page.waitForTimeout(150);
          }
          if (!isTold) await page.evaluate(() => Object.assign(window, { hideMoves: true }));
          await page.mouse.move(from.x + by.x, from.y + by.y);
          await page.mouse.up();
          await expect.poll(() => thing.read(page)).toEqual(thing.after(before));
        });
      }
    });
  }
}
