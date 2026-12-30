/**
 * <daw-editor>: a clip's own pre-computed peaks (`waveformData`) are drawn at
 * any sample rate, with and without audio (#1262), and `regenerate-peaks`
 * replaces scaled ones with peaks generated from the audio.
 *
 * The peaks are silent except for two bursts, so the drawn columns say where
 * each landed. The audio has a third burst, so they also say which of the two
 * is drawn.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

const SECONDS = 20;
type Burst = [number, number];
const IN_PEAKS: Burst[] = [
  [10, 10.5],
  [19.5, 20],
];
const IN_AUDIO: Burst[] = [[5, 5.5], ...IN_PEAKS];

/** What the test uses of `<daw-editor>`. */
interface Editor extends HTMLElement {
  arrangement: {
    trimClip(id: string, side: string, delta: number): void;
    undo(): void;
  };
  engine?: unknown;
  updateComplete: Promise<boolean>;
  audioContext: AudioContext;
  samplesPerPixel: number;
}

interface Drawn {
  /** The box, its first pixel at 0. */
  width: number;
  /** The time of the box's first pixel. */
  start: number;
  /** The loud runs of columns, in seconds of the timeline. */
  spans: Burst[];
  samplesPerPixel: number;
  contextRate: number;
}

/** What is painted for the page's one clip. */
function readDrawn(): Drawn {
  const editor = document.getElementById('editor') as unknown as Editor;
  const box = editor.shadowRoot!.querySelector<HTMLElement>('.clip-container')!;
  const { samplesPerPixel } = editor;
  const contextRate = editor.audioContext.sampleRate;
  const secondsPerPixel = samplesPerPixel / contextRate;
  const levels: number[] = [];
  const { left } = box.getBoundingClientRect();
  for (const element of box.querySelectorAll('daw-waveform')) {
    for (const canvas of element.shadowRoot!.querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
      copy.drawImage(canvas, 0, 0);
      const { data } = copy.getImageData(0, 0, canvas.width, canvas.height);
      const rect = canvas.getBoundingClientRect();
      const scale = canvas.width / rect.width;
      const first = Math.round(rect.left - left);
      for (let x = 0; x < Math.round(rect.width); x++) {
        let sum = 0;
        for (let y = 0; y < canvas.height; y++) {
          const i = (y * canvas.width + Math.floor(x * scale)) * 4;
          sum += ((data[i] + data[i + 1] + data[i + 2]) * data[i + 3]) / 255;
        }
        levels[first + x] = sum;
      }
    }
  }
  const start = Math.round(parseFloat(box.style.left)) * secondsPerPixel;
  const time = (x: number) => start + x * secondsPerPixel;
  const half = Math.max(0, ...levels.filter((level) => level !== undefined)) / 2;
  const runs: Burst[] = [];
  levels.forEach((level, x) => {
    if (!(half > 0) || level <= half) return;
    const last = runs[runs.length - 1];
    if (last && x - last[1] <= 3) last[1] = x;
    else runs.push([x, x]);
  });
  return {
    width: box.getBoundingClientRect().width,
    start,
    spans: runs.map(([a, b]): Burst => [time(a), time(b + 1)]),
    samplesPerPixel,
    contextRate,
  };
}

/** Wait until exactly these bursts are painted, each within 3 pixels of its time. */
async function expectBursts(page: Page, bursts: Burst[], message: string): Promise<Drawn> {
  await expect(async () => {
    const { spans, samplesPerPixel, contextRate } = await page.evaluate(readDrawn);
    expect(spans.length, message).toBe(bursts.length);
    const tolerance = (3 * samplesPerPixel) / contextRate;
    spans.forEach((span, i) => {
      expect(Math.abs(span[0] - bursts[i][0]), message).toBeLessThanOrEqual(tolerance);
      expect(Math.abs(span[1] - bursts[i][1]), message).toBeLessThanOrEqual(tolerance);
    });
  }).toPass({ timeout: 10_000 });
  return page.evaluate(readDrawn);
}

