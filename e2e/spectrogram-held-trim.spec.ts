/**
 * A clip drawn as a spectrogram, one of its edges held, in both editors: the
 * picture stays where its audio is on the timeline and is never blank, the part
 * that comes free is drawn while the edge is held, and the release changes nothing.
 * A zoom while a clip is held, at an edge or to move it, cancels the drag.
 *
 * The clip has a burst of noise every second. Each frame reads the clip's
 * canvases back. The React half runs on a fixture page of the dawcore-native
 * Vite example: no page of the website has a spectrogram that can be trimmed.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

const SAMPLES_PER_PIXEL = 400;
const CLIP = { start: 2, offset: 1.2, duration: 5.2, sourceDuration: 9 };
const BURSTS = [1, 2, 3, 4, 5, 6, 7];
/** The pixel of the timeline that a second of the audio is at. */
const pixel = (second: number, zoom = 1) =>
  ((second - CLIP.offset + CLIP.start) * 48000) / (zoom * SAMPLES_PER_PIXEL);

type Editor = 'react' | 'dawcore';

interface Shot {
  /** The clip's box on the timeline. */
  left: number;
  width: number;
  /** Where the bursts start, on the timeline. */
  bursts: number[];
  /** The columns of the box with nothing drawn in them. */
  blank: number;
}

/** Puts one clip on the page; `window.shoot()` then gives what it shows. */
async function open(page: Page, editor: Editor) {
  await page.goto(
    `${BASE}/${editor === 'react' ? 'react-spectrogram-fixture' : 'spectrogram'}.html`
  );
  await page.waitForFunction(
    (editor) => (editor === 'react' ? 'mountClip' in window : customElements.get('daw-editor')),
    editor
  );
  await page.evaluate(
    async ({ editor, src, samplesPerPixel, times, bursts }) => {
      const rate = 48000;
      const length = times.sourceDuration * rate;
      const audioBuffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: rate, length });
      const data = audioBuffer.getChannelData(0);
      for (const second of bursts) {
        for (let i = 0; i < rate / 20; i++) data[second * rate + i] = Math.random() * 1.6 - 0.8;
      }
      const clip = { id: 'c', name: 'c', gain: 1, ...times, audioBuffer };
      const config = { fftSize: 64, hopSize: 16 };
      let root: Document | ShadowRoot = document;
      if (editor === 'react') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (window as any).mountClip({ clip, samplesPerPixel, config });
      } else {
        const { NativePlayoutAdapter } = await import(
          /* @vite-ignore */ `${src}/transport/src/index.ts`
        );
        const element = Object.assign(document.createElement('daw-editor'), {
          samplesPerPixel,
          interactiveClips: true,
          clipHeaders: true,
          adapter: new NativePlayoutAdapter(new AudioContext({ sampleRate: rate })),
        });
        document.body.replaceChildren(element);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = element as any;
        await api.ready();
        const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
        api.arrangement.addTrack({ id: 't', name: 't', clips: [clip], ...mix });
        await api.updateTrack('t', { renderMode: 'spectrogram', spectrogramConfig: config });
        root = element.shadowRoot!;
        const zoomOut = () => (element.samplesPerPixel = 2 * samplesPerPixel);
        Object.assign(window, { zoomOut });
      }
      const height = 40;
      const copy = new OffscreenCanvas(1000, height).getContext('2d', {
        willReadFrequently: true,
      })!;
      Object.assign(window, {
        shoot() {
          const box = root.querySelector<HTMLElement>('.clip-container, [data-clip-container]');
          if (!box) return null;
          const { left, width } = box.getBoundingClientRect();
          copy.clearRect(0, 0, 1000, height);
          const drawing = box.querySelector('daw-spectrogram')?.shadowRoot ?? box;
          for (const canvas of drawing.querySelectorAll('canvas')) {
            const at = canvas.getBoundingClientRect();
            copy.drawImage(canvas, Math.round(at.left - left), 0, Math.round(at.width), height);
          }
          const columns = Math.round(width);
          const { data } = copy.getImageData(0, 0, columns, height);
          const boxLeft = parseFloat(getComputedStyle(box).left);
          const shot = { left: boxLeft, width: columns, bursts: [] as number[], blank: 0 };
          let last = -9;
          for (let x = 0; x < columns; x++) {
            let [painted, loud] = [0, 0];
            for (let y = 0; y < height; y++) {
              const i = (y * columns + x) * 4;
              if (data[i + 3] > 0) painted++;
              if (data[i] + data[i + 1] + data[i + 2] > 250) loud++;
            }
            if (painted === 0) shot.blank++;
            if (loud < height * 0.4) continue;
            if (x - last > 3) shot.bursts.push(boxLeft + x);
            last = x;
          }
          return shot;
        },
      });
    },
    { editor, src: SRC, samplesPerPixel: SAMPLES_PER_PIXEL, times: CLIP, bursts: BURSTS }
  );
}

const shoot = (page: Page) =>
  page.evaluate(() => (window as unknown as { shoot(): Shot | null }).shoot());

/** The clip is drawn from `from` to `to` (seconds of the audio), every burst in its place. */
async function expectDrawn(page: Page, from: number, to: number, zoom = 1) {
  await expect(async () => {
    const shot = (await shoot(page))!;
    expect(shot.blank).toBe(0);
    expect(shot.left).toBeCloseTo(pixel(from, zoom), 0);
    expect(shot.width).toBeCloseTo(pixel(to, zoom) - pixel(from, zoom), 0);
    const inside = BURSTS.filter((second) => second >= from && second < to).map((s) =>
      pixel(s, zoom)
    );
    expect(shot.bursts).toHaveLength(inside.length);
    shot.bursts.forEach((at, i) => expect(Math.abs(at - inside[i])).toBeLessThan(1.5));
  }).toPass({ timeout: 15_000 });
}

