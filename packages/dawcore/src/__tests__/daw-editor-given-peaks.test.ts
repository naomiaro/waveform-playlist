// Given peaks: a clip's own `waveformData` and a `peaks-src` file. <daw-editor>
// draws them at any sample rate, also with no audio, as the React editor does
// (#1262). The widths and peaks at equal rates are the ones browser's
// `derivePeaks` gives for the same clips.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import {
  audioTrack,
  createClipFromSeconds,
  createTrack,
  isLoadingClip,
} from '@waveform-playlist/core';
import type { AudioClip, PeakData, WaveformDataObject } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  tick,
} from './helpers/editor-harness';

/** How long the zoom rests before finer peaks go (`daw-editor.ts`). */
const FINE_PEAKS_REST_MS = 2000;

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  restoreFetch();
});

const VIEW_RATE = 48000;
/** Every peak the worker generates in these tests. */
const GENERATED = 9000;
/** Above every bin the first pixels of a cut of given peaks take in. */
const START = 60;

interface PeaksOptions {
  rate?: number;
  scale?: number;
  seconds?: number;
  channels?: number;
  bits?: 8 | 16;
  /** The peak of a bin of a channel; its number by default, so a cut shows where it is from. */
  peak?: (bin: number, channel: number) => number;
}

function peaks({
  rate = VIEW_RATE,
  scale = 256,
  seconds = 2,
  channels = 1,
  bits = 16,
  peak = (bin) => bin,
}: PeaksOptions = {}): WaveformDataObject {
  const length = Math.ceil((seconds * rate) / scale);
  const data: number[] = [];
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < channels; c++) data.push(-peak(i, c), peak(i, c));
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: rate,
    samples_per_pixel: scale,
    bits,
    length,
    data,
  }) as unknown as WaveformDataObject;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

async function settled(editor: Editor): Promise<void> {
  await tick(3);
  await editor.updateComplete;
}

const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

/** A worker that answers when the test says so. */
function heldWorker(editor: Editor) {
  const jobs: Array<{
    scale: number;
    finish: (channels?: number) => void;
    fail: () => void;
  }> = [];
  editor._peakPipeline._worker = {
    isTerminated: () => false,
    terminate: () => {},
    generate: ({ sampleRate, length, scale }: Record<'sampleRate' | 'length' | 'scale', number>) =>
      new Promise((resolve, reject) =>
        jobs.push({
          scale,
          finish: (channels = 1) =>
            resolve(
              peaks({
                rate: sampleRate,
                scale,
                seconds: length / sampleRate,
                channels,
                peak: () => GENERATED,
              })
            ),
          fail: () => reject(new Error('worker failed')),
        })
      ),
  };
  return jobs;
}

/** An editor that plays one track of these clips, its worker held. */
async function mountClips(
  clips: AudioClip[],
  { sampleRate = VIEW_RATE, regeneratePeaks = false, samplesPerPixel = 1024 } = {}
) {
  const editor: Editor = await mountEditor({ adapter: makeFakeAdapter({ sampleRate }).adapter });
  editor.samplesPerPixel = samplesPerPixel;
  const jobs = heldWorker(editor);
  editor.regeneratePeaks = regeneratePeaks;
  editor.arrangement = createArrangement({ tracks: [createTrack({ name: 't', clips })] });
  await settled(editor);
  return { editor, jobs };
}

type Row = {
  peaks: PeakData['data'][number];
  segments?: Array<{ peakStart: number; peakEnd: number }>;
};

/** What is on the page for a clip: its box and its waveforms, one per row. */
function drawn(editor: Editor, clipId: string): { width: number; rows: Row[] } {
  const box = editor.shadowRoot.querySelector(`.clip-container[data-clip-id="${clipId}"]`);
  return { width: parseInt(box.style.width, 10), rows: [...box.querySelectorAll('daw-waveform')] };
}

/** The peak drawn at a pixel of a row. */
const peakAt = (row: Row, pixel: number) => row.peaks[2 * pixel + 1];
const firstPeak = (editor: Editor, clipId: string) => peakAt(drawn(editor, clipId).rows[0], 0);

/** Every row fills the box; a cut at the view's rate can hold its last partial pixel too. */
function expectFull(editor: Editor, clipId: string): void {
  const { width, rows } = drawn(editor, clipId);
  expect(rows.length).toBeGreaterThan(0);
  for (const row of rows) expect([width, width + 1]).toContain(row.peaks.length / 2);
}

/** The clip keeps its box and this many lanes, with nothing drawn in them. */
function expectBlank(editor: Editor, clipId: string, lanes = 1): void {
  const { width, rows } = drawn(editor, clipId);
  expect(width).toBeGreaterThan(0);
  expect(rows.map((row) => row.peaks.length)).toEqual(Array(lanes).fill(0));
}

/** Whether each clip on the page has the dimmed box of a loading one. */
const boxes = (editor: Editor) =>
  [...editor.shadowRoot.querySelectorAll('.clip-container')].map((clip) =>
    Boolean(clip.querySelector('.placeholder-body'))
  );

/** The warnings that a clip is blank at a zoom. */
const blankWarnings = (warn: ReturnType<typeof quiet>) =>
  warn.mock.calls.map(([m]) => String(m)).filter((m) => m.includes('is blank at zooms finer'));

function updateClips(editor: Editor, change: Partial<AudioClip>): void {
  const [track] = editor.arrangement.getTracks();
  editor.arrangement.updateTrack(track.id, (t: typeof track) => ({
    ...t,
    clips: t.clips.map((c: AudioClip) => ({ ...c, ...change })),
  }));
}

