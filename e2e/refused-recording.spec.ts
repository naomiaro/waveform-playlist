/**
 * A take the browser refuses (the page started it, with no click) is over at
 * once and says so, in both editors, and the first press of Record then records
 * without a Stop before it. The browser itself refuses here: it leaves the
 * `resume()` of the audio context pending and says nothing.
 *
 * A browser lets audio start without a click while the page has a microphone
 * open, so these record a stream of the page's own, which it refuses.
 *
 * As in refused-play.spec.ts, nothing may be asked of the page through Playwright
 * until the refusal has come: an evaluation counts as a user's gesture, and so
 * does a locator. The page presses its own buttons and tells on its console.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

/** In the page: a stream of its own as the microphone, and a page that records by itself. */
function recordWithoutClick() {
  const device = { kind: 'audioinput', groupId: 'g' };
  let isOpen = false;
  navigator.mediaDevices.enumerateDevices = async () =>
    [
      { ...device, deviceId: isOpen ? 'own' : '', label: isOpen ? 'Own stream' : '' },
    ] as MediaDeviceInfo[];
  navigator.mediaDevices.getUserMedia = async () => {
    const context = new AudioContext();
    addEventListener('pointerdown', () => void context.resume(), true);
    const tone = context.createOscillator();
    const destination = context.createMediaStreamDestination();
    tone.connect(destination);
    tone.start();
    isOpen = true;
    return destination.stream;
  };

  // Enable Mic until the page has opened it (the button can be there before its
  // listener is), then Record once.
  const press = setInterval(() => {
    const host = document.querySelector('daw-record-button');
    const button = [
      ...document.querySelectorAll('button'),
      ...(host?.shadowRoot?.querySelectorAll('button') ?? []),
    ].find(
      ({ ariaLabel, textContent }) =>
        (ariaLabel ?? textContent ?? '').trim() === (isOpen ? 'Record' : 'Enable Mic')
    );
    if (!button || button.getAttribute('aria-disabled') === 'true') return;
    if (isOpen) clearInterval(press);
    button.click();
  }, 200);

  document.addEventListener('daw-recording-error', (event) => {
    console.log(`told: daw-recording-error ${(event as CustomEvent).detail.error.name}`);
  });
  const shown = setInterval(() => {
    if (!/Error: .*does not let audio start/.test(document.body?.innerText ?? '')) return;
    clearInterval(shown);
    console.log('told: the page shows the refusal');
  }, 100);
}

/** Opens the page, which records by itself; resolves once it has told of the refusal. */
async function openAndRecordWithoutClick(page: Page, url: string, refusal: string): Promise<void> {
  await page.addInitScript(recordWithoutClick);
  const told = page.waitForEvent('console', {
    predicate: (message) => message.text() === `told: ${refusal}`,
    timeout: 30000,
  });
  await page.goto(url);
  await told;
}

test(
  'React: a take the browser refuses is reported, and the first press records',
  { tag: ['@react', '@recording'] },
  async ({ page, baseURL }) => {
    await openAndRecordWithoutClick(
      page,
      `${baseURL}/examples/recording`,
      'the page shows the refusal'
    );
    const record = (pressed: boolean) =>
      page.getByRole('button', { name: 'Record', exact: true, pressed });
    await expect(record(false)).toBeEnabled();
    await expect(page.locator('[data-clip-container]')).toHaveCount(0);

    await record(false).click();
    await expect(record(true)).toBeVisible({ timeout: 10000 });
    await expect(page.getByText(/^Error:/)).toHaveCount(0);
    const clip = page.locator('[data-clip-container]');
    await expect
      .poll(async () => (await clip.boundingBox())?.width ?? 0, { timeout: 10000 })
      .toBeGreaterThan(20);

    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect(record(false)).toBeVisible({ timeout: 10000 });
    await expect(clip).toHaveCount(1);
  }
);

test(
  'dawcore: a take the browser refuses is reported, and the first press records',
  { tag: ['@webcomponents', '@recording'] },
  async ({ page }) => {
    await openAndRecordWithoutClick(
      page,
      `${BASE}/record.html`,
      'daw-recording-error NotAllowedError'
    );
    const read = () =>
      page.evaluate(() => {
        const editor = document.querySelector('daw-editor') as unknown as {
          isRecording: boolean;
          currentTime: number;
          arrangement: { takeTrackIds: Set<string>; getTracks(): { clips: unknown[] }[] };
        };
        return {
          recording: editor.isRecording,
          takes: editor.arrangement.takeTrackIds.size,
          clips: editor.arrangement.getTracks().flatMap((track) => track.clips).length,
          time: editor.currentTime,
        };
      });
    expect(await read()).toEqual({ recording: false, takes: 0, clips: 0, time: 0 });

    await page.locator('daw-record-button button').click();
    await expect.poll(async () => (await read()).time, { timeout: 10000 }).toBeGreaterThan(0.5);
    expect(await read()).toMatchObject({ recording: true, takes: 1 });

    await page.getByRole('button', { name: 'Stop', exact: true }).click();
    await expect.poll(async () => (await read()).clips, { timeout: 10000 }).toBe(1);
  }
);
