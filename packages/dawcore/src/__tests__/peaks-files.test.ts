// The editor's one owner of what it knows about its clips' peaks files: the
// data, the channels at any rate, the preview drawn while a clip loads.
import { describe, it, expect, vi, afterEach } from 'vitest';
import WaveformData from 'waveform-data';
import type { ArrangementTrack } from '@waveform-playlist/core';
import { drawnRows, PeaksFiles, type PeaksFilesHost } from '../interactions/peaks-files';
import { makeAudioBuffer } from './helpers/editor-harness';

afterEach(() => {
  vi.restoreAllMocks();
});

const RATE = 48000;
const SCALE = 128;

/** A peaks file of `seconds` at `rate`, channel 0 at 100, channel 1 at 300. */
function peaksFile(channels: number, rate = RATE, seconds = 1): WaveformData {
  const length = Math.ceil((seconds * rate) / SCALE);
  const data: number[] = [];
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < channels; c++) data.push(-(100 + 200 * c), 100 + 200 * c);
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: rate,
    samples_per_pixel: SCALE,
    bits: 16,
    length,
    data,
  });
}

type Clip = ArrangementTrack['clips'][number];

/** A host whose arrangement holds `clips`, fetching `file` (or failing with it). */
function hostWith(clips: Clip[], file: WaveformData | Error) {
  const host = {
    mono: false as boolean,
    renderSamplesPerPixel: 1024,
    audioContext: { sampleRate: RATE },
    _arrangement: { getTracks: () => [{ id: 't', clips }] as unknown as ArrangementTrack[] },
    _fetchPeaks: vi.fn(() =>
      file instanceof Error ? Promise.reject(file) : Promise.resolve(file)
    ),
    _raiseZoomFloor: vi.fn(),
    _recomputeDuration: vi.fn(),
    _peaksFileCountedLate: vi.fn(),
    requestUpdate: vi.fn(),
  } satisfies PeaksFilesHost;
  return { host, files: new PeaksFiles(host) };
}

/** A clip still loading its audio. */
function loading(id: string, duration = 1): Clip {
  return { id, src: '/a.wav', start: 0, offset: 0, duration } as unknown as Clip;
}

/** A clip whose audio has arrived. */
function loaded(id: string, audioBuffer: AudioBuffer): Clip {
  return { id, src: '/a.wav', start: 0, offset: 0, duration: 1, audioBuffer } as unknown as Clip;
}

