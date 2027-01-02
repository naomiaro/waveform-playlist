/**
 * Each spectrogram track of a `<daw-editor>` is drawn with its own config and
 * colour map: the config of the FFT each clip is drawn from, and the colour on
 * the screen. The clips are silent, so a canvas has the darkest colour of its map:
 * black in 'grayscale', white in 'igray'.
 */
import { test, expect, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

interface FixturePage {
  /** The config of the FFT each clip was last drawn from. */
  asked: Record<string, { fftSize?: number; hopSize?: number; minFrequency?: number }>;
  /** For each track, top to bottom, the brightness of a pixel of its canvas; null: not drawn. */
  brightness(): (number | null)[];
  editor: HTMLElement & {
    spectrogramConfig: object | null;
    spectrogramColorMap: string | null;
    updateTrack(id: string, change: object): void;
    undo(): void;
    redo(): void;
  };
}

async function open(page: Page) {
  await page.addInitScript(() => {
    const asked: Record<string, object> = {};
    // An FFT names its audio, which clips can share: the clip is in the names of the
    // canvases drawn from it.
    const configs: Record<string, object> = {};
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message, ...rest) {
      if (message?.type === 'compute-fft') {
        this.addEventListener('message', ({ data }) => {
          if (data.id === message.id && data.cacheKey) configs[data.cacheKey] = message.config;
        });
      }
      if (message?.type === 'render-chunks') {
        // A task later: the draw can be asked for before the listener above has run.
        setTimeout(() => {
          for (const id of message.canvasIds as string[]) {
            asked[id.replace(/-ch\d+-chunk\d+$/, '')] = configs[message.cacheKey];
          }
        });
      }
      return (post as (...args: unknown[]) => void).call(this, message, ...rest);
    };
    Object.assign(window, { asked });
  });
  await page.goto(`${BASE}/spectrogram.html`);
  await page.waitForFunction(() => customElements.get('daw-editor'));
  await page.evaluate(async (src) => {
    const { NativePlayoutAdapter } = await import(
      /* @vite-ignore */ `${src}/transport/src/index.ts`
    );
    const rate = 48000;
    const editor = Object.assign(document.createElement('daw-editor'), {
      samplesPerPixel: 400,
      spectrogramConfig: { fftSize: 1024, hopSize: 512, frequencyScale: 'linear' },
      spectrogramColorMap: 'grayscale',
      adapter: new NativePlayoutAdapter(new AudioContext({ sampleRate: rate })),
    });
    document.body.replaceChildren(editor);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const api = editor as any;
    await api.ready();
    for (const id of ['a', 'b', 'c']) {
      const audioBuffer = new AudioBuffer({
        numberOfChannels: 1,
        sampleRate: rate,
        length: 2 * rate,
      });
      const times = { start: 0, offset: 0, duration: 2, sourceDuration: 2 };
      const clip = { id: `clip-${id}`, name: id, gain: 1, ...times, audioBuffer };
      const mix = { muted: false, soloed: false, volume: 1, pan: 0 };
      api.arrangement.addTrack({ id, name: id, clips: [clip], ...mix });
      api.updateTrack(id, { renderMode: 'spectrogram' });
    }
    const pixel = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })!;
    const brightness = () => {
      const canvases = [...editor.shadowRoot!.querySelectorAll('daw-spectrogram')].map(
        (el) => el.shadowRoot!.querySelector('canvas')!
      );
      return canvases.map((canvas) => {
        pixel.clearRect(0, 0, 1, 1);
        pixel.drawImage(canvas, 20, 20, 1, 1, 0, 0, 1, 1);
        const { data } = pixel.getImageData(0, 0, 1, 1);
        return data[3] === 0 ? null : data[0];
      });
    };
    Object.assign(window, { editor, brightness });
  }, SRC);
}

const read = (page: Page) =>
  page.evaluate(() => {
    const { asked, brightness } = window as unknown as FixturePage;
    const of = (id: string) => {
      const { fftSize, hopSize, minFrequency } = asked[`clip-${id}`] ?? {};
      return { fftSize, hopSize, minFrequency };
    };
    return { asked: ['a', 'b', 'c'].map(of), brightness: brightness() };
  });