describe('<daw-editor>: a clip with only its own waveformData (#1262)', () => {
  it('is drawn, with no warning and no job', async () => {
    const warn = quiet();
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor, jobs } = await mountClips([clip]);

    const { width, rows } = drawn(editor, clip.id);
    expect(width).toBe(93);
    expect(rows).toHaveLength(1);
    expectFull(editor, clip.id);
    // Four bins of 256 per pixel of 1024: the largest is the last of the four.
    expect(peakAt(rows[0], 0)).toBe(3);
    expect(peakAt(rows[0], 50)).toBe(203);
    expect(warn).not.toHaveBeenCalled();
    expect(jobs).toHaveLength(0);
  });

  it('a clip with neither audio nor waveformData warns and is blank', async () => {
    const warn = quiet();
    const clip = createClipFromSeconds({ sourceDuration: 2, start: 0 });
    const { editor } = await mountClips([clip]);
    expect(warn.mock.calls.map(([m]) => m)).toContain(
      `[dawcore] syncPeaksForChangedClips: no audio data or waveform data for clip ${clip.id} — waveform will be blank`
    );
    expect(editor._peaksData.has(clip.id)).toBe(false);
  });

  it.each([
    [44100, 48000],
    [48000, 44100],
    [44100, 96000],
  ])('peaks at %i Hz fill the box of a %i Hz view, in place', async (rate, sampleRate) => {
    for (const regeneratePeaks of [false, true]) {
      const clip = createClipFromSeconds({ waveformData: peaks({ rate }), start: 0 });
      const { editor, jobs } = await mountClips([clip], { sampleRate, regeneratePeaks });
      const { width, rows } = drawn(editor, clip.id);
      expectFull(editor, clip.id);
      const middle = rate / 256; // the bin at 1 s
      const at = peakAt(rows[0], Math.floor(width / 2));
      expect(Math.abs(at - middle)).toBeLessThan(8);
      expect(jobs).toHaveLength(0);
      editor.remove();
    }
  });

  it.each([
    [48000, 256],
    [44100, 279],
  ])(
    'at %i Hz it is cut again on a zoom, blank finer than %i, and the zoom stays',
    async (rate, finest) => {
      const warn = quiet();
      const clip = createClipFromSeconds({
        waveformData: peaks({ rate, channels: 2 }),
        start: 0,
      });
      const { editor, jobs } = await mountClips([clip]);
      for (const zoom of [512, 2048, finest]) {
        editor.samplesPerPixel = zoom;
        await editor.updateComplete;
        expectFull(editor, clip.id);
        expect(drawn(editor, clip.id).rows[0].peaks.some((v) => v !== 0)).toBe(true);
      }
      expect(warn).not.toHaveBeenCalled();
      for (const zoom of [finest - 1, 64, 1]) {
        editor.samplesPerPixel = zoom;
        await editor.updateComplete;
        expect(editor.samplesPerPixel).toBe(zoom);
        expectBlank(editor, clip.id, 2);
        const wanted = (clip.duration * VIEW_RATE) / zoom;
        expect(Math.abs(drawn(editor, clip.id).width - wanted)).toBeLessThan(1);
      }
      expect(blankWarnings(warn)).toEqual([
        `[dawcore] Clip "${clip.id}" is blank at zooms finer than ${finest} samples per pixel, ` +
          'where its pre-computed peaks end. It has no audio to draw them from: give it finer peaks.',
      ]);
      editor.samplesPerPixel = 1024;
      await editor.updateComplete;
      expectFull(editor, clip.id);
      expect(jobs).toHaveLength(0);
    }
  );

  it.each([false, true])(
    'a zoom finer than it stays on a mount and when a clip is added (regenerate-peaks %s)',
    async (regeneratePeaks) => {
      const warn = quiet();
      const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
      const { editor } = await mountClips([clip], { samplesPerPixel: 100, regeneratePeaks });
      const added = createClipFromSeconds({ waveformData: peaks({ rate: 44100 }), start: 3 });
      editor.arrangement.addTrack(createTrack({ name: 'b', clips: [added] }));
      await settled(editor);
      for (const id of [clip.id, added.id]) expectBlank(editor, id);
      expect(editor.samplesPerPixel).toBe(100);
      expect(blankWarnings(warn)).toHaveLength(2);
    }
  );

  it('without an adapter no zoom is called too fine: the rate is not known yet', async () => {
    const warn = quiet();
    const editor: Editor = await mountEditor({ adapter: null });
    editor.samplesPerPixel = 256;
    // Reaches 256 at 44100 Hz, and not at the 48000 Hz assumed until then.
    const clip = createClipFromSeconds({ waveformData: peaks({ rate: 44100 }), start: 0 });
    editor.arrangement = createArrangement({ tracks: [createTrack({ name: 't', clips: [clip] })] });
    await settled(editor);
    expect(blankWarnings(warn)).toHaveLength(0);
    editor.adapter = makeFakeAdapter({ sampleRate: 44100 }).adapter;
    await settled(editor);
    expectFull(editor, clip.id);
    expect(blankWarnings(warn)).toHaveLength(0);

    // At the rate assumed before: the warning comes with the adapter.
    const other: Editor = await mountEditor({ adapter: null });
    other.samplesPerPixel = 128;
    const coarse = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    other.arrangement = createArrangement({
      tracks: [createTrack({ name: 't', clips: [coarse] })],
    });
    await settled(other);
    expect(blankWarnings(warn)).toHaveLength(0);
    other.adapter = makeFakeAdapter().adapter;
    await settled(other);
    expect(blankWarnings(warn)).toHaveLength(1);
  });

  it('a trim cuts its part, and undo and redo bring each back', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor } = await mountClips([clip]);
    // 0.512 s is pixel 24, so bin 96 of the file.
    editor.arrangement.trimClip(clip.id, 'left', 0.512);
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(99);
    editor.arrangement.undo();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(3);
    editor.arrangement.redo();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(99);
  });

  it('the trim drag cuts the part it shows, at the rate of the peaks', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks({ rate: 44100 }), start: 0 });
    const { editor } = await mountClips([clip]);
    const times = { start: 0.512, offset: 0.512, duration: 1 };
    const cut: PeakData = editor._reextractClipPeaks(clip.id, times);
    expect(cut.length).toBe(46);
    expect(Math.abs(cut.data[0][1] - 90)).toBeLessThan(6); // bin 88 is at 0.512 s
  });

  it('both halves of a split are drawn, each from its place', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor } = await mountClips([clip]);
    editor.arrangement.splitClip(clip.id, 1.024);
    await settled(editor);
    const clips = editor.arrangement.getTracks()[0].clips as AudioClip[];
    expect(clips.map((c) => firstPeak(editor, c.id))).toEqual([3, 195]); // 1.024 s: bin 192
  });

  it('a move at another rate cuts it to the new box', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks({ rate: 44100 }), start: 0 });
    const { editor } = await mountClips([clip]);
    const widths = new Set<number>();
    for (const delta of [0, 0.012, 0.005, 0.007]) {
      if (delta > 0) editor.arrangement.moveClip(clip.id, delta);
      await settled(editor);
      expectFull(editor, clip.id);
      widths.add(drawn(editor, clip.id).width);
    }
    expect(widths.size).toBe(2);
  });

  it('is drawn after a swap to another arrangement and back at another zoom', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor } = await mountClips([clip]);
    const own = editor.arrangement;
    editor.arrangement = createArrangement({ tracks: [] });
    await settled(editor);
    editor.samplesPerPixel = 512;
    editor.arrangement = own;
    await settled(editor);
    expect(drawn(editor, clip.id).width).toBe(187);
    expectFull(editor, clip.id);
    expect(firstPeak(editor, clip.id)).toBe(1);
  });

  it('an update with other waveformData draws the new one', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor } = await mountClips([clip]);
    updateClips(editor, { waveformData: peaks({ channels: 2, peak: (_, c) => 1000 * (c + 1) }) });
    await settled(editor);
    expect(drawn(editor, clip.id).rows.map((row) => peakAt(row, 0))).toEqual([1000, 2000]);

    updateClips(editor, { waveformData: peaks({ scale: 64, peak: () => 7 }) });
    await settled(editor);
    expect(drawn(editor, clip.id).rows.map((row) => peakAt(row, 0))).toEqual([7]);
    editor.samplesPerPixel = 64;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(7);

    quiet();
    updateClips(editor, { waveformData: undefined });
    await settled(editor);
    expect(editor._peaksData.has(clip.id)).toBe(false);
  });

  it('keeps two channels of 8 bit, and mixes them for `mono`', async () => {
    const file = peaks({ channels: 2, bits: 8, peak: (_, c) => 40 * (c + 1) });
    const clip = createClipFromSeconds({ waveformData: file, start: 0 });
    const { editor } = await mountClips([clip]);
    const { rows } = drawn(editor, clip.id);
    expect(rows.map((row) => peakAt(row, 5))).toEqual([40, 80]);
    expect(rows[0].peaks).toBeInstanceOf(Int8Array);
    editor.mono = true;
    await settled(editor);
    expect(drawn(editor, clip.id).rows.map((row) => peakAt(row, 5))).toEqual([60]);
  });

  it.each([48000, 44100])('peaks at %i Hz that end early leave the rest empty', async (rate) => {
    const file = peaks({ rate, seconds: 1 });
    const clip = createClipFromSeconds({ waveformData: file, sourceDuration: 2, start: 0 });
    const { editor } = await mountClips([clip]);
    const { width, rows } = drawn(editor, clip.id);
    expect(width).toBe(93);
    // Where the last bin of the file ends, in pixels of the view.
    const bins = Math.ceil(rate / 256);
    const end = (bins * 256 * VIEW_RATE) / rate / 1024;
    expect(rows[0].peaks).toHaveLength(Math.ceil(end) * 2);
    expect(Math.abs(peakAt(rows[0], 23) - bins / 2)).toBeLessThan(6);

    editor.arrangement.trimClip(clip.id, 'left', 1.5);
    await settled(editor);
    expect(drawn(editor, clip.id).rows.map((row) => row.peaks.length)).toEqual([0]);
  });

  it('with a variable tempo its segments count its peaks at their own rate', async () => {
    const clip = createClipFromSeconds({ waveformData: peaks({ rate: 44100 }), start: 0 });
    const { editor } = await mountClips([clip]);
    editor.scaleMode = 'beats';
    editor.secondsToTicks = (seconds: number) => seconds * 1920;
    editor.ticksToSeconds = (ticks: number) => ticks / 1920;
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows;
    expect(row.peaks).toHaveLength(345 * 2);
    expect(row.segments![0].peakStart).toBe(0);
    expect(row.segments![row.segments!.length - 1].peakEnd).toBeCloseTo((2 * 44100) / 256, 0);

    quiet();
    editor.ticksPerPixel = 4; // 100 samples per pixel
    await settled(editor);
    expect(editor.renderSamplesPerPixel).toBe(100);
    expectBlank(editor, clip.id);
  });

  it('data with no usable rate is no waveformData', async () => {
    const warn = quiet();
    const broken = { sample_rate: NaN, duration: 2, scale: 256, channels: 1 };
    const clip = createClipFromSeconds({
      waveformData: broken as never,
      sourceDuration: 2,
      start: 0,
    });
    const { editor } = await mountClips([clip]);
    expect(warn.mock.calls.some(([m]) => String(m).includes('no audio data or waveform'))).toBe(
      true
    );
    editor.samplesPerPixel = 100;
    expect(editor.samplesPerPixel).toBe(100);
  });
});

