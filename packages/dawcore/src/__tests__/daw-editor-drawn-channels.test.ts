// How many channels a clip is drawn with: core's `drawnChannelCount`, as in
// the React editor (`clipPeaksFor`, `SpectrogramProvider`). One when the editor
// is `mono`, or when the clip's audio or its own peaks file has one; else its
// audio's. That count, not the peaks the editor happens to hold, gives the
// rows of the waveform and of the spectrogram, the spectrogram's `mono` flag
// and the track's height (#1281).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { PeakData } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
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
const SECONDS = 2;
const SCALE = 128;
/** The level of each channel of a peaks file: channel 0 at 100, channel 1 at 300. */
const LEVELS = [100, 300];

/** A peaks file (`.dat`) of scale 128 for the buffer, with `channels` channels. */
function peaksFile(buffer: AudioBuffer, channels: number): WaveformData {
  const length = Math.ceil(buffer.length / SCALE);
  const data: number[] = [];
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < channels; c++) data.push(-LEVELS[c], LEVELS[c]);
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: buffer.sampleRate,
    samples_per_pixel: SCALE,
    bits: 16,
    length,
    data,
  });
}

/**
 * What a `.dat` of `channels` channels gives a buffer once its clip has its
 * audio: its channels count in the editor's `PeaksFiles`, its data is cut from.
 */
function givePeaksFile(editor: HTMLElement, buffer: AudioBuffer, channels: number): void {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const host = editor as any;
  host._peaksFiles._channelsByBuffer.set(buffer, channels);
  host._peakPipeline.cacheWaveformData(buffer, peaksFile(buffer, channels));
}

interface Drawn {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editor: any;
  clipId: string;
  trackId: string;
}

/**
 * An editor drawing one clip of `audioChannels` channels, with a peaks file of
 * `fileChannels` channels when given (the data a `.dat` gives the pipeline);
 * `holdPeaks` keeps the clip's peaks from landing (audio known, peaks not).
 */
async function drawClip(options: {
  audioChannels: number;
  fileChannels?: number;
  mono?: boolean;
  spectrogram?: boolean;
  holdPeaks?: boolean;
}): Promise<Drawn> {
  // The controller's orchestrator needs a Worker, which happy-dom lacks.
  for (const method of ['registerClipAudio', 'registerCanvas', 'setViewport'] as const) {
    vi.spyOn(SpectrogramController.prototype, method).mockImplementation(() => {});
  }
  const audioBuffer = makeAudioBuffer(SECONDS, RATE, options.audioChannels);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: RATE }).adapter,
    before: (e) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const host = e as any;
      if (options.mono) host.mono = true;
      if (options.fileChannels !== undefined) {
        givePeaksFile(host, audioBuffer, options.fileChannels);
      }
      if (options.holdPeaks) {
        vi.spyOn(host._peakPipeline, 'generatePeaks').mockReturnValue(new Promise(() => {}));
      }
    },
  });
  const clip = createClipFromSeconds({ audioBuffer, start: 0 });
  const track = createTrack({ name: 't', clips: [clip] });
  editor.arrangement = createArrangement({ tracks: [track] });
  if (!options.holdPeaks) {
    for (let i = 0; i < 50 && !editor._peaksData.has(clip.id); i++) await tick();
    expect(editor._peaksData.has(clip.id)).toBe(true);
  } else {
    await tick(3);
  }
  await editor.updateComplete;
  if (options.spectrogram) {
    editor.updateTrack(track.id, { renderMode: 'spectrogram' });
    await editor.updateComplete;
  }
  return { editor, clipId: clip.id, trackId: track.id };
}

function waveforms(editor: HTMLElement): HTMLElement[] {
  return [...editor.shadowRoot!.querySelectorAll('.clip-container daw-waveform')] as HTMLElement[];
}

function spectrograms(editor: HTMLElement): Array<HTMLElement & { mono: boolean }> {
  return [...editor.shadowRoot!.querySelectorAll('.clip-container daw-spectrogram')] as Array<
    HTMLElement & { mono: boolean }
  >;
}

function trackHeight(editor: HTMLElement): string {
  return (editor.shadowRoot!.querySelector('.track-row') as HTMLElement).style.height;
}

