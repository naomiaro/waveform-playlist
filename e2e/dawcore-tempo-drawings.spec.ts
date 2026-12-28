/**
 * <daw-editor> in beats mode: the notes and the spectrogram of a clip are drawn
 * under the time they play at where the tempo changes inside the clip, at once
 * and in a glide.
 *
 * The clip has a short note, or a burst of noise, every half second. Where each
 * was drawn is read back from the canvases and compared with its beat.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

const RATE = 48000;
const SECONDS = 7;
const TIMES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5];
/** The ticks of a beat in `ticks-per-pixel`, and of the native transport. */
const TICKS_PER_BEAT = 960;
/** The clip fills more than one canvas of 1000 px. */
const TICKS_PER_PIXEL = 5;
const START_BEAT = 2;
/** Half the tempo 1.5 s into the clip, then a glide to twice the first one. */
const TEMPOS = [
  { beat: 0, bpm: 120 },
  { beat: START_BEAT + 3, bpm: 60 },
  { beat: START_BEAT + 5, bpm: 60 },
  { beat: START_BEAT + 10, bpm: 240, interpolation: 'linear' },
];

type Kind = 'midi' | 'spectrogram';

/** Puts one track with the clip on a page of its own, and gives the pixels its sounds play at. */
async function openClip(page: Page, kind: Kind): Promise<number[]> {
  await page.goto(`${BASE}/spectrogram.html`);
  await page.waitForFunction(() => customElements.get('daw-editor') !== undefined);
  return page.evaluate(
    async ({ src, kind, rate, seconds, times, ticksPerPixel, ticksPerBeat, startBeat, tempos }) => {
      const { NativePlayoutAdapter } = await import(
        /* @vite-ignore */ `${src}/transport/src/index.ts`
      );
      const adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: rate }));
      const { transport } = adapter;
      const editor = Object.assign(document.createElement('daw-editor'), {
        id: 'tempo',
        scaleMode: 'beats',
        ticksPerPixel,
        adapter,
      });
      document.body.replaceChildren(editor);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const api = editor as any;
      await api.ready();
      api.arrangement.setMusicalTime({ tempos, meters: [] });

      const audioBuffer = new AudioBuffer({
        numberOfChannels: 1,
        sampleRate: rate,
        length: seconds * rate,
      });
      const data = audioBuffer.getChannelData(0);
      for (const time of times) {
        for (let i = 0; i < rate / 20; i++) data[time * rate + i] = Math.random() * 1.6 - 0.8;
      }
      const clipStart = transport.tickToTime(startBeat * ticksPerBeat);
      /** Beats from the clip's start to `time` seconds into it, by the transport that plays it. */
      const beatsAt = (time: number) =>
        transport.timeToTick(clipStart + time) / ticksPerBeat - startBeat;
      const midiNotes = times.map((time) => ({
        midi: 60,
        name: 'C4',
        startBeat: beatsAt(time),
        durationBeats: 0.05,
        velocity: 1,
      }));
      const times_ = {
        start: clipStart,
        startBeat,
        offset: 0,
        duration: seconds,
        sourceDuration: seconds,
      };
      const content = kind === 'midi' ? { midiNotes } : { audioBuffer, gain: 1 };
      api.arrangement.addTrack({
        id: 't',
        name: 't',
        kind: kind === 'midi' ? 'midi' : 'audio',
        clips: [{ id: 'c', name: 'c', ...times_, ...content }],
        muted: false,
        soloed: false,
        volume: 1,
        pan: 0,
      });
      if (kind === 'spectrogram') {
        // A window of 1.3 ms, a pixel at the fastest tempo: a sound shows from its start on.
        const spectrogramConfig = { fftSize: 64, hopSize: 16 };
        await api.updateTrack('t', { renderMode: 'spectrogram', spectrogramConfig });
      }
      return times.map((s) => (beatsAt(s) * ticksPerBeat) / ticksPerPixel);
    },
    {
      src: SRC,
      kind,
      rate: RATE,
      seconds: SECONDS,
      times: TIMES,
      ticksPerPixel: TICKS_PER_PIXEL,
      ticksPerBeat: TICKS_PER_BEAT,
      startBeat: START_BEAT,
      tempos: TEMPOS,
    }
  );
}