describe('<daw-editor>: given peaks on a clip that has audio (#1262)', () => {
  const both = (options: PeaksOptions, audio = makeAudioBuffer(2)) =>
    createClipFromSeconds({ audioBuffer: audio, waveformData: peaks(options), start: 0 });

  for (const rate of [48000, 44100]) {
    const finest = rate === 48000 ? 256 : 279;

    it(`off, at ${rate} Hz: they are the only ones, with no job, and blank where they end`, async () => {
      const warn = quiet();
      const clip = both({ rate });
      const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 128 });
      expect(editor.samplesPerPixel).toBe(128);
      expectBlank(editor, clip.id);
      editor.samplesPerPixel = finest;
      await settled(editor);
      expectFull(editor, clip.id);
      expect(firstPeak(editor, clip.id)).toBeLessThan(START);
      editor.samplesPerPixel = 1;
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(1);
      expectBlank(editor, clip.id);
      expect(blankWarnings(warn)).toHaveLength(1);
      expect(jobs).toHaveLength(0);
    });

    it(`on, at ${rate} Hz: a job runs when it is needed, and its peaks are drawn there`, async () => {
      const warn = quiet();
      const clip = both({ rate });
      const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
      expectFull(editor, clip.id);
      expect(firstPeak(editor, clip.id)).toBeLessThan(START);
      expect(jobs).toHaveLength(rate === 48000 ? 0 : 1);

      // Blank until the generated ones are there: the zoom stays.
      editor.samplesPerPixel = 128;
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(128);
      expectBlank(editor, clip.id);
      expect(jobs).toHaveLength(1);
      jobs[0].finish();
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(128);
      expect(firstPeak(editor, clip.id)).toBe(GENERATED);
      expectFull(editor, clip.id);

      editor.samplesPerPixel = 1024;
      await settled(editor);
      if (rate === 48000) expect(firstPeak(editor, clip.id)).toBe(3);
      else expect(firstPeak(editor, clip.id)).toBe(GENERATED);
      expect(jobs).toHaveLength(1);
      expect(blankWarnings(warn)).toHaveLength(0);
    });
  }

  it('on, zoomed back out before the worker is done: the given ones are drawn', async () => {
    quiet();
    const clip = both({});
    const { editor, jobs } = await mountClips([clip], {
      regeneratePeaks: true,
      samplesPerPixel: 128,
    });
    expect(jobs).toHaveLength(1);
    editor.samplesPerPixel = 1024;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(3);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(3);
  });

  it('on, a worker that fails leaves a finer zoom blank, and is asked three times', async () => {
    quiet();
    const clip = both({});
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    for (let attempt = 0; attempt < 5; attempt++) {
      editor.samplesPerPixel = 128 + attempt;
      await settled(editor);
      jobs[attempt]?.fail();
      await settled(editor);
      expectBlank(editor, clip.id);
    }
    expect(jobs).toHaveLength(3);
    editor.samplesPerPixel = 1024;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(3);
  });

  it('switched on at a finer zoom it is generated, switched off it is blank again', async () => {
    const warn = quiet();
    const clip = both({});
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 128 });
    expect(jobs).toHaveLength(0);
    editor.regeneratePeaks = true;
    await settled(editor);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    editor.regeneratePeaks = false;
    await settled(editor);
    expectBlank(editor, clip.id);
    // The floor of the generated peaks went with them.
    editor.samplesPerPixel = 32;
    expect(editor.samplesPerPixel).toBe(32);
    expect(blankWarnings(warn)).toHaveLength(1);
  });

  it.each([false, true])(
    'peaks at the context rate that are fine enough need no job (regenerate-peaks %s)',
    async (regeneratePeaks) => {
      const clip = both({ scale: 128 });
      const { editor, jobs } = await mountClips([clip], { regeneratePeaks });
      expect(firstPeak(editor, clip.id)).toBe(7);
      expect(jobs).toHaveLength(0);
    }
  );

  it('at another rate: off, the scaled ones stay and nothing is generated', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip]);
    expectFull(editor, clip.id);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    expect(jobs).toHaveLength(0);
  });

  it('on, the scaled ones are drawn until the exact ones replace them, same box and rows', async () => {
    quiet();
    const audio = makeAudioBuffer(2, VIEW_RATE, 2);
    const clip = both({ rate: 44100, scale: 64 }, audio);
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    const before = drawn(editor, clip.id);
    expectFull(editor, clip.id);
    expect(peakAt(before.rows[0], 0)).toBeLessThan(START);
    expect(jobs).toHaveLength(1);

    // Drawn through an edit, a zoom and a split while the worker runs.
    editor.samplesPerPixel = 512;
    editor.arrangement.splitClip(clip.id, 1.024);
    await settled(editor);
    const ids = (editor.arrangement.getTracks()[0].clips as AudioClip[]).map((c) => c.id);
    for (const id of ids) {
      expectFull(editor, id);
      expect(firstPeak(editor, id)).not.toBe(GENERATED);
    }
    expect(jobs).toHaveLength(1);

    const widths = ids.map((id) => drawn(editor, id).width);
    jobs[0].finish(2);
    await settled(editor);
    for (const id of ids) {
      expectFull(editor, id);
      expect(drawn(editor, id).rows.map((row) => peakAt(row, 3))).toEqual([GENERATED]);
    }
    expect(ids.map((id) => drawn(editor, id).width)).toEqual(widths);
    // Finer than the generated ones reach, the given ones still do.
    editor.samplesPerPixel = 70;
    await settled(editor);
    expect(editor.samplesPerPixel).toBe(70);
    expect(firstPeak(editor, ids[0])).toBeLessThan(START);
  });

  it('the option can be switched while mounted', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip]);
    editor.setAttribute('regenerate-peaks', '');
    await settled(editor);
    expect(editor.regeneratePeaks).toBe(true);
    expect(jobs).toHaveLength(1);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);

    editor.removeAttribute('regenerate-peaks');
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    editor.regeneratePeaks = true;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    expect(jobs).toHaveLength(1);
  });

  it('switched off before the worker is done, the scaled ones stay', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    editor.regeneratePeaks = false;
    await settled(editor);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
  });

  it('a worker that fails leaves the scaled ones, cut right after a trim and a zoom', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip]);
    editor.arrangement.trimClip(clip.id, 'left', 0.512);
    await settled(editor);
    // Switched on: the clip has peaks on the page and no preview.
    editor.regeneratePeaks = true;
    await settled(editor);
    for (let attempt = 0; attempt < 5; attempt++) {
      jobs[attempt]?.fail();
      await settled(editor);
      editor.samplesPerPixel = attempt % 2 ? 1024 : 512;
      await settled(editor);
      expectFull(editor, clip.id);
      expect(Math.abs(firstPeak(editor, clip.id) - 360)).toBeLessThan(START); // bin 353 at 0.512 s
      editor.arrangement.moveClip(clip.id, 0.1);
      await settled(editor);
    }
    expect(jobs).toHaveLength(3); // worklets' limit of attempts
  });

  it('a clip removed, or an arrangement swapped, before the worker is done stays gone', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    const own = editor.arrangement;
    editor.arrangement = createArrangement({ tracks: [] });
    await settled(editor);
    jobs[0].finish();
    await settled(editor);
    expect(editor._peaksData.size).toBe(0);
    editor.arrangement = own;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    expect(jobs).toHaveLength(1);
  });

  it('a context of another rate decides again', async () => {
    quiet();
    const clip = both({ scale: 64 });
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    expect(jobs).toHaveLength(0);
    editor.adapter = makeFakeAdapter({ sampleRate: 44100 }).adapter;
    await settled(editor);
    expect(jobs).toHaveLength(1);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
  });

  it('two clips of one buffer: each is drawn from its own, the job runs once', async () => {
    quiet();
    const audio = makeAudioBuffer(2);
    const given = both({ rate: 44100, scale: 64 }, audio);
    const alike = createClipFromSeconds({
      audioBuffer: audio,
      waveformData: given.waveformData,
      start: 3,
    });
    const without = createClipFromSeconds({ audioBuffer: audio, start: 6 });
    const { editor, jobs } = await mountClips([given, alike, without]);
    expect(jobs).toHaveLength(1); // for the clip without any
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, given.id)).toBeLessThan(START);
    expect(firstPeak(editor, without.id)).toBe(GENERATED);
    editor.regeneratePeaks = true;
    await settled(editor);
    expect([given, alike].map((c) => firstPeak(editor, c.id))).toEqual([GENERATED, GENERATED]);
    expect(jobs).toHaveLength(1);
  });

  it('a move cuts scaled peaks to the new box, also when the audio is at the context rate', async () => {
    const clip = both({ rate: 44100, scale: 64 });
    const { editor } = await mountClips([clip]);
    const cut = () => editor._peaksData.get(clip.id).length;
    const lengths = new Set<number>([cut()]);
    for (const delta of [0.012, 0.005, 0.007]) {
      editor.arrangement.moveClip(clip.id, delta);
      await settled(editor);
      expect(cut()).toBe(drawn(editor, clip.id).width);
      lengths.add(cut());
    }
    expect(lengths.size).toBe(2);
  });

  it('with a variable tempo its segments are cut from the same peaks', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const other = createClipFromSeconds({ audioBuffer: clip.audioBuffer!, start: 3 });
    const { editor, jobs } = await mountClips([clip, other]);
    editor.scaleMode = 'beats';
    editor.secondsToTicks = (seconds: number) => seconds * 1920;
    editor.ticksToSeconds = (ticks: number) => ticks / 1920;
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(0);
    editor.regeneratePeaks = true;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
  });

  it('own peaks that cannot be cut are warned about once, and the old ones go', async () => {
    const warn = quiet();
    const clip = createClipFromSeconds({ waveformData: peaks(), start: 0 });
    const { editor } = await mountClips([clip]);
    const broken = Object.assign(Object.create(peaks()), {
      slice: () => {
        throw new Error('cannot be cut');
      },
    });
    updateClips(editor, { waveformData: broken });
    await settled(editor);
    editor.arrangement.moveClip(clip.id, 1);
    await settled(editor);
    expect(editor._peaksData.has(clip.id)).toBe(false);
    expect(warn.mock.calls.filter(([m]) => String(m).includes('cannot be cut'))).toHaveLength(1);
  });

  it('audio given to a clip that had only peaks keeps them drawn', async () => {
    const audio = makeAudioBuffer(2);
    const clip = createClipFromSeconds({ waveformData: peaks({ channels: 2 }), start: 0 });
    const { editor, jobs } = await mountClips([clip]);
    updateClips(editor, { audioBuffer: audio, sourceDuration: 2 });
    await settled(editor);
    expect(drawn(editor, clip.id).rows.map((row) => peakAt(row, 0))).toEqual([3]);
    expect(jobs).toHaveLength(0);
  });
});

