// #848 PR 2: the editor owns an arrangement from construction and builds its
// engine as soon as it is connected with an adapter.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import {
  createTrack,
  DEFAULT_SAMPLES_PER_PIXEL,
  DEFAULT_ZOOM_LEVELS,
} from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { sampleMidiClip } from './helpers/samples';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  restoreFetch();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

function midiTrack(id: string) {
  const clip = sampleMidiClip({
    startSample: 0,
    durationSamples: 48000,
    offsetSamples: 0,
    sampleRate: 48000,
    midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }],
  });
  return { ...createTrack({ name: id, kind: 'midi', clips: [clip] }), id };
}

describe('daw-editor: the arrangement and the engine', () => {
  it('the editor has an arrangement before it has an adapter', () => {
    const editor = document.createElement('daw-editor') as any;
    expect(editor._arrangement.getTracks()).toEqual([]);
    expect(editor.engine).toBeNull();
  });

  it('setting the adapter on a connected editor builds the engine at once', async () => {
    const editor = await mountEditor({ adapter: null });
    expect(editor.engine).toBeNull();
    const fake = makeFakeAdapter({ sampleRate: 44100 });
    editor.adapter = fake.adapter as any;
    expect(editor.engine).not.toBeNull();
    expect(editor.engine!.getState().sampleRate).toBe(44100);
  });

  it("the engine steps through core's zoom levels, with the editor's own zoom among them", async () => {
    const editor = await mountEditor({ adapter: null });
    editor.adapter = makeFakeAdapter({ sampleRate: 48000 }).adapter as unknown as PlayoutAdapter;
    const atDefault = editor.engine!.getState();
    expect(atDefault.samplesPerPixel).toBe(DEFAULT_SAMPLES_PER_PIXEL);
    expect(atDefault.zoomIndex).toBe(DEFAULT_ZOOM_LEVELS.indexOf(DEFAULT_SAMPLES_PER_PIXEL));
    expect([atDefault.canZoomIn, atDefault.canZoomOut]).toEqual([true, true]);
    editor.engine!.zoomOut();
    expect(editor.engine!.getState().samplesPerPixel).toBe(
      DEFAULT_ZOOM_LEVELS[DEFAULT_ZOOM_LEVELS.indexOf(DEFAULT_SAMPLES_PER_PIXEL) + 1]
    );

    // A zoom that is not one of core's levels is added to them, in order.
    const between = await mountEditor({ adapter: null });
    between.samplesPerPixel = 3000;
    between.adapter = makeFakeAdapter({ sampleRate: 48000 }).adapter as unknown as PlayoutAdapter;
    expect(between.engine!.getState().zoomIndex).toBe(
      DEFAULT_ZOOM_LEVELS.filter((level) => level < 3000).length
    );
  });

  it('an adapter set before connect builds the engine at connect', () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeFakeAdapter().adapter;
    expect(editor.engine).toBeNull();
    document.body.appendChild(editor);
    expect(editor.engine).not.toBeNull();
  });

  it('the engine plays the editor arrangement', async () => {
    const editor = (await mountEditor()) as any;
    editor._arrangement.addTrack(midiTrack('keys'));
    expect(editor.engine.getState().tracks.map((t: { id: string }) => t.id)).toEqual(['keys']);
  });

  it('after a disconnect editor.adapter is null and a fresh adapter builds a new engine on the same arrangement', async () => {
    const first = makeFakeAdapter();
    const editor = (await mountEditor({ adapter: first.adapter })) as any;
    // #994: an app's arrangement.addTrack() is no longer an undo step, so the
    // add asks for one: the history the new engine must find.
    editor._arrangement.addTrack(midiTrack('keys'), { undoable: true });
    const firstEngine = editor.engine;
    editor.remove();
    expect(editor.adapter).toBeNull();
    expect(editor.engine).toBeNull();
    expect(first.adapter.dispose).toHaveBeenCalledTimes(1);

    document.body.appendChild(editor);
    await tick(2);
    const second = makeFakeAdapter();
    editor.adapter = second.adapter;
    expect(editor.engine).not.toBeNull();
    expect(editor.engine).not.toBe(firstEngine);
    expect(editor.engine.getState().tracks.map((t: { id: string }) => t.id)).toEqual(['keys']);
    expect(editor.engine.canUndo).toBe(true);
  });

  it('a new engine starts at the cursor the editor shows, so Play and Stop use it (#1120)', async () => {
    const first = makeFakeAdapter();
    const editor = (await mountEditor({ adapter: first.adapter })) as any;
    editor.seekTo(5);
    expect(editor.currentTime).toBe(5);

    // The editor leaves the document and comes back with a fresh adapter: the
    // arrangement and the cursor are kept, and a new engine is built.
    editor.remove();
    document.body.appendChild(editor);
    await tick(2);
    const second = makeFakeAdapter();
    editor.adapter = second.adapter;

    expect(editor.currentTime).toBe(5);
    expect(editor.engine.getCurrentTime()).toBe(5);
    await editor.play();
    expect(second.adapter.play).toHaveBeenCalledWith(5, undefined);
    editor.stop();
    expect(second.adapter.seek).toHaveBeenLastCalledWith(5);
  });

  it('an engine whose dispose throws is still let go of: the disconnect warns and a fresh adapter builds a new engine (#934)', async () => {
    const first = makeFakeAdapter();
    // engine.dispose() finishes its teardown and then throws this.
    first.adapter.onPlaybackEnded = vi.fn((callback: unknown) => {
      if (callback === null) throw new Error('adapter refused the detach');
    });
    const editor = await mountEditor({ adapter: first.adapter });
    const firstEngine = editor.engine;
    expect(firstEngine).not.toBeNull();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    editor.remove();

    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(messages).toContainEqual(expect.stringContaining('adapter refused the detach'));
    expect(editor.engine).toBeNull();
    expect(editor.adapter).toBeNull();
    // The consumer's adapter was disposed all the same.
    expect(first.adapter.dispose).toHaveBeenCalledTimes(1);

    document.body.appendChild(editor);
    await tick(2);
    const second = makeFakeAdapter({ sampleRate: 44100 });
    editor.adapter = second.adapter as unknown as PlayoutAdapter;
    expect(editor.engine).not.toBeNull();
    expect(editor.engine).not.toBe(firstEngine);
    expect(editor.engine!.getState().sampleRate).toBe(44100);
  });

  it('sampleRate is the adapter context rate', async () => {
    const editor = await mountEditor({ adapter: makeFakeAdapter({ sampleRate: 44100 }).adapter });
    expect(editor.sampleRate).toBe(44100);
    expect((editor as any).effectiveSampleRate).toBe(44100);
  });

  it('_ensureEngine rejects without an adapter', async () => {
    const editor = (await mountEditor({ adapter: null })) as any;
    await expect(editor._ensureEngine()).rejects.toThrow('No PlayoutAdapter set');
  });
});

