/**
 * MIDI files named by what a page declares, with a real file: a clip with the
 * notes of one of its tracks in both editors, and the whole file in
 * `<daw-midi-file>`. What is drawn, and what is heard (the export).
 */
import { test, expect, type Page } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const FILE = '/media/midi/RedHotChiliPeppers-ScarTissue.mid';

const SHARED = `
  import { createToneAdapter } from '@waveform-playlist/playout';
  const level = (buffer) => {
    const data = buffer.getChannelData(0);
    return Math.sqrt(data.reduce((sum, value) => sum + value * value, 0) / data.length);
  };
  /** How many of the canvases have something on them. */
  const drawn = (canvases) => [...canvases].filter((canvas) => {
    const { width, height } = canvas;
    if (!width || !height) return false;
    const { data } = canvas.getContext('2d').getImageData(0, 0, width, height);
    return data.some((value, i) => i % 4 === 3 && value > 0);
  }).length;
`;

const ELEMENTS = `
  ${SHARED}
  import '@dawcore/components';
  import { tempoOf } from '@waveform-playlist/core';
  const canvasesIn = (root) => [
    ...root.querySelectorAll('canvas'),
    ...[...root.querySelectorAll('*')].flatMap((el) => (el.shadowRoot ? canvasesIn(el.shadowRoot) : []))
  ];
  window.open = (html) => {
    document.body.innerHTML = '<daw-editor>' + html + '</daw-editor>';
    const editor = document.querySelector('daw-editor');
    editor.adapter = createToneAdapter();
    window.editor = editor;
  };
  window.state = () => ({
    names: editor.arrangement.getTracks().map((t) => t.name),
    canPlay: editor.canPlay,
    bpm: editor.arrangement.musicalTime.tempos[0]?.bpm ?? null,
  });
  window.rolls = () => [...editor.shadowRoot.querySelectorAll('daw-piano-roll')]
    .filter((roll) => drawn(canvasesIn(roll.shadowRoot)) > 0).length;
  /** The level of the 5 seconds from the first note of the last MIDI track on. */
  window.exported = async () => {
    const track = editor.arrangement.getTracks().filter((t) => t.kind === 'midi').pop();
    const [{ midiNotes, startBeat }] = track.clips;
    const { beatToSeconds } = tempoOf(editor.arrangement.musicalTime);
    const startTime = beatToSeconds(startBeat + Math.min(...midiNotes.map((note) => note.startBeat)));
    return level(await editor.exportAudio({ startTime, duration: 5 }));
  };
`;

interface ProbeWindow {
  open(html: string): void;
  state(): { names: string[]; canPlay: boolean; bpm: number | null };
  rolls(): number;
  exported(): Promise<number>;
  editor: HTMLElement;
}
const inPage = <T>(page: Page, name: 'state' | 'rolls' | 'exported') =>
  page.evaluate((method) => (window as unknown as ProbeWindow)[method](), name) as Promise<T>;
const state = (page: Page) => inPage<ReturnType<ProbeWindow['state']>>(page, 'state');

async function openElements(page: Page, html: string) {
  await openBundleProbe(page, DAWCORE, ELEMENTS);
  await page.waitForFunction(() => 'exported' in window);
  await page.evaluate((markup) => (window as unknown as ProbeWindow).open(markup), html);
}

