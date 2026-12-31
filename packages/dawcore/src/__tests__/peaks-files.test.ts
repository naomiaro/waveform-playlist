// The editor's one owner of what it knows about its clips' peaks files: the
// data, the channels at any rate, the preview drawn while a clip loads.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import WaveformData from 'waveform-data';
import type { ArrangementTrack, AudioClip, ClipTrack, LoadingClip } from '@waveform-playlist/core';
import { PeaksFiles, type PeaksFilesHost } from '../interactions/peaks-files';
import { clipFacts } from '@waveform-playlist/engine';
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
    regeneratePeaks: false as boolean,
    renderSamplesPerPixel: 1024,
    _exactSpp: 1024,
    effectiveSampleRate: RATE,
    _clipWidth: () => 0,
    audioContext: { sampleRate: RATE },
    _arrangement: { getTracks: () => [{ id: 't', clips }] as unknown as ArrangementTrack[] },
    _fetchPeaks: vi.fn(() =>
      file instanceof Error ? Promise.reject(file) : Promise.resolve(file)
    ),
    _recomputeDuration: vi.fn(),
    _peaksFileCountedLate: vi.fn(),
    _peaksFileFailed: vi.fn(),
    _warnCoarsePeaks: vi.fn(),
    requestUpdate: vi.fn(),
  } satisfies PeaksFilesHost;
  return { host, files: new PeaksFiles(host) };
}

/** A clip still loading its audio. */
function loading(id: string, duration = 1): LoadingClip {
  return { id, src: '/a.wav', start: 0, offset: 0, duration } as unknown as LoadingClip;
}

/** A clip whose audio has arrived. */
function loaded(id: string, audioBuffer: AudioBuffer): AudioClip {
  return {
    id,
    src: '/a.wav',
    start: 0,
    offset: 0,
    duration: 1,
    audioBuffer,
  } as unknown as AudioClip;
}

