// What `<daw-editor>` asks of its `PeaksFiles`: every way a clip leaves the
// editor takes its file record and its loading preview with it, a loaded clip
// is drawn from its preview until its own peaks are made, and only an audio
// clip with a source fetches its peaks file.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import { createClipFromSeconds, createTrack, isLoadingClip } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import * as peaksWorker from '../workers/peaksWorker';
import {
  appendTrackElement,
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const RATE = 48000;
const SCALE = 128;
/** The starting level of each channel. A left trim into the louder half changes the first peak. */
const LEVELS = [100, 300];

/** A peaks file of `seconds` at the context's rate. */
function peaksFile(channels: number, seconds = 2, scale = SCALE): WaveformData {
  const length = Math.ceil((seconds * RATE) / scale);
  const data: number[] = [];
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < channels; c++) {
      const level = LEVELS[c] + (i < length / 2 ? 0 : 50);
      data.push(-level, level);
    }
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: RATE,
    samples_per_pixel: scale,
    bits: 16,
    length,
    data,
  });
}

/** A fake adapter whose decodes never finish: its clips stay loading. */
function loadingAdapter() {
  const fake = makeFakeAdapter({ sampleRate: RATE });
  fake.holdDecode('/a.wav');
  fake.holdDecode('/b.wav');
  return fake.adapter;
}

/** Disconnect the editor and connect it again with a new adapter. */
async function reconnect(editor: HTMLElement): Promise<void> {
  editor.remove();
  await tick(2);
  (editor as unknown as { adapter: unknown }).adapter = loadingAdapter();
  document.body.appendChild(editor);
  await tick(4);
}

/**
 * An editor holding a track of one loading clip whose stereo `.dat` preview
 * is drawn (`html` adds clips before it). `_fetchPeaks` is a mock: the first
 * call answers the file, later ones never answer.
 */
async function withPreview(html = '') {
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
  const fetchPeaks = vi.fn((_src: string) => new Promise<WaveformData>(() => {}));
  fetchPeaks.mockResolvedValueOnce(peaksFile(2));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: loadingAdapter(),
    html:
      '<daw-track name="A">' +
      html +
      '<daw-clip src="/a.wav" peaks-src="/a.dat" duration="2" start="3"></daw-clip></daw-track>',
    before: (e) => {
      (e as unknown as { _fetchPeaks: unknown })._fetchPeaks = fetchPeaks;
    },
  });
  await tick(2);
  await editor.updateComplete;
  const trackEl = editor.querySelector('daw-track');
  const clipEl = trackEl.querySelector('daw-clip[peaks-src]');
  const clipId: string = clipEl.clipId;
  // Fixture guard: the clip is loading, drawn from its file.
  expect(editor._peaksFiles.preview(clipId).data).toHaveLength(2);
  expect(editor._peaksFiles.loadingData(clipId)).toBeDefined();
  return { editor, trackEl, clipEl, clipId, fetchPeaks };
}

/** Whether the editor still holds anything of a clip's peaks file. */
function holdsFile(editor: { _peaksFiles: unknown }, clipId: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const files = editor._peaksFiles as any;
  return {
    preview: files.hasPreview(clipId),
    data: files.loadingData(clipId) !== undefined,
    channels: files.loadingDrawnChannels(clipId, false),
  };
}

const NOTHING = { preview: false, data: false, channels: 1 };

