// Given peaks: a clip's own `waveformData` and a `peaks-src` file. <daw-editor>
// draws them at any sample rate, also with no audio, as the React editor does
// (#1262). The widths and peaks at equal rates are the ones React's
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
import type { DawWaveformElement } from '../elements/daw-waveform';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  stubFetch,
  tick,
} from './helpers/editor-harness';
import { temposOf } from './helpers/song-tempo';
import { evenBars, ticksZoom } from './helpers/even-bars';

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
/** And the sample of the audio they are of. */
const LEVEL = 9000.5 / 32767;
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

interface MountOptions {
  sampleRate?: number;
  regeneratePeaks?: boolean;
  samplesPerPixel?: number;
  /** `null`: none is set. */
  adapter?: null;
}

/** An editor that plays one track of these clips, its worker held. */
async function mountClips(
  clips: AudioClip[],
  {
    sampleRate = VIEW_RATE,
    regeneratePeaks = false,
    samplesPerPixel = 1024,
    adapter,
  }: MountOptions = {}
) {
  const editor: Editor = await mountEditor({
    adapter: adapter === null ? null : makeFakeAdapter({ sampleRate }).adapter,
  });
  editor.samplesPerPixel = samplesPerPixel;
  const jobs = heldWorker(editor);
  editor.regeneratePeaks = regeneratePeaks;
  editor.arrangement = createArrangement({ tracks: [createTrack({ name: 't', clips })] });
  await settled(editor);
  return { editor, jobs };
}

