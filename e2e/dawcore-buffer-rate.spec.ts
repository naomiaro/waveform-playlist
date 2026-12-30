/**
 * <daw-editor>: a clip whose buffer is at another sample rate than the
 * context is drawn under the time it plays at (#1263), as a waveform and as a
 * spectrogram.
 *
 * The buffer is silent except for two bursts of noise, the second one at its
 * very end, so the drawn columns say where each burst landed and whether the
 * clip is drawn to its end.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

const SECONDS = 20;
const BURSTS: [number, number][] = [
  [10, 10.5],
  [19.5, 20],
];

interface Drawn {
  contextRate: number;
  samplesPerPixel: number;
  boxWidth: number;
}

/** What the test uses of `<daw-editor>`. */
interface Editor extends HTMLElement {
  arrangement: unknown;
  updateComplete: Promise<boolean>;
  audioContext: AudioContext;
  samplesPerPixel: number;
  updateTrack(id: string, updates: { renderMode: string }): void;
}

/** The loud runs of columns of an element's canvases, as [first, last] pixels. */
function loudSpans(tag: string): [number, number][] {
  const editor = document.getElementById('editor')!;
  const levels: number[] = [];
  for (const element of editor.shadowRoot!.querySelectorAll(tag)) {
    for (const canvas of (element.shadowRoot ?? element).querySelectorAll('canvas')) {
      if (canvas.width === 0 || canvas.height === 0) continue;
      const copy = new OffscreenCanvas(canvas.width, canvas.height).getContext('2d')!;
      copy.drawImage(canvas, 0, 0);
      const { data } = copy.getImageData(0, 0, canvas.width, canvas.height);
      const scale = canvas.width / canvas.getBoundingClientRect().width;
      for (let x = 0; x < Math.round(canvas.width / scale); x++) {
        let sum = 0;
        for (let y = 0; y < canvas.height; y++) {
          const i = (y * canvas.width + Math.floor(x * scale)) * 4;
          sum += ((data[i] + data[i + 1] + data[i + 2]) * data[i + 3]) / 255;
        }
        levels.push(sum);
      }
    }
  }
  const half = Math.max(...levels) / 2;
  const spans: [number, number][] = [];
  if (!(half > 0)) return spans;
  levels.forEach((level, x) => {
    if (level <= half) return;
    const last = spans[spans.length - 1];
    if (last && x - last[1] <= 3) last[1] = x;
    else spans.push([x, x]);
  });
  return spans;
}

test.describe('a clip at another sample rate', { tag: ['@webcomponents', '@spectrogram'] }, () => {
  for (const rate of [44100, 96000]) {
    test(`${rate} Hz audio is drawn under its time`, async ({ page }) => {
      await page.goto(`${BASE}/spectrogram.html`);
      await page.waitForFunction(
        () => !!(document.getElementById('editor') as unknown as { engine?: unknown })?.engine
      );

      const drawn = await page.evaluate(
        async ({ src, rate, seconds, bursts }): Promise<Drawn & { trackId: string }> => {
          const engine = await import(/* @vite-ignore */ `${src}/engine/src/index.ts`);
          const core = await import(/* @vite-ignore */ `${src}/core/src/index.ts`);
          const editor = document.getElementById('editor') as unknown as Editor;
          const audioBuffer = new AudioBuffer({
            numberOfChannels: 1,
            length: rate * seconds,
            sampleRate: rate,
          });
          const data = audioBuffer.getChannelData(0);
          for (const [from, to] of bursts) {
            for (let i = rate * from; i < rate * to; i++) data[i] = Math.random() * 1.6 - 0.8;
          }
          const clip = core.createClipFromSeconds({ audioBuffer, start: 0, name: 'bursts' });
          const track = core.createTrack({ name: 'bursts', clips: [clip] });
          editor.arrangement = engine.createArrangement({ tracks: [track] });
          await editor.updateComplete;
          const box = editor.shadowRoot!.querySelector('.clip-container')!;
          return {
            trackId: track.id,
            contextRate: editor.audioContext.sampleRate,
            samplesPerPixel: editor.samplesPerPixel,
            boxWidth: box.getBoundingClientRect().width,
          };
        },
        { src: SRC, rate, seconds: SECONDS, bursts: BURSTS }
      );
      // Otherwise the test says nothing about mixed rates.
      expect(drawn.contextRate).not.toBe(rate);

      const pixel = (time: number) => (time * drawn.contextRate) / drawn.samplesPerPixel;
      expect(Math.abs(drawn.boxWidth - pixel(SECONDS))).toBeLessThanOrEqual(1);
      const expectBurstsAtTheirTime = (tag: string, tolerance: number) =>
        expect
          .poll(
            async () => {
              const spans = await page.evaluate(loudSpans, tag);
              return (
                spans.length === BURSTS.length &&
                spans.every(
                  ([first, last], i) =>
                    Math.abs(first - pixel(BURSTS[i][0])) <= tolerance &&
                    Math.abs(last + 1 - pixel(BURSTS[i][1])) <= tolerance
                )
              );
            },
            { message: `${tag}: the bursts at their time`, timeout: 10_000 }
          )
          .toBe(true);

      await expectBurstsAtTheirTime('daw-waveform', 3);

      await page.evaluate((id) => {
        const editor = document.getElementById('editor') as unknown as Editor;
        editor.updateTrack(id, { renderMode: 'spectrogram' });
      }, drawn.trackId);
      // An FFT window of 2048 samples reaches two pixels past a burst.
      await expectBurstsAtTheirTime('daw-spectrogram', 5);
    });
  }
});