describe('<daw-editor>: the channels a clip is drawn with (#1281)', () => {
  it('mono audio with a stereo peaks file draws one row, the mix of the file', async () => {
    const { editor, clipId } = await drawClip({ audioChannels: 1, fileChannels: 2 });

    const peaks = editor._peaksData.get(clipId);
    expect(peaks.data).toHaveLength(1);
    // The mix of the file's two channels, not its first channel alone.
    expect(peaks.data[0][1]).toBe((LEVELS[0] + LEVELS[1]) / 2);
    expect(waveforms(editor)).toHaveLength(1);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
  });

  it('mono audio with a stereo peaks file draws one spectrogram, the mono mix', async () => {
    const { editor } = await drawClip({ audioChannels: 1, fileChannels: 2, spectrogram: true });

    const drawn = spectrograms(editor);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].mono).toBe(true);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
  });

  it('a stereo clip of a mono editor draws one spectrogram with mono set', async () => {
    const { editor } = await drawClip({
      audioChannels: 2,
      fileChannels: 2,
      mono: true,
      spectrogram: true,
    });

    const drawn = spectrograms(editor);
    expect(drawn).toHaveLength(1);
    expect(drawn[0].mono).toBe(true);
  });

  it('a stereo clip draws two spectrograms without mono', async () => {
    const { editor } = await drawClip({ audioChannels: 2, fileChannels: 2, spectrogram: true });

    const drawn = spectrograms(editor);
    expect(drawn).toHaveLength(2);
    expect(drawn.map((s) => s.mono)).toEqual([false, false]);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  it('a stereo clip whose peaks have not landed draws two rows, no mono spectrogram', async () => {
    const { editor, clipId } = await drawClip({
      audioChannels: 2,
      spectrogram: true,
      holdPeaks: true,
    });

    // Fixture guard: the audio is there, its peaks are not.
    expect(editor._clipBuffers.has(clipId)).toBe(true);
    expect(editor._peaksData.has(clipId)).toBe(false);
    const drawn = spectrograms(editor);
    expect(drawn).toHaveLength(2);
    expect(drawn.map((s) => s.mono)).toEqual([false, false]);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  it('the same clip as a waveform draws two rows before its peaks land', async () => {
    const { editor } = await drawClip({ audioChannels: 2, holdPeaks: true });

    expect(waveforms(editor)).toHaveLength(2);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  it('toggling mono changes the rows, the spectrogram flag and the height', async () => {
    const { editor, clipId } = await drawClip({
      audioChannels: 2,
      fileChannels: 2,
      spectrogram: true,
    });
    expect(spectrograms(editor)).toHaveLength(2);

    editor.mono = true;
    await editor.updateComplete;
    await editor.updateComplete;
    expect(editor._peaksData.get(clipId).data).toHaveLength(1);
    expect(spectrograms(editor).map((s) => s.mono)).toEqual([true]);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');

    editor.mono = false;
    await editor.updateComplete;
    await editor.updateComplete;
    expect(editor._peaksData.get(clipId).data).toHaveLength(2);
    expect(spectrograms(editor).map((s) => s.mono)).toEqual([false, false]);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  it('a track is as tall as the clip drawn with the most channels', async () => {
    const monoBuffer = makeAudioBuffer(1, RATE, 1);
    const stereoBuffer = makeAudioBuffer(1, RATE, 2);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: makeFakeAdapter({ sampleRate: RATE }).adapter,
      before: (e) => {
        givePeaksFile(e, monoBuffer, 1);
        givePeaksFile(e, stereoBuffer, 2);
      },
    });
    // The first clip is the mono one.
    const mono = createClipFromSeconds({ audioBuffer: monoBuffer, start: 0 });
    const stereo = createClipFromSeconds({ audioBuffer: stereoBuffer, start: 1 });
    editor.arrangement = createArrangement({
      tracks: [createTrack({ name: 't', clips: [mono, stereo] })],
    });
    for (let i = 0; i < 50 && !editor._peaksData.has(stereo.id); i++) await tick();
    await editor.updateComplete;

    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  it('a loading clip with a stereo preview is drawn as its mix once the editor is mono', async () => {
    const fake = makeFakeAdapter({ sampleRate: RATE });
    stubFetch({ '/a.wav': 'ok' });
    fake.holdDecode('/a.wav');
    const file = peaksFile(makeAudioBuffer(SECONDS, RATE, 2), 2);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat"></daw-clip></daw-track>',
      before: (e) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (e as any)._fetchPeaks = vi.fn().mockResolvedValue(file);
      },
    });
    await tick(2);
    await editor.updateComplete;
    const clipId = editor.querySelector('daw-clip').clipId;
    // Fixture guard: the clip is loading and drawn from its preview.
    expect(editor._peaksFiles.preview(clipId).data).toHaveLength(2);
    expect(editor.shadowRoot.querySelector('.clip-container:not(.placeholder)')).toBeNull();
    const rows = () =>
      [...editor.shadowRoot.querySelectorAll('.placeholder daw-waveform')] as Array<
        HTMLElement & { peaks: Int16Array }
      >;
    expect(rows()).toHaveLength(2);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');

    editor.mono = true;
    await editor.updateComplete;
    await editor.updateComplete;
    expect(rows()).toHaveLength(1);
    expect(rows()[0].peaks[1]).toBe((LEVELS[0] + LEVELS[1]) / 2);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');

    // A zoom cuts the preview again too, at the new scale.
    const before = editor._peaksFiles.preview(clipId).length;
    editor.samplesPerPixel = 2048;
    await editor.updateComplete;
    await editor.updateComplete;
    expect(editor._peaksFiles.preview(clipId).length).toBe(Math.ceil(before / 2));
  });

  it('a track recorded into in stereo is two rows tall, also over a mono clip', async () => {
    const { editor, trackId } = await drawClip({ audioChannels: 1, fileChannels: 1 });
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');

    // A take of two channels being recorded into the track (nothing audible yet).
    vi.spyOn(editor._recordingController, 'getSession').mockImplementation((id: unknown) =>
      id === trackId
        ? {
            channelCount: 2,
            peaks: [],
            totalSamples: 0,
            latencySamples: 0,
            captureSampleRate: 48000,
          }
        : undefined
    );
    editor.requestUpdate();
    await editor.updateComplete;
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  /** The preview rows of a stereo take (left at 100, right at 300) recorded into a mono clip's track. */
  async function recordStereoTake(mono: boolean) {
    const { editor, trackId } = await drawClip({ audioChannels: 1, fileChannels: 1, mono });
    const left = new Int16Array(200).fill(100);
    const right = new Int16Array(200).fill(300);
    vi.spyOn(editor._recordingController, 'getSession').mockImplementation((id: unknown) =>
      id === trackId
        ? {
            channelCount: 2,
            peaks: [left, right],
            totalSamples: RATE,
            latencySamples: 0,
            captureSampleRate: 48000,
            start: 0,
            clipName: 'take',
            bits: 16,
          }
        : undefined
    );
    editor.requestUpdate();
    await editor.updateComplete;
    const rows = [
      ...editor.shadowRoot.querySelectorAll('.recording-preview daw-waveform'),
    ] as Array<HTMLElement & { peaks: Int16Array }>;
    const box = editor.shadowRoot.querySelector('.recording-preview') as HTMLElement;
    return { editor, rows, box };
  }

  it('a mono editor recording a stereo take draws it with one row, the mix', async () => {
    const { editor, rows, box } = await recordStereoTake(true);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
    // The mix of the take's channels, as the finished clip and the React
    // editor's preview under mono.
    expect(rows).toHaveLength(1);
    expect([...new Set(rows[0].peaks)]).toEqual([200]);
    expect(box.style.height).toBe(editor.waveHeight + 'px');
  });

  it('without mono a stereo take draws both channels', async () => {
    const { editor, rows } = await recordStereoTake(false);
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
    expect(rows.map((row) => row.peaks[0])).toEqual([100, 300]);
  });

  it('a track with no clips and no take is one row tall', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: makeFakeAdapter({ sampleRate: RATE }).adapter,
    });
    editor.arrangement = createArrangement({ tracks: [createTrack({ name: 't', clips: [] })] });
    await tick(2);
    await editor.updateComplete;

    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
  });

  it('a mono peaks file at another rate counts for a stereo clip, before and after its audio', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = makeFakeAdapter({ sampleRate: RATE });
    stubFetch({ '/a.wav': 'ok' });
    const held = fake.holdDecode('/a.wav');
    const audio = makeAudioBuffer(SECONDS, RATE, 2);
    fake.setDecoded('/a.wav', audio);
    // A mono file at 44100 Hz: not drawn (dawcore draws from the audio at
    // another rate), but its channels count, as in the React editor.
    const file = peaksFile(makeAudioBuffer(SECONDS, 44100, 1), 1);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
      before: (e) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const host = e as any;
        host._fetchPeaks = vi.fn().mockResolvedValue(file);
        vi.spyOn(host._peakPipeline, 'generatePeaks').mockReturnValue(new Promise(() => {}));
      },
    });
    await tick(2);
    await editor.updateComplete;
    const clipId = editor.querySelector('daw-clip').clipId;
    // Fixture guard: no preview drawn from a file at another rate.
    expect(editor._peaksFiles.hasPreview(clipId)).toBe(false);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');

    held.resolve();
    for (let i = 0; i < 50 && !editor._clipBuffers.has(clipId); i++) await tick();
    await editor.updateComplete;
    expect(editor._clipBuffers.get(clipId)).toBe(audio);
    expect(editor._peakPipeline.drawnChannels(audio, false)).toBe(1);
    expect(waveforms(editor)).toHaveLength(1);
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
  });

  it('a stereo peaks file at another rate makes a loading clip two rows tall', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = makeFakeAdapter({ sampleRate: RATE });
    stubFetch({ '/a.wav': 'ok' });
    fake.holdDecode('/a.wav');
    const file = peaksFile(makeAudioBuffer(SECONDS, 44100, 2), 2);
    let resolveFile!: (wd: WaveformData) => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
      before: (e) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (e as any)._fetchPeaks = vi.fn(
          () => new Promise<WaveformData>((resolve) => (resolveFile = resolve))
        );
      },
    });
    await editor.updateComplete;
    expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');

    // The file arrives with nothing else to draw: the editor draws again for it.
    resolveFile(file);
    await tick(2);
    await editor.updateComplete;
    expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
  });

  describe('a stereo clip with a mono peaks file draws one row, whichever arrives first', () => {
    async function load(order: 'file first' | 'audio first', fileRate: number) {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const fake = makeFakeAdapter({ sampleRate: RATE });
      stubFetch({ '/a.wav': 'ok' });
      const heldAudio = fake.holdDecode('/a.wav');
      const audio = makeAudioBuffer(SECONDS, RATE, 2);
      fake.setDecoded('/a.wav', audio);
      const file = peaksFile(makeAudioBuffer(SECONDS, fileRate, 1), 1);
      let resolveFile!: (wd: WaveformData) => void;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editor: any = await mountEditor({
        adapter: fake.adapter,
        html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
        before: (e) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const host = e as any;
          host._fetchPeaks = vi.fn(
            () => new Promise<WaveformData>((resolve) => (resolveFile = resolve))
          );
          // The worker's data for the audio, made already (happy-dom has no worker).
          host._peakPipeline._cache.set(audio, peaksFile(audio, 2));
        },
      });
      const clipId = editor.querySelector('daw-clip').clipId;
      const audioArrives = async () => {
        heldAudio.resolve();
        for (let i = 0; i < 50 && !editor._peaksData.has(clipId); i++) await tick();
      };
      if (order === 'file first') {
        resolveFile(file);
        await tick(2);
        await audioArrives();
      } else {
        await audioArrives();
        // Fixture guard: drawn with the audio's two channels before the file.
        expect(editor._peaksData.get(clipId).data).toHaveLength(2);
        resolveFile(file);
        await tick(2);
      }
      await editor.updateComplete;
      return { editor, clipId };
    }

    it('audio first, its peaks not cut yet: the file sets its rows at once', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const fake = makeFakeAdapter({ sampleRate: RATE });
      stubFetch({ '/a.wav': 'ok' });
      const heldAudio = fake.holdDecode('/a.wav');
      fake.setDecoded('/a.wav', makeAudioBuffer(SECONDS, RATE, 2));
      let resolveFile!: (wd: WaveformData) => void;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editor: any = await mountEditor({
        adapter: fake.adapter,
        html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
        before: (e) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const host = e as any;
          host._fetchPeaks = vi.fn(
            () => new Promise<WaveformData>((resolve) => (resolveFile = resolve))
          );
          vi.spyOn(host._peakPipeline, 'generatePeaks').mockReturnValue(new Promise(() => {}));
        },
      });
      const clipId = editor.querySelector('daw-clip').clipId;
      heldAudio.resolve();
      for (let i = 0; i < 50 && !editor._clipBuffers.has(clipId); i++) await tick();
      await editor.updateComplete;
      // Fixture guard: the audio's two channels, no peaks yet.
      expect(editor._peaksData.has(clipId)).toBe(false);
      expect(trackHeight(editor)).toBe(2 * editor.waveHeight + 'px');
      resolveFile(peaksFile(makeAudioBuffer(SECONDS, RATE, 1), 1));
      await tick(2);
      await editor.updateComplete;
      expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
    });

    it('a stereo cut that lands after the file re-cut the clip is cut again as the mix', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const fake = makeFakeAdapter({ sampleRate: RATE });
      stubFetch({ '/a.wav': 'ok' });
      const heldAudio = fake.holdDecode('/a.wav');
      const audio = makeAudioBuffer(SECONDS, RATE, 2);
      fake.setDecoded('/a.wav', audio);
      let resolveFile!: (wd: WaveformData) => void;
      let resolveCut!: (peaks: PeakData) => void;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editor: any = await mountEditor({
        adapter: fake.adapter,
        html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
        before: (e) => {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const host = e as any;
          host._fetchPeaks = vi.fn(
            () => new Promise<WaveformData>((resolve) => (resolveFile = resolve))
          );
          // The worker's data for the audio, there for the re-cut.
          host._peakPipeline._cache.set(audio, peaksFile(audio, 2));
          // The generation's cut, made before the file counted: stereo.
          vi.spyOn(host._peakPipeline, 'generatePeaks').mockReturnValue(
            new Promise<PeakData>((resolve) => (resolveCut = resolve))
          );
        },
      });
      const clipId = editor.querySelector('daw-clip').clipId;
      heldAudio.resolve();
      for (let i = 0; i < 50 && !editor._clipBuffers.has(clipId); i++) await tick();
      // The file lands: the clip is re-cut as the mix.
      resolveFile(peaksFile(makeAudioBuffer(SECONDS, RATE, 1), 1));
      await tick(2);
      // Fixture guard: the re-cut stored one channel.
      expect(editor._peaksData.get(clipId).data).toHaveLength(1);
      // Then the earlier stereo cut lands.
      const half = new Int16Array(8);
      resolveCut({ length: 4, data: [half.fill(100), new Int16Array(8).fill(300)], bits: 16 });
      await tick(2);
      await editor.updateComplete;
      const peaks = editor._peaksData.get(clipId);
      expect(peaks.data).toHaveLength(1);
      expect(peaks.data[0][1]).toBe((LEVELS[0] + LEVELS[1]) / 2);
      expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
    });

    for (const order of ['file first', 'audio first'] as const) {
      it(`${order}: both halves of a split keep one row, the halves sharing the buffer`, async () => {
        const { editor, clipId } = await load(order, RATE);
        editor._arrangement.splitClip(clipId, 1);
        const ids = () => editor._arrangement.getTracks()[0].clips.map((c: { id: string }) => c.id);
        for (let i = 0; i < 50 && !ids().every((id: string) => editor._peaksData.has(id)); i++) {
          await tick();
        }
        await editor.updateComplete;
        // Fixture guard: two halves, the right one a new id.
        expect(ids()).toHaveLength(2);
        expect(ids()).toContain(clipId);
        for (const id of ids()) expect(editor._peaksData.get(id).data).toHaveLength(1);
        expect(waveforms(editor)).toHaveLength(2);
        expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
      });
    }

    for (const fileRate of [RATE, 44100]) {
      for (const order of ['file first', 'audio first'] as const) {
        it(`${order}, the file at ${fileRate} Hz`, async () => {
          const { editor, clipId } = await load(order, fileRate);
          const peaks = editor._peaksData.get(clipId);
          expect(peaks.data).toHaveLength(1);
          expect(waveforms(editor)).toHaveLength(1);
          expect(trackHeight(editor)).toBe(editor.waveHeight + 'px');
        });
      }
    }
  });

  it('a peaks file drawable at a new adapter is not used for audio decoded at the old one', async () => {
    // The audio was decoded on the first adapter's context (48 kHz); the file
    // (44.1 kHz) resolved after a swap to a 44.1 kHz adapter, so it was drawn
    // while loading. The audio's peaks come from the audio, not the file.
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const first = makeFakeAdapter({ sampleRate: RATE });
    const second = makeFakeAdapter({ sampleRate: 44100 });
    stubFetch({ '/a.wav': 'ok' });
    const heldAudio = first.holdDecode('/a.wav');
    const audio = makeAudioBuffer(SECONDS, RATE, 1);
    first.setDecoded('/a.wav', audio);
    const file = peaksFile(makeAudioBuffer(SECONDS, 44100, 1), 1);
    let resolveFile!: (wd: WaveformData) => void;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: first.adapter,
      html: '<daw-track name="A"><daw-clip src="/a.wav" peaks-src="/a.dat" duration="2"></daw-clip></daw-track>',
      before: (e) => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const host = e as any;
        host._fetchPeaks = vi.fn(
          () => new Promise<WaveformData>((resolve) => (resolveFile = resolve))
        );
        host._peakPipeline._cache.set(audio, peaksFile(audio, 1));
      },
    });
    const clipId = editor.querySelector('daw-clip').clipId;
    editor.adapter = second.adapter;
    await tick(2);
    resolveFile(file);
    await tick(2);
    // Fixture guard: the file was drawn while the clip loaded.
    expect(editor._peaksFiles.loadingData(clipId)).toBeDefined();
    heldAudio.resolve();
    for (let i = 0; i < 50 && !editor._peaksData.has(clipId); i++) await tick();
    await editor.updateComplete;
    expect(editor._arrangement.getTracks()[0].clips[0].audioBuffer).toBe(audio);
    expect(editor._peakPipeline._cache.get(audio).sample_rate).toBe(RATE);
  });
});
