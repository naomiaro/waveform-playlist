/**
 * What the two editors announce to a screen reader (#1114, #482): the regions
 * are on the page before a message, a message is an element added in a later
 * frame, nothing is written while something merely runs, and the message is in
 * the accessibility tree. The words and the rules are unit tested in core and
 * engine.
 *
 * The web component tests run against the dawcore-native Vite example (see
 * dawcore-spectrogram.spec.ts).
 */
import { test, expect, type Page } from '@playwright/test';
import { addTimedMicrophone } from './timed-microphone';

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

// The synthetic microphone's context is made before any click (skill e2e-playwright, "Recording").
test.use({
  permissions: ['microphone'],
  launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
});

interface Entry {
  region: string;
  text: string;
  frame: number;
  regionFrame: number;
}
declare global {
  interface Window {
    __announced: Entry[];
    /** The stream of the microphone opened last. */
    __opened: MediaStream | null;
  }
}

/** Logs every message, with the frame it was added in and the frame its region was found in. */
function logAnnouncements() {
  window.__announced = [];
  let frame = 0;
  const found = new WeakSet<Element>();
  const look = () => {
    frame++;
    const roots: (Document | ShadowRoot)[] = [document];
    document.querySelectorAll('daw-editor, daw-player').forEach((element) => {
      if (element.shadowRoot) roots.push(element.shadowRoot);
    });
    for (const root of roots) {
      root
        .querySelectorAll('[data-announcements] > [aria-live], .announcements > [aria-live]')
        .forEach((region) => {
          if (found.has(region)) return;
          found.add(region);
          const regionFrame = frame;
          // Elements only: Lit adds comments as its markers.
          const log = (node: Node) =>
            node.nodeType === Node.ELEMENT_NODE &&
            window.__announced.push({
              region: region.getAttribute('aria-live')!,
              text: node.textContent ?? '',
              frame,
              regionFrame,
            });
          region.childNodes.forEach(log);
          new MutationObserver((records) =>
            records.forEach((record) => record.addedNodes.forEach(log))
          ).observe(region, { childList: true });
        });
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}

const announced = (page: Page) =>
  page.evaluate(() =>
    window.__announced.map(({ region, text }) => (region === 'assertive' ? `! ${text}` : text))
  );
const forget = (page: Page) => page.evaluate(() => void (window.__announced.length = 0));

/** The texts of the page's accessibility tree, what is ignored left out. */
async function accessibleTexts(page: Page): Promise<string[]> {
  const session = await page.context().newCDPSession(page);
  const { nodes } = await session.send('Accessibility.getFullAXTree');
  await session.detach();
  return nodes.filter((node) => !node.ignored).map((node) => String(node.name?.value ?? ''));
}

/** A key for the page, whose shortcuts listen on the document. */
async function press(page: Page, key: string) {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press(key);
}

/** Both pages have more than one track of audio, a Remove button and the playback shortcuts. */
const SURFACES = [
  {
    name: 'React',
    tag: ['@react', '@accessibility', '@spectrogram'],
    url: (docs?: string) => `${docs}/examples/mir-spectrogram`,
    loaded: '4 tracks loaded',
    region: '[data-announcements]',
    timeline: '[data-scroll-container]',
  },
  {
    name: '<daw-editor>',
    tag: ['@webcomponents', '@accessibility'],
    url: () => `${DAWCORE}/multiclip.html`,
    loaded: '7 tracks loaded',
    region: 'daw-editor .announcements',
    timeline: 'daw-editor .scroll-area',
  },
];

for (const { name, tag, url, loaded, region, timeline } of SURFACES) {
  test.describe(`${name}: announcements`, { tag }, () => {
    test.beforeEach(async ({ page, baseURL }) => {
      await page.addInitScript(logAnnouncements);
      await page.goto(url(baseURL));
      await expect.poll(() => announced(page), { timeout: 30_000 }).toEqual([loaded]);
    });

    test('the end of the loading is said once, in a region that was there before', async ({
      page,
    }) => {
      const [entry] = await page.evaluate(() => window.__announced);
      expect(entry.region).toBe('polite');
      expect(entry.frame).toBeGreaterThan(entry.regionFrame);
      // Nothing is left for browse mode to find.
      await expect(page.locator(region)).toHaveText('', { timeout: 10_000 });
      expect(await announced(page)).toEqual([loaded]);
    });

    test('a track removed with its button is said, and is in the accessibility tree', async ({
      page,
    }) => {
      await forget(page);
      const button = page.getByRole('button', { name: /^Remove track / }).first();
      const label = (await button.getAttribute('aria-label')) ?? '';
      const message = `Track ${label.replace('Remove track ', '')} removed`;
      await button.click();
      await expect.poll(() => announced(page)).toEqual([message]);
      expect(await accessibleTexts(page)).toContain(message);
    });

    test('a pause and a stop are said with the position, and a play writes nothing', async ({
      page,
    }) => {
      await forget(page);
      await press(page, 'Space');
      await page.waitForTimeout(1500);
      expect(await announced(page)).toEqual([]);
      await press(page, 'Space');
      await expect
        .poll(() => announced(page))
        .toEqual([expect.stringMatching(/^Paused at [\d.]+ seconds?$/)]);
      await press(page, 'Escape');
      await expect.poll(async () => (await announced(page))[1]).toBe('Stopped at 0 seconds');
    });

    test('a played selection that comes to its end is said to have ended, not to be stopped', async ({
      page,
    }) => {
      const area = page.locator(timeline).first();
      await area.scrollIntoViewIfNeeded();
      const box = await area.boundingBox();
      if (!box) throw new Error('the timeline has no box');
      const [x, y] = [Math.max(box.x, 0) + 400, box.y + 160];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 20, y, { steps: 4 });
      await page.mouse.up();
      await forget(page);
      await press(page, 'Space');
      await expect
        .poll(() => announced(page), { timeout: 20_000 })
        .toEqual([
          expect.stringMatching(/^Playback ended, cursor at (\d+ minutes? )?[\d.]+ seconds?$/),
        ]);
    });

    test('a message is not in the accessibility tree while a modal dialog is open elsewhere', async ({
      page,
    }) => {
      const remove = page.getByRole('button', { name: /^Remove track / });
      await forget(page);
      await page.evaluate(() => {
        const dialog = document.createElement('dialog');
        dialog.id = 'modal';
        dialog.innerHTML = '<button>Close</button>';
        document.body.append(dialog);
      });
      // What the page outside a modal dialog holds is inert: the app closes the
      // dialog, or says it inside.
      const click = () => remove.first().evaluate((button) => (button as HTMLElement).click());
      await page.evaluate(() =>
        (document.getElementById('modal') as HTMLDialogElement).showModal()
      );
      await click();
      await expect.poll(async () => (await announced(page)).length).toBe(1);
      const [first] = await announced(page);
      expect(await accessibleTexts(page)).not.toContain(first);
      // Removed and closed in one go: by the time it is written, it can be read.
      await click();
      await page.evaluate(() => (document.getElementById('modal') as HTMLDialogElement).close());
      await expect.poll(async () => (await announced(page)).length).toBe(2);
      const [, second] = await announced(page);
      expect(await accessibleTexts(page)).toContain(second);
    });
  });
}

const TAKES = [
  {
    name: 'React',
    tag: ['@react', '@accessibility', '@recording'],
    url: (docs?: string) => `${docs}/examples/recording`,
    prepare: async (page: Page) => {
      await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
      await page.getByRole('button', { name: '+ New Track' }).click();
    },
    record: (page: Page) => page.getByRole('button', { name: 'Record', exact: true }),
  },
  {
    name: '<daw-editor>',
    tag: ['@webcomponents', '@accessibility', '@recording'],
    url: () => `${DAWCORE}/record.html`,
    prepare: async (page: Page) => {
      await page.getByRole('button', { name: 'Enable Mic' }).click();
      await page.waitForFunction(
        () =>
          !!(document.querySelector('daw-editor') as unknown as { recordingStream: unknown })
            .recordingStream
      );
    },
    record: (page: Page) => page.locator('daw-record-button button'),
  },
];

for (const { name, tag, url, prepare, record } of TAKES) {
  test.describe(`${name}: announcements around a take`, { tag }, () => {
    test('nothing is said while it records, and what was recorded after it', async ({
      page,
      baseURL,
    }) => {
      await page.addInitScript(logAnnouncements);
      await addTimedMicrophone(page);
      await page.goto(url(baseURL));
      await prepare(page);
      await page.waitForTimeout(500);
      await forget(page);
      await record(page).click();
      await page.waitForTimeout(2000);
      expect(await announced(page)).toEqual([]);
      await press(page, 'Escape');
      await expect
        .poll(() => announced(page), { timeout: 10_000 })
        .toEqual([expect.stringMatching(/^Recorded [\d.]+ seconds? on .+$/)]);
    });

    test('a microphone that was stopped records nothing, also while the take starts', async ({
      page,
      baseURL,
    }) => {
      await page.addInitScript(logAnnouncements);
      await addTimedMicrophone(page);
      await page.goto(url(baseURL));
      await page.evaluate(() => {
        const devices = navigator.mediaDevices;
        const open = devices.getUserMedia.bind(devices);
        devices.getUserMedia = async (constraints) => (window.__opened = await open(constraints));
      });
      await prepare(page);
      await page.waitForTimeout(500);
      await forget(page);
      // Stopped by the page: the track fires no `ended`.
      await page.evaluate(() => window.__opened!.getAudioTracks()[0].stop());
      await record(page).click();
      const ended =
        '! Recording failed: The microphone stream has ended (the device was disconnected or its permission revoked).';
      await expect.poll(() => announced(page)).toEqual([ended]);
      await expect(record(page)).toBeVisible();
      await expect(record(page)).not.toHaveAttribute('aria-disabled', 'true');

      // Opened again, and stopped right after the press.
      await page.evaluate(() => (window.__opened = null));
      await page.getByRole('combobox', { name: /Microphone/ }).selectOption('timed');
      await page.waitForFunction(() => !!window.__opened);
      await page.waitForTimeout(500);
      await record(page).evaluate((button) => {
        (button as HTMLElement).click();
        window.__opened!.getAudioTracks()[0].stop();
      });
      const lost =
        '! Recording failed: The microphone changed or was disconnected while recording was starting. Start recording again.';
      await expect.poll(() => announced(page)).toEqual([ended, lost]);
      // A take that ran would be saved now, and said.
      await page.waitForTimeout(1000);
      await press(page, 'Escape');
      await page.waitForTimeout(1000);
      expect(await announced(page)).toEqual([ended, lost]);
      await expect(record(page)).not.toHaveAttribute('aria-disabled', 'true');
    });
  });
}

test.describe(
  'React: announcements of the effects page',
  { tag: ['@react', '@export', '@effects'] },
  () => {
    test('files exported one after another end with one message', async ({ page, baseURL }) => {
      await page.addInitScript(logAnnouncements);
      await page.goto(`${baseURL}/examples/effects`);
      await expect.poll(async () => (await announced(page)).length, { timeout: 30_000 }).toBe(1);
      await forget(page);
      await page.locator('select:has-text("Full Mix")').selectOption('All Tracks (ZIP)');
      const download = page.waitForEvent('download', { timeout: 60_000 });
      await page.getByRole('button', { name: 'Export ZIP', exact: true }).click();
      await download;
      await expect.poll(() => announced(page)).toEqual(['Export finished']);
    });

    test('a removal that is no undo step is said by the page', async ({ page, baseURL }) => {
      await page.addInitScript(logAnnouncements);
      await page.goto(`${baseURL}/examples/effects`);
      await expect.poll(async () => (await announced(page)).length, { timeout: 30_000 }).toBe(1);
      await forget(page);
      await page.getByRole('button', { name: 'Remove track Kick', exact: true }).click();
      await expect.poll(() => announced(page)).toEqual(['Track Kick removed']);
    });
  }
);

test(
  'two views of one provider have one pair of regions',
  {
    tag: ['@react', '@accessibility', '@spectrogram'],
  },
  async ({ page, baseURL }) => {
    await page.goto(`${baseURL}/examples/multiple-views`);
    await expect(page.locator('[data-track-row]').first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('[data-announcements]')).toHaveCount(1);
  }
);

/** The players of one track that streams: several on each page, the first is used. */
const PLAYERS = [
  {
    name: 'MediaElementProvider',
    tag: ['@react', '@media-element', '@accessibility'],
    url: (docs?: string) => `${docs}/examples/media-element`,
    // The page's three players name their tracks.
    loaded: ['Bass loaded', 'Kick loaded'],
    region: '[data-announcements]',
  },
  {
    name: '<daw-player>',
    tag: ['@webcomponents', '@accessibility'],
    url: () => `${DAWCORE}/player.html`,
    loaded: ['Untitled loaded'],
    region: 'daw-player .announcements',
  },
];

for (const { name, tag, url, loaded, region } of PLAYERS) {
  test(
    `${name}: the audio, a pause and a stop are said, a play is not`,
    { tag },
    async ({ page, baseURL }) => {
      await page.addInitScript(logAnnouncements);
      await page.goto(url(baseURL));
      const players = page.locator(region);
      await expect
        .poll(async () => (await announced(page)).length, { timeout: 30_000 })
        .toBeGreaterThan(1);
      // Once for each player on the page, in a region that was there before.
      await expect.poll(async () => (await announced(page)).length).toBe(await players.count());
      expect([...new Set(await announced(page))].sort()).toEqual([...loaded].sort());
      const [entry] = await page.evaluate(() => window.__announced);
      expect(entry.frame).toBeGreaterThan(entry.regionFrame);

      await forget(page);
      await page.getByRole('button', { name: 'Play', exact: true }).first().click();
      await page.waitForTimeout(1500);
      expect(await announced(page)).toEqual([]);
      await page.getByRole('button', { name: 'Pause', exact: true }).first().click();
      const paused = expect.stringMatching(/^Paused at [\d.]+ seconds?$/);
      await expect.poll(() => announced(page)).toEqual([paused]);
      await expect.poll(() => accessibleTexts(page)).toEqual(expect.arrayContaining([paused]));
      await page.getByRole('button', { name: 'Stop', exact: true }).first().click();
      await expect.poll(() => announced(page)).toEqual([paused, 'Stopped at 0 seconds']);
    }
  );
}