describe('<daw-editor>: the zoom of a clip drawn from its audio (#1262)', () => {
  const plain = () =>
    createClipFromSeconds({ audioBuffer: makeAudioBuffer(2, VIEW_RATE), start: 0 });

  it('is not limited: a finer zoom is blank until its own job is done', async () => {
    const warn = quiet();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    editor.samplesPerPixel = 100;
    expect(editor.samplesPerPixel).toBe(100);
    await settled(editor);
    expectBlank(editor, clip.id);
    expect(jobs.map((job) => job.scale)).toEqual([128, 64]);
    jobs[1].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    expectFull(editor, clip.id);
    // Out and in again: that job serves both.
    for (const zoom of [1024, 64]) {
      editor.samplesPerPixel = zoom;
      await settled(editor);
      expectFull(editor, clip.id);
    }
    expect(jobs).toHaveLength(2);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a zoom in while the first job runs makes the finer one after it', async () => {
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    editor.samplesPerPixel = 32;
    await settled(editor);
    expect(jobs).toHaveLength(1);
    jobs[0].finish();
    await settled(editor);
    expect(jobs.map((job) => job.scale)).toEqual([128, 32]);
    jobs[1].finish();
    await settled(editor);
    expectFull(editor, clip.id);
  });

  /** The editor's wait before it frees finer peaks, ended by the test. */
  function heldRest() {
    const waiting = new Map<unknown, () => void>();
    const { setTimeout: start, clearTimeout: stop } = globalThis;
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void, ms?: number) => {
      const timer = start(ms === FINE_PEAKS_REST_MS ? () => {} : run, ms);
      if (ms === FINE_PEAKS_REST_MS) waiting.set(timer, run);
      return timer;
    }) as typeof setTimeout);
    vi.spyOn(globalThis, 'clearTimeout').mockImplementation((timer) => {
      waiting.delete(timer);
      stop(timer);
    });
    return () => {
      const runs = [...waiting.values()];
      waiting.clear();
      expect(runs.length).toBeLessThanOrEqual(1);
      runs.forEach((run) => run());
    };
  }

  /** Zoom, and finish the job that asks for, if any. */
  async function zoomTo(editor: Editor, jobs: ReturnType<typeof heldWorker>, zoom: number) {
    const before = jobs.length;
    editor.samplesPerPixel = zoom;
    await settled(editor);
    if (jobs.length > before) jobs[jobs.length - 1].finish();
    await settled(editor);
  }
  const scalesOf = (jobs: ReturnType<typeof heldWorker>) => jobs.map((job) => job.scale);

  it('finer peaks go once the zoom rests where the first ones do, and not before', async () => {
    const rest = heldRest();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    jobs[0].finish();
    await settled(editor);
    for (const zoom of [64, 1024, 64, 128, 64]) await zoomTo(editor, jobs, zoom);
    expect(scalesOf(jobs)).toEqual([128, 64]);
    rest(); // at 64 they are needed
    await zoomTo(editor, jobs, 1024);
    await zoomTo(editor, jobs, 64);
    expect(scalesOf(jobs)).toEqual([128, 64]);
    await zoomTo(editor, jobs, 128);
    rest();
    await settled(editor);
    expectFull(editor, clip.id);
    await zoomTo(editor, jobs, 1024);
    expectFull(editor, clip.id);
    expect(scalesOf(jobs)).toEqual([128, 64]);
    await zoomTo(editor, jobs, 64);
    expect(scalesOf(jobs)).toEqual([128, 64, 64]);
    expectFull(editor, clip.id);
  });

  it('a page that opens zoomed in leaves peaks for the zooms further out', async () => {
    const rest = heldRest();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 32 });
    jobs[0].finish();
    await settled(editor);
    await zoomTo(editor, jobs, 512);
    rest();
    for (const zoom of [128, 1024]) {
      await zoomTo(editor, jobs, zoom);
      expectFull(editor, clip.id);
      expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    }
    expect(scalesOf(jobs)).toEqual([32]);
  });

  it('a zoom in and out again while a job runs asks for nothing more', async () => {
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    for (const zoom of [100, 40, 9, 200, 1024]) {
      editor.samplesPerPixel = zoom;
      await settled(editor);
    }
    jobs[0].finish();
    await settled(editor);
    expect(scalesOf(jobs)).toEqual([128]);
    expectFull(editor, clip.id);
  });

  it('a pinch asks for the zoom it is at when the running job is done, not for each step', async () => {
    const { editor, jobs } = await mountClips([plain()]);
    jobs[0].finish();
    await settled(editor);
    for (let zoom = 127; zoom >= 10; zoom -= 9) {
      editor.samplesPerPixel = zoom;
      await settled(editor);
    }
    expect(scalesOf(jobs)).toEqual([128, 64]);
    jobs[1].finish();
    await settled(editor);
    expect(scalesOf(jobs)).toEqual([128, 64, 8]);
  });

  it('finer peaks that land after the zoom has gone back are freed too', async () => {
    const rest = heldRest();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    jobs[0].finish();
    await settled(editor);
    editor.samplesPerPixel = 64;
    await settled(editor);
    editor.samplesPerPixel = 1024;
    await settled(editor);
    rest();
    jobs[1].finish();
    await settled(editor);
    expectFull(editor, clip.id);
    rest();
    await zoomTo(editor, jobs, 64);
    expect(scalesOf(jobs)).toEqual([128, 64, 64]);
  });

  it('clips of one source keep its finer peaks while one of them is there, and an undo makes them again', async () => {
    const rest = heldRest();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 64 });
    jobs[0].finish();
    await settled(editor);
    editor.arrangement.splitClip(clip.id, 1);
    await settled(editor);
    const [left, right] = editor.arrangement.getTracks()[0].clips;
    editor.removeClip(left.id);
    await settled(editor);
    rest();
    updateClips(editor, { offset: 1.25, duration: 0.5 });
    await settled(editor);
    expectFull(editor, right.id);
    expect(scalesOf(jobs)).toEqual([64]);

    editor.removeClip(right.id);
    await settled(editor);
    rest(); // only the undo history holds the audio
    editor.arrangement.undo();
    await settled(editor);
    expect(scalesOf(jobs)).toEqual([64, 64]);
    jobs[1].finish();
    await settled(editor);
    expectFull(editor, right.id);
  });

  it('finer peaks that land for a clip that has gone are freed too', async () => {
    const rest = heldRest();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 64 });
    editor.removeClip(clip.id);
    await settled(editor);
    jobs[0].finish();
    await settled(editor);
    rest();
    editor.arrangement.undo();
    await settled(editor);
    expect(scalesOf(jobs)).toEqual([64, 64]);
  });

  it('an editor taken out of the page keeps the finer peaks only for a close zoom', async () => {
    for (const [zoom, again] of [
      [64, [128, 64]],
      [1024, [128, 64, 64]],
    ] as const) {
      const { editor, jobs } = await mountClips([plain()]);
      jobs[0].finish();
      await settled(editor);
      await zoomTo(editor, jobs, 64);
      await zoomTo(editor, jobs, zoom);
      const worker = editor._peakPipeline._worker;
      const parent = editor.parentElement!;
      editor.remove();
      parent.append(editor);
      editor._peakPipeline._worker = worker;
      await settled(editor);
      await zoomTo(editor, jobs, 64);
      expect(scalesOf(jobs)).toEqual(again);
      editor.remove();
    }
  });

  it('beats mode is not limited either', async () => {
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    jobs[0].finish();
    await settled(editor);
    editor.scaleMode = 'beats';
    editor.ticksPerPixel = 2; // 50 samples per pixel at 120 bpm and 960 ppqn
    await settled(editor);
    expect(editor.renderSamplesPerPixel).toBe(50);
    expect(jobs.map((job) => job.scale)).toEqual([128, 32]);
  });
});