describe('daw-editor: a reparented editor keeps its arrangement (#848)', () => {
  it('moving the editor keeps its tracks, their mix and history; a fresh adapter plays them; nothing is fetched again', async () => {
    const fetchStub = stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = (await mountEditor({
      html:
        '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip></daw-track>' +
        '<daw-track name="B"><daw-audio-clip src="/b.wav" duration="1"></daw-audio-clip></daw-track>',
      before: (e) => stubPeakPipeline(e),
    })) as any;
    await settle(editor);
    const [a] = editor._arrangement.getTracks().map((t: { id: string }) => t.id);
    editor._arrangement.setTrackVolume(a, 0.5);
    expect(fetchStub).toHaveBeenCalledTimes(2);

    const other = document.createElement('div');
    document.body.appendChild(other);
    other.appendChild(editor);
    await tick(2);
    expect(editor.adapter).toBeNull();
    expect(editor.tracks.map((t: { name: string }) => t.name)).toEqual(['A', 'B']);
    expect(editor.shadowRoot.querySelectorAll('.track-row')).toHaveLength(2);

    const fresh = makeFakeAdapter();
    editor.adapter = fresh.adapter;
    await tick(2);
    expect(editor.engine.getState().tracks.map((t: { name: string }) => t.name)).toEqual([
      'A',
      'B',
    ]);
    expect(editor.engine.canUndo).toBe(true);
    expect(editor.tracks[0].volume).toBe(0.5);
    expect(fetchStub).toHaveBeenCalledTimes(2);
    expect(fresh.adapter.setTracks).toHaveBeenCalledTimes(1);
  });
});
