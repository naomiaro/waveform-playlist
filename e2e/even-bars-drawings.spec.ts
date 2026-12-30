/**
 * Even bars, in both editors: the notes, the spectrogram and the waveform of a clip
 * are drawn under the beat they play at where the tempo changes inside the clip, at
 * once and in a glide. The React half runs on a fixture page of the same example.
 *
 * The clip has a short note, or a burst of noise, every half second. Where each
 * was drawn is read back from the canvases and compared with its beat.
 */
import { test, expect, type Locator, type Page } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

const RATE = 48000;
const SECONDS = 7;
const TIMES = [0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5];
/** The ticks of a beat in the native transport. */
const TICKS_PER_BEAT = 960;
/** The clip fills more than one canvas of 1000 px. */
const PIXELS_PER_BEAT = 192;
const START_BEAT = 2;
/** Half the tempo 1.5 s into the clip, then a glide to twice the first one. */
const TEMPOS = [
  { beat: 0, bpm: 120 },
  { beat: START_BEAT + 3, bpm: 60 },
  { beat: START_BEAT + 5, bpm: 60 },
  { beat: START_BEAT + 10, bpm: 240, interpolation: 'linear' },
];

type Editor = 'react' | 'dawcore';
type Kind = 'midi' | 'spectrogram' | 'waveform';

/** The box of the clip on the page. */
const CLIP: Record<Editor, string> = {
  react: '[data-clip-container]',
  dawcore: '#tempo .clip-container',
};

/** Puts one track with the clip on a page of its own, and gives the pixels its sounds play at. */
async function openClip(page: Page, editor: Editor, kind: Kind): Promise<number[]> {
  await page.goto(
    `${BASE}/${editor === 'react' ? 'react-spectrogram-fixture' : 'spectrogram'}.html`
  );
  await page.waitForFunction(
    (editor) => (editor === 'react' ? 'mountClip' in window : customElements.get('daw-editor')),
    editor
  );
  return page.evaluate(
    async ({
      src,
      editor,
      kind,
      rate,
      seconds,
      times,
      pixelsPerBeat,
      ticksPerBeat,
      startBeat,
      tempos,
    }) => {
      const { NativePlayoutAdapter } = await import(
        /* @vite-ignore */ `${src}/transport/src/index.ts`
      );
      const makeAdapter = () => new NativePlayoutAdapter(new AudioContext({ sampleRate: rate }));
      const reference = makeAdapter();
      reference.setMusicalTime({ tempos, meters: [] });
      const { transport } = reference;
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
      const content = kind === 'midi' ? { midiNotes } : { audioBuffer, gain: 1 };
      const clip = {
        id: 'c',
        name: 'c',
        start: clipStart,
        offset: 0,
        duration: seconds,
        sourceDuration: seconds,
        ...content,
      };
      // The zoom is the one of 120 bpm: a beat of half a second.
      const samplesPerPixel = rate / 2 / pixelsPerBeat;
      // A window of 1.3 ms, a pixel at the fastest tempo: a sound shows from its start on.
      const spectrogramConfig = { fftSize: 64, hopSize: 16 };
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const win = window as any;
      if (editor === 'react') {
        win.mountClip({
          clip,
          samplesPerPixel,
          tempos,
          renderMode: kind,
          config: spectrogramConfig,
        });
      } else {
        await import(/* @vite-ignore */ `${src}/dawcore/src/beats-axis.ts`);
        const element = Object.assign(document.createElement('daw-editor'), {
          id: 'tempo',
          scaleMode: 'beats',
          timelineAxis: 'beats',
          samplesPerPixel,
          adapter: makeAdapter(),
        });
        document.body.replaceChildren(element);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const api = element as any;
        await api.ready();
        api.arrangement.setMusicalTime({ tempos, meters: [] });
        api.arrangement.addTrack({
          id: 't',
          name: 't',
          kind: kind === 'midi' ? 'midi' : 'audio',
          clips: [clip],
          muted: false,
          soloed: false,
          volume: 1,
          pan: 0,
        });
        if (kind === 'spectrogram') {
          await api.updateTrack('t', { renderMode: 'spectrogram', spectrogramConfig });
        }
      }
      return times.map((s) => beatsAt(s) * pixelsPerBeat);
    },
    {
      src: SRC,
      editor,
      kind,
      rate: RATE,
      seconds: SECONDS,
      times: TIMES,
      pixelsPerBeat: PIXELS_PER_BEAT,
      ticksPerBeat: TICKS_PER_BEAT,
      startBeat: START_BEAT,
      tempos: TEMPOS,
    }
  );
}

/**
 * The first pixel of each run of painted columns: at least `rows` of a column above `level`,
 * or left open (`isMask`), as the wave is in the canvas React draws over it.
 */