describe('<daw-editor>: given peaks while the audio loads (#1262)', () => {
  /** A track whose audio and `peaks-src` file arrive when the test says so. */
  async function mountLoading(
    track: { waveformData?: WaveformDataObject; file?: WaveformDataObject; duration?: number },
    { regeneratePeaks = false, audioChannels = 1, samplesPerPixel = 1024 } = {}
  ) {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    const audio = makeAudioBuffer(2, VIEW_RATE, audioChannels);
    fake.setDecoded('/a.wav', audio);
    const decode = fake.holdDecode('/a.wav');
    let fileArrives!: () => void;
    let fileFails!: () => void;
    let jobs!: ReturnType<typeof heldWorker>;
    const editor: Editor = await mountEditor({
      adapter: fake.adapter,
      html: track.file
        ? '<daw-track><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>'
        : '',
      before: (e) => {
        const host = e as Editor;
        host.regeneratePeaks = regeneratePeaks;
        host.samplesPerPixel = samplesPerPixel;
        jobs = heldWorker(host);
        host._fetchPeaks = () =>
          new Promise((resolve, reject) => {
            fileArrives = () => resolve(track.file);
            fileFails = () => reject(new Error('404'));
          });
      },
    });
    if (!track.file) {
      const { waveformData, duration } = track;
      editor.arrangement = createArrangement({
        tracks: [audioTrack({ src: '/a.wav', name: 't', waveformData, duration })],
      });
    }
    await settled(editor);
    const clip = () => editor.arrangement.getTracks()[0].clips[0];
    const audioArrives = async () => {
      decode.resolve();
      await tick(5);
      await settled(editor);
      expect(isLoadingClip(clip())).toBe(false);
    };
    const peaksArrive = async () => {
      fileArrives();
      await settled(editor);
    };
    const peaksFail = async () => {
      fileFails();
      await settled(editor);
    };
    return { editor, clip, jobs, audioArrives, peaksArrive, peaksFail, id: clip().id as string };
  }

  it.each([48000, 44100])('own peaks at %i Hz are drawn before and after', async (rate) => {
    quiet();
    const { editor, id, audioArrives } = await mountLoading({ waveformData: peaks({ rate }) });
    // No duration was given: the peaks say how long the clip is.
    expect(drawn(editor, id).width).toBeGreaterThanOrEqual(93);
    expectFull(editor, id);
    expect(firstPeak(editor, id)).toBeLessThan(10);
    editor.samplesPerPixel = 512;
    await settled(editor);
    expectFull(editor, id);
    const { width } = drawn(editor, id);
    await audioArrives();
    expectFull(editor, id);
    expect(drawn(editor, id).width).toBe(width);
    expect(firstPeak(editor, id)).toBeLessThan(10);
  });

  it('a change of a loading clip cuts its preview again', async () => {
    const { editor, id } = await mountLoading({ waveformData: peaks() });
    updateClips(editor, { offset: 1.024 });
    await settled(editor);
    expect(firstPeak(editor, id)).toBe(195);
  });

  it.each([false, true])(
    'its channels count while it loads, also at a zoom finer than it (regenerate-peaks %s)',
    async (regeneratePeaks) => {
      const warn = quiet();
      const { editor, id } = await mountLoading(
        { waveformData: peaks({ channels: 2, rate: 44100 }) },
        { regeneratePeaks }
      );
      expect(drawn(editor, id).rows).toHaveLength(2);
      editor.samplesPerPixel = 100;
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(100);
      expectBlank(editor, id, 2);
      // With the option its audio is still to come.
      expect(blankWarnings(warn)).toHaveLength(regeneratePeaks ? 0 : 1);
      if (!regeneratePeaks) {
        expect(blankWarnings(warn)[0]).toContain(
          'Give it finer peaks, or set regenerate-peaks to draw closer zooms from its audio.'
        );
      }
    }
  );

  for (const order of ['peaks first', 'audio first'] as const) {
    for (const regeneratePeaks of [false, true]) {
      it(`a mono peaks-src at another rate of stereo audio, ${order}, regenerate-peaks ${regeneratePeaks}`, async () => {
        const warn = quiet();
        const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading(
          { file: peaks({ rate: 44100, scale: 64 }) },
          { regeneratePeaks, audioChannels: 2 }
        );
        if (order === 'peaks first') {
          await peaksArrive();
          expectFull(editor, id);
          expect(firstPeak(editor, id)).toBeLessThan(START);
          await audioArrives();
        } else {
          await audioArrives();
          await peaksArrive();
        }
        // Drawn at once, scaled, one row.
        expect(drawn(editor, id).rows).toHaveLength(1);
        expectFull(editor, id);
        expect(firstPeak(editor, id)).toBeLessThan(START);
        expect(warn.mock.calls.some(([m]) => String(m).includes('drawing /a.dat scaled'))).toBe(
          true
        );

        // Without the option there is no job, whichever came first.
        expect(jobs).toHaveLength(regeneratePeaks ? 1 : 0);
        jobs[0]?.finish(2);
        await settled(editor);
        expect(drawn(editor, id).rows).toHaveLength(1);
        expectFull(editor, id);
        if (regeneratePeaks) expect(firstPeak(editor, id)).toBe(GENERATED);
        else expect(firstPeak(editor, id)).toBeLessThan(START);
      });
    }
  }

  for (const given of ['waveformData', 'file'] as const) {
    it.each([false, true])(
      `a zoom finer than its ${given} stays, while it loads and after (regenerate-peaks %s)`,
      async (regeneratePeaks) => {
        const warn = quiet();
        const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading(
          { [given]: peaks({ scale: 1024 }) },
          { samplesPerPixel: 256, regeneratePeaks }
        );
        if (given === 'file') await peaksArrive();
        expectBlank(editor, id);
        await audioArrives();
        expectBlank(editor, id);
        expect(jobs).toHaveLength(regeneratePeaks ? 1 : 0);
        jobs[0]?.finish();
        await settled(editor);
        if (regeneratePeaks) expect(firstPeak(editor, id)).toBe(GENERATED);
        else expectBlank(editor, id);
        expect(editor.samplesPerPixel).toBe(256);
        expect(blankWarnings(warn)).toHaveLength(regeneratePeaks ? 0 : 1);
        editor.samplesPerPixel = 1024;
        await settled(editor);
        expect(firstPeak(editor, id)).toBe(0);
        expectFull(editor, id);
      }
    );
  }

  it.each([false, true])(
    'audio that comes before its peaks file waits for it (regenerate-peaks %s)',
    async (regeneratePeaks) => {
      quiet();
      const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading(
        { file: peaks({ scale: 256 }) },
        { regeneratePeaks }
      );
      await audioArrives();
      expect(jobs).toHaveLength(0);
      expect(boxes(editor)).toEqual([true]);
      await peaksArrive();
      expect(boxes(editor)).toEqual([false]);
      expect(firstPeak(editor, id)).toBe(3);
      expect(jobs).toHaveLength(0); // the file does at this zoom
      editor.samplesPerPixel = 64;
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(64);
      expectBlank(editor, id);
      expect(jobs.map((job) => job.scale)).toEqual(regeneratePeaks ? [64] : []);
      jobs[0]?.finish();
      await settled(editor);
      if (regeneratePeaks) expect(firstPeak(editor, id)).toBe(GENERATED);
      else expectBlank(editor, id);
    }
  );

  it('keeps the dimmed box until the awaited file is drawn, below a header that is not', async () => {
    quiet();
    const { editor, id, audioArrives, peaksArrive } = await mountLoading({
      file: peaks({ scale: 256 }),
    });
    editor.clipHeaders = true;
    await settled(editor);
    expect(boxes(editor)).toEqual([true]);
    await audioArrives();
    expect(boxes(editor)).toEqual([true]);
    const box = editor.shadowRoot!.querySelector('.placeholder-body') as HTMLElement;
    expect(box.style.top).toBe('24px');
    expect(box.parentElement!.querySelector('.clip-header')!.closest('.placeholder-body')).toBe(
      null
    );
    // The clip is a loaded one.
    expect(box.parentElement!.classList.contains('placeholder')).toBe(false);
    editor.arrangement.splitClip(id, 1);
    await settled(editor);
    expect(boxes(editor)).toEqual([true, true]);
    await peaksArrive();
    expect(boxes(editor)).toEqual([false, false]);
    // Blank for the zoom is not waiting.
    editor.samplesPerPixel = 64;
    await settled(editor);
    expect(boxes(editor)).toEqual([false, false]);
  });

  it.each(['finish', 'fail'] as const)(
    'after a failed file the box stays until the peaks of the audio %s',
    async (end) => {
      quiet();
      const { editor, jobs, audioArrives, peaksFail } = await mountLoading({
        file: peaks({ scale: 256 }),
      });
      await audioArrives();
      await peaksFail();
      expect(boxes(editor)).toEqual([true]);
      jobs[0][end]();
      await settled(editor);
      expect(boxes(editor)).toEqual([false]);
    }
  );

  it('a clip that awaits no file has no box, before its peaks or at a finer zoom', async () => {
    const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(2, VIEW_RATE), start: 0 });
    const { editor, jobs } = await mountClips([clip]);
    expect(boxes(editor)).toEqual([false]);
    jobs[0].finish();
    await settled(editor);
    editor.samplesPerPixel = 64;
    await settled(editor);
    expect(boxes(editor)).toEqual([false]);
  });

  it('audio whose peaks file fails is drawn from the audio', async () => {
    const warn = quiet();
    const { editor, id, jobs, audioArrives, peaksFail } = await mountLoading({
      file: peaks({ scale: 256 }),
    });
    await audioArrives();
    expect(jobs).toHaveLength(0);
    await peaksFail();
    expect(warn.mock.calls.some(([m]) => String(m).includes('Failed to load peaks'))).toBe(true);
    expect(jobs).toHaveLength(1);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, id)).toBe(GENERATED);
  });

  it('both halves of a split wait for the file of their audio', async () => {
    quiet();
    const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading({
      file: peaks({ scale: 256 }),
    });
    await audioArrives();
    editor.arrangement.splitClip(id, 1);
    await settled(editor);
    expect(jobs).toHaveLength(0);
    await peaksArrive();
    expect(jobs).toHaveLength(0);
    for (const clip of editor.arrangement.getTracks()[0].clips) expectFull(editor, clip.id);
  });

  it('a file that comes while its loading clip is away is there after an undo', async () => {
    quiet();
    const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading({
      file: peaks({ scale: 256 }),
    });
    editor.removeClip(id);
    await settled(editor);
    await peaksArrive();
    editor.arrangement.undo();
    await settled(editor);
    await audioArrives();
    expect(boxes(editor)).toEqual([true]);
    expect(jobs).toHaveLength(0);
    await peaksArrive(); // asked for again
    expect(firstPeak(editor, id)).toBe(3);
    expect(jobs).toHaveLength(0);
  });

  it('own peaks fine enough for every zoom take the place of the preview', async () => {
    const { editor, id, jobs, audioArrives } = await mountLoading({
      waveformData: peaks({ scale: 128 }),
    });
    expect(editor._peaksFiles.hasPreview(id)).toBe(true);
    await audioArrives();
    expect(jobs).toHaveLength(0);
    expect(editor._peaksFiles.hasPreview(id)).toBe(false);
    expect(editor._peaksData.has(id)).toBe(true);
  });

  it('a file fine enough for every zoom is cut at once and its preview goes', async () => {
    const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading({
      file: peaks({ scale: 128 }),
    });
    await peaksArrive();
    await audioArrives();
    expect(jobs).toHaveLength(0);
    expect(editor._peaksFiles.hasPreview(id)).toBe(false);
    expect(firstPeak(editor, id)).toBe(7);
  });

  it("a clip's own peaks go before its file's", async () => {
    quiet();
    const { editor, id, audioArrives, peaksArrive } = await mountLoading({
      file: peaks({ scale: 128 }),
    });
    updateClips(editor, { waveformData: peaks({ scale: 128, peak: () => 5 }) });
    await peaksArrive();
    expect(firstPeak(editor, id)).toBe(5);
    await audioArrives();
    expect(firstPeak(editor, id)).toBe(5);
  });

  it('a file that holds no peaks is a failed one', async () => {
    const warn = quiet();
    const broken = { sample_rate: 0, scale: 256, duration: 0, channels: 1 };
    const { editor, id, peaksArrive } = await mountLoading({ file: broken as never });
    await peaksArrive();
    expect(warn.mock.calls.some(([m]) => String(m).includes('Failed to load peaks'))).toBe(true);
    expect(editor._peaksFiles.hasPreview(id)).toBe(false);
  });
});