describe('PeaksFiles', () => {
  it("a loading clip is drawn with its file's channels, and its preview is the file cut at the zoom", async () => {
    const { host, files } = hostWith([loading('c')], peaksFile(2));
    expect(files.loadingDrawnChannels('c', false)).toBe(1);

    await files.request('c', '/a.dat');

    expect(host._fetchPeaks).toHaveBeenCalledWith('/a.dat');
    expect(files.loadingDrawnChannels('c', false)).toBe(2);
    expect(files.loadingDrawnChannels('c', true)).toBe(1);
    expect(files.preview('c')!.data).toHaveLength(2);
    expect(files.preview('c')!.length).toBe(Math.ceil(RATE / 1024));
    expect(files.loadingData('c')).toBeDefined();
    expect(host._raiseZoomFloor).toHaveBeenCalledWith(SCALE);
    expect(host._recomputeDuration).toHaveBeenCalled();
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  it('a file at another rate is not drawn, but its channels count', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, files } = hostWith([loading('c')], peaksFile(2, 44100));

    await files.request('c', '/a.dat');

    expect(files.hasPreview('c')).toBe(false);
    expect(files.loadingData('c')).toBeUndefined();
    expect(files.loadingDrawnChannels('c', false)).toBe(2);
    expect(host.requestUpdate).toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('44100 Hz'));
  });

  it('a later file at another rate keeps the data an earlier one drew', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const clips = [loading('c')];
    const { host, files } = hostWith(clips, peaksFile(2));
    await files.request('c', '/a.dat');
    host._fetchPeaks.mockImplementation(() => Promise.resolve(peaksFile(1, 44100)));

    await files.request('c', '/b.dat');

    expect(files.loadingData('c')!.channels).toBe(2);
    expect(files.loadingDrawnChannels('c', false)).toBe(1);
  });

  it('a later drawable file counts its own channels, not an earlier file at another rate', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, files } = hostWith([loading('c')], peaksFile(1, 44100));
    await files.request('c', '/a.dat');
    host._fetchPeaks.mockImplementation(() => Promise.resolve(peaksFile(2)));

    await files.request('c', '/b.dat');

    expect(files.loadingData('c')!.channels).toBe(2);
    expect(files.loadingDrawnChannels('c', false)).toBe(2);
  });

  it('the audio arriving moves the channels to the buffer, and hands over data at its rate', async () => {
    const { files } = hostWith([loading('c')], peaksFile(1));
    await files.request('c', '/a.dat');
    const stereo = makeAudioBuffer(1, RATE, 2);

    const data = files.adopt('c', stereo);

    expect(data?.channels).toBe(1);
    expect(files.channelsOf(stereo)).toBe(1);
    expect(files.loadingData('c')).toBeUndefined();
    // The preview stays until the clip's own peaks are made.
    expect(files.hasPreview('c')).toBe(true);
    // Adopted once: a later arrival under the id has nothing to move.
    expect(files.adopt('c', makeAudioBuffer(1, RATE, 2))).toBeUndefined();
  });

  it('audio decoded at another rate than the drawn file counts its channels but gets no data', async () => {
    const { files } = hostWith([loading('c')], peaksFile(1));
    await files.request('c', '/a.dat');
    const other = makeAudioBuffer(1, 44100, 2);

    expect(files.adopt('c', other)).toBeUndefined();
    expect(files.channelsOf(other)).toBe(1);
  });

  it('a file that arrives after the audio counts for the buffer, and the editor cuts again', async () => {
    const buffer = makeAudioBuffer(1, RATE, 2);
    const { host, files } = hostWith([loaded('c', buffer)], peaksFile(1, 44100));
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await files.request('c', '/a.dat');

    expect(files.channelsOf(buffer)).toBe(1);
    expect(host._peaksFileCountedLate).toHaveBeenCalledWith(buffer);
    expect(files.hasPreview('c')).toBe(false);
  });

  it('a file for a MIDI clip, or a clip no longer there, is not kept', async () => {
    const midi = { id: 'm', start: 0, duration: 1, midiNotes: [] } as unknown as Clip;
    const { host, files } = hostWith([midi], peaksFile(1));

    await files.request('m', '/a.dat');
    await files.request('gone', '/a.dat');

    expect(files.loadingDrawnChannels('m', false)).toBe(1);
    expect(files.hasPreview('m')).toBe(false);
    expect(files.hasPreview('gone')).toBe(false);
    expect(host._peaksFileCountedLate).not.toHaveBeenCalled();
  });

  it('a failed fetch is warned and an aborted one is not; neither keeps anything', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { files } = hostWith([loading('c')], new Error('404'));
    await files.request('c', '/a.dat');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Failed to load peaks'));

    warn.mockClear();
    const aborted = hostWith([loading('c')], new DOMException('swap', 'AbortError'));
    await aborted.files.request('c', '/a.dat');
    expect(warn).not.toHaveBeenCalled();
    for (const f of [files, aborted.files]) {
      expect(f.hasPreview('c')).toBe(false);
      expect(f.loadingData('c')).toBeUndefined();
    }
  });

  it('forget drops the file and the preview of the clips named, and only theirs', async () => {
    const { files } = hostWith([loading('a'), loading('b'), loading('c')], peaksFile(2));
    for (const id of ['a', 'b', 'c']) await files.request(id, '/a.dat');

    files.forget(['a', 'b', 'x']);

    for (const id of ['a', 'b']) {
      expect(files.loadingData(id)).toBeUndefined();
      expect(files.loadingDrawnChannels(id, false)).toBe(1);
      expect(files.hasPreview(id)).toBe(false);
    }
    expect(files.loadingData('c')).toBeDefined();
    expect(files.hasPreview('c')).toBe(true);
  });

  it('dropPreviews drops only the previews, and draws again only when one was held', async () => {
    const { host, files } = hostWith([loading('a'), loading('b')], peaksFile(2));
    await files.request('a', '/a.dat');
    await files.request('b', '/a.dat');

    host.requestUpdate.mockClear();
    files.dropPreviews(['x']);
    expect(host.requestUpdate).not.toHaveBeenCalled();
    files.dropPreviews(['a', 'x']);
    expect(files.hasPreview('a')).toBe(false);
    expect(files.loadingData('a')).toBeDefined();
    expect(files.hasPreview('b')).toBe(true);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('a file for a clip no longer there records nothing', async () => {
    const { host, files } = hostWith([loading('c')], peaksFile(2));

    await files.request('gone', '/a.dat');

    expect(files.loadingDrawnChannels('gone', false)).toBe(1);
    expect(files.loadingData('gone')).toBeUndefined();
    expect(files.hasPreview('gone')).toBe(false);
    expect(host.requestUpdate).not.toHaveBeenCalled();
    expect(host._raiseZoomFloor).not.toHaveBeenCalled();
  });

  describe("the preview is the clip's part of the file", () => {
    /** A mono file of 1 s whose pixel `i` peaks at `i`: a cut's first peak is its first pixel. */
    function rampFile(): WaveformData {
      const length = Math.ceil(RATE / SCALE);
      const data: number[] = [];
      for (let i = 0; i < length; i++) data.push(-i, i);
      return WaveformData.create({
        version: 2,
        channels: 1,
        sample_rate: RATE,
        samples_per_pixel: SCALE,
        bits: 16,
        length,
        data,
      });
    }

    async function cut(clip: Record<string, number | undefined>, renderSamplesPerPixel = SCALE) {
      const c = { id: 'c', src: '/a.wav', start: 0, ...clip } as unknown as Clip;
      const { host, files } = hostWith([c], rampFile());
      host.renderSamplesPerPixel = renderSamplesPerPixel;
      await files.request('c', '/a.dat');
      const preview = files.preview('c')!;
      return { length: preview.length, first: preview.data[0][1] };
    }

    it('at a zoom finer than the file, at the file scale', async () => {
      expect(await cut({ offset: 0, duration: 1 }, SCALE / 2)).toEqual({
        length: Math.ceil(RATE / SCALE),
        first: 0,
      });
    });

    it('from the clip offset, for the clip duration', async () => {
      // 0.5 s in is pixel 187.5; 0.25 s more ends in pixel 281.25.
      expect(await cut({ offset: 0.5, duration: 0.25 })).toEqual({ length: 282 - 187, first: 187 });
    });

    it('without a duration, from the offset to the end of the file', async () => {
      expect(await cut({ offset: 0.5 })).toEqual({
        length: Math.ceil(RATE / SCALE) - 187,
        first: 187,
      });
    });
  });

  it('recut cuts the previews of loading clips again at the zoom and mono, and only theirs', async () => {
    const clips = [loading('c')];
    const { host, files } = hostWith(clips, peaksFile(2));
    await files.request('c', '/a.dat');
    const before = files.preview('c')!;

    host.mono = true;
    host.renderSamplesPerPixel = 2048;
    files.recut();

    const after = files.preview('c')!;
    expect(after).not.toBe(before);
    expect(after.data).toHaveLength(1);
    expect(after.data[0][1]).toBe(200);
    expect(after.length).toBe(Math.ceil(before.length / 2));

    // Adopted: its data went with its audio, so its preview is not cut again.
    files.adopt('c', makeAudioBuffer(1, RATE, 2));
    host.requestUpdate.mockClear();
    files.recut();
    expect(files.preview('c')).toBe(after);
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });
});

describe('drawnRows', () => {
  it('gives a row per drawn channel, empty for one whose peaks are not there', () => {
    const left = new Int16Array([1, 2]);
    expect(drawnRows(2, [left])).toEqual([left, new Int16Array(0)]);
    expect(drawnRows(1, [left, new Int16Array(4)])).toEqual([left]);
    expect(drawnRows(2, undefined)).toEqual([new Int16Array(0), new Int16Array(0)]);
  });
});
