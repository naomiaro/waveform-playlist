/**
 * #1295: the end of an annotation dragged while the annotation plays moves
 * the end of the play, in both editors: the edge counts from its release, the
 * audio is heard up to the new end, and the cursor returns to the
 * annotation's start. Unit tests cover the rule with a fake adapter; this
 * runs it on the Tone.js adapter (the React page) and on the native transport
 * (`<daw-editor>`), with a real pointer.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface Heard {
  at: number;
  level: number;
}

/** Records the level of what reaches the speakers, once a frame, and counts the
 *  sources that are started. */
async function listen(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const counter = window as unknown as { startedSources: number };
    counter.startedSources = 0;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext) counter.startedSources++;
      return start.apply(this, args);
    };
    const heard: { at: number; level: number }[] = [];
    (window as unknown as { heard: typeof heard }).heard = heard;
    const connect = AudioNode.prototype.connect as (...args: unknown[]) => unknown;
    AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
      const target = args[0];
      if (target instanceof AudioDestinationNode && this.context instanceof AudioContext) {
        const analyser = this.context.createAnalyser();
        const samples = new Float32Array(analyser.fftSize);
        connect.call(this, analyser);
        const read = () => {
          analyser.getFloatTimeDomainData(samples);
          const level = samples.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
          heard.push({ at: performance.now(), level });
          requestAnimationFrame(read);
        };
        requestAnimationFrame(read);
      }
      return connect.apply(this, args);
    } as typeof AudioNode.prototype.connect;
  });
}

/** The loudest level heard between two times of the page's clock. */
async function loudest(page: Page, from: number, to: number): Promise<number> {
  const heard = await page.evaluate(() => (window as unknown as { heard: Heard[] }).heard);
  return heard
    .filter((h) => h.at >= from && h.at <= to)
    .reduce((max, h) => Math.max(max, h.level), 0);
}

const startedSources = (page: Page) =>
  page.evaluate(() => (window as unknown as { startedSources: number }).startedSources);

/** Holds a key down for 30 repeats, as the keyboard sends them. */
async function holdKey(page: Page, key: string): Promise<void> {
  for (let i = 0; i < 30; i++) {
    await page.keyboard.down(key); // from the second on, a repeat
    await page.waitForTimeout(20);
  }
  await page.keyboard.up(key);
}

interface Shown {
  at: number;
  seconds: number;
}

/** Records the time the React page shows, once a frame: what is heard then. A wait of the
 *  test's sees the end of a play up to half a second late, on a busy machine later still. */
async function followPosition(page: Page): Promise<void> {
  await page.evaluate(() => {
    const shown: Shown[] = [];
    (window as unknown as { shown: Shown[] }).shown = shown;
    const readout = document.querySelector('[aria-label="Audio position"]')!;
    const read = () => {
      const [hours, minutes, seconds] = readout.textContent!.split(':').map(Number);
      shown.push({ at: performance.now(), seconds: hours * 3600 + minutes * 60 + seconds });
      requestAnimationFrame(read);
    };
    read();
  });
}

const positions = (page: Page) =>
  page.evaluate(() => (window as unknown as { shown: Shown[] }).shown);
const latest = (shown: Shown[]) => Math.max(...shown.map(({ seconds }) => seconds));

/** Presses the handle, moves it by `px`, and returns with the button down. */
async function dragBy(page: Page, handle: Locator, px: number): Promise<void> {
  let box: { x: number; y: number; width: number; height: number } | null = null;
  await expect(async () => {
    box = await handle.boundingBox();
    expect(box).toBeTruthy();
  }).toPass({ timeout: 5000 });
  const { x, y, width, height } = box!;
  await page.mouse.move(x + width / 2, y + height / 2);
  await page.mouse.down();
  await page.mouse.move(x + width / 2 + px, y + height / 2, { steps: 5 });
}