const PARTS = {
  left: '[data-boundary-edge="left"]',
  right: '[data-boundary-edge="right"]',
  header: '[data-clip-id]:not([data-boundary-edge], .clip-container)',
};

/** Presses a part of the clip, and moves it by `dx` in steps while every frame is read. */
async function hold(page: Page, part: keyof typeof PARTS, dx: number): Promise<Shot[]> {
  const box = (await page.locator(PARTS[part]).first().boundingBox())!;
  const [x, y] = [box.x + box.width / 2, box.y + box.height * 0.7];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.evaluate(() => {
    const page = window as unknown as { shoot(): Shot; shots: Shot[] };
    page.shots = [];
    const next = () => {
      page.shots.push(page.shoot());
      requestAnimationFrame(next);
    };
    next();
  });
  for (let i = 1; i <= 12; i++) {
    await page.mouse.move(x + (dx * i) / 12, y);
    await page.waitForTimeout(25);
  }
  return page.evaluate(() => (window as unknown as { shots: Shot[] }).shots);
}

/** `@webcomponents` for React too: the area whose server its page is on. */
const TAGS = { tag: ['@webcomponents', '@spectrogram'] };
const EDITORS: Editor[] = ['react', 'dawcore'];

for (const editor of EDITORS) {
  test.describe(`${editor}: a spectrogram clip whose edge is held`, TAGS, () => {
    test('the left edge: the picture stays and the part that comes free is drawn', async ({
      page,
    }) => {
      const end = CLIP.offset + CLIP.duration;
      await open(page, editor);
      await expectDrawn(page, CLIP.offset, end);

      const shots = await hold(page, 'left', -60);
      expect(shots.length).toBeGreaterThan(5);
      // Bursts of the part that is always inside: in every frame, where they were.
      const always = BURSTS.filter((second) => second > CLIP.offset && second < end).map((s) =>
        pixel(s)
      );
      for (const shot of shots) {
        // The rest of the 60 px can be waiting for the worker; the picture there was cannot go.
        expect(shot.blank).toBeLessThanOrEqual(60);
        const bursts = shot.bursts.filter((at) => at > pixel(CLIP.offset));
        expect(bursts).toHaveLength(always.length);
        bursts.forEach((at, i) => expect(Math.abs(at - always[i])).toBeLessThan(1.5));
      }
      // 60 px are half a second: a burst at 1 s has come free, with the button still down.
      await expectDrawn(page, CLIP.offset - 0.5, end);

      await page.mouse.up();
      await expectDrawn(page, CLIP.offset - 0.5, end);
    });

    test('a held key: the part that comes free is drawn, and the release keeps it', async ({
      page,
    }) => {
      const end = CLIP.offset + CLIP.duration;
      await open(page, editor);
      await expectDrawn(page, CLIP.offset, end);
      await page.locator('[role="option"]').first().focus();
      await page.keyboard.down('Alt'); // ten steps, of a pixel each without a snap
      for (let i = 0; i < 6; i++) await page.keyboard.down('[');
      await expectDrawn(page, CLIP.offset - 0.5, end);
      await page.keyboard.up('[');
      await page.keyboard.up('Alt');
      await expectDrawn(page, CLIP.offset - 0.5, end);
    });

    test('the right edge: Escape brings back the clip as it was', async ({ page }) => {
      const end = CLIP.offset + CLIP.duration;
      await open(page, editor);
      await expectDrawn(page, CLIP.offset, end);
      await hold(page, 'right', 96);
      await expectDrawn(page, CLIP.offset, end + 0.8);
      await page.keyboard.press('Escape');
      await expectDrawn(page, CLIP.offset, end);
      await page.mouse.up();
      await expectDrawn(page, CLIP.offset, end);
    });

    for (const part of ['left', 'header'] as const) {
      const what = part === 'left' ? 'trim' : 'move';
      test(`a zoom cancels a ${what}: the clip is drawn at its stored place at once`, async ({
        page,
      }) => {
        const end = CLIP.offset + CLIP.duration;
        await open(page, editor);
        await expectDrawn(page, CLIP.offset, end);
        await hold(page, part, 60);
        const places = await page.evaluate(async () => {
          const page = window as unknown as { zoomOut(): void; shots: Shot[] };
          page.shots.length = 0;
          page.zoomOut();
          for (let i = 0; i < 20; i++) await new Promise((next) => requestAnimationFrame(next));
          return page.shots.map(({ left, width }) => `${Math.round(left)}+${width}`);
        });
        const width = (zoom: number, from: number) =>
          Math.round(pixel(end, zoom) - pixel(from, zoom));
        const heldFrom = part === 'left' ? CLIP.offset + 0.5 : CLIP.offset;
        const heldLeft = Math.round(pixel(CLIP.offset) + 60);
        const stored = `${Math.round(pixel(CLIP.offset, 2))}+${width(2, CLIP.offset)}`;
        const allowed = [stored, `${heldLeft}+${width(1, heldFrom)}`];
        // dnd-kit moves a clip by `translate`, and for a frame after its cancel still does.
        if (editor === 'react' && part === 'header') {
          const left = Math.round(pixel(CLIP.offset));
          allowed.push(`${left}+${width(1, CLIP.offset)}`, `${left}+${width(2, CLIP.offset)}`);
        }
        expect(places.filter((place) => !allowed.includes(place))).toEqual([]);
        expect(new Set(places.slice(3))).toEqual(new Set([stored]));
        await expectDrawn(page, CLIP.offset, end, 2);
        await page.mouse.up();
        await expectDrawn(page, CLIP.offset, end, 2);
      });
    }
  });
}