describe('<daw-editor>: a peaks file still awaited (#1262)', () => {
  const clipsOf = (editor: Editor) => editor.arrangement.getTracks()[0].clips as AudioClip[];
  /** The first peak of `/b.dat`; the other files start at 0. */
  const FILE_B = 2000;

  /**
   * The audio of the clips is there, their files are not: each fetch of one is
   * held until the test answers it, and ends with its signal as a real one does.
   */
  async function mountAwaiting({ regeneratePeaks = false, files = ['/a.dat'] } = {}) {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const audioFetch = globalThis.fetch;
    const open = new Map<string, { arrive: () => void; fail: () => void }>();
    let asked = 0;
    let decoded!: ReturnType<typeof makeFakeAdapter>;
    vi.stubGlobal('fetch', (input: string, init?: { signal?: AbortSignal }) => {
      if (!String(input).endsWith('.dat')) return audioFetch(input);
      asked++;
      return new Promise((resolve, reject) => {
        const request = {
          arrive: () => {
            const first = String(input) === '/b.dat' ? FILE_B : 0;
            const data = peaks({ peak: (bin) => first + bin }) as unknown as {
              toArrayBuffer: () => ArrayBuffer;
            };
            resolve({ ok: true, status: 200, arrayBuffer: async () => data.toArrayBuffer() });
          },
          fail: () => resolve({ ok: false, status: 404, statusText: 'Not Found' }),
        };
        open.set(String(input), request);
        init?.signal?.addEventListener('abort', () => {
          if (open.get(String(input)) === request) open.delete(String(input));
          reject(init.signal!.reason);
        });
      });
    });
    const adapter = () => {
      const fake = makeFakeAdapter();
      fake.setDecoded('/a.wav', makeAudioBuffer(2, VIEW_RATE));
      decoded = fake;
      return fake.adapter;
    };
    /** The next decode gives other audio, as a real one does. */
    const decodeAnew = () => {
      for (const src of ['/a.wav', '/b.wav']) {
        decoded.setDecoded(src, makeAudioBuffer(2, VIEW_RATE));
      }
    };
    let jobs!: ReturnType<typeof heldWorker>;
    const editor: Editor = await mountEditor({
      adapter: adapter(),
      html: files
        .map(
          (file) =>
            `<daw-track><daw-clip src="/a.wav" peaks-src="${file}" duration="2"></daw-clip></daw-track>`
        )
        .join(''),
      before: (e) => {
        (e as Editor).regeneratePeaks = regeneratePeaks;
        jobs = heldWorker(e as Editor);
      },
    });
    const rest = async () => {
      await tick(8);
      await settled(editor);
    };
    await rest();
    expect(isLoadingClip(clipsOf(editor)[0])).toBe(false);
    const answer = async (how: 'arrive' | 'fail', file = files[0]) => {
      const request = open.get(file);
      open.delete(file);
      expect(request).toBeDefined();
      request![how]();
      await rest();
    };
    /** Out of the page and in again, with a fresh adapter as a page sets it. */
    const reattach = async (wait: boolean, adapterLater = false) => {
      const worker = editor._peakPipeline._worker;
      const parent = editor.parentElement!;
      editor.remove();
      if (wait) await tick(3);
      parent.append(editor);
      if (adapterLater) {
        await rest();
        expect(asked).toBe(1); // its rate is not known without an adapter
      }
      if (!editor.adapter) editor.adapter = adapter();
      editor._peakPipeline._worker = worker;
      await rest();
    };
    const holdDecode = (src: string) => decoded.holdDecode(src);
    return {
      editor,
      jobs,
      open,
      rest,
      answer,
      reattach,
      decodeAnew,
      holdDecode,
      asked: () => asked,
    };
  }
  type Mounted = Awaited<ReturnType<typeof mountAwaiting>>;

  /** Still in its box, with nothing generated. */
  function expectWaiting({ editor, jobs }: Mounted): void {
    expect(new Set(boxes(editor))).toEqual(new Set([true]));
    expect(jobs).toHaveLength(0);
  }

  /** Every clip is drawn from the file. */
  function expectFromFile({ editor, jobs }: Mounted): void {
    expect(new Set(boxes(editor))).toEqual(new Set([false]));
    for (const clip of clipsOf(editor)) {
      expectFull(editor, clip.id);
      expect(firstPeak(editor, clip.id)).toBeLessThan(GENERATED);
    }
    expect(jobs).toHaveLength(0);
  }

  const swapAway = async ({ editor, rest }: Mounted, wait: boolean) => {
    const own = editor.arrangement;
    editor.arrangement = createArrangement({ tracks: [] });
    if (wait) await rest();
    editor.arrangement = own;
    await rest();
  };
  const interruptions: Array<[string, (m: Mounted) => Promise<void>]> = [
    ['a move in one step', (m) => m.reattach(false)],
    ['a time out of the page', (m) => m.reattach(true)],
    ['a move whose new adapter comes later', (m) => m.reattach(false, true)],
    ['a swap and back', (m) => swapAway(m, true)],
    ['a swap and back in one step', (m) => swapAway(m, false)],
  ];

  for (const [name, interrupt] of interruptions) {
    it.each([false, true])(
      `is asked for again after ${name} (regenerate-peaks %s)`,
      async (regeneratePeaks) => {
        quiet();
        const mounted = await mountAwaiting({ regeneratePeaks });
        expectWaiting(mounted);
        await interrupt(mounted);
        expectWaiting(mounted);
        expect(mounted.asked()).toBe(2);
        await mounted.answer('arrive');
        expectFromFile(mounted);
      }
    );

    it(`that fails after ${name} leaves the clip to its audio`, async () => {
      const warn = quiet();
      const mounted = await mountAwaiting();
      await interrupt(mounted);
      await mounted.answer('fail');
      expect(mounted.jobs).toHaveLength(1);
      mounted.jobs[0].finish();
      await mounted.rest();
      expect(firstPeak(mounted.editor, clipsOf(mounted.editor)[0].id)).toBe(GENERATED);
      expect(boxes(mounted.editor)).toEqual([false]);
      const failures = warn.mock.calls.filter(([m]) => String(m).includes('Failed to load peaks'));
      expect(failures).toHaveLength(1);
      // Failed is failed: a later move of the editor does not wait for it again.
      await mounted.reattach(false);
      expect(boxes(mounted.editor)).toEqual([false]);
    });
  }

  it('is asked for once more only, also behind others in the queue', async () => {
    quiet();
    const files = Array.from({ length: 5 }, (_, i) => `/${i}.dat`);
    const mounted = await mountAwaiting({ files });
    expect([...mounted.open.keys()]).toEqual(['/0.dat', '/1.dat']);
    await mounted.reattach(false);
    expect([...mounted.open.keys()]).toEqual(['/0.dat', '/1.dat']);
    for (const file of files) {
      expect(mounted.jobs).toHaveLength(0);
      await mounted.answer('arrive', file);
    }
    expect(mounted.asked()).toBe(7);
    expect(new Set(boxes(mounted.editor))).toEqual(new Set([false]));
    expect(mounted.jobs).toHaveLength(0);
  });

  it.each(['before', 'after'] as const)(
    'counts for a clip removed meanwhile, undone %s it comes',
    async (order) => {
      quiet();
      const mounted = await mountAwaiting();
      const { editor, rest, answer } = mounted;
      const [clip] = clipsOf(editor);
      editor.removeClip(clip.id);
      await rest();
      if (order === 'after') await answer('arrive');
      editor.arrangement.undo();
      await rest();
      if (order === 'before') {
        expectWaiting(mounted);
        await answer('arrive');
      }
      expectFromFile(mounted);
    }
  );

  it.each([false, true])(
    'counts for the half of a split whose other half is gone (editor moved: %s)',
    async (moved) => {
      quiet();
      const mounted = await mountAwaiting();
      const { editor, rest, answer } = mounted;
      const [clip] = clipsOf(editor);
      editor.arrangement.splitClip(clip.id, 1);
      await rest();
      editor.arrangement.updateTrack(editor.arrangement.getTracks()[0].id, (t: Editor) => ({
        ...t,
        clips: t.clips.slice(1),
      }));
      await rest();
      expectWaiting(mounted);
      if (moved) await mounted.reattach(false);
      expectWaiting(mounted);
      await answer('arrive');
      expectFromFile(mounted);
    }
  );

  it('a clip moved while it waits takes its box along, and is then drawn there', async () => {
    quiet();
    const mounted = await mountAwaiting();
    const { editor, rest, answer } = mounted;
    const [clip] = clipsOf(editor);
    const place = () => {
      const { left, width } = editor.shadowRoot.querySelector('.clip-container').style;
      return [parseInt(left, 10), parseInt(width, 10)];
    };
    const [left, width] = place();
    editor.arrangement.moveClip(clip.id, 1.024); // 48 pixels
    await rest();
    expect(place()).toEqual([left + 48, width]);
    expectWaiting(mounted);
    await answer('arrive');
    expect(place()).toEqual([left + 48, width]);
    expectFromFile(mounted);
    expect(firstPeak(editor, clip.id)).toBe(3);
  });

  it('a clip trimmed while it waits has a box of its new length, and is then drawn from its new part', async () => {
    quiet();
    const mounted = await mountAwaiting();
    const { editor, rest, answer } = mounted;
    const [clip] = clipsOf(editor);
    const { width } = drawn(editor, clip.id);
    editor.arrangement.trimClip(clip.id, 'left', 0.512); // 24 pixels
    await rest();
    expect(Math.abs(drawn(editor, clip.id).width - (width - 24))).toBeLessThanOrEqual(1);
    expectWaiting(mounted);
    await answer('arrive');
    expectFromFile(mounted);
    expect(firstPeak(editor, clip.id)).toBe(99); // bin 96 is at 0.512 s
  });

  // A <daw-clip> keeps its clip id when it is taken out and put back, and gets
  // new audio: what is owed to the old audio is not the new clip's.
  describe.each([false, true])(
    'its element comes back (regenerate-peaks %s)',
    (regeneratePeaks) => {
      type Element = HTMLElement & { clipId: string; src: string; peaksSrc: string; start: number };

      /** Take the clip's element out, change it, and put it into another track, a new one or `track`. */
      async function moveElement(
        { editor, rest, decodeAnew }: Mounted,
        change: (el: Element) => void = () => {},
        track: HTMLElement = document.createElement('daw-track')
      ): Promise<Element> {
        const el: Element = editor.querySelector('daw-clip');
        el.remove();
        await rest();
        decodeAnew();
        change(el);
        track.append(el);
        if (!track.isConnected) editor.append(track);
        await rest();
        return el;
      }
      const toB = (el: Element) => {
        el.src = '/b.wav';
        el.peaksSrc = '/b.dat';
      };
      const isBoxed = (editor: Editor, id: string) =>
        editor.shadowRoot.querySelector(`[data-clip-id="${id}"] .placeholder-body`) !== null;

      it('in another track: it waits, and is drawn from the file', async () => {
        quiet();
        const mounted = await mountAwaiting({ regeneratePeaks });
        const { editor, jobs, answer } = mounted;
        const old = clipsOf(editor)[0].audioBuffer;
        const { clipId } = await moveElement(mounted);
        const [clip] = editor.arrangement.getTracks()[1].clips;
        expect(clip.id).toBe(clipId);
        expect(clip.audioBuffer).toBeDefined();
        expect(clip.audioBuffer).not.toBe(old);
        expectWaiting(mounted);
        await answer('arrive');
        expect(isBoxed(editor, clipId)).toBe(false);
        expect(firstPeak(editor, clipId)).toBe(3);
        expect(jobs).toHaveLength(0);
      });

      it.each([
        ['a new track', false],
        ['a track there already', true],
      ])('in %s while it loads, with no file: it is drawn from its audio', async (_name, there) => {
        quiet();
        const mounted = await mountAwaiting({ regeneratePeaks });
        const { editor, jobs, open, rest } = mounted;
        const audio = mounted.holdDecode('/a.wav');
        const loading = await moveElement(mounted);
        const { clipId } = await moveElement(
          mounted,
          (el) => el.removeAttribute('peaks-src'),
          there ? loading.closest<HTMLElement>('daw-track')! : undefined
        );
        audio.resolve();
        await rest();
        expect(open.has('/a.dat')).toBe(true); // the old audio's, not this one's
        expect(jobs).toHaveLength(1);
        await mounted.answer('arrive');
        jobs[0].finish();
        await rest();
        expect(firstPeak(editor, clipId)).toBe(GENERATED);
      });

      it.each([
        ['/a.dat', '/b.dat'],
        ['/b.dat', '/a.dat'],
      ])('with another src and file: %s comes first, then %s', async (...order) => {
        quiet();
        const mounted = await mountAwaiting({ regeneratePeaks });
        const { editor, jobs, answer } = mounted;
        const { clipId } = await moveElement(mounted, toB);
        expectWaiting(mounted);
        for (const file of order) {
          await answer('arrive', file);
          const hasB = file === '/b.dat' || order[0] === '/b.dat';
          expect(isBoxed(editor, clipId)).toBe(!hasB);
        }
        expect(firstPeak(editor, clipId)).toBe(FILE_B + 3);
        expect(jobs).toHaveLength(0);
      });

      it.each([
        ['/a.dat', '/b.dat'],
        ['/b.dat', '/a.dat'],
      ])(
        'with another src and file, beside the other half of its old clip: %s, then %s',
        async (...order) => {
          quiet();
          const mounted = await mountAwaiting({ regeneratePeaks });
          const { editor, jobs, rest, answer } = mounted;
          editor.arrangement.splitClip(clipsOf(editor)[0].id, 1);
          await rest();
          const half = clipsOf(editor)[1];
          const { clipId } = await moveElement(mounted, toB);
          expect(clipsOf(editor).map((c) => c.id)).toEqual([half.id]);
          const waiting = new Set(['/a.dat', '/b.dat']);
          for (const file of order) {
            expect(isBoxed(editor, half.id)).toBe(waiting.has('/a.dat'));
            expect(isBoxed(editor, clipId)).toBe(waiting.has('/b.dat'));
            await answer('arrive', file);
            waiting.delete(file);
          }
          expect(firstPeak(editor, half.id)).toBeGreaterThan(START);
          expect(firstPeak(editor, half.id)).toBeLessThan(FILE_B);
          expect(firstPeak(editor, clipId)).toBe(FILE_B + 3);
          expect(jobs).toHaveLength(0);
        }
      );
    }
  );
});