test.describe(
  '<daw-editor>: spectrogram settings per track',
  { tag: ['@webcomponents', '@spectrogram'] },
  () => {
    test('each track is drawn with its own, and the editor’s for the rest', async ({ page }) => {
      await open(page);
      const shared = { fftSize: 1024, hopSize: 512, minFrequency: undefined };
      await expect
        .poll(() => read(page))
        .toEqual({ asked: [shared, shared, shared], brightness: [0, 0, 0] });

      await page.evaluate(() => {
        const { editor } = window as unknown as FixturePage;
        editor.updateTrack('a', { spectrogramConfig: { fftSize: 256 } });
        editor.updateTrack('b', {
          spectrogramConfig: { minFrequency: 80 },
          spectrogramColorMap: 'igray',
        });
      });
      // An FFT size without a hop size does not take the editor's.
      const own = { fftSize: 256, hopSize: undefined, minFrequency: undefined };
      const partly = { ...shared, minFrequency: 80 };
      await expect
        .poll(() => read(page))
        .toEqual({ asked: [own, partly, shared], brightness: [0, 255, 0] });

      await page.evaluate(() => {
        const { editor } = window as unknown as FixturePage;
        editor.spectrogramColorMap = 'igray';
        editor.updateTrack('b', { spectrogramConfig: null, spectrogramColorMap: 'grayscale' });
      });
      await expect
        .poll(() => read(page))
        .toEqual({ asked: [own, shared, shared], brightness: [255, 0, 255] });
    });

    test('Undo and Redo of how a track is drawn redraw it', async ({ page }) => {
      await open(page);
      const brightness = async () => (await read(page)).brightness;
      await expect.poll(brightness).toEqual([0, 0, 0]);
      const run = (step: string) =>
        page.evaluate((name) => {
          const { editor } = window as unknown as FixturePage;
          const all = (change: object) =>
            ['a', 'b', 'c'].forEach((id) => editor.updateTrack(id, change));
          if (name === 'colour') editor.updateTrack('a', { spectrogramColorMap: 'igray' });
          if (name === 'undo') editor.undo();
          if (name === 'redo') editor.redo();
          // The last spectrogram goes and comes back before a frame: its canvases stay.
          if (name === 'there and back') {
            all({ renderMode: 'waveform' });
            for (let i = 0; i < 3; i++) editor.undo();
            editor.updateTrack('b', { spectrogramColorMap: 'igray' });
          }
          if (name === 'waveforms') all({ renderMode: 'waveform' });
        }, step);

      await run('colour');
      await expect.poll(brightness).toEqual([255, 0, 0]);
      await run('undo');
      await expect.poll(brightness).toEqual([0, 0, 0]);
      await run('redo');
      await expect.poll(brightness).toEqual([255, 0, 0]);
      await run('there and back');
      await expect.poll(brightness).toEqual([255, 255, 0]);

      await run('waveforms');
      await expect.poll(brightness).toEqual([]);
      await run('undo');
      await expect.poll(brightness).toEqual([0]);
    });

    test('an arrangement handed in is drawn with the settings of its tracks', async ({ page }) => {
      await open(page);
      await page.evaluate(async (src) => {
        const { createArrangement } = await import(/* @vite-ignore */ `${src}/engine/src/index.ts`);
        const { editor } = window as unknown as FixturePage;
        const audioBuffer = new AudioBuffer({
          numberOfChannels: 1,
          sampleRate: 48000,
          length: 96000,
        });
        const track = (id: string, more: object) => ({
          id,
          name: id,
          kind: 'audio',
          clips: [
            {
              id: `clip-${id}`,
              start: 0,
              offset: 0,
              duration: 2,
              sourceDuration: 2,
              gain: 1,
              audioBuffer,
            },
          ],
          muted: false,
          soloed: false,
          volume: 1,
          pan: 0,
          ...more,
        });
        const tracks = [
          track('x', { renderMode: 'spectrogram', spectrogramColorMap: 'igray' }),
          track('y', {}),
          track('z', { renderMode: 'spectrogram', spectrogramConfig: { fftSize: 256 } }),
        ];
        Object.assign(editor, { arrangement: createArrangement({ tracks }) });
      }, SRC);
      await expect.poll(async () => (await read(page)).brightness).toEqual([255, 0]);
      const asked = await page.evaluate(() => (window as unknown as FixturePage).asked);
      expect(asked['clip-z'].fftSize).toBe(256);
      expect(asked['clip-y']).toBeUndefined();
    });

    test('a <daw-track> in the page has its own from the start', async ({ page }) => {
      await open(page);
      await page.evaluate(() => {
        const rate = 8000;
        const header = new DataView(new ArrayBuffer(44 + 2 * rate));
        const text = (at: number, value: string) =>
          [...value].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
        text(0, 'RIFF');
        header.setUint32(4, 36 + 2 * rate, true);
        text(8, 'WAVEfmt ');
        header.setUint32(16, 16, true);
        header.setUint16(20, 1, true);
        header.setUint16(22, 1, true);
        header.setUint32(24, rate, true);
        header.setUint32(28, 2 * rate, true);
        header.setUint16(32, 2, true);
        header.setUint16(34, 16, true);
        text(36, 'data');
        header.setUint32(40, 2 * rate, true);
        const src = URL.createObjectURL(new Blob([header], { type: 'audio/wav' }));
        const track = Object.assign(document.createElement('daw-track'), {
          src,
          renderMode: 'spectrogram',
          spectrogramConfig: { fftSize: 512, hopSize: 128 },
          spectrogramColorMap: 'igray',
        });
        (window as unknown as FixturePage).editor.append(track);
      });
      await expect
        .poll(async () => {
          const asked = await page.evaluate(() => (window as unknown as FixturePage).asked);
          return Object.values(asked).filter((config) => config.fftSize === 512).length;
        })
        .toBe(1);
      // A track of the page is listed before those added by script.
      await expect.poll(async () => (await read(page)).brightness).toEqual([255, 0, 0, 0]);
    });
  }
);