function onsets([clip, level, rows, isMask]: [Element, number, number, boolean]): number[] {
  const painted = new Set<number>();
  const { left } = clip.getBoundingClientRect();
  const canvasesIn = (root: Element | ShadowRoot): HTMLCanvasElement[] =>
    [...root.querySelectorAll('*')].flatMap((el) => [
      ...(el instanceof HTMLCanvasElement ? [el] : []),
      ...(el.shadowRoot ? canvasesIn(el.shadowRoot) : []),
    ]);
  for (const canvas of canvasesIn(clip)) {
    const box = canvas.getBoundingClientRect();
    const [width, height] = [Math.round(box.width), 100];
    if (width === 0) continue;
    const copy = new OffscreenCanvas(width, height).getContext('2d')!;
    copy.drawImage(canvas, 0, 0, width, height);
    const { data } = copy.getImageData(0, 0, width, height);
    for (let x = 0; x < width; x++) {
      let count = 0;
      for (let y = 0; y < height; y++) {
        const i = (y * width + x) * 4;
        const light = ((data[i] + data[i + 1] + data[i + 2]) * data[i + 3]) / 255;
        if (isMask ? data[i + 3] < 128 : light > level) count++;
      }
      if (count >= rows) painted.add(Math.round(box.left - left) + x);
    }
  }
  const columns = [...painted].sort((a, b) => a - b);
  return columns.filter((at, i) => i === 0 || at - columns[i - 1] > 3);
}

/** What counts as painted: the sum of a pixel's colours, and the rows of 100. */
const PAINTED: Record<Kind, [number, number]> = {
  midi: [60, 1],
  spectrogram: [250, 40],
  waveform: [60, 10],
};

async function expectAt(page: Page, editor: Editor, kind: Kind, pixels: number[]) {
  await expect(async () => {
    const clip = page.locator(CLIP[editor]);
    const drawn = await clip.evaluate(
      (el, [run, ...look]) => new Function('return ' + run)()([el, ...look]),
      [onsets.toString(), ...PAINTED[kind], editor === 'react' && kind === 'waveform'] as const
    );
    expect(drawn).toHaveLength(pixels.length);
    drawn.forEach((at: number, i: number) => {
      expect(Math.abs(at - pixels[i]), `${TIMES[i]} s: ${at} for ${pixels[i]}`).toBeLessThan(1.5);
    });
  }).toPass({ timeout: 15_000 });
}

/** Where the clip's box is, in the window. */
const box = async (page: Page, editor: Editor) => {
  const { x: left, width } = (await page.locator(CLIP[editor]).boundingBox())!;
  return { left, width };
};

const DRAWINGS = [
  ['notes are drawn at the time they play', 'midi', ['@midi']],
  ['a spectrogram shows each sound at the time it plays', 'spectrogram', ['@spectrogram']],
  ['a waveform shows each sound at the time it plays', 'waveform', []],
] as const;

for (const editor of ['react', 'dawcore'] as const) {
  test.describe(`a tempo that changes inside a clip, ${editor}`, { tag: '@webcomponents' }, () => {
    for (const [title, kind, tag] of DRAWINGS) {
      test(title, { tag: [...tag] }, async ({ page }) => {
        const pixels = await openClip(page, editor, kind);
        expect(pixels[pixels.length - 1]).toBeGreaterThan(1000);
        await expectAt(page, editor, kind, pixels);
      });
    }
  });
}

test.describe('an audio clip on even bars', { tag: ['@webcomponents', '@spectrogram'] }, () => {
  test('dragged off the change is dropped where and as wide as it was held', async ({ page }) => {
    await openClip(page, 'dawcore', 'spectrogram');
    await page.evaluate(() => {
      const editor = document.getElementById('tempo')!;
      Object.assign(editor, { clipHeaders: true, interactiveClips: true, samplesPerPixel: 1000 });
    });
    const header = page.locator('#tempo .clip-header');
    await expect(header).toBeVisible();
    await expectSameWhenDropped(page, 'dawcore', header);
  });

  test('dragged off the change in React too', async ({ page }) => {
    await openClip(page, 'react', 'spectrogram');
    await expectSameWhenDropped(page, 'react', page.locator('[data-clip-id]').first());
  });
});

/** Drags the clip 300 px by its header, and lets go. */
async function expectSameWhenDropped(page: Page, editor: Editor, header: Locator) {
  const first = await box(page, editor);
  const at = (await header.boundingBox())!;
  await page.mouse.move(at.x + 20, at.y + 5);
  await page.mouse.down();
  await page.mouse.move(at.x + 320, at.y + 5, { steps: 5 });
  await expect
    .poll(async () => Math.abs((await box(page, editor)).left - first.left - 300))
    .toBeLessThanOrEqual(1);
  const held = await box(page, editor);
  // 7 s that all play in the fast part, or in it and before it.
  expect(Math.abs(held.width - first.width)).toBeGreaterThan(20);
  await page.mouse.up();
  await page.evaluate(() => new Promise((done) => setTimeout(done, 200)));
  const dropped = await box(page, editor);
  expect(Math.abs(dropped.left - held.left)).toBeLessThanOrEqual(1);
  expect(Math.abs(dropped.width - held.width)).toBeLessThanOrEqual(1);
}