/** Give the page's editor one clip with peaks at `rate` (0: the context's), and audio on request. */
async function showClip(page: Page, rate: number, withAudio: boolean, scale = 64): Promise<string> {
  await page.goto(`${BASE}/spectrogram.html`);
  await page.waitForFunction(
    () => !!(document.getElementById('editor') as unknown as Editor)?.engine
  );
  return page.evaluate(
    async ({ src, rate, seconds, inPeaks, inAudio, withAudio, scale }) => {
      const engine = await import(/* @vite-ignore */ `${src}/engine/src/index.ts`);
      const core = await import(/* @vite-ignore */ `${src}/core/src/index.ts`);
      const { default: WaveformData } = await import(/* @vite-ignore */ '/@id/waveform-data');
      const editor = document.getElementById('editor') as unknown as Editor;
      const contextRate = editor.audioContext.sampleRate;
      const peaksRate = rate || contextRate;
      const loud = (bursts: Burst[], time: number) =>
        bursts.some(([a, b]) => time >= a && time < b);
      const length = Math.ceil((seconds * peaksRate) / scale);
      const data: number[] = [];
      for (let i = 0; i < length; i++) {
        const peak = loud(inPeaks, (i * scale) / peaksRate) ? 26000 : 0;
        data.push(-peak, peak);
      }
      const waveformData = WaveformData.create({
        version: 2,
        channels: 1,
        sample_rate: peaksRate,
        samples_per_pixel: scale,
        bits: 16,
        length,
        data,
      });
      let audioBuffer: AudioBuffer | undefined;
      if (withAudio) {
        audioBuffer = new AudioBuffer({
          numberOfChannels: 1,
          length: seconds * contextRate,
          sampleRate: contextRate,
        });
        const samples = audioBuffer.getChannelData(0);
        for (let i = 0; i < samples.length; i++) {
          if (loud(inAudio, i / contextRate)) samples[i] = i % 2 ? 0.8 : -0.8;
        }
      }
      const clip = core.createClipFromSeconds({ waveformData, audioBuffer, start: 0, name: 'c' });
      const track = core.createTrack({ name: 't', clips: [clip] });
      editor.arrangement = engine.createArrangement({ tracks: [track] });
      await editor.updateComplete;
      return clip.id as string;
    },
    {
      src: SRC,
      rate,
      seconds: SECONDS,
      inPeaks: IN_PEAKS,
      inAudio: IN_AUDIO,
      withAudio,
      scale,
    }
  );
}

test.describe('given peaks in <daw-editor>', { tag: ['@webcomponents'] }, () => {
  for (const rate of [0, 44100, 96000]) {
    test(`a clip with only peaks, at ${rate || 'the context rate'}, is drawn under its time`, async ({
      page,
    }) => {
      const warnings: string[] = [];
      page.on('console', (m) => {
        if (m.text().includes('waveform will be blank')) warnings.push(m.text());
      });
      const id = await showClip(page, rate, false);
      const drawn = await expectBursts(page, IN_PEAKS, 'at first');
      const pixels = (SECONDS * drawn.contextRate) / drawn.samplesPerPixel;
      expect(Math.abs(drawn.width - pixels)).toBeLessThanOrEqual(1);
      if (rate) expect(drawn.contextRate).not.toBe(rate);

      await page.evaluate(() => {
        const editor = document.getElementById('editor') as unknown as Editor;
        editor.samplesPerPixel = 512;
      });
      const zoomed = await expectBursts(page, IN_PEAKS, 'after a zoom');
      expect(zoomed.samplesPerPixel).toBe(512);
      await page.evaluate((id) => {
        const editor = document.getElementById('editor') as unknown as Editor;
        editor.arrangement.trimClip(id, 'left', 5);
      }, id);
      const trimmed = await expectBursts(page, IN_PEAKS, 'after a trim');
      expect(trimmed.width).toBeLessThan(zoomed.width * 0.8);
      await page.evaluate(() => {
        const editor = document.getElementById('editor') as unknown as Editor;
        editor.arrangement.undo();
      });
      await expectBursts(page, IN_PEAKS, 'after an undo');
      expect(warnings).toEqual([]);
    });
  }

  test('regenerate-peaks replaces scaled peaks with those of the audio, and off keeps them', async ({
    page,
  }) => {
    await showClip(page, 44100, true);
    const scaled = await expectBursts(page, IN_PEAKS, 'off');
    await page.evaluate(() => {
      const editor = document.getElementById('editor') as unknown as Editor;
      editor.setAttribute('regenerate-peaks', '');
    });
    const generated = await expectBursts(page, IN_AUDIO, 'on');
    expect(generated.width).toBe(scaled.width);
    await page.evaluate(() => {
      const editor = document.getElementById('editor') as unknown as Editor;
      editor.removeAttribute('regenerate-peaks');
    });
    await expectBursts(page, IN_PEAKS, 'off again');
  });

  test('a zoom finer than the peaks is free and blank, or drawn from the audio with regenerate-peaks', async ({
    page,
  }) => {
    const blank: string[] = [];
    page.on('console', (m) => {
      if (m.text().includes('is blank at zooms finer than')) blank.push(m.text());
    });
    await showClip(page, 0, true, 1024);
    const zoom = (samplesPerPixel: number) =>
      page.evaluate((value) => {
        const editor = document.getElementById('editor') as unknown as Editor;
        editor.samplesPerPixel = value;
      }, samplesPerPixel);
    await zoom(1024);
    await expectBursts(page, IN_PEAKS, 'where the peaks reach');
    await zoom(512);
    const closer = await expectBursts(page, [], 'closer');
    expect(closer.samplesPerPixel).toBe(512);
    expect(closer.width).toBeGreaterThan(0);
    // Time enough for peaks of the audio, which no option asked for.
    await page.waitForTimeout(1000);
    await expectBursts(page, [], 'closer, later');
    expect(blank).toHaveLength(1);

    await page.evaluate(() => {
      document.getElementById('editor')!.setAttribute('regenerate-peaks', '');
    });
    const generated = await expectBursts(page, IN_AUDIO, 'closer, on');
    expect(generated.samplesPerPixel).toBe(512);
    await zoom(1024);
    await expectBursts(page, IN_PEAKS, 'where the peaks reach, on');
    expect(blank).toHaveLength(1);
  });
});