test.describe(
  '<daw-editor>: MIDI files in the markup',
  { tag: ['@webcomponents', '@midi'] },
  () => {
    test('a clip loads one track of a file, draws its notes and is heard', async ({ page }) => {
      await openElements(
        page,
        `<daw-track kind="midi" name="Guitar"><daw-midi-clip src="${FILE}" midi-track="1"></daw-midi-clip></daw-track>`
      );
      await expect.poll(async () => (await state(page)).canPlay).toBe(true);
      await expect.poll(() => inPage<number>(page, 'rolls')).toBe(1);
      expect(await inPage<number>(page, 'exported')).toBeGreaterThan(0.001);
      // A clip gives the song no tempo.
      expect((await state(page)).bpm).toBeNull();
    });

    test('<daw-midi-file musical-time="region"> plays at the tempo of the file in a song at 120', async ({
      page,
    }) => {
      await openElements(
        page,
        `<daw-track name="Own"></daw-track><daw-midi-file src="${FILE}" start="8" musical-time="region"></daw-midi-file>`
      );
      await expect.poll(async () => (await state(page)).canPlay).toBe(true);
      const song = await page.evaluate(() => {
        const { editor } = window as unknown as {
          editor: { arrangement: { musicalTime: { tempos: { beat: number; bpm: number }[] } } };
        };
        return editor.arrangement.musicalTime.tempos.map(({ beat, bpm }) => ({ beat, bpm }));
      });
      expect(song[0]).toEqual({ beat: 0, bpm: 120 });
      expect(song[1].beat).toBe(16);
      expect(Math.abs(song[1].bpm - 120)).toBeGreaterThan(1);
      expect(song[song.length - 1].bpm).toBe(120);
      expect(await inPage<number>(page, 'exported')).toBeGreaterThan(0.001);
    });

    test('<daw-midi-file> adds the tracks of a file where it is, and moves them', async ({
      page,
    }) => {
      await openElements(
        page,
        `<daw-midi-file src="${FILE}" musical-time="replace"></daw-midi-file><daw-track name="Own"></daw-track>`
      );
      await expect.poll(async () => (await state(page)).canPlay).toBe(true);
      const { names, bpm } = await state(page);
      expect(names).toHaveLength(4);
      expect(names[3]).toBe('Own');
      expect(bpm).toBeGreaterThan(0);
      await expect.poll(() => inPage<number>(page, 'rolls')).toBe(3);
      expect(await inPage<number>(page, 'exported')).toBeGreaterThan(0.001);

      // The platform's own move, which runs no disconnect.
      await page.evaluate(() => {
        const { editor } = window as unknown as ProbeWindow;
        const move = editor as HTMLElement & { moveBefore(node: Node, before: Node | null): void };
        move.moveBefore(editor.querySelector('daw-midi-file')!, null);
      });
      await expect
        .poll(async () => (await state(page)).names)
        .toEqual(['Own', ...names.slice(0, 3)]);

      await page.evaluate(() => document.querySelector('daw-midi-file')!.remove());
      await expect.poll(async () => (await state(page)).names).toEqual(['Own']);
    });
  }
);

test(
  'React: a clip loads one track of a file, draws its notes and is heard',
  {
    tag: ['@react', '@midi'],
  },
  async ({ page, baseURL }) => {
    await openBundleProbe(
      page,
      baseURL,
      `
      ${SHARED}
      import React from 'react';
      import { createRoot } from 'react-dom/client';
      import { loadMidiSource } from '@dawcore/midi';
      import { WebAudioProvider } from './src/WebAudioProvider';
      import { Waveform } from './src/components/Waveform';
      import { useCreateArrangement } from './src/hooks/useCreateArrangement';
      import { useExportWav } from './src/hooks/useExportWav';
      const src = new URL('.', location.href).pathname.replace(/\\/$/, '') + '${FILE}';
      const createAdapter = () => createToneAdapter();
      let arrangement;
      let exportWav;
      function Export() { exportWav = useExportWav().exportWav; return null; }
      function App() {
        arrangement = useCreateArrangement(
          () => [{
            id: 'T', name: 'Guitar', kind: 'midi', muted: false, soloed: false, volume: 1, pan: 0,
            clips: [{ kind: 'midi', id: 'c', src, midiTrack: 1 }]
          }],
          { loadMidiSource }
        );
        return (
          <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
            <Waveform /><Export />
          </WebAudioProvider>
        );
      }
      createRoot(document.body.appendChild(document.createElement('div'))).render(<App />);
      window.notes = () => arrangement.getTracks()[0].clips[0].midiNotes?.length ?? 0;
      window.rolls = () => drawn(document.querySelectorAll('[data-clip-container] canvas'));
      window.exported = async () => {
        const { audioBuffer } = await exportWav(arrangement.getTracks(), [], { autoDownload: false });
        return level(audioBuffer);
      };
    `
    );
    await page.waitForSelector('[data-waveform-state="ready"]', { timeout: 30000 });
    expect(
      await page.evaluate(() => (window as unknown as { notes(): number }).notes())
    ).toBeGreaterThan(10);
    await expect.poll(() => inPage<number>(page, 'rolls')).toBeGreaterThan(0);
    expect(await inPage<number>(page, 'exported')).toBeGreaterThan(0.001);
  }
);
