/**
 * React: the notes of a MIDI clip are drawn on the beats of the song's tempos,
 * follow a tempo that changes, and a clip dragged over a tempo change is as wide
 * under the pointer as after the drop.
 */
import { test, expect, type Page } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const TAGS = { tag: ['@react', '@midi'] };
/** 100 px to a second. */
const SAMPLES_PER_PIXEL = 480;

const PROBE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { createMidiClip, createTrack } from '@waveform-playlist/core';
  import { useCreateArrangement } from './src/hooks/useCreateArrangement';
  import { WebAudioProvider } from './src/WebAudioProvider';
  import { ClipInteractionProvider } from './src/components/ClipInteractionProvider';
  import { WaveformEditor } from './src/components/Waveform';
  import { useToneAdapter } from './src/playout/useToneAdapter';

  const midiNotes = [0, 1, 2, 3].map((startBeat) => (
    { midi: 60, name: 'C4', startBeat, durationBeats: 0.1, velocity: 1 }));
  // Beats 2 to 6, at 1 s and 2 s long; the tempo halves on beat 8, at 4 s.
  const track = createTrack({
    name: 'Notes', kind: 'midi', clips: [createMidiClip({ midiNotes, start: 1, duration: 2 })],
  });
  const musicalTime = {
    ppqn: 960, tempos: [{ tick: 0, bpm: 120 }, { tick: 7680, bpm: 60 }], meters: [],
  };
  function App() {
    const arrangement = useCreateArrangement(() => [track], { musicalTime });
    window.arrangement = arrangement;
    return (
      <WebAudioProvider
        arrangement={arrangement}
        createAdapter={useToneAdapter()}
        samplesPerPixel={${SAMPLES_PER_PIXEL}}
        zoomLevels={[${SAMPLES_PER_PIXEL}]}
      >
        <ClipInteractionProvider>
          <WaveformEditor />
        </ClipInteractionProvider>
      </WebAudioProvider>
    );
  }
  createRoot(document.body.appendChild(document.createElement('div'))).render(<App />);
`;

async function openClip(page: Page, baseURL: string | undefined) {
  await page.addInitScript(() => {
    const Native = window.AudioContext;
    window.AudioContext = class extends Native {
      constructor(options?: AudioContextOptions) {
        super({ ...options, sampleRate: 48000 });
      }
    };
  });
  await openBundleProbe(page, baseURL, PROBE);
  await expect(page.locator('[data-waveform-state="ready"]')).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('[data-piano-roll] canvas').first()).toBeVisible();
}

/** The clip's box in the window, and the pixels in it at which its notes begin. */
const drawn = (page: Page) =>
  page.evaluate(() => {
    const { left, width } = document
      .querySelector('[data-clip-container]')!
      .getBoundingClientRect();
    const canvas = document.querySelector<HTMLCanvasElement>('[data-piano-roll] canvas')!;
    const { width: shown } = canvas.getBoundingClientRect();
    const [columns, rows] = [Math.round(shown), canvas.height];
    const copy = new OffscreenCanvas(columns, rows).getContext('2d')!;
    copy.drawImage(canvas, 0, 0, columns, rows);
    const { data } = copy.getImageData(0, 0, columns, rows);
    const notes: number[] = [];
    let last = -9;
    for (let x = 0; x < columns; x++) {
      const isPainted = Array.from({ length: rows }, (_, y) => data[(y * columns + x) * 4 + 3]);
      if (!isPainted.some((alpha) => alpha > 100)) continue;
      if (x - last > 3) notes.push(x);
      last = x;
    }
    return { left, width, notes };
  });

async function expectDrawn(page: Page, width: number, notes: number[]) {
  await expect(async () => {
    const now = await drawn(page);
    const said = JSON.stringify(now);
    expect(Math.abs(now.width - width), said).toBeLessThanOrEqual(1);
    expect(now.notes, said).toHaveLength(notes.length);
    notes.forEach((at, i) => expect(Math.abs(now.notes[i] - at), said).toBeLessThanOrEqual(1.5));
  }).toPass({ timeout: 10_000 });
}

test.describe('MIDI notes under several tempos', TAGS, () => {
  test('are drawn on their beats, and follow a tempo that changes', async ({ page, baseURL }) => {
    await openClip(page, baseURL);
    await expectDrawn(page, 200, [0, 50, 100, 150]);
    // Half the tempo from beat 4, in the middle of the clip.
    await page.evaluate(() => {
      const { arrangement } = window as unknown as {
        arrangement: { setMusicalTime(time: object): void };
      };
      const tempos = [
        { tick: 0, bpm: 120 },
        { tick: 3840, bpm: 60 },
      ];
      arrangement.setMusicalTime({ ppqn: 960, tempos, meters: [] });
    });
    await expectDrawn(page, 300, [0, 50, 100, 200]);
  });

  test('a clip dragged over a tempo change is held as it is dropped', async ({ page, baseURL }) => {
    await openClip(page, baseURL);
    const first = await drawn(page);
    const header = (await page.locator('[data-clip-id]').first().boundingBox())!;
    await page.mouse.move(header.x + 20, header.y + 5);
    await page.mouse.down();
    await page.mouse.move(header.x + 220, header.y + 5, { steps: 8 });
    // Beats 6 to 10: two of them after the change.
    await expectDrawn(page, 300, [0, 50, 100, 200]);
    const held = await drawn(page);
    expect(Math.abs(held.left - first.left - 200)).toBeLessThanOrEqual(1);
    await page.mouse.up();
    await page.waitForTimeout(300);
    await expectDrawn(page, 300, [0, 50, 100, 200]);
    const dropped = await drawn(page);
    expect(Math.abs(dropped.left - held.left)).toBeLessThanOrEqual(1);
  });
});