describe('<daw-editor>: a peaks file coarser than the finest zoom (#1280)', () => {
  async function loadingFiles(scales: number[]) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = makeFakeAdapter({ sampleRate: RATE });
    const decodes = scales.map((_, i) => {
      const src = '/' + i + '.wav';
      stubFetch({ [src]: 'ok' });
      fake.setDecoded(src, makeAudioBuffer(2, RATE, 2));
      return fake.holdDecode(src);
    });
    // A mono file at 100 and stereo audio whose mono mix is 200.
    const files = new Map(scales.map((scale, i) => ['/' + i + '.dat', peaksFile(1, 2, scale)]));
    const generate = vi.fn(async ({ scale }: { scale: number }) => peaksFile(2, 2, scale));
    vi.spyOn(peaksWorker, 'createPeaksWorker').mockReturnValue({
      generate,
      isTerminated: () => false,
      terminate: () => {},
    });
    const editor = await mountEditor({
      adapter: fake.adapter,
      html: scales
        .map(
          (_, i) =>
            `<daw-track><daw-clip src="/${i}.wav" peaks-src="/${i}.dat" duration="2"></daw-clip></daw-track>`
        )
        .join(''),
      before: (e) => {
        vi.spyOn(e, '_fetchPeaks').mockImplementation(async (url) => files.get(url)!);
      },
    });
    const ids = Array.from(editor.querySelectorAll('daw-clip'), (clip) => clip.clipId);
    await vi.waitFor(() =>
      expect(ids.filter((id) => editor._peaksFiles.hasPreview(id))).toHaveLength(scales.length)
    );
    return { editor, decodes, ids, generate };
  }

  it('limits zoom only while loading, then draws finer peaks from the audio', async () => {
    const { editor, decodes, ids, generate } = await loadingFiles([512]);
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(512);
    expect(generate).not.toHaveBeenCalled();
    decodes[0].resolve();
    await settle(editor);
    expect(editor._peaksData.get(ids[0])!.data[0][1]).toBe(100);

    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);
    const fine = editor._peaksData.get(ids[0])!;
    expect(fine.length).toBe(375);
    expect(fine.data).toHaveLength(1);
    expect(fine.data[0][1]).toBe(200);

    editor.samplesPerPixel = 512;
    await editor.updateComplete;
    expect(editor._peaksData.get(ids[0])!.data[0][1]).toBe(100);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('recuts the peaks when lifting the floor changes the zoom in beats mode', async () => {
    const { editor, decodes, ids } = await loadingFiles([512]);
    editor.scaleMode = 'beats';
    editor.ticksPerPixel = 10; // 250 samples per pixel at 120 bpm and 960 ppqn
    await editor.updateComplete;
    expect(editor.renderSamplesPerPixel).toBe(512);

    decodes[0].resolve();
    await settle(editor);
    expect(editor.renderSamplesPerPixel).toBe(250);
    expect(editor._peaksData.get(ids[0])!.data[0][1]).toBe(200);
  });

  it('keeps the floor of the other file until that clip also has its audio', async () => {
    const { editor, decodes, ids } = await loadingFiles([1024, 512]);
    decodes[0].resolve();
    await vi.waitFor(() => expect(editor._peaksData.has(ids[0])).toBe(true));
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(512);

    decodes[1].resolve();
    await settle(editor);
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(256);
  });

  /** Decode the first clip, holding each worker request until the test releases it. */
  async function heldWorker(scales = [512]) {
    const { editor, decodes, ids, generate } = await loadingFiles(scales);
    const jobs: (() => void)[] = [];
    generate.mockImplementation(
      ({ scale }) =>
        new Promise((resolve) => {
          jobs.push(() => resolve(peaksFile(2, 2, scale)));
        })
    );
    decodes[0].resolve();
    const id = ids[0];
    await vi.waitFor(() => expect(editor._clipBuffers.has(id)).toBe(true));
    expect(generate).toHaveBeenCalledTimes(1);
    await editor.updateComplete;
    return { editor, id, ids, generate, jobs };
  }

  it('uses the new trim when the worker finishes after a trim of the preview', async () => {
    const { editor, id, generate, jobs } = await heldWorker();
    editor.updateClip(id, { duration: 1 });
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(512);

    jobs[0]();
    await tick();
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);
    expect(editor._peaksData.get(id)!.length).toBe(188);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it('releases the floor when only the right half of a split survives', async () => {
    const { editor, id, generate, jobs } = await heldWorker();
    const buffer = editor._clipBuffers.get(id)!;
    const arrangement = editor.arrangement;
    arrangement.splitClip(id, 1);
    const right = arrangement.getTracks()[0].clips[1];
    expect(editor._clipBuffers.get(right.id)).toBe(buffer);
    editor.removeClip(id);
    await vi.waitFor(() =>
      expect(arrangement.getTracks()[0].clips.map((c) => c.id)).toEqual([right.id])
    );
    expect(editor._peakPipeline.getCachedScale(buffer)).toBe(512);
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(512);

    jobs[0]();
    await vi.waitFor(() => expect(editor._peakPipeline.getCachedScale(buffer)).toBe(SCALE));
    expect(generate).toHaveBeenCalledTimes(1);
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);
    expect(editor._peaksData.get(right.id)!.data[0][1]).toBe(250);
  });

  it('scans the floor at most once per shared worker result or cached trim edit', async () => {
    const { editor, id, ids, generate, jobs } = await heldWorker([512, 1024]);
    const audioBuffer = editor._clipBuffers.get(id)!;
    const clips = Array.from({ length: 15 }, (_, i) =>
      createClipFromSeconds({ audioBuffer, start: i * 2 })
    );
    const shared = [id, ...clips.map((clip) => clip.id)];
    const track = createTrack({ name: 'Shared', clips });
    editor.arrangement.addTrack(track);
    await editor.updateComplete;
    expect(shared.every((key) => editor._peaksFiles.hasPreview(key))).toBe(true);

    // Count only the completions, after the structural edit's own floor check.
    const scans = vi.spyOn(editor._peakPipeline, 'getMaxCachedScale');
    const lookups = vi.spyOn(editor._peakPipeline, 'getCachedScale');
    jobs[0]();
    await tick();
    expect(editor._peaksData.size).toBe(shared.length);
    expect(shared.some((key) => editor._peaksFiles.hasPreview(key))).toBe(false);
    expect(editor._peaksFiles.hasPreview(ids[1])).toBe(true);
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(1024);
    expect.soft(scans.mock.calls.length).toBeLessThanOrEqual(1);
    expect.soft(lookups.mock.calls.length).toBeLessThanOrEqual(2 * shared.length);

    // Trimming every copy in one edit uses the same data already in the cache.
    scans.mockClear();
    lookups.mockClear();
    editor.arrangement.updateTrack(track.id, (t) => ({
      ...t,
      clips: t.clips.map((clip) => ({ ...clip, duration: 1 })),
    }));
    await tick();
    expect(editor._peaksData.get(clips[0].id)!.length).toBe(47);
    expect(generate).toHaveBeenCalledTimes(1);
    expect.soft(scans.mock.calls.length).toBeLessThanOrEqual(1);
    expect.soft(lookups.mock.calls.length).toBeLessThanOrEqual(2 * shared.length);
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(1024);
    editor.arrangement.removeClip(ids[1]);
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(SCALE);
  });

  it('uses the finer scale of the buffer even when there is no preview left to drop', async () => {
    const { editor, id, jobs } = await heldWorker();
    editor.samplesPerPixel = 512;
    await editor.updateComplete;
    // The zoom has put a cut of the file in the regular drawing cache.
    expect(editor._peaksData.get(id)!.data[0][1]).toBe(100);
    editor._peaksFiles.dropPreviews([id]);
    jobs[0]();
    await tick();
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);
    expect(editor._peaksData.get(id)!.data[0][1]).toBe(200);
  });

  it('cuts both halves of a split from the file while the shared worker runs', async () => {
    const { editor, id, generate, jobs } = await heldWorker();
    editor.arrangement.splitClip(id, 1);
    await editor.updateComplete;
    const halves = () =>
      Array.from(editor.shadowRoot!.querySelectorAll('daw-waveform'), (wave) => [
        wave.length,
        wave.peaks[2 * Math.floor(wave.length / 2) + 1],
      ]);
    // Both clips include the bin at the split, so compare their midpoints.
    expect(halves()).toEqual([
      [47, 100],
      [48, 150],
    ]);
    jobs[0]();
    await tick();
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(halves()).toEqual([
      [188, 200],
      [188, 250],
    ]);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  /** A trim changes the number of bins, and a left trim can change the first level. */
  function drawnSlice(editor: HTMLElement) {
    const { peaks } = editor.shadowRoot!.querySelector('daw-waveform')!;
    return [peaks.length / 2, peaks[1]];
  }

  it.each([
    { edge: 'left', delta: 1.1, width: 42, bins: 43, level: 150 },
    { edge: 'right', delta: -1, width: 46, bins: 47, level: 100 },
  ] as const)(
    'draws the retained audio during a committed $edge trim',
    async ({ edge, delta, width, bins, level }) => {
      const { editor, id, generate, jobs } = await heldWorker();
      expect(drawnSlice(editor)).toEqual([94, 100]);
      editor.engine!.trimClip(id, edge, delta);
      await editor.updateComplete;
      const row = editor.shadowRoot!.querySelector<HTMLElement>('.clip-container')!;
      expect(row.style.width).toBe(width + 'px');
      expect(drawnSlice(editor)).toEqual([bins, level]);

      jobs[0]();
      await vi.waitFor(() => expect(editor._peaksFiles.hasPreview(id)).toBe(false));
      expect(generate).toHaveBeenCalledTimes(1);
      expect(drawnSlice(editor)).toEqual([bins, level]);
      editor.samplesPerPixel = 256;
      await editor.updateComplete;
      expect(editor.samplesPerPixel).toBe(256);
      expect(drawnSlice(editor)).toEqual(edge === 'left' ? [169, 250] : [188, 200]);
    }
  );

  it('replaces a cut cached by a zoom when a trim is committed and undone', async () => {
    const { editor, id, jobs, generate } = await heldWorker();
    editor.samplesPerPixel = 512;
    await editor.updateComplete;
    expect(drawnSlice(editor)).toEqual([188, 100]);
    editor.arrangement.trimClip(id, 'left', 1.1);
    await editor.updateComplete;
    expect(drawnSlice(editor)).toEqual([85, 150]);
    editor.arrangement.undo();
    await editor.updateComplete;
    expect(drawnSlice(editor)).toEqual([188, 100]);
    jobs[0]();
    await tick();
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(drawnSlice(editor)).toEqual([375, 200]);
    expect(generate).toHaveBeenCalledTimes(1);
  });

  it.each(['replaced', 'removed'])(
    'drops the adopted preview when the buffer is %s',
    async (change) => {
      const { editor, id, ids, jobs, generate } = await heldWorker([512, 128]);
      const arrangement = editor.arrangement;
      const track = arrangement.getTracks()[0];
      const clip = track.clips[0];
      if (isLoadingClip(clip)) throw new Error('expected decoded audio');
      const signal = () =>
        editor
          .shadowRoot!.querySelector('.clip-container:not(.placeholder)')!
          .querySelector('daw-waveform')?.peaks[1];
      expect(signal()).toBe(100);
      const audioBuffer = change === 'replaced' ? makeAudioBuffer(2, RATE, 2) : undefined;
      arrangement.updateTrack(track.id, (t) => ({
        ...t,
        clips: [{ ...clip, src: undefined, audioBuffer }],
      }));
      await editor.updateComplete;
      expect(signal()).toBeUndefined();
      jobs[0](); // The obsolete result must not restore the old signal.
      await tick();
      expect(editor._clipBuffers.get(id)).toBe(audioBuffer);
      expect(editor._peaksData.has(id)).toBe(false);
      expect([editor._peaksFiles.hasPreview(id), signal()]).toEqual([false, undefined]);
      expect(editor._peaksFiles.hasPreview(ids[1])).toBe(true);
      expect(
        editor.shadowRoot!.querySelector('.placeholder')!.querySelector('daw-waveform')!.peaks[1]
      ).toBe(100);
      editor.samplesPerPixel = 256;
      expect(editor.samplesPerPixel).toBe(256);
      if (audioBuffer) {
        expect(generate).toHaveBeenCalledTimes(2);
        jobs[1]();
        await tick();
        expect(editor._peaksData.get(id)!.data).toHaveLength(2);
      }
    }
  );

  it.each(['editor', 'arrangement'])(
    'releases the loading file limit on %s.removeClip',
    async (via) => {
      const { editor, decodes, ids } = await loadingFiles([512, 1024]);
      decodes[0].resolve();
      await vi.waitFor(() => expect(editor._peaksData.has(ids[0])).toBe(true));
      editor.samplesPerPixel = 256;
      expect(editor.samplesPerPixel).toBe(1024);
      if (via === 'editor') editor.removeClip(ids[1]);
      else editor.arrangement.removeClip(ids[1]);
      await tick(); // The editor sees the <daw-clip> leave through its observer.
      expect(editor.shadowRoot!.querySelector('.placeholder')).toBeNull();
      editor.samplesPerPixel = 256;
      expect(editor.samplesPerPixel).toBe(256);
    }
  );

  it('re-clamps the live zoom and recuts the loading preview restored by undo', async () => {
    const { editor, decodes, ids } = await loadingFiles([512, 1024]);
    editor.samplesPerPixel = 2048;
    await editor.updateComplete;
    expect(editor._peaksFiles.preview(ids[1])!.length).toBe(47);
    editor.arrangement.removeClip(ids[1]);
    decodes[0].resolve();
    await vi.waitFor(() => expect(editor._peaksData.has(ids[0])).toBe(true));
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);

    editor.arrangement.undo();
    await editor.updateComplete;
    const row = editor.shadowRoot!.querySelector<HTMLElement>('.placeholder')!;
    expect(editor._peaksFiles.loadingData(ids[1])!.scale).toBe(1024);
    expect(editor.samplesPerPixel).toBe(1024);
    expect(row.style.width).toBe('93px');
    expect(row.querySelector('daw-waveform')!.peaks.length / 2).toBe(94);
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(1024);
  });

  it('recuts a file restored by a detached undo without fetching it again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = makeFakeAdapter({ sampleRate: RATE });
    const second = makeFakeAdapter({ sampleRate: RATE });
    // Both adapters see untagged audio bytes. Keep the clip loading across the move.
    first.holdDecode('');
    second.holdDecode('');
    let requests = 0;
    vi.stubGlobal('fetch', async (url: string) => {
      if (url !== '/a.dat') return new Response(new ArrayBuffer(8));
      // A second download would replace the retained file with a finer one.
      requests++;
      return new Response(peaksFile(1, 2, requests === 1 ? 512 : 256).toArrayBuffer());
    });
    const editor = await mountEditor({
      adapter: first.adapter,
      html: '<daw-track><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
    });
    const id = editor.querySelector('daw-clip')!.clipId;
    await vi.waitFor(() => expect(editor._peaksFiles.hasPreview(id)).toBe(true));
    await editor.updateComplete;
    expect(drawnSlice(editor)).toEqual([94, 100]);
    editor.arrangement.removeClip(id);
    editor.samplesPerPixel = 256;
    await editor.updateComplete;
    expect(editor.samplesPerPixel).toBe(256);
    expect(editor._peaksFiles.hasPreview(id)).toBe(false);
    expect(editor._peaksFiles.loadingData(id)!.scale).toBe(512);

    editor.remove();
    editor.arrangement.undo();
    editor.adapter = second.adapter as unknown as typeof editor.adapter;
    document.body.appendChild(editor);
    await tick();
    await editor.updateComplete;
    expect.soft(requests).toBe(1);
    expect(editor.samplesPerPixel).toBe(512);
    expect(drawnSlice(editor)).toEqual([188, 100]);
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(editor._peaksFiles.loadingScale());
  });

  it('releases the floor on a swap and restores the preview at the current zoom', async () => {
    const { editor } = await loadingFiles([512]);
    editor.arrangement = createArrangement({ tracks: [] });
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('.placeholder')).toBeNull();
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(256);

    editor.samplesPerPixel = 2048;
    await editor.updateComplete;
    editor.arrangement = null;
    await editor.updateComplete;
    const row = editor.shadowRoot!.querySelector<HTMLElement>('.placeholder')!;
    expect(row.querySelector('daw-waveform')!.peaks.length / 2).toBe(47);
    editor.samplesPerPixel = 256;
    expect(editor.samplesPerPixel).toBe(512);
  });

  it('uses a file that reaches the finest zoom without starting the worker', async () => {
    const { editor, decodes, ids, generate } = await loadingFiles([SCALE]);
    decodes[0].resolve();
    await settle(editor);
    editor.samplesPerPixel = SCALE;
    await editor.updateComplete;
    expect(editor._peaksData.get(ids[0])!.data[0][1]).toBe(100);
    expect(generate).not.toHaveBeenCalled();
  });
});

