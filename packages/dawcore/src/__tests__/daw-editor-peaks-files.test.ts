// What `<daw-editor>` asks of its `PeaksFiles`: every way a clip leaves the
// editor takes its file record and its loading preview with it, a loaded clip
// is drawn from its preview until its own peaks are made, and only an audio
// clip with a source fetches its peaks file.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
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
const SCALE = 128;
/** The level of each channel of a peaks file: channel 0 at 100, channel 1 at 300. */
const LEVELS = [100, 300];

/** A peaks file of `seconds` at the context's rate, scale 128. */
function peaksFile(channels: number, seconds = 2): WaveformData {
  const length = Math.ceil((seconds * RATE) / SCALE);
  const data: number[] = [];
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < channels; c++) data.push(-LEVELS[c], LEVELS[c]);
  }
  return WaveformData.create({
    version: 2,
    channels,
    sample_rate: RATE,
    samples_per_pixel: SCALE,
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

  it('asks for nothing after the audio arrived or the clip was removed', async () => {
    const { editor } = await withPendingFetch('<daw-track name="A"></daw-track>');
    const { trackId } = editor.querySelector('daw-track');
    editor.addClip(trackId, CONFIG).catch(() => {});
    await tick(4);
    const { id } = editor.arrangement.getTracks()[0].clips[0];
    expect(editor._peaksFiles.rememberedSrc(id)).toBe('/a.dat');
    editor.removeClip(id);
    expect(editor._peaksFiles.rememberedSrc(id)).toBeUndefined();
    editor._peaksFiles.remember(id, '/a.dat');
    editor._peaksFiles.adopt(id, makeAudioBuffer(2, RATE));
    expect(editor._peaksFiles.rememberedSrc(id)).toBeUndefined();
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