test.describe(
  'React: the end of an annotation dragged while it plays',
  { tag: ['@react', '@annotations'] },
  () => {
    test('later: playback, and the audio, go on to the new end', async ({ page, baseURL }) => {
      await listen(page);
      await page.goto(`${baseURL}/examples/annotations`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      await page.getByRole('checkbox', { name: 'Continuous Play', exact: true }).uncheck();

      const box = page.locator('[role="option"]').nth(3); // 9.24 to 11.92
      const handle = page.locator('[data-scroll-container] [data-edge="end"]').nth(3);
      await handle.scrollIntoViewIfNeeded();
      const before = (await box.boundingBox())!;
      const perSecond = before.width / 2.68;

      const pause = page.getByRole('button', { name: 'Pause', exact: true });
      const play = page.getByRole('button', { name: 'Play', exact: true });
      await followPosition(page);
      await page.getByText('0:09.240 - 0:11.920').click();
      await expect(pause).toBeVisible();
      await dragBy(page, handle, perSecond * 1.5);
      await page.mouse.up();
      expect(latest(await positions(page))).toBeLessThan(11.92);

      await expect(play).toBeVisible({ timeout: 10000 });
      // To the new end, 13.42, and no farther: the old one was 11.92.
      const shown = await positions(page);
      expect(latest(shown)).toBeGreaterThan(13);
      expect(latest(shown)).toBeLessThan(13.7);
      const late = shown.filter(({ seconds }) => seconds > 12.2);
      expect(await loudest(page, late[0].at, late[late.length - 1].at)).toBeGreaterThan(0.01);
    });

    test('by a held key: no source is started again', async ({ page, baseURL }) => {
      await listen(page);
      await page.goto(`${baseURL}/examples/annotations`);
      await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
      await page.getByRole('checkbox', { name: 'Continuous Play', exact: true }).uncheck();
      const box = page.locator('[role="option"]').nth(3);
      await box.scrollIntoViewIfNeeded();
      const label = await box.getAttribute('aria-label');
      await box.click();
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
      await page.waitForTimeout(300);
      const started = await startedSources(page);
      expect(started).toBeGreaterThan(0);

      await holdKey(page, '{'); // the end, earlier
      expect(await box.getAttribute('aria-label')).not.toBe(label);
      expect(await startedSources(page)).toBe(started);
      await expect(page.getByRole('button', { name: 'Pause', exact: true })).toBeVisible();
    });
  }
);

interface EditorProbe extends HTMLElement {
  engine?: { getState(): { tracks: unknown[] } };
  _arrangement: { sources: { getSnapshot(): { isLoading: boolean } } };
  canPlay: boolean;
  currentTime: number;
  isPlaying: boolean;
}

test.describe(
  'dawcore: the end of an annotation dragged while it plays',
  { tag: ['@webcomponents', '@annotations'] },
  () => {
    test.beforeEach(async ({ page }) => {
      await listen(page);
      await page.goto(`${BASE}/annotations.html`);
      await page.waitForFunction(
        () => {
          const editor = document.getElementById('editor') as EditorProbe | null;
          return (
            editor?.shadowRoot?.querySelectorAll('.annotation-box').length === 4 &&
            editor.engine?.getState().tracks.length === 2 &&
            !editor._arrangement.sources.getSnapshot().isLoading &&
            editor.canPlay === true
          );
        },
        null,
        { timeout: 30000 }
      );
      await page.evaluate(() => {
        const editor = document.getElementById('editor') as EditorProbe;
        const log = { latest: 0, events: [] as string[], stoppedAt: 0 };
        (window as unknown as { endLog: typeof log }).endLog = log;
        editor.addEventListener('daw-timeupdate', (e) => {
          log.latest = Math.max(log.latest, (e as CustomEvent<{ time: number }>).detail.time);
        });
        for (const type of ['daw-play', 'daw-stop']) {
          editor.addEventListener(type, () => {
            log.events.push(type);
            if (type === 'daw-stop') log.stoppedAt = performance.now();
          });
        }
      });
    });

    const endLog = (page: Page) =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              endLog: { latest: number; events: string[]; stoppedAt: number };
            }
          ).endLog
      );

    /** Plays Intro (0 to 4 s) and returns its end handle and its pixels per second. */
    async function playIntro(page: Page) {
      const box = page.locator('.annotation-box').first();
      const perSecond = (await box.boundingBox())!.width / 4;
      const row = page.getByRole('gridcell', { name: /Intro/ }).first();
      await row.focus();
      await row.press('Enter');
      await expect
        .poll(() =>
          page.evaluate(() => (document.getElementById('editor') as EditorProbe).currentTime)
        )
        .toBeGreaterThan(0.3);
      return { handle: box.locator('[data-edge="end"]'), perSecond };
    }

    test('later: playback, and the audio, go on to the new end', async ({ page }) => {
      const { handle, perSecond } = await playIntro(page);
      await dragBy(page, handle, perSecond * 1.5);
      await page.mouse.up();
      await expect.poll(async () => (await endLog(page)).stoppedAt, { timeout: 10000 }).not.toBe(0);
      const log = await endLog(page);
      expect(log.events).toEqual(['daw-play', 'daw-stop']);
      expect(log.latest).toBeGreaterThan(5.2);
      expect(log.latest).toBeLessThan(5.75);
      expect(await loudest(page, log.stoppedAt - 1000, log.stoppedAt - 100)).toBeGreaterThan(0.01);
      expect(
        await page.evaluate(() => (document.getElementById('editor') as EditorProbe).currentTime)
      ).toBe(0);
    });

    test('by a held key: no source is started again', async ({ page }) => {
      const box = page.locator('.annotation-box').first();
      const label = await box.getAttribute('aria-label');
      await box.click();
      await page.waitForTimeout(500);
      const started = await startedSources(page);
      expect(started).toBeGreaterThan(0);

      await holdKey(page, '{'); // the end, earlier
      expect(await box.getAttribute('aria-label')).not.toBe(label);
      expect(await startedSources(page)).toBe(started);
      expect((await endLog(page)).events).toEqual(['daw-play']);
    });

    test("count-in 'always': one for the Play, none for a moved end or a seek", async ({
      page,
    }) => {
      await page.evaluate(() => {
        interface CountIn {
          setCountIn(on: boolean): void;
          setCountInMode(mode: string): void;
          on(event: string, listener: () => void): void;
        }
        const editor = document.getElementById('editor') as EditorProbe & {
          adapter: { transport: CountIn };
        };
        const { transport } = editor.adapter;
        transport.setCountIn(true);
        transport.setCountInMode('always');
        const counted = { beats: 0, ends: 0 };
        (window as unknown as { counted: typeof counted }).counted = counted;
        transport.on('countIn', () => counted.beats++);
        transport.on('countInEnd', () => counted.ends++);
      });
      const counted = () =>
        page.evaluate(
          () => (window as unknown as { counted: { beats: number; ends: number } }).counted
        );
      await page.locator('.annotation-box').first().click();
      await expect.poll(async () => (await counted()).beats).toBeGreaterThan(1);
      await page.keyboard.press('{'); // during the count-in, which goes on
      await expect.poll(async () => (await counted()).ends, { timeout: 10000 }).toBe(1);
      const one = await counted();
      await page.keyboard.press('{');
      await page.evaluate(() =>
        (document.getElementById('editor') as EditorProbe & { seekTo(t: number): void }).seekTo(6)
      );
      await expect
        .poll(() =>
          page.evaluate(() => (document.getElementById('editor') as EditorProbe).currentTime)
        )
        .toBeGreaterThan(6.2);
      expect(await counted()).toEqual(one);
      expect((await endLog(page)).events).toEqual(['daw-play']);
    });

    test('behind the playhead: playback stops at the release, not before it', async ({ page }) => {
      const { handle, perSecond } = await playIntro(page);
      await dragBy(page, handle, -perSecond * 3.8);
      await page.waitForTimeout(300);
      expect((await endLog(page)).events).toEqual(['daw-play']);
      await page.mouse.up();
      await expect.poll(async () => (await endLog(page)).events).toEqual(['daw-play', 'daw-stop']);
      expect((await endLog(page)).latest).toBeLessThan(3.5);
    });
  }
);