describe('<daw-editor>: a clip that leaves takes its peaks file and preview with it', () => {
  it('a track element removed from the page', async () => {
    const { editor, trackEl, clipId } = await withPreview();

    trackEl.remove();
    await tick(2);

    expect(holdsFile(editor, clipId)).toEqual(NOTHING);
  });

  it('a track element removed after the own arrangement let go of its track, its ids refused for an arrangement handed in meanwhile', async () => {
    const { editor, trackEl, clipId } = await withPreview();
    const own: ReturnType<typeof createArrangement> = editor.arrangement;
    const saved = own.getTracks();
    own.removeTrack(trackEl.trackId);
    await tick(2);
    // The page's ids are refused (maintainer, 2026-12-21), also those of a
    // track the own arrangement let go of: the element is still in the page.
    expect(() => (editor.arrangement = createArrangement({ tracks: saved }))).toThrow(
      'track id "' + trackEl.trackId + '"'
    );

    trackEl.remove();
    await tick(2);

    expect(editor.arrangement).toBe(own);
    expect(holdsFile(editor, clipId)).toEqual(NOTHING);
  });

  it('a clip element removed from its track', async () => {
    const { editor, clipEl, clipId } = await withPreview(
      '<daw-clip src="/b.wav" duration="1"></daw-clip>'
    );

    clipEl.remove();
    await tick(2);

    expect(holdsFile(editor, clipId)).toEqual(NOTHING);
  });

  it('a track element removed after the arrangement let go of its track', async () => {
    const { editor, trackEl, clipId, fetchPeaks } = await withPreview();
    editor._arrangement.removeTrack(trackEl.trackId);
    await tick(2);

    trackEl.remove();
    await tick(2);
    expect(holdsFile(editor, clipId)).toEqual(NOTHING);

    // The same element back: the clip, of the same id, loads again, and no
    // preview of the old zoom is drawn for it. A reconnect, which aborted the
    // fetch, asks for the file again.
    editor.samplesPerPixel = 2048;
    await reconnect(editor);
    editor.appendChild(trackEl);
    await tick(4);
    expect(trackEl.querySelector('daw-clip').clipId).toBe(clipId);
    expect(editor._peaksFiles.hasPreview(clipId)).toBe(false);
    const fetches = fetchPeaks.mock.calls.length;
    await reconnect(editor);
    expect(fetchPeaks.mock.calls.length).toBe(fetches + 1);
  });

  it('a clip element removed after the arrangement let go of its clip', async () => {
    const { editor, trackEl, clipEl, clipId, fetchPeaks } = await withPreview(
      '<daw-clip src="/b.wav" duration="1"></daw-clip>'
    );
    editor._arrangement.removeClip(clipId);
    await tick(2);

    clipEl.remove();
    await tick(2);
    expect(holdsFile(editor, clipId)).toEqual(NOTHING);

    editor.samplesPerPixel = 2048;
    await reconnect(editor);
    trackEl.appendChild(clipEl);
    await tick(4);
    expect(clipEl.clipId).toBe(clipId);
    expect(editor._peaksFiles.hasPreview(clipId)).toBe(false);
    const fetches = fetchPeaks.mock.calls.length;
    await reconnect(editor);
    expect(fetchPeaks.mock.calls.length).toBe(fetches + 1);
  });
});

