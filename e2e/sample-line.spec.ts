/**
 * Both editors at the closest zooms: a line through the samples from 2 per
 * pixel on, bars farther out. The painted rows of each column are read back
 * from the canvases (1000 px each), and compared with the samples.
 *
 * The clip is silent, then a sine that is loud where two canvases meet.
 */
import { test, expect, type Page } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const DAWCORE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

const RATE = 48000;
const LENGTH = 4800;
const SILENT = 600;
const PERIOD = 53;
const LEVEL = 0.8;
const HEIGHT = 100;
/** Three canvases of 1000 px are in reach of the viewport. */
const DRAWN = 3000;
/** Where the two halves of a split meet: where the sine is steepest. */
const SPLIT = SILENT + 20 * PERIOD;

type Editor = 'react' | 'dawcore';
/** The first and the last painted row of a column. */
type Column = [top: number, bottom: number];

const PROBE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { createArrangement } from '@waveform-playlist/engine';
  import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';
  import { WebAudioProvider } from './src/WebAudioProvider';
  import { Waveform } from './src/components/Waveform';
  import { WaveformViewOptions } from './src/components/WaveformViewOptions';

  const audioBuffer = new AudioBuffer({
    numberOfChannels: 1, sampleRate: ${RATE}, length: ${LENGTH}
  });
  audioBuffer.getChannelData(0).forEach((_, i, data) => {
    if (i >= ${SILENT}) {
      data[i] = ${LEVEL} * Math.sin(((i - ${SILENT}) * 2 * Math.PI) / ${PERIOD});
    }
  });
  // Halves as a split leaves them; the editor splits no clip as short as this one.
  const half = (from, to) => createClipFromSeconds({
    audioBuffer, start: from / ${RATE}, offset: from / ${RATE}, duration: (to - from) / ${RATE}
  });
  const newArrangement = () => {
    const ends = window.isSplit ? [0, ${SPLIT}, ${LENGTH}] : [0, ${LENGTH}];
    const clips = ends.slice(1).map((end, i) => half(ends[i], end));
    return createArrangement({ tracks: [createTrack({ name: 't', clips })] });
  };
  const adapter = new NativePlayoutAdapter(new AudioContext({ sampleRate: ${RATE} }));
  const createAdapter = async () => adapter;
  const host = document.body.appendChild(document.createElement('div'));

  window.show = {
    react(zoom, waveformDrawMode) {
      createRoot(host).render(
        <WaveformViewOptions waveHeight={${HEIGHT}}>
          <WebAudioProvider arrangement={newArrangement()} createAdapter={createAdapter}
            samplesPerPixel={zoom} zoomLevels={[zoom, 1024]} sampleRate={${RATE}}
            theme={{ waveformDrawMode }}>
            <Waveform />
          </WebAudioProvider>
        </WaveformViewOptions>
      );
    },
    async dawcore(zoom) {
      const editor = document.createElement('daw-editor');
      editor.setAttribute('wave-height', '${HEIGHT}');
      editor.adapter = adapter;
      editor.samplesPerPixel = zoom;
      host.append(editor);
      await editor.updateComplete;
      editor.arrangement = newArrangement();
    },
  };