describe('<daw-editor>: out of the page it generates nothing (#1262)', () => {
  const changes: Array<[string, (editor: Editor) => void, number]> = [
    ['samplesPerPixel', (e) => (e.samplesPerPixel = 16), 16],
    [
      'the beats scale',
      (e) => {
        e.scaleMode = 'beats';
        e.ticksPerPixel = 1;
      },
      16,
    ],
    [
      'an arrangement',
      (e) => {
        const clip = createClipFromSeconds({
          audioBuffer: makeAudioBuffer(2, VIEW_RATE),
          start: 0,
        });
        e.arrangement = createArrangement({ tracks: [createTrack({ name: 'u', clips: [clip] })] });
      },
      128,
    ],
    [
      'regeneratePeaks',
      (e) => {
        e.regeneratePeaks = true;
      },
      128,
    ],
  ];

  it.each(changes)('after %s was set; a reconnect does', async (name, change, scale) => {
    quiet();
    const clip = createClipFromSeconds({
      audioBuffer: makeAudioBuffer(2, VIEW_RATE),
      start: 0,
      // Peaks the option replaces: nothing is generated before it is on.
      ...(name === 'regeneratePeaks' && { waveformData: peaks({ rate: 44100 }) }),
    });
    const { editor, jobs } = await mountClips([clip]);
    jobs.splice(0).forEach((job) => job.finish());
    await settled(editor);
    const parent = editor.parentElement!;
    editor.remove();
    await tick(3);
    const later = heldWorker(editor);
    change(editor);
    await settled(editor);
    expect(later).toHaveLength(0);

    editor.adapter = makeFakeAdapter({ sampleRate: VIEW_RATE }).adapter;
    parent.append(editor);
    await settled(editor);
    expect(later.map((job) => job.scale)).toEqual([scale]);
    later[0].finish();
    await settled(editor);
    const [shown] = editor.arrangement.getTracks()[0].clips;
    expect(firstPeak(editor, shown.id)).toBe(GENERATED);
  });
});