describe('<daw-editor>: what the peaks files give the drawing', () => {
  it('a loaded clip is drawn from its preview until its own peaks are made', async () => {
    const fake = makeFakeAdapter({ sampleRate: RATE });
    stubFetch({ '/a.wav': 'ok' });
    const held = fake.holdDecode('/a.wav');
    fake.setDecoded('/a.wav', makeAudioBuffer(2, RATE, 2));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
      before: (e) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const host = e as any;
        host._fetchPeaks = vi.fn().mockResolvedValue(peaksFile(2));
        vi.spyOn(host._peakPipeline, 'generatePeaks').mockReturnValue(new Promise(() => {}));
      },
    });
    await tick(2);
    const clipId = editor.querySelector('daw-clip').clipId;
    held.resolve();
    for (let i = 0; i < 50 && !editor._clipBuffers.has(clipId); i++) await tick();
    await editor.updateComplete;

    // Fixture guard: loaded, its own peaks not made.
    expect(editor._peaksData.has(clipId)).toBe(false);
    expect(editor.shadowRoot.querySelector('.placeholder')).toBeNull();
    const rows = [...editor.shadowRoot.querySelectorAll('.clip-container daw-waveform')] as Array<
      HTMLElement & { peaks: Int16Array }
    >;
    expect(rows.map((row) => row.peaks[1])).toEqual(LEVELS);
  });

  it('a late file re-cuts the peaks of its own buffer only', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const own = makeAudioBuffer(1, RATE, 2);
    const other = makeAudioBuffer(1, RATE, 2);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: makeFakeAdapter({ sampleRate: RATE }).adapter,
      before: (e) => {
        // The worker's data for both buffers, made already (happy-dom has no worker).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const pipeline = (e as any)._peakPipeline;
        pipeline._cache.set(own, peaksFile(2, 1));
        pipeline._cache.set(other, peaksFile(2, 1));
      },
    });
    const a = createClipFromSeconds({ audioBuffer: own, start: 0 });
    const b = createClipFromSeconds({ audioBuffer: other, start: 1 });
    editor.arrangement = createArrangement({
      tracks: [createTrack({ name: 't', clips: [a, b] })],
    });
    for (let i = 0; i < 50 && !(editor._peaksData.has(a.id) && editor._peaksData.has(b.id)); i++) {
      await tick();
    }
    const otherPeaks = editor._peaksData.get(b.id);
    // Fixture guard: both drawn with two rows.
    expect(editor._peaksData.get(a.id).data).toHaveLength(2);

    editor._peaksFiles._channelsByBuffer.set(own, 1);
    editor._peaksFileCountedLate(own);

    expect(editor._peaksData.get(a.id).data).toHaveLength(1);
    expect(editor._peaksData.get(b.id)).toBe(otherPeaks);
  });

  it('a MIDI clip with a peaks-src fetches no peaks file', async () => {
    const fetchPeaks = vi.fn().mockResolvedValue(peaksFile(1));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: makeFakeAdapter({ sampleRate: RATE }).adapter,
      before: (e) => {
        (e as unknown as { _fetchPeaks: unknown })._fetchPeaks = fetchPeaks;
      },
    });
    const trackEl = await appendTrackElement(editor, { name: 'M', kind: 'midi' });
    const clipEl = document.createElement('daw-clip');
    clipEl.setAttribute('peaks-src', '/m.dat');
    (clipEl as unknown as { midiNotes: unknown[] }).midiNotes = [
      { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 },
    ];
    trackEl.appendChild(clipEl);
    for (let i = 0; i < 50 && editor._arrangement.getTracks()[0].clips.length === 0; i++) {
      await tick();
    }
    // Fixture guard: the MIDI clip entered.
    expect(editor._arrangement.getTracks()[0].clips).toHaveLength(1);
    expect(fetchPeaks).not.toHaveBeenCalled();
  });

  it('a clip without a source in an entering track fetches no peaks file', async () => {
    const fetchPeaks = vi.fn().mockResolvedValue(peaksFile(1));
    stubFetch({ '/a.wav': 'ok' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: loadingAdapter(),
      html:
        '<daw-track name="A"><daw-clip peaks-src="/none.dat" duration="1"></daw-clip>' +
        '<daw-clip src="/a.wav" peaks-src="/a.dat" start="2" duration="1"></daw-clip></daw-track>',
      before: (e) => {
        (e as unknown as { _fetchPeaks: unknown })._fetchPeaks = fetchPeaks;
      },
    });
    await tick(2);
    // Fixture guard: the track entered, and its sourced clip asked for its file.
    expect(editor._arrangement.getTracks()).toHaveLength(1);
    expect(fetchPeaks).toHaveBeenCalledWith('/a.dat');
    expect(fetchPeaks).not.toHaveBeenCalledWith('/none.dat');
  });
});