describe('PeaksFiles', () => {
  it("a loading clip is drawn with its file's channels, and its preview is the file cut at the zoom", async () => {
    const { host, files } = hostWith([loading('c')], peaksFile(2));
    expect(files.loadingDrawnChannels(loading('c'), false)).toBe(1);

    await files.request(loading('c'), '/a.dat');

    expect(host._fetchPeaks).toHaveBeenCalledWith('/a.dat');
    expect(files.loadingDrawnChannels(loading('c'), false)).toBe(2);
    expect(files.loadingDrawnChannels(loading('c'), true)).toBe(1);
    expect(files.preview('c')!.data).toHaveLength(2);
    expect(files.preview('c')!.length).toBe(Math.ceil(RATE / 1024));
    expect(files.loadingData(loading('c'))).toBeDefined();
    expect(host._recomputeDuration).toHaveBeenCalled();
    expect(host.requestUpdate).toHaveBeenCalled();
  });

  describe('waveformData whose numbers cannot be used is none', () => {
    const broken = { sample_rate: NaN, scale: SCALE, duration: 1, channels: 2 };
    const clip = { ...loading('c'), duration: undefined, waveformData: broken } as never;

    it('of a loading clip: it has one lane and no preview', () => {
      const { files } = hostWith([clip], peaksFile(1));
      files.syncPreviews(new Map());
      expect(files.hasPreview('c')).toBe(false);
      expect(files.loadingDrawnChannels(clip, false)).toBe(1);
    });

    it.each([{ scale: 0 }, { sample_rate: NaN }])(
      'of a loading clip with a duration: that is its length, as in the engine: %o',
      (change) => {
        const data = { sample_rate: RATE, scale: SCALE, duration: 1, channels: 2, ...change };
        const timed = { ...loading('c', 2), waveformData: data } as never;
        const { files } = hostWith([timed], peaksFile(1));
        expect(files.loadingSeconds(timed)).toBe(2);
        const row = { id: 't', name: 'T', clips: [timed] } as unknown as ArrangementTrack;
        expect(clipFacts([row], 'c', '')?.duration).toBe(2);
      }
    );

    it('of a loading clip that has a file: its preview, lanes and length are those of the file', async () => {
      const { files } = hostWith([clip], peaksFile(3));
      await files.request(clip, '/a.dat');
      expect(files.preview('c')!.data).toHaveLength(3);
      expect(files.preview('c')!.length).toBe(Math.ceil(RATE / 1024));
      expect(files.loadingDrawnChannels(clip, false)).toBe(3);
      expect(files.loadingSeconds(clip)).toBe(1);
    });

    it('of a file: the file has failed, with a warning', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { host, files } = hostWith([loading('c')], broken as unknown as WaveformData);
      await files.request(loading('c'), '/a.dat');
      expect(host._peaksFileFailed).toHaveBeenCalledTimes(1);
      expect(files.hasPreview('c')).toBe(false);
      expect(warn.mock.calls.flat().map(String).join(' ')).toContain('no peaks that can be drawn');
    });
  });

  it.each([{ offset: -1 }, { offset: -1, duration: undefined }, { start: -1 }, { duration: 0 }])(
    'a clip with a time that cannot be used is not drawn, with a file too, as in the React editor: %o',
    async (times) => {
      const clip = { ...loading('c', 2), ...times } as LoadingClip;
      const { files } = hostWith([clip], peaksFile(1));
      expect(files.loadingSeconds(clip)).toBeNull();
      await files.request(clip, '/a.dat');
      expect(files.loadingData(clip)).toBeDefined();
      expect(files.loadingSeconds(clip)).toBeNull();
    }
  );

  it.each([
    { offset: NaN },
    { offset: Infinity },
    { offset: -1 },
    { start: NaN },
    { duration: Infinity },
    { duration: 0 },
  ])(
    'a clip of unknown length has a blank preview, with no word of its zoom: %o',
    async (times) => {
      const clip = { ...loading('c', 2), ...times } as LoadingClip;
      const { host, files } = hostWith([clip], peaksFile(1));
      host.renderSamplesPerPixel = SCALE / 2; // finer than the file reaches
      await files.request(clip, '/a.dat');
      expect(files.preview('c')?.length).toBe(0);
      host.renderSamplesPerPixel = 1024;
      files.recut();
      expect(files.preview('c')?.length).toBe(0);
      expect(host._warnCoarsePeaks).not.toHaveBeenCalled();
    }
  );

  it.each([undefined, null])(
    'a duration of %s is not given: the file has the length',
    async (none) => {
      const clip = { ...loading('c'), offset: 0.25, duration: none } as unknown as LoadingClip;
      const { files } = hostWith([clip], peaksFile(1));
      await files.request(clip, '/a.dat');
      expect(files.loadingSeconds(clip)).toBe(0.75);
    }
  );

  it('usable peaks of its own give the length of a clip with a file, or none past their end', async () => {
    const own = { ...loading('c'), duration: undefined, waveformData: peaksFile(1) } as LoadingClip;
    const past = { ...own, offset: 1.5 } as LoadingClip;
    const { files } = hostWith([own], peaksFile(1, RATE, 3));
    await files.request(own, '/a.dat');
    expect(files.loadingData(own)).toBeDefined();
    expect(files.loadingSeconds(own)).toBe(1);
    expect(files.loadingSeconds(past)).toBeNull();
  });

  it('a duration of its own is the length of a clip with a file, whatever the file covers', async () => {
    const long = loading('c', 3);
    const { files } = hostWith([long], peaksFile(1));
    await files.request(long, '/a.dat');
    expect(files.loadingSeconds(long)).toBe(3);
  });

  it('fills the box of the clip at a zoom that lies between whole samples', async () => {
    const { host, files } = hostWith([loading('c')], peaksFile(1));
    Object.assign(host, { _exactSpp: 200.1, renderSamplesPerPixel: 201, _clipWidth: () => 240 });
    await files.request(loading('c'), '/a.dat');
    expect(files.preview('c')!.length).toBe(240);
    Object.assign(host, { _exactSpp: 300.1, renderSamplesPerPixel: 301, _clipWidth: () => 160 });
    files.recut();
    expect(files.preview('c')!.length).toBe(160);
  });

  it('a file at another rate is drawn too, with a warning', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, files } = hostWith([loading('c')], peaksFile(2, 44100));

    await files.request(loading('c'), '/a.dat');

    expect(files.hasPreview('c')).toBe(true);
    expect(files.loadingData(loading('c'))!.sample_rate).toBe(44100);
    expect(files.loadingDrawnChannels(loading('c'), false)).toBe(2);
    expect(host.requestUpdate).toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('44100 Hz'));
  });

  it('a later file takes the place of an earlier one, also of one at another rate', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { host, files } = hostWith([loading('c')], peaksFile(1, 44100));
    await files.request(loading('c'), '/a.dat');
    host._fetchPeaks.mockImplementation(() => Promise.resolve(peaksFile(2)));

    await files.request(loading('c'), '/b.dat');

    expect(files.loadingData(loading('c'))!.channels).toBe(2);
    expect(files.loadingDrawnChannels(loading('c'), false)).toBe(2);
  });

  it('a file is owed until the latest request for it is answered', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const clip = loaded('c', makeAudioBuffer(1, RATE));
    const tracks = [{ clips: [clip] }] as unknown as ClipTrack[];
    const { host, files } = hostWith([clip], peaksFile(1));
    const answers: Array<(ok: boolean) => void> = [];
    host._fetchPeaks.mockImplementation(
      () =>
        new Promise((resolve, reject) =>
          answers.push((ok) => (ok ? resolve(peaksFile(1)) : reject(new Error('404'))))
        )
    );
    expect(files.awaitedAudio(tracks).size).toBe(0);
    const first = files.request(loading('c'), '/a.dat');
    const second = files.request(loading('c'), '/b.dat');
    answers[0](false);
    await first;
    expect([...files.awaitedAudio(tracks)]).toEqual([clip.audioBuffer]);
    expect(host._peaksFileFailed).not.toHaveBeenCalled();
    files.requestOwed(); // its request runs
    expect(host._fetchPeaks).toHaveBeenCalledTimes(2);
    files.interrupt();
    answers[1](true);
    await second;
    expect(host._peaksFileCountedLate).not.toHaveBeenCalled();
    expect(files.awaitedAudio(tracks).size).toBe(1);
    files.requestOwed();
    expect(host._fetchPeaks).toHaveBeenLastCalledWith('/b.dat');
    answers[2](true);
    await vi.waitFor(() => expect(host._peaksFileCountedLate).toHaveBeenCalledTimes(1));
    expect(files.awaitedAudio(tracks).size).toBe(0);
    files.requestOwed();
    expect(host._fetchPeaks).toHaveBeenCalledTimes(3);
  });

  describe('a clip id that comes back', () => {
    const FILES: Record<string, WaveformData> = { '/a.dat': peaksFile(1), '/b.dat': peaksFile(2) };

    /** Each fetch is answered by the test; `clips` is what the arrangement holds. */
    function held(clips: Clip[]) {
      const { host, files } = hostWith(clips, peaksFile(1));
      const open = new Map<string, () => void>();
      host._fetchPeaks.mockImplementation(
        ((src: string) =>
          new Promise<WaveformData>((resolve) => open.set(src, () => resolve(FILES[src])))) as never
      );
      const arrive = async (src: string) => {
        open.get(src)!();
        await new Promise((resolve) => setTimeout(resolve));
      };
      const tracks = [{ clips }] as unknown as ClipTrack[];
      const awaited = () => [...files.awaitedAudio(tracks)];
      return { host, files, clips, arrive, awaited };
    }
    const inB = { ...loading('c'), src: '/b.wav' };

    it("still loading, with another src: neither clip gets the other's file", async () => {
      const { host, files, clips, arrive } = held([loading('c')]);
      files.request(loading('c'), '/a.dat');
      clips.splice(0, 1, inB);
      files.request(inB, '/b.dat');
      expect(files.isAskedFor(inB)).toBe(true);
      await arrive('/a.dat');
      expect(files.hasPreview('c')).toBe(false);
      expect(files.loadingData(inB)).toBeUndefined();
      expect(files.isAskedFor(loading('c'))).toBe(false);
      await arrive('/b.dat');
      expect(files.preview('c')!.data).toHaveLength(2);
      expect(files.loadingData(loading('c'))).toBeUndefined();
      expect(files.loadingDrawnChannels(loading('c'), false)).toBe(1);
      // The first one, back by an undo, is still owed its own file.
      host._fetchPeaks.mockClear();
      files.requestOwed();
      expect(host._fetchPeaks).not.toHaveBeenCalled();
      clips.splice(0, 1, loading('c'));
      files.requestOwed();
      expect(host._fetchPeaks.mock.calls).toEqual([['/a.dat']]);
    });

    it.each(['before', 'after'])(
      'with the same audio and another file, which comes %s the audio: the first counts no longer',
      async (order) => {
        const audio = makeAudioBuffer(1, RATE);
        const { host, files, clips, arrive, awaited } = held([loaded('c', audio)]);
        files.request(loading('c'), '/a.dat');
        expect(awaited()).toEqual([audio]);
        clips.splice(0, 1, loading('c'));
        files.request(loading('c'), '/b.dat');
        if (order === 'before') await arrive('/b.dat');
        clips.splice(0, 1, loaded('c', audio));
        if (order === 'before') {
          expect(files.adopt(loaded('c', audio), audio)).toBe(FILES['/b.dat']);
        } else {
          expect(awaited()).toEqual([audio]);
          await arrive('/b.dat');
          expect(host._peaksFileCountedLate.mock.calls).toEqual([[audio, FILES['/b.dat']]]);
        }
        expect(awaited()).toEqual([]);
        host._peaksFileCountedLate.mockClear();
        await arrive('/a.dat');
        expect(host._peaksFileCountedLate).not.toHaveBeenCalled();
      }
    );

    it('still loading, with the same src: the half of its old audio is still owed the first file', async () => {
      const audio = makeAudioBuffer(1, RATE);
      const { host, files, clips, arrive, awaited } = held([
        loaded('c', audio),
        loaded('half', audio),
      ]);
      files.request(loading('c'), '/a.dat');
      expect(awaited()).toEqual([audio]);
      clips.splice(0, 1, loading('c'));
      files.request(loading('c'), '/b.dat');
      expect(awaited()).toEqual([audio]);
      await arrive('/a.dat');
      expect(host._peaksFileCountedLate.mock.calls).toEqual([[audio, FILES['/a.dat']]]);
      expect(awaited()).toEqual([]);
    });

    it('data that came before the audio is kept for it, not asked for again', async () => {
      const audio = makeAudioBuffer(1, RATE);
      const { host, files, clips, arrive, awaited } = held([loading('c'), loading('d')]);
      files.request(loading('c'), '/a.dat');
      files.request(loading('d'), '/b.dat');
      await arrive('/a.dat');
      clips.splice(0, 1, loaded('c', audio));
      expect(awaited()).toEqual([]);
      files.requestOwed();
      expect(host._fetchPeaks).toHaveBeenCalledTimes(2);
      expect(files.adopt(loaded('c', audio), audio)).toBe(FILES['/a.dat']);
    });
  });

  describe('audio nothing else holds', () => {
    /** Collect what nothing holds, once the running job has ended. */
    async function collectGarbage(): Promise<void> {
      setFlagsFromString('--expose-gc');
      const gc = runInNewContext('gc') as () => void;
      for (let i = 0; i < 3; i++) {
        await new Promise((resolve) => setTimeout(resolve));
        gc();
      }
    }

    /** A file owed to the audio of clip `c`, which `clips` holds; its audio is only watched. */
    function owedToAudio(clips: Clip[]) {
      const { host, files } = hostWith(clips, peaksFile(1));
      let arrive!: () => void;
      host._fetchPeaks.mockImplementation(
        () => new Promise((resolve) => (arrive = () => resolve(peaksFile(1))))
      );
      const audio = new WeakRef(makeAudioBuffer(1, RATE));
      clips.push(loaded('c', audio.deref()!));
      files.request(loading('c'), '/a.dat');
      expect(files.awaitedAudio([{ clips }] as unknown as ClipTrack[]).size).toBe(1);
      return { host, files, audio, arrive: () => arrive() };
    }

    it('is not kept by its file, which is then owed to nothing', async () => {
      const clips: Clip[] = [];
      const { host, files, audio, arrive } = owedToAudio(clips);
      const undoStep = clips.splice(0, 1, loading('other'));
      await collectGarbage();
      expect(audio.deref()).toBeDefined(); // an undo can ask for it
      undoStep.length = 0;
      await collectGarbage();
      expect(audio.deref()).toBeUndefined();

      const tracks = [{ clips }] as unknown as ClipTrack[];
      expect(files.awaitedAudio(tracks).size).toBe(0);
      arrive();
      await new Promise((resolve) => setTimeout(resolve));
      expect(host._peaksFileCountedLate).not.toHaveBeenCalled();
    });

    it('its file is not asked for again, and is let go with the next request', async () => {
      const clips: Clip[] = [];
      const { host, files, audio } = owedToAudio(clips);
      files.interrupt();
      clips.splice(0, 1, loading('c'));
      await collectGarbage();
      expect(audio.deref()).toBeUndefined();

      host._fetchPeaks.mockClear();
      files.requestOwed();
      expect(host._fetchPeaks).not.toHaveBeenCalled();
      files.request(loading('other'), '');
      expect(files['_owed']).toEqual([]);
    });
  });

  it('the audio arriving takes the data over, once', async () => {
    const { files } = hostWith([loading('c')], peaksFile(1));
    await files.request(loading('c'), '/a.dat');
    const stereo = makeAudioBuffer(1, RATE, 2);

    const data = files.adopt(loaded('c', stereo), stereo);

    expect(data?.channels).toBe(1);
    expect(files.loadingData(loading('c'))).toBeUndefined();
    // The preview stays until the clip's own peaks are made.
    expect(files.hasPreview('c')).toBe(true);
    // Adopted once: a later arrival under the id has nothing to move.
    expect(files.adopt(loaded('c', stereo), stereo)).toBeUndefined();
  });

  it('audio decoded at another rate than the file gets its data too', async () => {
    const { files } = hostWith([loading('c')], peaksFile(1));
    await files.request(loading('c'), '/a.dat');
    const other = makeAudioBuffer(1, 44100, 2);

    expect(files.adopt(loaded('c', other), other)?.sample_rate).toBe(RATE);
  });

  it('a file that arrives after the audio counts for the buffer, and the editor cuts again', async () => {
    const buffer = makeAudioBuffer(1, RATE, 2);
    const file = peaksFile(1, 44100);
    const { host, files } = hostWith([loaded('c', buffer)], file);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    await files.request(loading('c'), '/a.dat');

    expect(host._peaksFileCountedLate).toHaveBeenCalledWith(buffer, file);
    expect(files.hasPreview('c')).toBe(false);
  });

  it('a file for a MIDI clip, or a clip no longer there, is not kept', async () => {
    const midi = { id: 'm', start: 0, duration: 1, midiNotes: [] } as unknown as Clip;
    const { host, files } = hostWith([midi], peaksFile(1));

    await files.request(loading('m'), '/a.dat');
    await files.request(loading('gone'), '/a.dat');

    expect(files.loadingDrawnChannels(loading('m'), false)).toBe(1);
    expect(files.hasPreview('m')).toBe(false);
    expect(files.hasPreview('gone')).toBe(false);
    expect(host._peaksFileCountedLate).not.toHaveBeenCalled();
  });

  it('a failed fetch is warned and an aborted one is not; neither keeps anything', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { files } = hostWith([loading('c')], new Error('404'));
    await files.request(loading('c'), '/a.dat');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Failed to load peaks'));

    warn.mockClear();
    const aborted = hostWith([loading('c')], new DOMException('swap', 'AbortError'));
    await aborted.files.request(loading('c'), '/a.dat');
    expect(warn).not.toHaveBeenCalled();
    for (const f of [files, aborted.files]) {
      expect(f.hasPreview('c')).toBe(false);
      expect(f.loadingData(loading('c'))).toBeUndefined();
    }
  });

  it('forget drops the file and the preview of the clips named, and only theirs', async () => {
    const { files } = hostWith([loading('a'), loading('b'), loading('c')], peaksFile(2));
    for (const id of ['a', 'b', 'c']) await files.request(loading(id), '/a.dat');

    files.forget(['a', 'b', 'x']);

    for (const id of ['a', 'b']) {
      expect(files.loadingData(loading(id))).toBeUndefined();
      expect(files.loadingDrawnChannels(loading(id), false)).toBe(1);
      expect(files.hasPreview(id)).toBe(false);
    }
    expect(files.loadingData(loading('c'))).toBeDefined();
    expect(files.hasPreview('c')).toBe(true);
  });

  it('dropPreviews drops only the previews, and draws again only when one was held', async () => {
    const { host, files } = hostWith([loading('a'), loading('b')], peaksFile(2));
    await files.request(loading('a'), '/a.dat');
    await files.request(loading('b'), '/a.dat');

    host.requestUpdate.mockClear();
    files.dropPreviews(['x']);
    expect(host.requestUpdate).not.toHaveBeenCalled();
    files.dropPreviews(['a', 'x']);
    expect(files.hasPreview('a')).toBe(false);
    expect(files.loadingData(loading('a'))).toBeDefined();
    expect(files.hasPreview('b')).toBe(true);
    expect(host.requestUpdate).toHaveBeenCalledTimes(1);
  });

  it('a file for a clip no longer there records nothing', async () => {
    const { host, files } = hostWith([loading('c')], peaksFile(2));

    await files.request(loading('gone'), '/a.dat');

    expect(files.loadingDrawnChannels(loading('gone'), false)).toBe(1);
    expect(files.loadingData(loading('gone'))).toBeUndefined();
    expect(files.hasPreview('gone')).toBe(false);
    expect(host.requestUpdate).not.toHaveBeenCalled();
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
      await files.request(loading('c'), '/a.dat');
      const preview = files.preview('c')!;
      return { length: preview.length, first: preview.data[0][1] };
    }

    it('at a zoom finer than the file it is blank, and the editor is told unless audio peaks are to come', async () => {
      const { host, files } = hostWith([loading('c')], rampFile());
      host.renderSamplesPerPixel = SCALE - 1;
      await files.request(loading('c'), '/a.dat');
      expect(files.preview('c')).toEqual({ length: 0, data: [], bits: 16 });
      expect(host._warnCoarsePeaks).toHaveBeenCalledWith(
        files.loadingData(loading('c')),
        'c',
        true
      );
      host._warnCoarsePeaks.mockClear();
      host.regeneratePeaks = true;
      files.recut();
      expect(host._warnCoarsePeaks).not.toHaveBeenCalled();
      host.renderSamplesPerPixel = SCALE;
      files.recut();
      expect(files.preview('c')!.length).toBe(Math.ceil(RATE / SCALE));
    });

    it('counts the reach of a file at another rate in the samples of the view', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { host, files } = hostWith([loading('c')], peaksFile(1, 44100));
      host.renderSamplesPerPixel = SCALE;
      await files.request(loading('c'), '/a.dat');
      expect(files.preview('c')!.length).toBe(0);
      expect(host._warnCoarsePeaks).toHaveBeenCalledTimes(1);
      host.renderSamplesPerPixel = Math.ceil((SCALE * RATE) / 44100);
      files.recut();
      expect(files.preview('c')!.data).toHaveLength(1);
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
    await files.request(loading('c'), '/a.dat');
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
    const stereo = makeAudioBuffer(1, RATE, 2);
    files.adopt(loaded('c', stereo), stereo);
    host.requestUpdate.mockClear();
    files.recut();
    expect(files.preview('c')).toBe(after);
    expect(host.requestUpdate).not.toHaveBeenCalled();
  });
});
