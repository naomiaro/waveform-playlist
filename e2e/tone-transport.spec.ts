/**
 * What an app schedules on Tone's own Transport, in Tone's notation, is heard
 * on the beats of the editor's clips: the "Tone Transport" page of both
 * editors, by the times Tone gives the callbacks and in the exported file.
 *
 * The web component page belongs to an example that has no server in this
 * suite: its own HTML and script are bundled onto the dawcore-native one.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test, expect, type Page } from '@playwright/test';
import type { SyncReadout } from '../examples/tone-transport/syncMeter';
import { openBundleProbe } from './bundle-probe';

const DAWCORE_BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const EXAMPLES = path.resolve(__dirname, '../examples');
const PAGE_FILE = 'dawcore-tone/tone-transport.html';

/** Tone can put a step of a `Tone.Sequence` one tick off: a tick is shorter at 480 than at 192. */
const PPQN = 480;

async function openDawcorePage(page: Page, search: string) {
  const scripts: string[] = [];
  const html = readFileSync(path.join(EXAMPLES, PAGE_FILE), 'utf8').replace(
    /<script type="module">([\s\S]*?)<\/script>/g,
    (_, script: string) => {
      scripts.push(script);
      return '';
    }
  );
  expect(scripts).toHaveLength(2);
  await openBundleProbe(page, DAWCORE_BASE, scripts.join('\n'), {
    html,
    resolveDir: path.join(EXAMPLES, 'dawcore-tone'),
    search,
  });
}

async function openReactPage(page: Page, search: string, baseURL: string | undefined) {
  await page.goto(`${baseURL}/examples/tone-transport${search}`);
}

const isReady = (page: Page) => page.waitForFunction(() => window.toneTransportDemo !== undefined);
const read = (page: Page) => page.evaluate(() => window.toneTransportDemo!.read());
const press = (page: Page, name: RegExp) => page.getByRole('button', { name }).first().click();

async function choose(page: Page, tempos: string, bpm: number, meter = '4/4') {
  await page.getByLabel('Tempos').selectOption(tempos);
  await page.getByLabel('Meter').selectOption(meter);
  const input = page.getByLabel('Tempo at the start');
  await input.fill(String(bpm));
  await input.press('Enter');
}

/** Plays until `isDone`, and expects every event so far on its beat. */
async function expectInTime(page: Page, isDone: (readout: SyncReadout) => boolean) {
  let readout = await read(page);
  await expect(async () => {
    readout = await read(page);
    expect(isDone(readout), JSON.stringify(readout)).toBe(true);
  }).toPass({ timeout: 15_000, intervals: [50] });
  const said = JSON.stringify(readout);
  expect(readout.worstMs, said).toBeLessThan(1);
  for (const place of [readout.bellMs, readout.ticksMs]) {
    if (place !== null) expect(Math.abs(place), said).toBeLessThan(1);
  }
  expect(Math.abs(readout.beatsApart), said).toBeLessThan(0.02);
  expect(readout.toneBpm / readout.songBpm, said).toBeCloseTo(1, 1);
  expect(readout.isInTime, said).toBe(true);
}

/** Seconds at which a sound begins in a 16-bit stereo WAV file. */
function onsets(file: Buffer): number[] {
  const rate = file.readUInt32LE(24);
  const found: number[] = [];
  let last = -Infinity;
  for (let i = 0; 44 + i * 4 + 1 < file.length; i++) {
    if (Math.abs(file.readInt16LE(44 + i * 4)) < 2) continue;
    if (i - last > rate * 0.05) found.push(i / rate);
    last = i;
  }
  return found;
}

const SURFACES = [
  { name: '<daw-editor>', open: openDawcorePage, tag: '@webcomponents' },
  { name: 'React', open: openReactPage, tag: '@react' },
];

for (const { name, open, tag } of SURFACES) {
  test.describe(`${name}: an app's own parts on the Transport of Tone.js`, { tag }, () => {
    test.beforeEach(async ({ page, baseURL }) => {
      await open(page, `?ppqn=${PPQN}`, baseURL);
      await isReady(page);
    });

    for (const [tempos, bpm, meter] of [
      ['one', 200, '4/4'],
      ['one', 200, '3/4'],
      ['step', 240, '4/4'],
      ['glide', 200, '4/4'],
    ] as const) {
      test(`tempos "${tempos}" in ${meter}: on the beats`, async ({ page }) => {
        await choose(page, tempos, bpm, meter);
        await press(page, /^Play/);
        await expectInTime(page, ({ bellMs, ticksMs }) => bellMs !== null && ticksMs !== null);
      });
    }

    test('a tempo change at a pause, and a loop', async ({ page }) => {
      const tempo = page.getByLabel('Tempo at the start');
      const hint = page.getByText('Pause to change the tempo');
      await choose(page, 'one', 90);
      await expect(hint).toBeHidden();
      await press(page, /^Play/);
      await expectInTime(page, ({ eventCount }) => eventCount >= 4);
      // While it plays the song's controls say why they do nothing.
      await expect(hint).toBeVisible();
      await expect(tempo).toHaveAttribute('aria-disabled', 'true');
      await expect(tempo).not.toBeEditable();
      await expect(page.getByLabel('Tempos')).toBeDisabled();
      await expect(page.getByLabel('Meter')).toBeDisabled();

      await press(page, /^Pause/);
      await expect(hint).toBeHidden();
      await choose(page, 'one', 170);
      await press(page, /^Play/);
      await expectInTime(page, ({ eventCount }) => eventCount >= 6);
      expect((await read(page)).toneBpm).toBeCloseTo(170, 1);

      await press(page, /^Loop/);
      await page.evaluate(() => window.toneTransportDemo!.reset());
      // More than once round the loop's 8 beats.
      await expectInTime(page, ({ eventCount }) => eventCount >= 40);
    });

    test('the ppqn of the page is that of the parts in ticks', async ({ page }) => {
      await expect(page.getByLabel(`schedule "${5 * PPQN}i"`)).toBeVisible();
      await page.getByLabel('Ticks per quarter note').selectOption('960');
      await expect(page.getByLabel('schedule "4800i"')).toBeVisible();
      await isReady(page);
      await choose(page, 'one', 200);
      await press(page, /^Play/);
      await expectInTime(page, ({ ticksMs }) => ticksMs !== null);
    });

    test('exported on the beats', { tag: '@export' }, async ({ page }) => {
      await choose(page, 'step', 240);
      // The hi-hat alone.
      const mute = page.getByRole('button', { name: /^Mute/ });
      await expect(mute).toHaveCount(3);
      for (const button of await mute.all()) await button.click();
      for (const part of [/^Melody/, /^Bell/, /^Block/]) {
        await page.getByRole('checkbox', { name: part }).uncheck();
      }
      const download = page.waitForEvent('download');
      await press(page, /^Export WAV/);
      const found = onsets(readFileSync(await (await download).path()));
      // 240 bpm, and 120 from beat 8.
      const beats = Array.from({ length: 32 }, (_, i) => (i <= 8 ? i / 4 : 2 + (i - 8) / 2));
      const said = found.map((at) => at.toFixed(4)).join(' ');
      expect(found, said).toHaveLength(beats.length);
      beats.forEach((at, i) => expect(Math.abs(found[i] - at), said).toBeLessThan(0.0005));
    });
  });
}