// addClip() has no element whose `peaks-src` could be read again: `PeaksFiles`
// keeps it while the clip loads, or a reconnect asks for nothing (#1316).
describe('<daw-editor>: the peaks file of a clip from addClip(), after a reconnect', () => {
  const CONFIG = { src: '/a.wav', peaksSrc: '/a.dat', start: 0, duration: 2 };

  /** An editor whose peaks fetches never answer, so the reconnect aborts them. */
  async function withPendingFetch(html: string) {
    stubFetch({ '/a.wav': 'ok' });
    const fetchPeaks = vi.fn((_src: string) => new Promise<WaveformData>(() => {}));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: loadingAdapter(),
      html,
      before: (e) => {
        (e as unknown as { _fetchPeaks: unknown })._fetchPeaks = fetchPeaks;
      },
    });
    await tick(2);
    return { editor, fetchPeaks };
  }

  /** Add the clip, then disconnect and reconnect while its file is in flight. */
  async function addAndReconnect(
    editor: HTMLElement,
    trackId: string,
    fetchPeaks: ReturnType<typeof vi.fn>
  ) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (editor as any).addClip(trackId, CONFIG).catch(() => {});
    await tick(4);
    expect(fetchPeaks).toHaveBeenCalledTimes(1);
    await reconnect(editor);
  }

  it('asks again for a clip of a page track', async () => {
    const { editor, fetchPeaks } = await withPendingFetch('<daw-track name="A"></daw-track>');

    await addAndReconnect(editor, editor.querySelector('daw-track').trackId, fetchPeaks);

    expect(fetchPeaks.mock.calls).toEqual([['/a.dat'], ['/a.dat']]);
  });

  it('asks again for a clip of a track in an arrangement handed in', async () => {
    const { editor, fetchPeaks } = await withPendingFetch('');
    const track = createTrack({ name: 'B', clips: [] });
    editor.arrangement = createArrangement({ tracks: [track] });
    await tick(2);

    await addAndReconnect(editor, track.id, fetchPeaks);

    expect(fetchPeaks.mock.calls).toEqual([['/a.dat'], ['/a.dat']]);
  });

  it('leaves removeTrack() of a track of an arrangement swapped out refused', async () => {
    const { editor } = await withPendingFetch('');
    const track = createTrack({ name: 'B', clips: [] });
    const handed = createArrangement({ tracks: [track] });
    editor.arrangement = handed;
    await tick(2);
    editor.addClip(track.id, CONFIG).catch(() => {});
    await tick(4);
    editor.arrangement = null;
    await tick(2);
    const removed = vi.fn();
    editor.addEventListener('daw-track-removed', removed);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    editor.removeTrack(track.id);

    expect(removed).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(handed.getTracks()).toHaveLength(1);
  });

  it('asks again for a clip an Undo of removeClip() brought back', async () => {
    const { editor, fetchPeaks } = await withPendingFetch('<daw-track name="A"></daw-track>');
    const { trackId } = editor.querySelector('daw-track');
    editor.addClip(trackId, CONFIG).catch(() => {});
    await tick(4);
    editor.removeClip(editor.arrangement.getTracks()[0].clips[0].id);
    editor.arrangement.undo();
    expect(editor.arrangement.getTracks()[0].clips).toHaveLength(1);

    await reconnect(editor);

    expect(fetchPeaks.mock.calls).toEqual([['/a.dat'], ['/a.dat']]);
  });

  it('asks for nothing for another clip of the same id', async () => {
    const { editor, fetchPeaks } = await withPendingFetch('<daw-track name="A"></daw-track>');
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const own = editor.arrangement;
    editor.addClip(editor.querySelector('daw-track').trackId, CONFIG).catch(() => {});
    await tick(4);
    const [clip] = own.getTracks()[0].clips;
    own.removeClip(clip.id);
    const other = createTrack({ name: 'B', clips: [] });
    const handed = createArrangement({ tracks: [other] });
    handed.addClip(other.id, { ...clip, src: '/b.wav' });
    editor.arrangement = handed;
    await tick(2);

    await reconnect(editor);

    expect(isLoadingClip(handed.getTracks()[0].clips[0])).toBe(true);
    expect(fetchPeaks.mock.calls).toEqual([['/a.dat']]);
  });

  it('keeps the file until the audio arrives', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter({ sampleRate: RATE });
    const decode = fake.holdDecode('/a.wav');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      html: '<daw-track name="A"></daw-track>',
      before: (e) => {
        vi.spyOn(e, '_fetchPeaks').mockResolvedValue(peaksFile(1));
      },
    });
    editor.addClip(editor.querySelector('daw-track').trackId, CONFIG).catch(() => {});
    await tick(4);
    const [clip] = editor.arrangement.getTracks()[0].clips;
    expect(editor._peaksFiles.rememberedSrc(clip)).toBe('/a.dat');

    decode.resolve();
    await vi.waitFor(() =>
      expect(isLoadingClip(editor.arrangement.getTracks()[0].clips[0])).toBe(false)
    );

    expect(editor._peaksFiles.rememberedSrc(clip)).toBeUndefined();
  });

  // The file is not a claim of the page's: once the own arrangement let go
  // of the clip, an arrangement holding its id can be handed in.
  it.each(['removeClip', 'undo'] as const)(
    'does not refuse the id of a clip that is gone after %s()',
    async (how) => {
      const { editor } = await withPendingFetch('<daw-track name="A"></daw-track>');
      const own = editor.arrangement;
      const { trackId } = editor.querySelector('daw-track');
      editor.addClip(trackId, CONFIG, { undoable: true }).catch(() => {});
      await tick(4);
      const { id } = own.getTracks()[0].clips[0];
      const other = createArrangement({
        tracks: [
          createTrack({
            name: 'B',
            clips: [
              { ...createClipFromSeconds({ audioBuffer: makeAudioBuffer(2, RATE), start: 0 }), id },
            ],
          }),
        ],
      });
      // The control: refused while the own arrangement holds the clip.
      expect(() => (editor.arrangement = other)).toThrow(id);

      if (how === 'undo') own.undo();
      else own.removeClip(id);
      expect(own.getTracks()[0].clips).toEqual([]);

      editor.arrangement = other;
      expect(editor.arrangement).toBe(other);
    }
  );
});