`;

/** The columns of the clip's canvases, in order. `cutOut`: the waveform is where nothing is painted. */
function readColumns(cutOut: boolean): [number, number][] {
  const editor = document.querySelector('daw-editor');
  const scopes: ParentNode[] = editor
    ? [...editor.shadowRoot!.querySelectorAll('daw-waveform')].map((row) => row.shadowRoot!)
    : [document];
  const columns: [number, number][] = [];
  for (const canvas of scopes.flatMap((scope) => [...scope.querySelectorAll('canvas')])) {
    // The ruler's canvases are lower.
    if (canvas.width === 0 || canvas.height < 100) continue;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    for (let x = 0; x < canvas.width; x++) {
      const rows: number[] = [];
      for (let y = 0; y < canvas.height; y++) {
        const alpha = data[(y * canvas.width + x) * 4 + 3];
        if ((cutOut ? 255 - alpha : alpha) > 100) rows.push(y);
      }
      columns.push(rows.length > 0 ? [rows[0], rows[rows.length - 1]] : [-1, -1]);
    }
  }
  return columns;
}

/** The columns once the waveform is drawn: all blank or all full until then. */
async function drawnColumns(
  page: Page,
  editor: Editor,
  zoom: number,
  baseURL: string | undefined,
  drawMode = 'inverted',
  /** After a split, the left half and the canvases of the right one in each editor's reach. */
  expected = Math.min(DRAWN, LENGTH / zoom)
): Promise<Column[]> {
  await openBundleProbe(page, baseURL, PROBE);
  type Show = Record<Editor, (zoom: number, mode: string) => void>;
  await page.waitForFunction(() => 'show' in window);
  await page.evaluate(
    ([editor, zoom, mode]) =>
      (window as unknown as { show: Show }).show[editor as Editor](zoom as number, mode as string),
    [editor, zoom, drawMode] as const
  );
  const cutOut = editor === 'react' && drawMode === 'inverted';
  let columns: Column[] = [];
  await expect(async () => {
    columns = await page.evaluate(readColumns, cutOut);
    expect(columns.length).toBe(expected);
    expect(new Set(columns.map(String)).size).toBeGreaterThan(10);
  }).toPass({ timeout: 15_000 });
  return columns;
}

/** The row of the canvas a sample's level is at. */
const rowOf = (sample: number) =>
  sample < SILENT
    ? HEIGHT / 2
    : (HEIGHT / 2) * (1 - LEVEL * Math.sin(((sample - SILENT) * 2 * Math.PI) / PERIOD));

function expectLine(columns: Column[], zoom: number) {
  for (let x = 0; x < SILENT / zoom - 2; x++) {
    expect(columns[x], `silence at ${x}`).toEqual([HEIGHT / 2 - 1, HEIGHT / 2]);
  }
  for (let x = SILENT / zoom + 2; x < columns.length - 2; x++) {
    const [top, bottom] = columns[x];
    // The samples from this pixel's left edge to its right one.
    const levels = Array.from({ length: zoom + 1 }, (_, i) => rowOf(x * zoom + i));
    const [highest, lowest] = [Math.min(...levels), Math.max(...levels)];
    expect(top, `top at ${x}`).toBeLessThanOrEqual(highest + 1);
    expect(bottom + 1, `bottom at ${x}`).toBeGreaterThanOrEqual(lowest - 1);
    // Half of a line 2 px wide, measured down the column, and the pixel's rounding.
    const half = Math.hypot(1, lowest - highest) + 1.5;
    expect(top, `top at ${x}`).toBeGreaterThanOrEqual(highest - half);
    expect(bottom + 1, `bottom at ${x}`).toBeLessThanOrEqual(lowest + half);
    // No gap to the column before, the first one of a canvas included.
    expect(top, `joined at ${x}`).toBeLessThanOrEqual(columns[x - 1][1] + 1);
    expect(bottom, `joined at ${x}`).toBeGreaterThanOrEqual(columns[x - 1][0] - 1);
  }
}

/** Bars from the lowest to the highest of 4 samples, as 16-bit peaks hold them. */
function expectBars(columns: Column[]) {
  for (let x = 0; x < columns.length; x++) {
    const levels = Array.from({ length: 4 }, (_, i) => rowOf(x * 4 + i));
    const height = Math.max(...levels) - Math.min(...levels);
    if (x * 4 + 3 < SILENT) expect(columns[x], `silence at ${x}`).toEqual([-1, -1]);
    else if (height > 3) {
      expect(Math.abs(columns[x][0] - Math.min(...levels)), `top at ${x}`).toBeLessThan(1.1);
      expect(Math.abs(columns[x][1] + 1 - Math.max(...levels)), `bottom at ${x}`).toBeLessThan(1.1);
    }
  }
}

test.describe('the closest zooms in React', { tag: ['@react', '@peaks'] }, () => {
  for (const drawMode of ['inverted', 'normal']) {
    for (const zoom of [1, 2]) {
      test(`${zoom} per pixel is a line, ${drawMode}`, async ({ page, baseURL }) => {
        const columns = await drawnColumns(page, 'react', zoom, baseURL, drawMode);
        expectLine(columns, zoom);
      });
    }
  }

  test('the line runs through a split', async ({ page, baseURL }) => {
    await page.addInitScript(() => Object.assign(window, { isSplit: true }));
    expectLine(await drawnColumns(page, 'react', 1, baseURL, 'inverted', SPLIT + 1000), 1);
  });

  test('4 per pixel are bars', async ({ page, baseURL }) => {
    expectBars(await drawnColumns(page, 'react', 4, baseURL));
  });
});

test.describe('the closest zooms in <daw-editor>', { tag: ['@webcomponents'] }, () => {
  for (const zoom of [1, 2]) {
    test(`${zoom} per pixel is a line`, async ({ page }) => {
      const columns = await drawnColumns(page, 'dawcore', zoom, DAWCORE);
      expectLine(columns, zoom);
    });
  }

  test('the line runs through a split', async ({ page }) => {
    await page.addInitScript(() => Object.assign(window, { isSplit: true }));
    expectLine(await drawnColumns(page, 'dawcore', 1, DAWCORE, 'inverted', SPLIT + 2000), 1);
  });

  test('4 per pixel are bars', async ({ page }) => {
    expectBars(await drawnColumns(page, 'dawcore', 4, DAWCORE));
  });
});