type Row = {
  length: number;
  peaks: PeakData['data'][number];
  segments?: Array<{ start: number; end: number; pixelStart: number }>;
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
      `[waveform-playlist] Clip "${clip.id}" has no audio data or waveform data: it is drawn blank`
    );
    expect(editor._peaksData.has(clip.id)).toBe(false);
  });

  it('of another arrangement it is told again, under the same id too, as in the React editor (#827)', async () => {
    const warn = quiet();
    const clip = createClipFromSeconds({ sourceDuration: 2, start: 0 });
    const told = () =>
      warn.mock.calls.filter(([m]) => String(m).includes(`"${clip.id}" has no audio data`)).length;
    const { editor } = await mountClips([clip]);
    updateClips(editor, { start: 1 });
    await settled(editor);
    expect(told()).toBe(1);

    editor.arrangement = createArrangement({
      tracks: [createTrack({ name: 'other', clips: [clip] })],
    });
    await settled(editor);
    expect(told()).toBe(2);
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
    Object.assign(editor, evenBars());
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows;
    expect(row.peaks).toHaveLength(345 * 2);
    expect(row.segments![0].start).toBe(0);
    expect(row.segments![row.segments!.length - 1].end).toBeCloseTo((2 * 44100) / 256, 0);

    quiet();
    editor.samplesPerPixel = ticksZoom(4); // 100 samples per pixel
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

  // As in the React editor (`useArrangementView`): the rate before an adapter is
  // an assumed one, and a job started for it can be for nothing.
  it.each([
    { given: 44100, audio: 48000, sampleRate: 48000, jobsAfter: 1 },
    { given: 44100, audio: 48000, sampleRate: 44100, jobsAfter: 0 },
    { given: 48000, audio: 44100, sampleRate: 48000, jobsAfter: 0 },
    { given: 48000, audio: 44100, sampleRate: 44100, jobsAfter: 1 },
  ])(
    'on, with no adapter: peaks at $given of audio at $audio are drawn, and an adapter at $sampleRate decides',
    async ({ given, audio, sampleRate, jobsAfter }) => {
      quiet();
      const clip = both({ rate: given, scale: 64 }, makeAudioBuffer(2, audio));
      const { editor, jobs } = await mountClips([clip], { adapter: null, regeneratePeaks: true });
      expectFull(editor, clip.id);
      expect(firstPeak(editor, clip.id)).toBeLessThan(START);
      expect(jobs).toHaveLength(0);

      editor.adapter = makeFakeAdapter({ sampleRate }).adapter;
      await settled(editor);
      expect(firstPeak(editor, clip.id)).toBeLessThan(START);
      expect(jobs).toHaveLength(jobsAfter);
    }
  );

  it('on, with no adapter: a zoom finer than the given ones reach at any rate is generated', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 256 });
    const { editor, jobs } = await mountClips([clip], {
      adapter: null,
      regeneratePeaks: true,
      samplesPerPixel: 128,
    });
    expectBlank(editor, clip.id);
    expect(jobs).toHaveLength(1);
    jobs[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
  });

  // The scaled ones are cut for the assumed rate, as in the React editor.
  it.each([
    { samplesPerPixel: 255, jobsNow: 1, isBlank: true },
    { samplesPerPixel: 256, jobsNow: 0, isBlank: true },
    { samplesPerPixel: 278, jobsNow: 0, isBlank: true },
    { samplesPerPixel: 279, jobsNow: 0, isBlank: false },
  ])(
    'on, with no adapter, 44100 Hz peaks of 256 at zoom $samplesPerPixel: $jobsNow job(s), blank $isBlank',
    async ({ samplesPerPixel, jobsNow, isBlank }) => {
      quiet();
      const clip = both({ rate: 44100, scale: 256 });
      const { editor, jobs } = await mountClips([clip], {
        adapter: null,
        regeneratePeaks: true,
        samplesPerPixel,
      });
      expect(jobs).toHaveLength(jobsNow);
      if (isBlank) expectBlank(editor, clip.id);
      else expectFull(editor, clip.id);

      editor.adapter = makeFakeAdapter({ sampleRate: 44100 }).adapter;
      await settled(editor);
      if (samplesPerPixel >= 256) expectFull(editor, clip.id);
      expect(jobs).toHaveLength(jobsNow);
    }
  );

  // As React's `givenPeaksZoom.test.tsx`, "the rate assumed before an adapter".
  it('audio and peaks at 44100 Hz are drawn with no adapter, and one at 48000 Hz decides', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 256 }, makeAudioBuffer(2, 44100));
    const { editor } = await mountClips([clip], { adapter: null, samplesPerPixel: 256 });
    expect(editor.sampleRate).toBe(44100);
    expectFull(editor, clip.id);
    editor.adapter = makeFakeAdapter({ sampleRate: 48000 }).adapter;
    await settled(editor);
    expect(editor.sampleRate).toBe(48000);
    expectBlank(editor, clip.id);
  });

  it('on, moved in the page before the worker is done: the next adapter asks again', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    expect(jobs).toHaveLength(1);
    editor.remove();
    const again = heldWorker(editor); // the move ended the first one
    document.body.appendChild(editor);
    await settled(editor);
    expect(editor.adapter).toBeNull();
    expectFull(editor, clip.id);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    expect(again).toHaveLength(0);

    editor.adapter = makeFakeAdapter().adapter;
    await settled(editor);
    expect(again).toHaveLength(1);
    again[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
  });

  // `parent.append(editor); editor.adapter = next;`: nothing is drawn between the two.
  it.each([
    { samplesPerPixel: 1024, order: 'after' },
    { samplesPerPixel: 256, order: 'after' },
    { samplesPerPixel: 1024, order: 'before' },
    { samplesPerPixel: 256, order: 'before' },
  ])(
    'on, moved in one task, the adapter set $order the insert, zoom $samplesPerPixel: the next worker is asked',
    async ({ samplesPerPixel, order }) => {
      quiet();
      const clip = both({ rate: 44100, scale: 256 });
      const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true, samplesPerPixel });
      expect(jobs).toHaveLength(1);
      editor.remove();
      const again = heldWorker(editor);
      const { adapter } = makeFakeAdapter();
      if (order === 'before') editor.adapter = adapter;
      document.body.appendChild(editor);
      if (order === 'after') editor.adapter = adapter;
      await settled(editor);
      expect(editor.adapter).toBe(adapter);
      if (samplesPerPixel === 256) expectBlank(editor, clip.id);
      else expect(firstPeak(editor, clip.id)).toBeLessThan(START);
      expect(again).toHaveLength(1);
      again[0].finish();
      await settled(editor);
      expect(firstPeak(editor, clip.id)).toBe(GENERATED);
    }
  );

  it('on, moved in one task to an adapter at the rate of its peaks: they stay, with no job', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 256 });
    const { editor } = await mountClips([clip], { regeneratePeaks: true, samplesPerPixel: 256 });
    expectBlank(editor, clip.id);
    editor.remove();
    const again = heldWorker(editor);
    document.body.appendChild(editor);
    editor.adapter = makeFakeAdapter({ sampleRate: 44100 }).adapter;
    await settled(editor);
    expectFull(editor, clip.id);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    expect(again).toHaveLength(0);
  });

  it('on, an answer that lands as the editor is moved is cancelled with its worker', async () => {
    quiet();
    const clip = both({ rate: 44100, scale: 64 });
    const { editor, jobs } = await mountClips([clip], { regeneratePeaks: true });
    jobs[0].finish();
    editor.remove(); // before the pipeline hears of it
    const again = heldWorker(editor);
    document.body.appendChild(editor);
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);
    // The same peaks at each zoom, until an adapter comes.
    editor.samplesPerPixel = 512;
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBeLessThan(START);

    editor.adapter = makeFakeAdapter().adapter;
    await settled(editor);
    expect(again).toHaveLength(1);
    again[0].finish();
    await settled(editor);
    expect(firstPeak(editor, clip.id)).toBe(GENERATED);
  });

  it.each(['trim', 'split'])(
    'on, with no adapter: a %s while a finer zoom is made, back at a zoom without a job, joins it',
    async (edit) => {
      quiet();
      const clip = both({ rate: 44100, scale: 256 });
      const { editor, jobs } = await mountClips([clip], {
        adapter: null,
        regeneratePeaks: true,
        samplesPerPixel: 128,
      });
      expect(jobs).toHaveLength(1);
      editor.samplesPerPixel = 1024;
      await settled(editor);
      if (edit === 'trim') editor.arrangement.trimClip(clip.id, 'left', 0.25);
      else editor.arrangement.splitClip(clip.id, 1);
      await settled(editor);
      const ids = editor.arrangement.getTracks()[0].clips.map((c: AudioClip) => c.id);
      expect(ids).toHaveLength(edit === 'trim' ? 1 : 2);
      jobs[0].finish();
      await settled(editor);
      for (const id of ids) expect(firstPeak(editor, id)).toBe(GENERATED);
      expect(jobs).toHaveLength(1);
    }
  );

  // The maintainer's rule (2026-12-30) is for a buffer with no generated peaks: once
  // another clip has had them made, there is nothing to wait for. As in the React editor.
  describe.each([1024, 256])('on, with no adapter, a buffer two clips share, zoom %i', (zoom) => {
    const options = { adapter: null, regeneratePeaks: true, samplesPerPixel: zoom } as const;
    const pair = () => {
      const audio = makeAudioBuffer(2, VIEW_RATE, 1, LEVEL);
      const given = both({ rate: 44100, scale: 256 }, audio);
      return { given, without: createClipFromSeconds({ audioBuffer: audio, start: 3 }) };
    };
    const expectWaiting = (editor: Editor, id: string) => {
      if (zoom === 256) expectBlank(editor, id);
      else expect(firstPeak(editor, id)).toBeLessThan(START);
    };
    const expectBothGenerated = (editor: Editor, ...clips: AudioClip[]) => {
      for (const { id } of clips) {
        expectFull(editor, id);
        expect(firstPeak(editor, id)).toBe(GENERATED);
      }
    };

    it.each(['given first', 'given last'])('one arrangement, %s', async (order) => {
      quiet();
      const { given, without } = pair();
      const clips = order === 'given first' ? [given, without] : [without, given];
      const { editor, jobs } = await mountClips(clips, options);
      expect(jobs).toHaveLength(1);
      expectWaiting(editor, given.id);
      jobs[0].finish();
      await settled(editor);
      expectBothGenerated(editor, given, without);
      expect(jobs).toHaveLength(1);
    });

    it('the clip without peaks is added later', async () => {
      quiet();
      const { given, without } = pair();
      const { editor, jobs } = await mountClips([given], options);
      expect(jobs).toHaveLength(0);
      expectWaiting(editor, given.id);
      editor.arrangement.addTrack(createTrack({ name: 'b', clips: [without] }));
      await settled(editor);
      expect(jobs).toHaveLength(1);
      jobs[0].finish();
      await settled(editor);
      expectBothGenerated(editor, given, without);
      expect(jobs).toHaveLength(1);
    });

    it('the clip with peaks is added later, when the job is done', async () => {
      quiet();
      const { given, without } = pair();
      const { editor, jobs } = await mountClips([without], options);
      jobs[0].finish();
      await settled(editor);
      editor.arrangement.addTrack(createTrack({ name: 'b', clips: [given] }));
      await settled(editor);
      expectBothGenerated(editor, given, without);
      expect(jobs).toHaveLength(1);
    });

    it('the clip that asked is gone when the job is done', async () => {
      quiet();
      const { given, without } = pair();
      const { editor, jobs } = await mountClips([given], options);
      const track = createTrack({ name: 'b', clips: [without] });
      editor.arrangement.addTrack(track);
      await settled(editor);
      expect(jobs).toHaveLength(1);
      editor.arrangement.removeTrack(track.id);
      await settled(editor);
      jobs[0].finish();
      await settled(editor);
      expectBothGenerated(editor, given);
    });

    it('a preview from before a move goes when they are there', async () => {
      quiet();
      const { given, without } = pair();
      const { editor } = await mountClips([given], { ...options, adapter: undefined });
      expect(editor._peaksFiles.hasPreview(given.id)).toBe(true);
      editor.remove();
      const again = heldWorker(editor);
      document.body.appendChild(editor);
      await settled(editor);
      expect(editor._peaksFiles.hasPreview(given.id)).toBe(true);
      editor.arrangement.addTrack(createTrack({ name: 'b', clips: [without] }));
      await settled(editor);
      again[0].finish();
      await settled(editor);
      expectBothGenerated(editor, given, without);
      expect(editor._peaksFiles.hasPreview(given.id)).toBe(false);
    });

    it('a clip of another buffer keeps waiting', async () => {
      quiet();
      const { given, without } = pair();
      const other = both({ rate: 44100, scale: 256 });
      const { editor, jobs } = await mountClips([given, without], options);
      editor.arrangement.addTrack(createTrack({ name: 'b', clips: [other] }));
      await settled(editor);
      jobs[0].finish();
      await settled(editor);
      expectBothGenerated(editor, given, without);
      expectWaiting(editor, other.id);
      expect(jobs).toHaveLength(1);
    });
  });

  it('on: the first peaks of a buffer are cut once for its other clips, and for no other buffer', async () => {
    quiet();
    const audio = makeAudioBuffer(2, VIEW_RATE, 1, LEVEL);
    const slices = Array.from({ length: 8 }, (_, i) =>
      createClipFromSeconds({ audioBuffer: audio, start: 3 + i, duration: 0.5 })
    );
    const given = both({ rate: 44100, scale: 256 }, audio);
    const other = createClipFromSeconds({
      audioBuffer: makeAudioBuffer(2),
      waveformData: peaks({ rate: 44100 }),
      start: 20,
    });
    const { editor, jobs } = await mountClips([given, other], {
      adapter: null,
      regeneratePeaks: true,
    });
    editor.arrangement.addTrack(createTrack({ name: 'b', clips: slices }));
    await settled(editor);
    const cut = vi.spyOn(editor._peakPipeline, 'reextractPeaks');
    jobs[0].finish();
    await settled(editor);
    const ids = cut.mock.calls.flatMap(([sources]) => [
      ...(sources as Map<string, unknown>).keys(),
    ]);
    expect(ids.filter((id) => id === given.id)).toHaveLength(1);
    expect(ids).not.toContain(other.id);
    expect(firstPeak(editor, given.id)).toBe(GENERATED);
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
    Object.assign(editor, evenBars());
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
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
    createClipFromSeconds({ audioBuffer: makeAudioBuffer(2, VIEW_RATE, 1, LEVEL), start: 0 });

  it('is not limited, and one job serves every zoom', async () => {
    const warn = quiet();
    const clip = plain();
    const { editor, jobs } = await mountClips([clip]);
    editor.samplesPerPixel = 100; // while the job runs
    await settled(editor);
    jobs[0].finish();
    await settled(editor);
    for (const zoom of [100, 1024, 64, 5, 1, 300]) {
      editor.samplesPerPixel = zoom;
      await settled(editor);
      expect(editor.samplesPerPixel).toBe(zoom);
      expect(firstPeak(editor, clip.id)).toBe(GENERATED);
      if (zoom > 2) expectFull(editor, clip.id);
    }
    expect(jobs.map((job) => job.scale)).toEqual([128]);
    expect(warn).not.toHaveBeenCalled();
  });

  /** Audio with one loud sample in each 1280, and the pixels that are tall. */
  function spikes() {
    const audioBuffer = makeAudioBuffer(1, VIEW_RATE);
    const samples = audioBuffer.getChannelData(0);
    for (let i = 700; i < samples.length; i += 1280) samples[i] = 0.5;
    const tall = (editor: Editor, id: string) => {
      const row = drawn(editor, id).rows[0];
      return Array.from({ length: row.peaks.length / 2 }, (_, x) => x).filter(
        (x) => peakAt(row, x) > 0
      );
    };
    return { clip: createClipFromSeconds({ audioBuffer, start: 0 }), tall };
  }

  /** The worker's answer for `spikes`. */
  const spikePeaks = () =>
    peaks({ scale: 128, seconds: 1, peak: (bin) => (bin % 10 === 5 ? 16383 : 0) });

  /** The pixels that hold a part of sample `i` of `spikes`, where `pixelOf` puts it. */
  const pixelsUnder = (pixelOf: (sample: number) => number) =>
    Array.from({ length: 37 }, (_, i) => i * 1280 + 700).flatMap((sample) => {
      const first = Math.floor(pixelOf(sample) + 1e-9);
      return Math.ceil(pixelOf(sample + 1) - 1e-9) - 1 > first ? [first, first + 1] : [first];
    });

  it('draws the exact bars of the audio in time mode, in beats and under a changing tempo', async () => {
    const { clip, tall } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    for (const zoom of [5, 37, 300]) {
      editor.samplesPerPixel = zoom;
      await settled(editor);
      expect(tall(editor, clip.id)).toEqual(pixelsUnder((sample) => sample / zoom));
    }
    Object.assign(editor, { bpm: 133, ...evenBars(1) });
    await settled(editor);
    expect(tall(editor, clip.id)).toEqual(pixelsUnder((sample) => sample / editor._exactSpp));

    // Twice as fast from beat 1 on: 25 samples a tick, then 12.5.
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 240]), meters: [] });
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows;
    expect(row.segments).toBeUndefined();
    expect(tall(editor, clip.id)).toEqual(
      pixelsUnder((sample) => (sample < 24000 ? sample / 25 : 960 + (sample - 24000) / 12.5))
    );
  });

  /** 120 bpm, then `factor` times as fast from half a second on. */
  function changingTempo(editor: Editor, factor: number, ticksPerPixel: number) {
    Object.assign(editor, { bpm: 120, ...evenBars(ticksPerPixel) });
    const tempos = temposOf(120, [1, 120 * factor]);
    editor.arrangement.setMusicalTime({ tempos, meters: [] });
  }

  it.each([
    [2, 8, 840],
    [0.5, 8, 300],
    [2, 0.05, 134400], // a line
    [0.5, 0.05, 48000],
  ])(
    'at %d times the tempo and %d ticks a pixel the waveform is as wide as its box',
    async (factor, ticksPerPixel, width) => {
      quiet();
      const audio = plain();
      const given = createClipFromSeconds({
        waveformData: peaks({ scale: ticksPerPixel < 1 ? 1 : 64 }),
        start: 3,
      });
      const { editor, jobs } = await mountClips([audio, given]);
      jobs[0].finish();
      changingTempo(editor, factor, ticksPerPixel);
      await settled(editor);
      for (const clip of [audio, given]) {
        const box = drawn(editor, clip.id);
        const [row] = box.rows as unknown as DawWaveformElement[];
        expect(row.length).toBe(box.width);
        expect(row.lineSamplesPerPixel !== undefined).toBe(ticksPerPixel < 1);
      }
      expect(drawn(editor, audio.id).width).toBe(width);
    }
  );

  it('under a changing tempo each channel has its own bars', async () => {
    const audioBuffer = makeAudioBuffer(1, VIEW_RATE, 2);
    audioBuffer.getChannelData(0)[30000] = 0.5;
    audioBuffer.getChannelData(1)[700] = 0.5;
    const clip = createClipFromSeconds({ audioBuffer, start: 0 });
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(
      audioBuffer,
      peaks({
        scale: 128,
        seconds: 1,
        channels: 2,
        peak: (bin, c) => (bin === Math.floor([30000, 700][c] / 128) ? 16383 : 0),
      })
    );
    changingTempo(editor, 2, 1);
    await settled(editor);
    const tall = drawn(editor, clip.id).rows.map((row) =>
      Array.from({ length: row.peaks.length / 2 }, (_, x) => x).filter((x) => peakAt(row, x) > 0)
    );
    expect(tall).toEqual([[960 + 6000 / 12.5], [700 / 25]]);
  });

  it('bars are exact also where the tempo changes inside a step', async () => {
    const { clip, tall } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    Object.assign(editor, { bpm: 120, ...evenBars(1) });
    // Twice as fast from tick 1003 on: 25 samples a tick, then 12.5.
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1003 / 960, 240]), meters: [] });
    await settled(editor);
    expect(tall(editor, clip.id)).toEqual(
      pixelsUnder((sample) => (sample < 25075 ? sample / 25 : 1003 + (sample - 25075) / 12.5))
    );
  });

  it('under a changing tempo a clip is cut from its place in beats', async () => {
    const { clip, tall } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    changingTempo(editor, 2, 1);
    updateClips(editor, { startBeat: 0.5 });
    await settled(editor);
    const change = 12000; // beat 1, half a second: 0.25 s into the clip
    expect(tall(editor, clip.id)).toEqual(
      pixelsUnder((sample) => (sample < change ? sample / 25 : 480 + (sample - change) / 12.5))
    );
  });

  it.each([
    [1, 0.05],
    [256, 16],
  ])('given peaks of %i samples are cut where the tempo changes', async (scale, ticksPerPixel) => {
    const clip = createClipFromSeconds({ waveformData: peaks({ scale, seconds: 1 }), start: 0 });
    const { editor } = await mountClips([clip]);
    Object.assign(editor, { bpm: 120, ...evenBars(ticksPerPixel) });
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1003 / 960, 240]), meters: [] });
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows;
    const edges = row.segments!.map(({ pixelStart }) => Math.round(pixelStart * ticksPerPixel));
    // To within a hair of the change.
    expect([...new Set(edges)]).toEqual([0, 1003]);
  });

  it.each([
    [100.6, 100, 1101],
    [100.4, 99, 1100],
  ])('under a changing tempo a clip from sample %d has none beside it', async (from, a, b) => {
    const audioBuffer = makeAudioBuffer(1, VIEW_RATE);
    const samples = audioBuffer.getChannelData(0);
    samples[a] = samples[b] = 0.5; // it plays from the whole sample nearest, 1000 of them
    const clip = createClipFromSeconds({
      audioBuffer,
      start: 0,
      offset: from / VIEW_RATE,
      duration: 1000 / VIEW_RATE,
    });
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(audioBuffer, peaks({ scale: 128, seconds: 1, peak: () => 0 }));
    changingTempo(editor, 2, 1);
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows;
    expect(row.peaks).toHaveLength(2 * 40);
    expect(Math.max(...row.peaks)).toBe(0);
  });

  it('a clip that is drawn at the changing tempo has no dimmed box', async () => {
    const { clip } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    vi.spyOn(editor._peaksFiles, 'hasWaited').mockReturnValue(true);
    changingTempo(editor, 2, 1);
    await settled(editor);
    editor._peaksData = new Map(); // not cut at a constant zoom yet
    editor.requestUpdate();
    await editor.updateComplete;
    expect(boxes(editor)).toEqual([false]);
    expect(drawn(editor, clip.id).rows).toHaveLength(1);
  });

  it('a trim drag under a changing tempo draws what the trimmed clip will', async () => {
    const { clip } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    changingTempo(editor, 2, 1);
    await settled(editor);
    const times = { start: 0.25, offset: 0.25, duration: 0.5 };
    const cut = editor._reextractClipPeaks(clip.id, times);
    updateClips(editor, { ...times, startBeat: 0.5 });
    await settled(editor);
    const { width, rows } = drawn(editor, clip.id);
    expect(cut.length).toBe(width);
    expect(cut.segments).toBeUndefined();
    expect([...cut.data[0]]).toEqual([...rows[0].peaks]);
    expect(width).toBe(480 + 960);

    // From given peaks with the segments they are drawn over.
    updateClips(editor, { audioBuffer: undefined, waveformData: peaks({ seconds: 1, scale: 4 }) });
    await settled(editor);
    const row = drawn(editor, clip.id).rows[0];
    expect(row.segments!.length).toBeGreaterThan(0);
    expect(editor._reextractClipPeaks(clip.id, times).segments).toEqual(row.segments);
  });

  // The clip starts between two ticks: its box and its bars begin at its whole tick,
  // which the page's tempo puts at another time than its seconds.
  it.each([
    ['a move', '.clip-header', 'back', 120],
    ['a left trim', '[data-boundary-edge="left"]', 'back', 120],
    ['a right trim', '[data-boundary-edge="right"]', 'back', 120],
    ['a right trim, at another tempo', '[data-boundary-edge="right"]', 'back', 187.5],
    ['a cancelled left trim', '[data-boundary-edge="left"]', 'cancel', 120],
    ['a cancelled right trim', '[data-boundary-edge="right"]', 'cancel', 120],
    ['a refused left trim', '[data-boundary-edge="left"]', 'refused', 120],
  ])('%s leaves the bars as they were', async (_name, handle, end, bpm) => {
    const audioBuffer = makeAudioBuffer(1, VIEW_RATE);
    const samples = audioBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i * i) / 2;
    const clip = createClipFromSeconds({ audioBuffer, start: 0.1003, offset: 0.2, duration: 0.5 });
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(audioBuffer, peaks({ scale: 128, seconds: 1, peak: () => 0 }));
    Object.assign(editor, { interactiveClips: true, clipHeaders: true });
    Object.assign(editor, { ...evenBars(1) });
    editor.arrangement.setMusicalTime({ tempos: temposOf(bpm, [1, 90]), meters: [] });
    await settled(editor);
    const look = () => {
      const { width, rows } = drawn(editor, clip.id);
      return { width, length: rows[0].length, peaks: [...rows[0].peaks] };
    };
    const before = look();
    expect(before.length).toBe(before.width);

    const drag = editor._clipPointer;
    const at = (clientX: number) => ({ clientX }) as PointerEvent;
    expect(drag.tryHandle(editor.shadowRoot.querySelector(handle), at(100))).toBe(true);
    drag.onPointerMove(at(110));
    await settled(editor); // the drag selected the track: no render is left to come
    drag.onPointerMove(at(120));
    if (!handle.includes('header')) expect(look().peaks).not.toEqual(before.peaks);
    if (end === 'back') {
      drag.onPointerMove(at(100));
      drag.onPointerUp(at(100));
    } else if (end === 'cancel') {
      drag.onPointerCancel(at(120));
    } else {
      vi.spyOn(editor._engine, 'trimClip').mockImplementation(() => {});
      drag.onPointerUp(at(120));
    }
    await settled(editor);
    expect(look()).toEqual(before);
  });

  it('a right trim under a changing tempo keeps the bars before the edge', async () => {
    const audioBuffer = makeAudioBuffer(1, VIEW_RATE);
    const samples = audioBuffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.sin(i * i) / 2;
    const clip = createClipFromSeconds({ audioBuffer, start: 0.1003, duration: 0.5 });
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(audioBuffer, peaks({ scale: 128, seconds: 1, peak: () => 0 }));
    editor.interactiveClips = true;
    changingTempo(editor, 2, 1);
    await settled(editor);
    const bars = () => [...drawn(editor, clip.id).rows[0].peaks].slice(0, 2 * 900);
    const before = bars();
    const drag = editor._clipPointer;
    const edge = editor.shadowRoot.querySelector('[data-boundary-edge="right"]');
    drag.tryHandle(edge, { clientX: 100 } as PointerEvent);
    drag.onPointerMove({ clientX: 80 } as PointerEvent);
    expect(bars()).toEqual(before);
  });

  it('a left trim under a changing tempo draws the waveform as wide as its box', async () => {
    const { clip: whole } = spikes();
    const { audioBuffer } = whole;
    const clip = createClipFromSeconds({ audioBuffer, start: 0.1003, duration: 0.5 });
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(audioBuffer, spikePeaks());
    editor.interactiveClips = true;
    changingTempo(editor, 2, 1);
    await settled(editor);
    const before = drawn(editor, clip.id).width;
    const drag = editor._clipPointer;
    const edge = editor.shadowRoot.querySelector('[data-boundary-edge="left"]');
    drag.tryHandle(edge, { clientX: 100 } as PointerEvent);
    drag.onPointerMove({ clientX: 120 } as PointerEvent);
    const { width, rows } = drawn(editor, clip.id);
    // Each edge of the box is on its own pixel.
    expect(Math.abs(width - (before - 20))).toBeLessThanOrEqual(1);
    expect(rows[0].length).toBe(width);
  });

  it('under a changing tempo the bars are cut again only when something changes', async () => {
    const { clip } = spikes();
    const { editor } = await mountClips([clip]);
    editor._peakPipeline._cache.set(clip.audioBuffer, spikePeaks());
    Object.assign(editor, { ...evenBars(1) });
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
    await settled(editor);
    const row = () => drawn(editor, clip.id).rows[0].peaks;
    const before = row();
    editor.requestUpdate();
    await settled(editor);
    expect(row()).toBe(before);
    const { audioBuffer } = clip;
    editor._peakPipeline._cache.set(audioBuffer, spikePeaks());
    editor.requestUpdate();
    await settled(editor);
    expect(row()).not.toBe(before); // of other peaks
    // Other tempos, in a box of the same width.
    editor.arrangement.setMusicalTime({ tempos: temposOf(60, [0.5, 180]), meters: [] });
    await settled(editor);
    expect(row()).not.toBe(before);
    expect(row()).toHaveLength(before.length);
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
    expect(jobs.map((job) => job.scale)).toEqual([128]);
    expectFull(editor, clip.id);
  });

  /** Ticks per pixel, tempo and the exact zoom they give, between whole samples. */
  const BEATS_ZOOMS = [
    [0.13, 120, 3.25],
    [1, 133, 22.556],
    [25, 97, 773.196],
  ] as const;

  it.each(BEATS_ZOOMS)(
    'in beats mode at %d ticks per pixel and %d bpm the bars fill the box, each sound at its place',
    async (ticksPerPixel, bpm, exact) => {
      // The bins count the source: the peak drawn halfway is of its middle.
      const scale = exact < 4 ? 2 : 16;
      const seconds = exact < 100 ? 1 : 8;
      const given = peaks({
        scale,
        seconds,
        peak: (bin) => (bin * 30000 * scale) / (seconds * VIEW_RATE),
      });
      const clip = createClipFromSeconds({
        waveformData: given,
        start: 0.0123,
        duration: seconds,
        sourceDuration: seconds,
      });
      const { editor } = await mountClips([clip]);
      Object.assign(editor, { bpm, ...evenBars(ticksPerPixel) });
      await settled(editor);
      expect(editor._exactSpp).toBeCloseTo(exact, 2);
      const { width, rows } = drawn(editor, clip.id);
      expect(width).toBeGreaterThan(400);
      expect(rows[0].peaks.length / 2).toBe(width);
      expect(Math.abs(peakAt(rows[0], width >> 1) - 15000)).toBeLessThan(30000 / width + 60);
    }
  );

  it('in beats mode the bars keep filling the box when a move changes its width', async () => {
    const clip = createClipFromSeconds({
      waveformData: peaks({ scale: 16 }),
      start: 0,
      duration: 2,
      sourceDuration: 2,
    });
    const { editor } = await mountClips([clip]);
    Object.assign(editor, { bpm: 133, ...evenBars(1.1) });
    await settled(editor);
    const widths = new Set<number>();
    for (const by of [0, 0.00282]) {
      editor.arrangement.moveClip(clip.id, by);
      await settled(editor);
      const { width, rows } = drawn(editor, clip.id);
      widths.add(width);
      expect(rows[0].peaks.length / 2).toBe(width);
    }
    expect(widths.size).toBe(2);
  });

  it.each(['time', 'beats', 'variable tempo'])(
    'the line of the left half of a split ends on the first sample of the right one (%s)',
    async (mode) => {
      const given = peaks({ scale: 1, seconds: 0.4, peak: (bin) => bin });
      const clip = createClipFromSeconds({
        waveformData: given,
        start: 0,
        duration: 0.4,
        sourceDuration: 0.4,
      });
      const { editor } = await mountClips([clip], { samplesPerPixel: 1 });
      if (mode !== 'time') Object.assign(editor, { ...evenBars(0.05) });
      if (mode === 'variable tempo') {
        editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
      }
      editor.arrangement.splitClip(clip.id, 0.2);
      await settled(editor);
      const [left, right] = editor.arrangement.getTracks()[0].clips;
      const samples = (id: string) => drawn(editor, id).rows[0].peaks;
      expect([...samples(left.id).slice(-2)]).toEqual([...samples(right.id).slice(0, 2)]);
      expect(samples(right.id)[1]).toBe(9600);
      // The source ends with the right half: there is none beyond.
      expect(samples(right.id)).toHaveLength(2 * 9600);
      const { width, rows } = drawn(editor, left.id);
      expect(rows[0]).toMatchObject({ length: width });
    }
  );

  it('is a line through the samples from 2 per pixel on, that fills the box', async () => {
    const clip = plain();
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 2 });
    expect(jobs.map((job) => job.scale)).toEqual([128]);
    jobs[0].finish();
    await settled(editor);
    const line = () => {
      const { width, rows } = drawn(editor, clip.id);
      const [row] = rows as unknown as DawWaveformElement[];
      return { width, row, zoom: row.lineSamplesPerPixel };
    };
    expect(line().zoom).toBe(2);
    expect(line().row.length).toBe(line().width);
    const samples = line().row.peaks.length / 2;
    expect(samples).toBe(2 * line().width);

    editor.samplesPerPixel = 4;
    await settled(editor);
    expect(line().zoom).toBeUndefined();
    expect(line().row.peaks.length / 2).toBe(line().width);

    // 1.25 samples per pixel at 120 bpm: the zoom is rounded up to 2 elsewhere.
    Object.assign(editor, evenBars());
    editor.samplesPerPixel = ticksZoom(0.05);
    await settled(editor);
    expect(editor.renderSamplesPerPixel).toBe(2);
    expect(line().zoom).toBeCloseTo(1.25, 10);
    expect(line().row.length).toBe(line().width);
    expect(line().row.peaks.length / 2).toBe(samples);

    // With a variable tempo each segment has its own zoom.
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
    editor.samplesPerPixel = ticksZoom(0.1);
    await settled(editor);
    expect(line().zoom).toBeUndefined(); // 2.5: bars
    editor.samplesPerPixel = ticksZoom(0.05);
    await settled(editor);
    expect(line().zoom).toBeCloseTo(1.25, 10);
    expect(line().row.segments![line().row.segments!.length - 1].end).toBe(samples);
  });

  it('coarser peaks are bars in every segment of a variable tempo', async () => {
    quiet();
    const clip = createClipFromSeconds({ waveformData: peaks({ scale: 16 }), start: 0 });
    const { editor } = await mountClips([clip]);
    Object.assign(editor, evenBars());
    editor.samplesPerPixel = ticksZoom(2);
    editor.arrangement.setMusicalTime({ tempos: temposOf(120, [1, 120]), meters: [] });
    await settled(editor);
    const [row] = drawn(editor, clip.id).rows as unknown as DawWaveformElement[];
    expect(row.segments!.length).toBeGreaterThan(0);
    expect(row.lineSamplesPerPixel).toBeUndefined();
  });

  it('the trim drag sets the zoom of the line with the peaks', async () => {
    const clip = plain();
    const { editor, jobs } = await mountClips([clip], { samplesPerPixel: 2 });
    jobs[0].finish();
    await settled(editor);
    const cut = editor._reextractClipPeaks(clip.id, { start: 0, offset: 0, duration: 0.5 });
    expect(cut).toMatchObject({ length: 12000, lineSamplesPerPixel: 2 });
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
    const audio = makeAudioBuffer(2, VIEW_RATE, audioChannels, LEVEL);
    fake.setDecoded('/a.wav', audio);
    const decode = fake.holdDecode('/a.wav');
    let fileArrives!: () => void;
    let fileFails!: () => void;
    let jobs!: ReturnType<typeof heldWorker>;
    const editor: Editor = await mountEditor({
      adapter: fake.adapter,
      html: track.file
        ? '<daw-track><daw-audio-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-audio-clip></daw-track>'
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

  it('peaks of one sample each are a line before the audio is there', async () => {
    const waveformData = peaks({ scale: 1, seconds: 0.1 });
    const { editor, id } = await mountLoading({ waveformData }, { samplesPerPixel: 2 });
    const [row] = drawn(editor, id).rows as unknown as DawWaveformElement[];
    expect(row).toMatchObject({ length: 2400, lineSamplesPerPixel: 2 });
  });

  it('an adapter, an edit and a move in one task: the preview is cut for the rate after it', async () => {
    quiet();
    const { editor, id, audioArrives } = await mountLoading({ waveformData: peaks() });
    await audioArrives();
    editor.regeneratePeaks = true;
    editor.remove();
    document.body.appendChild(editor);
    await settled(editor);
    const { width } = drawn(editor, id);
    editor.adapter = makeFakeAdapter({ sampleRate: 44100 }).adapter;
    heldWorker(editor);
    editor.arrangement.trimClip(id, 'left', 0.25);
    editor.arrangement.undo();
    editor.remove();
    document.body.appendChild(editor);
    await settled(editor);
    expect(editor.adapter).toBeNull();
    expect(drawn(editor, id).width).toBe(width);
    expectFull(editor, id);
  });

  it.each([1024, 256])(
    'regenerate-peaks, a peaks-src at another rate, moved and given its adapter in one task at zoom %i: the next worker is asked',
    async (samplesPerPixel) => {
      quiet();
      const { editor, id, jobs, audioArrives, peaksArrive } = await mountLoading(
        { file: peaks({ rate: 44100 }) },
        { regeneratePeaks: true, samplesPerPixel }
      );
      await peaksArrive();
      await audioArrives();
      expect(jobs).toHaveLength(1);
      editor.remove();
      const again = heldWorker(editor);
      document.body.appendChild(editor);
      editor.adapter = makeFakeAdapter().adapter;
      await settled(editor);
      expect(again).toHaveLength(1);
      again[0].finish();
      await settled(editor);
      expect(firstPeak(editor, id)).toBe(GENERATED);
    }
  );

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
      expect(jobs.map((job) => job.scale)).toEqual(regeneratePeaks ? [128] : []);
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

  it.each([{ offset: NaN }, { offset: Infinity }, { start: NaN }, { start: Infinity }])(
    'a clip with a time that cannot be used stops nothing: the other clips are drawn: %o',
    async (times) => {
      quiet();
      const waveformData = peaks();
      const wrong = { id: 'wrong', src: '/a.wav', start: 0, waveformData, ...times };
      const right = createClipFromSeconds({ start: 0, waveformData });
      const editor: Editor = await mountEditor({ adapter: makeFakeAdapter().adapter });
      heldWorker(editor);
      editor.arrangement = createArrangement({
        tracks: [
          { ...createTrack({ name: 'a', clips: [] }), clips: [wrong as unknown as AudioClip] },
          createTrack({ name: 'b', clips: [right] }),
        ],
      });
      await settled(editor);
      expect(boxes(editor)).toHaveLength(1);
      expectFull(editor, right.id);
      editor.samplesPerPixel = 512;
      await settled(editor);
      expect(boxes(editor)).toHaveLength(1);
      expectFull(editor, right.id);
    }
  );

  it('peaks that cannot be cut stop nothing: their clip is blank, with a warning', async () => {
    const warn = quiet();
    // What an app can write by hand: no `slice()`, no channels.
    const waveformData = {
      sample_rate: 48000,
      scale: 256,
      duration: 2,
      channels: 1,
    } as unknown as AudioClip['waveformData'];
    const wrong = { id: 'wrong', src: '/a.wav', start: 0, duration: 1, offset: 0, waveformData };
    const right = createClipFromSeconds({ start: 0, waveformData: peaks() });
    const editor: Editor = await mountEditor({ adapter: makeFakeAdapter().adapter });
    heldWorker(editor);
    editor.arrangement = createArrangement({
      tracks: [
        { ...createTrack({ name: 'a', clips: [] }), clips: [wrong as unknown as AudioClip] },
        createTrack({ name: 'b', clips: [right] }),
      ],
    });
    await settled(editor);
    expect(boxes(editor)).toHaveLength(2);
    expectFull(editor, right.id);
    editor.samplesPerPixel = 512;
    editor.mono = true;
    await settled(editor);
    expect(boxes(editor)).toHaveLength(2);
    expectFull(editor, right.id);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining('[dawcore] Failed to extract peaks from waveformData of clip wrong: ')
    );
  });

  it.each([{ offset: NaN }, { offset: Infinity }, { start: NaN }])(
    'a file that arrives for a clip with such a time is drawn once the time is right: %o',
    async (times) => {
      const { editor, id, peaksArrive } = await mountLoading({ file: peaks() });
      updateClips(editor, times);
      await peaksArrive();
      expect(editor._peaksFiles.hasPreview(id)).toBe(true);
      expect(boxes(editor)).toHaveLength(0);
      updateClips(editor, { start: 0, offset: 0 });
      await settled(editor);
      expectFull(editor, id);
    }
  );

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
            `<daw-track><daw-audio-clip src="/a.wav" peaks-src="${file}" duration="2"></daw-audio-clip></daw-track>`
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
      // A new one, as the pipeline makes after a disconnect: its jobs go on the same list.
      editor._peakPipeline._worker = { ...worker };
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

  // A <daw-audio-clip> keeps its clip id when it is taken out and put back, and gets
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
        const el: Element = editor.querySelector('daw-audio-clip');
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
  // What the reconnect generates: a zoom needs nothing new, only another cut.
  const changes: Array<[string, (editor: Editor) => void, number[]]> = [
    ['samplesPerPixel', (e) => (e.samplesPerPixel = 16), []],
    [
      'the beats scale',
      (e) => {
        Object.assign(e, evenBars());
        e.samplesPerPixel = ticksZoom(1);
      },
      [],
    ],
    [
      'an arrangement',
      (e) => {
        const clip = createClipFromSeconds({
          audioBuffer: makeAudioBuffer(2, VIEW_RATE, 1, LEVEL),
          start: 0,
        });
        e.arrangement = createArrangement({ tracks: [createTrack({ name: 'u', clips: [clip] })] });
      },
      [128],
    ],
    [
      'regeneratePeaks',
      (e) => {
        e.regeneratePeaks = true;
      },
      [128],
    ],
  ];

  it.each(changes)('after %s was set; a reconnect does', async (name, change, scales) => {
    quiet();
    const clip = createClipFromSeconds({
      audioBuffer: makeAudioBuffer(2, VIEW_RATE, 1, LEVEL),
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
    expect(later.map((job) => job.scale)).toEqual(scales);
    later.forEach((job) => job.finish());
    await settled(editor);
    const [shown] = editor.arrangement.getTracks()[0].clips;
    const { peaks: cut } = drawn(editor, shown.id).rows[0];
    expect(cut.length / 2).toBe(Math.ceil((2 * VIEW_RATE) / editor.renderSamplesPerPixel));
    expect(firstPeak(editor, shown.id)).toBe(GENERATED);
  });
});
