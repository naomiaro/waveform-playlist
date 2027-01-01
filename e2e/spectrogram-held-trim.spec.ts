/**
 * A clip drawn as a spectrogram, one of its edges held, in both editors: the
 * picture stays where its audio is on the timeline and is never blank, the part
 * that comes free is drawn while the edge is held, and the release changes nothing.
 * In a clip wide enough for two canvases a channel, the second is never blank either.
 * A zoom while a clip is held, at an edge or to move it, cancels the drag.
 * The canvases on screen are drawn first, also after a trim or a move (#1031).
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
/** 1440 px: a canvas ends 1000 px from the clip's start. */
const WIDE_CLIP = { start: 1, offset: 1, duration: 12, sourceDuration: 14 };
const CANVAS_WIDTH = 1000;
const PIXELS_A_SECOND = 48000 / SAMPLES_PER_PIXEL;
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
async function open(page: Page, editor: Editor, times = CLIP, numberOfChannels = 1) {
  await page.goto(
    `${BASE}/${editor === 'react' ? 'react-spectrogram-fixture' : 'spectrogram'}.html`
  );
  await page.waitForFunction(
    (editor) => (editor === 'react' ? 'mountClip' in window : customElements.get('daw-editor')),
    editor
  );
  await page.evaluate(
    async ({ editor, src, samplesPerPixel, times, bursts, numberOfChannels }) => {
      const rate = 48000;
      const length = times.sourceDuration * rate;
      /** The bursts `later` seconds after where they are at first. */
      const audioWith = (later: number) => {
        const audioBuffer = new AudioBuffer({ numberOfChannels, sampleRate: rate, length });
        for (let channel = 0; channel < numberOfChannels; channel++) {
          const data = audioBuffer.getChannelData(channel);
          for (const second of bursts) {
            const at = Math.round((second + later) * rate);
            for (let i = 0; i < rate / 20; i++) data[at + i] = Math.random() * 1.6 - 0.8;
          }
        }
        return audioBuffer;
      };
      const audioBuffer = audioWith(0);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      let arrangement: any;
      const clip = { id: 'c', name: 'c', gain: 1, ...times, audioBuffer };
      const config = { fftSize: 64, hopSize: 16 };
      let root: Document | ShadowRoot = document;
      if (editor === 'react') {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        arrangement = (window as any).mountClip({ clip, samplesPerPixel, config });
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
        arrangement = api.arrangement;
        arrangement.addTrack({ id: 't', name: 't', clips: [clip], ...mix });
        await api.updateTrack('t', { renderMode: 'spectrogram', spectrogramConfig: config });
        root = element.shadowRoot!;
        const zoomOut = () => (element.samplesPerPixel = 2 * samplesPerPixel);
        Object.assign(window, { zoomOut });
      }
      const giveAudio = (later: number) => {
        const audioBuffer = audioWith(later);
        arrangement.updateTrack('t', (track: { clips: object[] }) => ({
          ...track,
          clips: track.clips.map((held) => ({ ...held, audioBuffer })),
        }));
      };
      Object.assign(window, { giveAudio, arrangement });
      /** The canvases of each channel. */
      const channelsOf = (box: HTMLElement) => {
        const elements = [...box.querySelectorAll('daw-spectrogram')];
        const roots = elements.length > 0 ? elements.map((el) => el.shadowRoot!) : [box];
        const canvases = roots.flatMap((el) => [...el.querySelectorAll('canvas')]);
        const topOf = (el: Element) => Math.round(el.getBoundingClientRect().top);
        const tops = [...new Set(canvases.map(topOf))];
        return tops.map((top) => canvases.filter((canvas) => topOf(canvas) === top));
      };
      const pixels = new OffscreenCanvas(4, 4).getContext('2d', { willReadFrequently: true })!;
      /** One column is read: whole canvases in each frame would slow the page down. */
      const hasPicture = (canvas: HTMLCanvasElement) => {
        pixels.clearRect(0, 0, 4, 4);
        pixels.drawImage(canvas, Math.min(20, canvas.width - 1), 0, 1, canvas.height, 0, 0, 4, 4);
        return pixels.getImageData(1, 1, 1, 1).data[3] > 0;
      };
      const height = 40;
      const copy = new OffscreenCanvas(1000, height).getContext('2d', {
        willReadFrequently: true,
      })!;
      Object.assign(window, {
        covers(from: number, to: number) {
          const box = root.querySelector<HTMLElement>('.clip-container, [data-clip-container]');
          if (!box) return null;
          const { left, width } = box.getBoundingClientRect();
          const origin = left - parseFloat(getComputedStyle(box).left);
          const isCovered = channelsOf(box).map((canvases) => {
            const drawn = canvases.filter(hasPicture).map((el) => el.getBoundingClientRect());
            const spans = drawn.sort((a, b) => a.left - b.left);
            const end = spans.reduce(
              (at, span) => (span.left - origin <= at + 1 ? Math.max(at, span.right - origin) : at),
              from
            );
            return end >= to - 1;
          });
          return { width: Math.round(width), channels: isCovered };
        },
        shoot() {
          const box = root.querySelector<HTMLElement>('.clip-container, [data-clip-container]');
          if (!box) return null;
          const { left, width } = box.getBoundingClientRect();
          copy.clearRect(0, 0, 1000, height);
          for (const canvas of channelsOf(box).flat()) {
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
    {
      editor,
      src: SRC,
      samplesPerPixel: SAMPLES_PER_PIXEL,
      times,
      bursts: BURSTS,
      numberOfChannels,
    }
  );
}

const shoot = (page: Page) =>
  page.evaluate(() => (window as unknown as { shoot(): Shot | null }).shoot());

/**
 * The clip is drawn from `from` to `to` (seconds of the audio), every burst in its
 * place, `later` seconds after where they are at first.
 */
async function expectDrawn(page: Page, from: number, to: number, zoom = 1, later = 0) {
  await expect(async () => {
    const shot = (await shoot(page))!;
    expect(shot.blank).toBe(0);
    expect(shot.left).toBeCloseTo(pixel(from, zoom), 0);
    expect(shot.width).toBeCloseTo(pixel(to, zoom) - pixel(from, zoom), 0);
    const inside = BURSTS.map((second) => second + later)
      .filter((second) => second >= from && second < to)
      .map((s) => pixel(s, zoom));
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

/** In a frame: the box's width, and for each channel whether it is drawn in a part of the timeline. */
interface Cover {
  width: number;
  channels: boolean[];
}
interface CoverPage {
  covers(from: number, to: number): Cover;
  covered: Cover[];
}
const covers = (page: Page, from: number, to: number) =>
  page.evaluate(([from, to]) => (window as unknown as CoverPage).covers(from, to), [
    from,
    to,
  ] as const);

/** The canvases of each draw the workers were asked for, by their number in the clip. */
interface DrawsPage {
  draws: number[][];
}
const draws = (page: Page) => page.evaluate(() => (window as unknown as DrawsPage).draws);

/** Records the draws from before the page loads. */
const recordDraws = (page: Page) =>
  page.addInitScript(() => {
    const page = window as unknown as DrawsPage;
    page.draws = [];
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest: [Transferable[]]) {
      if (message?.type === 'render-chunks') {
        page.draws.push(message.canvasIds.map((id: string) => Number(/-chunk(\d+)/.exec(id)![1])));
      }
      return post.call(this, message, ...rest);
    };
  });

/** Waits until the workers have been asked for nothing more for half a second. */
const drawsSettled = (page: Page) =>
  expect(async () => {
    const before = (await draws(page)).length;
    expect(before).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    expect((await draws(page)).length).toBe(before);
  }).toPass({ timeout: 20_000 });

/** `@webcomponents` for React too: the area whose server its page is on. */
const TAGS = { tag: ['@webcomponents', '@spectrogram'] };
const EDITORS: Editor[] = ['react', 'dawcore'];

for (const editor of EDITORS) {
  test.describe(`${editor}: a spectrogram clip whose edge is held`, TAGS, () => {
    test('the left edge: the picture stays and the part that comes free is drawn', async ({
      page,
      browserName,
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
      // Firefox: the canvases cannot be read back in each frame.
      for (const shot of browserName === 'firefox' ? [] : shots) {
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

    for (const by of ['pointer', 'key'] as const) {
      test(`other audio for the clip while the ${by} holds its edge is drawn at once`, async ({
        page,
      }) => {
        const [from, end] = [CLIP.offset - 0.5, CLIP.offset + CLIP.duration];
        await open(page, editor);
        await expectDrawn(page, CLIP.offset, end);
        if (by === 'pointer') await hold(page, 'left', -60);
        else {
          await page.locator('[role="option"]').first().focus();
          await page.keyboard.down('Alt');
          for (let i = 0; i < 6; i++) await page.keyboard.down('[');
        }
        await expectDrawn(page, from, end);
        await page.evaluate(() =>
          (window as unknown as { giveAudio(later: number): void }).giveAudio(0.4)
        );
        await expectDrawn(page, from, end, 1, 0.4);
        if (by === 'pointer') await page.mouse.up();
        else await page.keyboard.up('[');
        await expectDrawn(page, from, end, 1, 0.4);
      });
    }

    for (const edge of ['left', 'right'] as const) {
      for (const by of ['pointer', 'key'] as const) {
        test(`${edge} edge, ${by}: what lies beyond the end of a canvas is never blank`, async ({
          page,
          browserName,
        }) => {
          // Read back while the worker computes, a canvas is empty in Firefox also when it is
          // on the screen (films of the same drags show it).
          test.skip(browserName === 'firefox', 'the canvases cannot be read back in each frame');
          await page.setViewportSize({ width: 2000, height: 700 });
          await open(page, editor, WIDE_CLIP, 2);
          const end = (WIDE_CLIP.start + WIDE_CLIP.duration) * PIXELS_A_SECOND;
          const start = WIDE_CLIP.start * PIXELS_A_SECOND;
          const whole = { width: end - start, channels: [true, true] };
          await expect.poll(() => covers(page, start, end), { timeout: 15_000 }).toEqual(whole);
          const film = () =>
            page.evaluate(
              ([from, to]) => {
                const page = window as unknown as CoverPage;
                page.covered = [];
                const next = () => {
                  page.covered.push(page.covers(from, to));
                  requestAnimationFrame(next);
                };
                next();
              },
              // Not what comes free at the right edge, which can be waiting.
              [start + CANVAS_WIDTH, end] as const
            );

          // Out and back in, 60 px, a pixel or two a step.
          const steps = 30;
          if (by === 'pointer') {
            const handle = (await page.locator(PARTS[edge]).first().boundingBox())!;
            const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height * 0.7];
            await page.mouse.move(x, y);
            await page.mouse.down();
            await film();
            for (let i = 1; i <= 2 * steps; i++) {
              const out = 2 * (i <= steps ? i : 2 * steps - i);
              await page.mouse.move(x + (edge === 'left' ? -out : out), y);
              await page.waitForTimeout(16);
            }
          } else {
            await page.locator('[role="option"]').first().focus();
            await film();
            for (let i = 0; i < 2 * steps; i++) {
              await page.keyboard.down(edge === 'left' ? '[' : '}');
              await page.waitForTimeout(16);
            }
          }
          const frames = await page.evaluate(() => (window as unknown as CoverPage).covered);
          expect(frames.length).toBeGreaterThan(20);
          expect(new Set(frames.map(({ width }) => width)).size).toBeGreaterThan(10);
          const black = frames.filter(({ channels }) => channels.includes(false));
          expect(black).toHaveLength(0);
        });
      }
    }

    test('the left edge dragged far: the canvases on screen are drawn first', async ({ page }) => {
      await recordDraws(page);
      await page.setViewportSize({ width: 2000, height: 700 });
      await open(page, editor, { start: 14, offset: 14, duration: 30, sourceDuration: 50 });
      await drawsSettled(page);

      const handle = (await page.locator(PARTS.left).first().boundingBox())!;
      const [x, y] = [handle.x + handle.width / 2, handle.y + handle.height * 0.7];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x - 5, y);
      await page.evaluate(() => {
        (window as unknown as { draws: number[][] }).draws.length = 0;
      });
      await page.mouse.move(x - 1500, y);
      // The clip is at 180 px now: its first two canvases are on screen, and no other.
      const last = async () => (await draws(page)).filter((chunks) => chunks.includes(0)).pop();
      await expect.poll(last).toEqual([0, 1]);
      await page.mouse.up();
    });

    test('after the clip has moved, the canvases on screen are drawn first', async ({ page }) => {
      await recordDraws(page);
      await page.setViewportSize({ width: 2000, height: 700 });
      await open(page, editor, { start: 1, offset: 1, duration: 60, sourceDuration: 62 });
      await drawsSettled(page);
      await page.evaluate(() => {
        const page = window as unknown as {
          arrangement: { moveClip(id: string, seconds: number): void };
        };
        page.arrangement.moveClip('c', 80);
      });
      await drawsSettled(page);

      // The clip is at 9720 px now. <daw-editor> has drawn it, and draws it again
      // for another look only.
      const scrollArea = page.locator('.scroll-area, [data-scroll-container]').first();
      await scrollArea.evaluate((element) => {
        const page = window as unknown as DrawsPage & {
          arrangement: {
            getTracks(): Array<{ id: string }>;
            updateTrack(id: string, change: (track: object) => object): void;
          };
        };
        page.draws = [];
        element.scrollLeft = 9620;
        page.arrangement.updateTrack(page.arrangement.getTracks()[0].id, (track) => ({
          ...track,
          spectrogramColorMap: 'magma',
        }));
      });
      await drawsSettled(page);
      expect((await draws(page))[0]).toEqual([0, 1]);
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