/** The first pixel of each run of painted columns: at least `rows` of a column above `level`. */
function onsets([tag, level, rows]: [string, number, number]): number[] {
  const found: number[] = [];
  let last = -9;
  const drawing = document.getElementById('tempo')!.shadowRoot!.querySelector(tag);
  for (const canvas of drawing?.shadowRoot?.querySelectorAll('canvas') ?? []) {
    const [width, height] = [parseInt(canvas.style.width), 100];
    const copy = new OffscreenCanvas(width, height).getContext('2d')!;
    copy.drawImage(canvas, 0, 0, width, height);
    const { data } = copy.getImageData(0, 0, width, height);
    for (let x = 0; x < width; x++) {
      let painted = 0;
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        if (((data[i] + data[i + 1] + data[i + 2]) * data[i + 3]) / 255 > level) painted++;
      }
      if (painted < rows) continue;
      const at = parseInt(canvas.style.left) + x;
      if (at - last > 3) found.push(at);
      last = at;
    }
  }
  return found;
}

async function expectAt(page: Page, look: [string, number, number], pixels: number[]) {
  await expect(async () => {
    const drawn = await page.evaluate(onsets, look);
    expect(drawn).toHaveLength(pixels.length);
    drawn.forEach((at, i) => {
      expect(Math.abs(at - pixels[i]), `${TIMES[i]} s: ${at} for ${pixels[i]}`).toBeLessThan(1.5);
    });
  }).toPass({ timeout: 15_000 });
}

/** Where the clip's box is, in the window. */
const box = (page: Page) =>
  page.evaluate(() => {
    const clip = document.getElementById('tempo')!.shadowRoot!.querySelector('.clip-container')!;
    const { left, width } = clip.getBoundingClientRect();
    return { left, width };
  });

test.describe('a tempo that changes inside a clip', () => {
  test(
    'notes are drawn at the time they play',
    { tag: ['@webcomponents', '@midi'] },
    async ({ page }) => {
      const pixels = await openClip(page, 'midi');
      expect(pixels[pixels.length - 1]).toBeGreaterThan(1000);
      await expectAt(page, ['daw-piano-roll', 60, 1], pixels);
    }
  );

  test(
    'a spectrogram shows each sound at the time it plays',
    { tag: ['@webcomponents', '@spectrogram'] },
    async ({ page }) => {
      const pixels = await openClip(page, 'spectrogram');
      expect(pixels[pixels.length - 1]).toBeGreaterThan(1000);
      await expectAt(page, ['daw-spectrogram', 250, 40], pixels);
    }
  );

  test(
    'an audio clip dragged off the change is dropped where and as wide as it was held',
    { tag: ['@webcomponents', '@spectrogram'] },
    async ({ page }) => {
      await openClip(page, 'spectrogram');
      await page.evaluate(() => {
        const editor = document.getElementById('tempo')!;
        Object.assign(editor, { clipHeaders: true, interactiveClips: true, ticksPerPixel: 40 });
      });
      const header = page.locator('#tempo .clip-header');
      await expect(header).toBeVisible();
      const first = await box(page);
      const at = (await header.boundingBox())!;
      await page.mouse.move(at.x + 20, at.y + 5);
      await page.mouse.down();
      await page.mouse.move(at.x + 320, at.y + 5, { steps: 5 });
      await expect.poll(async () => (await box(page)).left).toBeCloseTo(first.left + 300, 0);
      const held = await box(page);
      // 7 s that all play in the fast part, or in it and before it.
      expect(Math.abs(held.width - first.width)).toBeGreaterThan(20);
      await page.mouse.up();
      await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
      const dropped = await box(page);
      expect(Math.abs(dropped.left - held.left)).toBeLessThanOrEqual(1);
      expect(Math.abs(dropped.width - held.width)).toBeLessThanOrEqual(1);
    }
  );
});
