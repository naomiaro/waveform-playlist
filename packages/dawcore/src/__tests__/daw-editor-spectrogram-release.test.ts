// The orchestrator holds the audio of exactly the clips on spectrogram tracks,
// each registered with its track and the part of its buffer it plays (#1003).
// A clip's audio leaves once, whichever way the clip goes: an `updateTrack` or
// a `setTracks` without it, a move to a track that draws no spectrogram, an
// `updateTrack` that takes its buffer away, `editor.removeClip` and
// `editor.removeTrack`. A move between tracks, a trim and a split send no audio. The
// orchestrator keeps a record here (`helpers/stand-in-orchestrator.ts`).
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { ClipRegistration, SpectrogramTrackSettings } from '@dawcore/spectrogram';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import {
  appendTrackElement,
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { resetOrchestratorRecord } from './helpers/stand-in-orchestrator';

const orchestrator = vi.hoisted(() => ({
  held: new Map<string, ClipRegistration>(),
  registered: [] as string[],
  released: [] as string[],
  unknown: [] as string[],
  settings: new Map<string, SpectrogramTrackSettings>(),
}));

vi.mock('@dawcore/spectrogram', async (importActual) =>
  (await import('./helpers/stand-in-orchestrator')).withStandInOrchestrator(
    await importActual<typeof import('@dawcore/spectrogram')>(),
    orchestrator
  )
);

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
});

beforeEach(() => {
  resetOrchestratorRecord(orchestrator);
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

/** What the orchestrator holds: each clip with the track and part it was registered with. */
function heldParts() {
  return Object.fromEntries(
    [...orchestrator.held].map(([id, r]) => [id, [r.trackId, r.offsetSamples, r.durationSamples]])
  );
}

/** How a track is drawn, as `editor.tracks` lists it. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const modeOf = (editor: any, id: string) =>
  editor.tracks.find((t: { trackId: string }) => t.trackId === id)?.renderMode;

const clipOf = (id: string, start: number) => ({
  id,
  start,
  offset: 0,
  duration: 1,
  sourceDuration: 1,
  gain: 1,
  name: id,
  audioBuffer: makeAudioBuffer(1, 48000),
});

/** A spectrogram track and a waveform track, loaded, then given clips A and B. */
async function twoTracks(spec: string, wave: string) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch({ '/a.opus': 'ok', '/b.opus': 'ok' });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: (e) => {
      stubPeakPipeline(e);
    },
  });
  await appendTrackElement(editor, { renderMode: 'spectrogram', clips: [{ src: '/a.opus' }] });
  await appendTrackElement(editor, { renderMode: 'waveform', clips: [{ src: '/b.opus' }] });
  await settle(editor);
  const unloaded = () =>
    editor._arrangement
      .getTracks()
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      .some((t: any) => t.clips.some((c: any) => !c.audioBuffer));
  for (let i = 0; i < 50 && unloaded(); i++) await tick();
  const [t1, t2] = editor._arrangement.getTracks();
  expect(modeOf(editor, t1.id)).toBe('spectrogram');
  expect(modeOf(editor, t2.id)).toBe('waveform');
  const A = clipOf('A', 0);
  const B = clipOf('B', 5);
  const on = (ids: string) => [A, B].filter((c) => ids.includes(c.id));
  editor._arrangement.setTracks([
    { ...t1, clips: on(spec) },
    { ...t2, clips: on(wave) },
  ]);
  await settle(editor);
  orchestrator.registered.length = 0;
  orchestrator.released.length = 0;
  return { editor, t1, t2, A, B };
}

async function drawnSpectrogramClip() {
  const fake = makeFakeAdapter();
  stubFetch({ '/a.opus': 'ok' });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      stubPeakPipeline(e);
    },
  });
  await appendTrackElement(editor, { renderMode: 'spectrogram', clips: [{ src: '/a.opus' }] });
  await settle(editor);
  const loaded = () => editor._arrangement.getTracks()[0]?.clips[0];
  for (let i = 0; i < 50 && !(loaded() && editor._clipSources.has(loaded().id)); i++) {
    await tick();
  }
  const [track] = editor._arrangement.getTracks();
  const [clip] = track.clips;
  // Fixture guard: the clip's audio is held.
  expect([...orchestrator.held.keys()]).toEqual([clip.id]);
  orchestrator.registered.length = 0;
  return { editor, track, clip };
}

describe('<daw-editor>: a clip that changes track or part', () => {
  it('a clip moved off the spectrogram track is released', async () => {
    const { editor, t1, t2, A, B } = await twoTracks('A', 'B');
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000] });

    editor._arrangement.setTracks([
      { ...t1, clips: [] },
      { ...t2, clips: [B, A] },
    ]);
    await settle(editor);

    expect(heldParts()).toEqual({});
    expect(orchestrator.released).toEqual(['A']);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a clip moved onto the spectrogram track is registered there', async () => {
    const { editor, t1, t2, A, B } = await twoTracks('', 'AB');
    expect(heldParts()).toEqual({});

    editor._arrangement.setTracks([
      { ...t1, clips: [B] },
      { ...t2, clips: [A] },
    ]);
    await settle(editor);

    expect(heldParts()).toEqual({ B: [t1.id, 0, 48000] });
    expect(orchestrator.registered).toEqual(['B']);
  });

  it('a move by two updateTracks, and its undo', async () => {
    const { editor, t1, t2, A } = await twoTracks('', 'A');

    editor._arrangement.updateTrack(t2.id, (x: typeof t2) => ({ ...x, clips: [] }));
    editor._arrangement.updateTrack(t1.id, (x: typeof t1) => ({ ...x, clips: [A] }));
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000] });

    editor._arrangement.undo();
    await settle(editor);
    expect(heldParts()).toEqual({});
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a clip moved between two spectrogram tracks is registered with its new track', async () => {
    const { editor, t2, A } = await twoTracks('A', '');
    const trackEls = editor.querySelectorAll('daw-track');
    trackEls[1].renderMode = 'spectrogram';
    await settle(editor);
    expect(modeOf(editor, t2.id)).toBe('spectrogram');

    editor._arrangement.setTracks([
      { ...editor._arrangement.getTracks()[0], clips: [] },
      { ...editor._arrangement.getTracks()[1], clips: [A] },
    ]);
    await settle(editor);

    expect(heldParts()).toEqual({ A: [t2.id, 0, 48000] });
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a clip replaced by one with another id on its audio sends no audio', async () => {
    const { editor, t1, A } = await twoTracks('A', 'B');
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    editor._arrangement.updateTrack(t1.id, (t: any) => ({ ...t, clips: [{ ...A, id: 'C' }] }));
    await settle(editor);
    expect(Object.keys(heldParts())).toEqual(['C']);
    expect(orchestrator.registered).toEqual([]);
    expect(orchestrator.released).toEqual(['A']);
  });

  it('a trim, a slip and a split give the part the clip plays, without its audio again', async () => {
    const { editor, t1, A } = await twoTracks('A', '');
    orchestrator.registered.length = 0;

    // A trim of the end: the duration alone changes.
    editor._arrangement.updateTrack(t1.id, (x: typeof t1) => ({
      ...x,
      clips: [{ ...A, duration: 0.5 }],
    }));
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 0, 24000] });

    // A slip: the offset alone changes.
    editor._arrangement.updateTrack(t1.id, (x: typeof t1) => ({
      ...x,
      clips: [{ ...A, offset: 0.25, duration: 0.5, start: 0.25 }],
    }));
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 12000, 24000] });

    editor._arrangement.updateTrack(t1.id, (x: typeof t1) => ({
      ...x,
      clips: [
        { ...A, offset: 0.25, duration: 0.25, start: 0.25 },
        { ...A, id: 'A2', offset: 0.5, duration: 0.25, start: 0.5 },
      ],
    }));
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 12000, 12000], A2: [t1.id, 24000, 12000] });
    // The half is of audio the worker has.
    expect(orchestrator.registered).toEqual([]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('switching a track out of spectrogram mode and back releases and registers its clips', async () => {
    const { editor, t1 } = await twoTracks('A', 'B');
    const trackEls = editor.querySelectorAll('daw-track');

    trackEls[0].renderMode = 'waveform';
    await settle(editor);
    expect(heldParts()).toEqual({});
    expect(editor._spectrogramController).toBeNull(); // no spectrogram track left
    trackEls[1].renderMode = 'spectrogram';
    trackEls[0].renderMode = 'spectrogram';
    await settle(editor);

    expect(Object.keys(heldParts()).sort()).toEqual(['A', 'B']);
    expect(heldParts().A).toEqual([t1.id, 0, 48000]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('editor.updateTrack switching the render mode registers and releases, as the element does', async () => {
    const { editor, t1, t2 } = await twoTracks('A', 'B');

    editor.updateTrack(t2.id, { renderMode: 'spectrogram' });
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000], B: [t2.id, 0, 48000] });

    editor.updateTrack(t1.id, { renderMode: 'waveform' });
    editor.updateTrack(t2.id, { renderMode: 'waveform' });
    await settle(editor);
    expect(heldParts()).toEqual({});
    expect(editor._spectrogramController).toBeNull();
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a render mode is an undo step: what is drawn and held follows Undo and Redo', async () => {
    const { editor, t1, t2 } = await twoTracks('A', 'B');
    editor.updateTrack(t2.id, { renderMode: 'spectrogram' });
    await settle(editor);
    editor._arrangement.undo();
    await settle(editor);
    expect(modeOf(editor, t2.id)).toBe('waveform');
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000] });
    editor._arrangement.redo();
    await settle(editor);
    expect(modeOf(editor, t2.id)).toBe('spectrogram');
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000], B: [t2.id, 0, 48000] });
    expect(orchestrator.unknown).toEqual([]);
  });

  it('the last spectrogram undone and redone in one task keeps the canvases it is drawn on', async () => {
    const { editor, t1 } = await twoTracks('A', 'B');
    const controller = editor._spectrogramController;
    editor.updateTrack(t1.id, { renderMode: 'waveform' });
    editor._arrangement.undo();
    await settle(editor);
    expect(editor._spectrogramController).toBe(controller);
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000] });

    editor.updateTrack(t1.id, { renderMode: 'waveform' });
    await settle(editor);
    expect(editor._spectrogramController).toBeNull();
  });

  it('an arrangement handed in is drawn with the render mode and the settings of its tracks', async () => {
    const { editor, t1 } = await twoTracks('A', 'B');
    const track = (id: string, more: object) => ({
      ...createTrack({ name: id, clips: [clipOf('clip-' + id, 0)] }),
      ...more,
      id,
    });
    const tracks = [
      track('s', {
        renderMode: 'spectrogram',
        spectrogramConfig: { fftSize: 512 },
        spectrogramColorMap: 'magma',
      }),
      track('w', {}),
      track('b', { renderMode: 'both' }),
    ];
    vi.mocked(console.warn).mockClear();
    editor.arrangement = createArrangement({ tracks });
    await settle(editor);
    const told = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
    expect(told).toEqual([expect.stringContaining('render-mode="both"')]);
    expect(editor.tracks.map((t: { renderMode: string }) => t.renderMode)).toEqual([
      'spectrogram',
      'waveform',
      'spectrogram',
    ]);
    expect(editor.tracks[0]).toMatchObject({
      spectrogramConfig: { fftSize: 512 },
      spectrogramColorMap: 'magma',
    });
    expect(Object.keys(heldParts()).sort()).toEqual(['clip-b', 'clip-s']);
    expect(Object.fromEntries(orchestrator.settings)).toEqual({
      s: { config: { fftSize: 512 }, colorMap: 'magma' },
    });
    // Kept as it is for another editor that draws both.
    expect(editor.arrangement.getTracks()[2].renderMode).toBe('both');

    editor.arrangement = null;
    await settle(editor);
    expect(heldParts()).toEqual({ A: [t1.id, 0, 48000] });
    expect(Object.fromEntries(orchestrator.settings)).toEqual({});
  });

  it("an arrangement handed in with 'both' on a MIDI track gives no warning: it is a piano roll", async () => {
    const { editor } = await twoTracks('A', 'B');
    const midi = { ...createTrack({ name: 'M', kind: 'midi' }), renderMode: 'both' as const };
    vi.mocked(console.warn).mockClear();
    editor.arrangement = createArrangement({ tracks: [midi] });
    await settle(editor);
    expect(vi.mocked(console.warn).mock.calls).toEqual([]);
    expect(editor.tracks[0].renderMode).toBe('waveform');
  });

  it('the settings of a track without an element come back with an Undo of removeTrack()', async () => {
    const { editor } = await twoTracks('A', 'B');
    const own = {
      renderMode: 'spectrogram',
      spectrogramConfig: { fftSize: 256 },
      spectrogramColorMap: 'magma',
    };
    const id = await editor.addTrack({ ...own, clips: [{ src: '/a.opus', start: 9 }] });
    editor.removeTrack(id);
    await settle(editor);
    expect(orchestrator.settings.has(id)).toBe(false);
    editor._arrangement.undo();
    await settle(editor);
    expect(editor.tracks[2]).toMatchObject({ trackId: id, ...own });
    expect(orchestrator.settings.get(id)).toEqual({ config: { fftSize: 256 }, colorMap: 'magma' });

    // Another track of that id has settings of its own: none.
    editor._arrangement.removeTrack(id);
    editor._arrangement.addTrack({ ...createTrack({ name: 'new' }), id });
    await settle(editor);
    expect(editor.tracks[2]).toMatchObject({ renderMode: 'waveform', spectrogramConfig: null });
    expect(orchestrator.settings.has(id)).toBe(false);
  });

  it('one updateTrack is one undo step for all three, and none when nothing is drawn otherwise', async () => {
    const { editor, t2 } = await twoTracks('A', 'B');
    const own = {
      renderMode: 'spectrogram',
      spectrogramConfig: { fftSize: 256 },
      spectrogramColorMap: 'magma',
    };
    editor.updateTrack(t2.id, own);
    const tracks = editor._arrangement.getTracks();
    editor.updateTrack(t2.id, { ...own, spectrogramConfig: { fftSize: 256 } });
    expect(editor._arrangement.getTracks()).toBe(tracks);
    editor._arrangement.undo();
    expect(editor.tracks[1]).toMatchObject({
      renderMode: 'waveform',
      spectrogramConfig: null,
      spectrogramColorMap: null,
    });
  });

  it('the properties of a <daw-track> are live: read from the arrangement, an undo step each', async () => {
    const { editor, t1, t2 } = await twoTracks('A', 'B');
    const [first, second] = editor.querySelectorAll('daw-track');
    editor.updateTrack(t1.id, {
      spectrogramConfig: { fftSize: 256 },
      spectrogramColorMap: 'magma',
    });
    expect(first.spectrogramConfig).toEqual({ fftSize: 256 });
    expect(first.spectrogramColorMap).toBe('magma');
    editor.updateTrack(t2.id, { renderMode: 'spectrogram' });
    expect(second.renderMode).toBe('spectrogram');
    expect(second.getAttribute('render-mode')).toBe('waveform');

    second.spectrogramConfig = { fftSize: 1024 };
    expect(editor.tracks[1].spectrogramConfig).toEqual({ fftSize: 1024 });
    second.renderMode = 'waveform';
    editor._arrangement.undo();
    expect([second.renderMode, second.spectrogramConfig]).toEqual([
      'spectrogram',
      { fftSize: 1024 },
    ]);
    editor._arrangement.undo();
    expect([second.renderMode, second.spectrogramConfig]).toEqual(['spectrogram', null]);

    // `undefined` from plain JavaScript is no settings, as null.
    first.spectrogramConfig = undefined;
    first.spectrogramColorMap = undefined;
    expect([first.spectrogramConfig, first.spectrogramColorMap]).toEqual([null, null]);
    expect(editor.tracks[0]).toMatchObject({ spectrogramConfig: null, spectrogramColorMap: null });
  });

  it('a set on a <daw-track> while an arrangement handed in is played warns and changes nothing', async () => {
    const { editor } = await twoTracks('A', 'B');
    const handed = createArrangement({ tracks: [createTrack({ name: 'App' })] });
    editor.arrangement = handed;
    await settle(editor);
    const el = editor.querySelector('daw-track');
    const warn = vi.mocked(console.warn);
    warn.mockClear();
    el.renderMode = 'waveform';
    el.spectrogramConfig = { fftSize: 256 };
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([
      expect.stringMatching(/renderMode = waveform changes nothing/),
      expect.stringMatching(/spectrogramConfig = a value of type object changes nothing/),
    ]);
    expect(handed.canUndo).toBe(false);
    editor.arrangement = null;
    await settle(editor);
    expect(el.renderMode).toBe('spectrogram');
    expect(el.spectrogramConfig).toBeNull();
  });

  it('an editor out of the page asks nothing of the spectrogram, and draws once it is in', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = document.createElement('daw-editor');
    stubPeakPipeline(editor);
    const track = createTrack({ name: 'S', clips: [clipOf('S', 0)] });
    editor.arrangement = createArrangement({ tracks: [{ ...track, renderMode: 'spectrogram' }] });
    expect(orchestrator.registered).toEqual([]);
    expect(editor._spectrogramController).toBeNull();
    document.body.appendChild(editor);
    await settle(editor);
    expect(orchestrator.registered).toEqual(['S']);
  });

  it('a controller that is let go leaves nothing on the editor', async () => {
    const { editor, t1 } = await twoTracks('A', 'B');
    const added = vi.spyOn(editor, 'addController');
    const removed = vi.spyOn(editor, 'removeController');
    for (let i = 0; i < 3; i++) {
      const controller = editor._spectrogramController;
      const ended = vi.spyOn(controller, 'hostDisconnected');
      editor.updateTrack(t1.id, { renderMode: 'waveform' });
      await settle(editor);
      expect(removed).toHaveBeenLastCalledWith(controller);
      expect(ended).toHaveBeenCalledTimes(1);
      editor.updateTrack(t1.id, { renderMode: 'spectrogram' });
      await settle(editor);
    }
    expect(added).toHaveBeenCalledTimes(3);
    expect(removed).toHaveBeenCalledTimes(3);
  });

  it('an adapter that throws on the change is reported, and the change stands', async () => {
    const { editor, t2 } = await twoTracks('A', 'B');
    const heard: string[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => heard.push(e.detail.operation));
    const boom = () => {
      throw new Error('boom');
    };
    // After a change it threw on, the engine sends every track with the next.
    for (const call of ['setTracks', 'addTrack', 'removeTrack', 'updateTrack']) {
      if (editor.adapter[call]) vi.spyOn(editor.adapter, call).mockImplementation(boom);
    }
    expect(() => editor._arrangement.moveClip('B', 1)).toThrow('boom');
    await settle(editor);
    heard.length = 0;
    expect(() => editor.updateTrack(t2.id, { renderMode: 'spectrogram' })).not.toThrow();
    expect(heard).toEqual(['adapter']);
    expect(modeOf(editor, t2.id)).toBe('spectrogram');
  });

  it('a change makes no call on the audio engine', async () => {
    const { editor, t2 } = await twoTracks('A', 'B');
    const update = vi.spyOn(editor.adapter, 'updateTrack').mockClear();
    const set = vi.spyOn(editor.adapter, 'setTracks').mockClear();
    editor.updateTrack(t2.id, { renderMode: 'spectrogram', spectrogramColorMap: 'magma' });
    editor._arrangement.undo();
    await settle(editor);
    expect(update).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("updateTrack({ renderMode: 'both' }) on a track waiting to enter draws it as a spectrogram", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.opus': 'ok' });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: makeFakeAdapter().adapter,
      before: (e) => {
        stubPeakPipeline(e);
      },
    });
    const before = new Set(editor._pending.keys());
    const entered = editor.addTrack({ clips: [{ src: '/a.opus' }] });
    const [id] = [...editor._pending.keys()].filter((k: string) => !before.has(k));
    expect(id, 'fixture: the track is waiting to enter').toBeDefined();

    editor.updateTrack(id, { renderMode: 'both' });
    await entered;
    await settle(editor);
    for (let i = 0; i < 50 && orchestrator.held.size === 0; i++) await tick();

    expect(modeOf(editor, id)).toBe('spectrogram');
    expect(Object.values(heldParts()).map((part) => part[0])).toEqual([id]);
  });

  describe("render-mode 'both': drawn as a spectrogram on an audio track, with one warning that says so", () => {
    const bothWarnings = (warn: { mock: { calls: unknown[][] } }) =>
      warn.mock.calls.filter((c) => String(c[0]).includes('render-mode="both"'));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const mounted = async (): Promise<any> => {
      stubFetch({ '/a.opus': 'ok' });
      return mountEditor({
        adapter: makeFakeAdapter().adapter,
        before: (e) => {
          stubPeakPipeline(e);
        },
      });
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const newPendingId = (editor: any, before: Set<string>): string =>
      [...editor._pending.keys()].filter((k: string) => !before.has(k))[0];

    it("addTrack({ renderMode: 'both' }) on an audio track", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const id = await editor.addTrack({ renderMode: 'both', clips: [{ src: '/a.opus' }] });
      await settle(editor);
      for (let i = 0; i < 50 && orchestrator.held.size === 0; i++) await tick();
      expect(modeOf(editor, id)).toBe('spectrogram');
      expect(Object.values(heldParts()).map((part) => part[0])).toEqual([id]);
      expect(bothWarnings(warn)).toHaveLength(1);
    });

    describe("a track's spectrogram settings reach the orchestrator, by track", () => {
      type Editor = Awaited<ReturnType<typeof mounted>>;
      const clips = [{ src: '/a.opus' }];
      const settings = () => Object.fromEntries(orchestrator.settings);
      const loaded = async (editor: Editor, tracks = 1) => {
        await settle(editor);
        for (let i = 0; i < 50 && orchestrator.held.size < tracks; i++) await tick();
        await editor.updateComplete;
      };
      const own = {
        spectrogramConfig: { fftSize: 256 },
        spectrogramColorMap: 'magma',
      } as const;
      const told = { config: own.spectrogramConfig, colorMap: 'magma' };
      const element = (props: object) =>
        Object.assign(document.createElement('daw-track'), { src: '/a.opus' }, props);

      it('addTrack: before the first spectrogram is drawn, and after', async () => {
        const editor = await mounted();
        const first = await editor.addTrack({ renderMode: 'spectrogram', ...own, clips });
        await loaded(editor);
        expect(settings()).toEqual({ [first]: told });
        const config = { fftSize: 1024 } as const;
        const second = await editor.addTrack({
          renderMode: 'spectrogram',
          spectrogramConfig: config,
          clips,
        });
        const plain = await editor.addTrack({ renderMode: 'spectrogram', clips });
        await loaded(editor, 3);
        expect(settings()).toEqual({ [first]: told, [second]: { config, colorMap: null } });
        expect(settings()).not.toHaveProperty(plain);
      });

      it('updateTrack, with null taking each away, and a removed track', async () => {
        const editor = await mounted();
        const id = await editor.addTrack({ renderMode: 'spectrogram', clips });
        await loaded(editor);
        editor.updateTrack(id, own);
        await editor.updateComplete;
        expect(settings()).toEqual({ [id]: told });
        expect(editor.tracks[0]).toMatchObject(own);
        editor.updateTrack(id, { spectrogramConfig: null });
        await editor.updateComplete;
        expect(settings()).toEqual({ [id]: { config: null, colorMap: 'magma' } });
        const other = await editor.addTrack({ renderMode: 'spectrogram', ...own, clips });
        await loaded(editor, 2);
        editor.removeTrack(id);
        await editor.updateComplete;
        expect(settings()).toEqual({ [other]: told });
        editor.updateTrack(other, { spectrogramConfig: null, spectrogramColorMap: null });
        await editor.updateComplete;
        expect(settings()).toEqual({});
      });

      it('the settings first, and the editor removed and put back', async () => {
        const editor = await mounted();
        const id = await editor.addTrack({ clips });
        await settle(editor);
        editor.updateTrack(id, own);
        editor.updateTrack(id, { renderMode: 'spectrogram' });
        await loaded(editor);
        expect(settings()).toEqual({ [id]: told });
        const page = editor.parentNode;
        editor.remove();
        await tick(3);
        expect(settings()).toEqual({});
        page.append(editor);
        await loaded(editor);
        editor._ensureSpectrogramController().registerCanvas({});
        expect(settings()).toEqual({ [id]: told });
      });

      it('a <daw-track> given them before it enters', async () => {
        const editor = await mounted();
        const track = element({ renderMode: 'spectrogram', ...own });
        editor.append(track);
        await loaded(editor);
        expect(settings()).toEqual({ [track.trackId]: told });
      });

      it('a <daw-track> given them after it entered, one at a time', async () => {
        const editor = await mounted();
        const track = element({ renderMode: 'spectrogram' });
        editor.append(track);
        await loaded(editor);
        track.spectrogramColorMap = 'magma';
        await track.updateComplete;
        await editor.updateComplete;
        expect(settings()).toEqual({ [track.trackId]: { config: null, colorMap: 'magma' } });
        track.spectrogramConfig = own.spectrogramConfig;
        await track.updateComplete;
        await editor.updateComplete;
        expect(settings()).toEqual({ [track.trackId]: told });
      });

      it('updateTrack on a track waiting to enter, with and without an element', async () => {
        stubFetch({ '/a.opus': 'ok' });
        const editor: Editor = await mountEditor({ adapter: null, before: stubPeakPipeline });
        const entered = editor.addTrack({ renderMode: 'spectrogram', clips });
        const id = newPendingId(editor, new Set());
        const track = element({ renderMode: 'spectrogram' });
        editor.append(track);
        for (let i = 0; i < 20 && !editor._pending.has(track.trackId); i++) await tick();
        expect([...editor._pending.keys()], 'fixture: both wait').toEqual([id, track.trackId]);
        editor.updateTrack(id, own);
        editor.updateTrack(track.trackId, own);
        expect(track.spectrogramColorMap).toBe('magma');
        editor.adapter = makeFakeAdapter().adapter;
        await entered;
        await loaded(editor, 2);
        expect(settings()).toEqual({ [id]: told, [track.trackId]: told });
      });
    });

    it("addTrack({ kind: 'midi', renderMode: 'both' }) is drawn as its piano roll, with no fallback warning", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const id = await editor.addTrack({ kind: 'midi', renderMode: 'both', midi: { notes: [] } });
      await settle(editor);
      expect(modeOf(editor, id)).toBe('waveform');
      expect(bothWarnings(warn)).toEqual([]);
    });

    it("updateTrack({ renderMode: 'both' }) on a MIDI track waiting to enter: no fallback warning", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const before = new Set<string>(editor._pending.keys());
      const entered = editor.addTrack({ kind: 'midi', midi: { notes: [] } });
      const id = newPendingId(editor, before);
      expect(id, 'fixture: the track is waiting to enter').toBeDefined();
      editor.updateTrack(id, { renderMode: 'both' });
      await entered;
      await settle(editor);
      expect(modeOf(editor, id)).toBe('waveform');
      expect(bothWarnings(warn)).toEqual([]);
    });

    it.each([
      ['kind first', '<daw-track kind="midi" render-mode="both"></daw-track>'],
      ['render-mode first', '<daw-track render-mode="both" kind="midi"></daw-track>'],
    ])(
      'a MIDI <daw-track render-mode="both"> (%s) keeps \'both\', is drawn as its piano roll, and does not warn',
      async (_order, html) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const editor = await mounted();
        editor.insertAdjacentHTML('beforeend', html);
        const trackEl = editor.querySelector('daw-track');
        await settle(editor);
        expect(editor._isEntered(trackEl.trackId), 'fixture: the track entered').toBe(true);
        expect(trackEl.renderMode).toBe('both');
        expect(modeOf(editor, trackEl.trackId)).toBe('waveform');
        expect(bothWarnings(warn)).toEqual([]);
      }
    );

    it('an audio <daw-track render-mode="both"> keeps \'both\', is drawn as a spectrogram, and warns once, when it enters', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      stubFetch({ '/a.opus': 'ok' });
      // No adapter yet: the track waits, and listings read its element.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const editor: any = await mountEditor({
        adapter: null,
        before: (e) => {
          stubPeakPipeline(e);
        },
      });
      editor.insertAdjacentHTML(
        'beforeend',
        '<daw-track render-mode="both"><daw-audio-clip src="/a.opus"></daw-audio-clip></daw-track>'
      );
      const trackEl = editor.querySelector('daw-track');
      await settle(editor);
      expect(editor._pending.has(trackEl.trackId), 'fixture: the track is waiting').toBe(true);
      for (let i = 0; i < 3; i++) expect(editor.tracks[0].renderMode).toBe('spectrogram');
      expect(bothWarnings(warn)).toEqual([]);

      editor.adapter = makeFakeAdapter().adapter;
      await settle(editor);
      for (let i = 0; i < 50 && orchestrator.held.size === 0; i++) await tick();
      expect(trackEl.renderMode).toBe('both');
      expect(modeOf(editor, trackEl.trackId)).toBe('spectrogram');
      expect(Object.values(heldParts()).map((part) => part[0])).toEqual([trackEl.trackId]);
      for (let i = 0; i < 3; i++) void editor.tracks;
      editor.requestUpdate();
      trackEl.volume = 0.5; // an unrelated change of the element
      await settle(editor);
      expect(bothWarnings(warn)).toHaveLength(1);
    });

    it("an entered audio <daw-track> set to 'both' is drawn as a spectrogram and warns once", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const trackEl = await appendTrackElement(editor, { clips: [{ src: '/a.opus' }] });
      await settle(editor);
      expect(modeOf(editor, trackEl.trackId)).toBe('waveform');
      trackEl.renderMode = 'both';
      await settle(editor);
      for (let i = 0; i < 50 && orchestrator.held.size === 0; i++) await tick();
      expect(trackEl.renderMode).toBe('both');
      expect(modeOf(editor, trackEl.trackId)).toBe('spectrogram');
      expect(Object.values(heldParts()).map((part) => part[0])).toEqual([trackEl.trackId]);
      void editor.tracks;
      await settle(editor);
      expect(bothWarnings(warn)).toHaveLength(1);
    });

    it("a track drawn as 'both' already gives no second warning when its settings change", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const id = await editor.addTrack({ renderMode: 'both', clips: [{ src: '/a.opus' }] });
      editor.updateTrack(id, { spectrogramConfig: { fftSize: 256 } });
      expect(editor.tracks.at(-1).spectrogramConfig).toEqual({ fftSize: 256 });
      expect(bothWarnings(warn)).toHaveLength(1);
    });

    it("updateTrack({ renderMode: 'both' }) on an entered MIDI track: no fallback warning", async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await mounted();
      const id = await editor.addTrack({ kind: 'midi', midi: { notes: [] } });
      await settle(editor);
      editor.updateTrack(id, { renderMode: 'both' });
      expect(modeOf(editor, id)).toBe('waveform');
      expect(bothWarnings(warn)).toEqual([]);
    });
  });

  it('a <daw-audio-clip> moved into the waveform track is released, and its undo registers it again', async () => {
    const { editor } = await drawnSpectrogramClip();
    await appendTrackElement(editor, { renderMode: 'waveform' });
    await settle(editor);
    const [specEl, waveEl] = editor.querySelectorAll('daw-track');
    const clipEl = specEl.querySelector('daw-audio-clip');
    const clipId = editor._arrangement.getTracks()[0].clips[0].id;

    waveEl.appendChild(clipEl);
    await settle(editor);
    expect(editor._arrangement.getTracks()[1].clips.map((c: { id: string }) => c.id)).toEqual([
      clipId,
    ]);
    expect(heldParts()).toEqual({});

    editor._arrangement.undo();
    await settle(editor);
    expect(Object.keys(heldParts())).toEqual([clipId]);
    expect(orchestrator.unknown).toEqual([]);
  });
});

describe('<daw-editor>: the spectrogram audio over a swap and a reconnect', () => {
  it('an arrangement swap keeps what the orchestrator holds', async () => {
    const { editor } = await drawnSpectrogramClip();
    // An arrangement of the app with the clip under new ids (one that shares
    // the own arrangement's ids is refused), drawn; then another with its ids.
    const first = createArrangement({
      tracks: editor._arrangement.getTracks().map((t: { clips: object[] }) => ({
        ...t,
        id: 'app-track',
        clips: t.clips.map((c) => ({ ...c, id: 'app-clip' })),
      })),
    });
    editor.arrangement = first;
    // Its track has no extras of the page's: drawn as a spectrogram too.
    editor.updateTrack('app-track', { renderMode: 'spectrogram' });
    await settle(editor);
    await tick(5);
    // Fixture guard: the app's clip is held.
    expect(orchestrator.held.has('app-clip')).toBe(true);
    orchestrator.registered.length = 0;
    orchestrator.released.length = 0;

    editor.arrangement = createArrangement({ tracks: first.getTracks() });
    await settle(editor);
    await tick(5);

    expect(orchestrator.held.has('app-clip')).toBe(true);
    expect(orchestrator.registered).toEqual([]);
    expect(orchestrator.released).toEqual([]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('an editor put back in the page without a new adapter registers its clips again', async () => {
    const { editor, track, clip } = await drawnSpectrogramClip();
    const parent = editor.parentNode;

    editor.remove();
    await tick(2);
    expect(orchestrator.held.size).toBe(0); // the controller went with the disconnect
    parent.appendChild(editor);
    await settle(editor);
    await tick(5);

    expect(heldParts()).toEqual({ [clip.id]: [track.id, 0, clip.audioBuffer.length] });
    expect(orchestrator.registered).toEqual([clip.id]);
  });

  it('an editor put back with a fresh adapter registers its clips once', async () => {
    const { editor, clip } = await drawnSpectrogramClip();
    const parent = editor.parentNode;

    editor.remove();
    await tick(2);
    parent.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await settle(editor);
    await tick(5);

    expect(Object.keys(heldParts())).toEqual([clip.id]);
    expect(orchestrator.registered).toEqual([clip.id]);
  });
});

describe('<daw-editor>: a clip that leaves releases its spectrogram audio once', () => {
  it('an updateTrack without the clip releases it, and its undo registers it again', async () => {
    const { editor, track, clip } = await drawnSpectrogramClip();

    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({ ...t, clips: [] }));
    await settle(editor);
    expect(orchestrator.released).toEqual([clip.id]);

    editor._arrangement.undo();
    await settle(editor);
    expect(orchestrator.registered).toEqual([clip.id]);
    expect([...orchestrator.held.keys()]).toEqual([clip.id]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a setTracks without the clip releases it', async () => {
    const { editor, track, clip } = await drawnSpectrogramClip();

    editor._arrangement.setTracks([{ ...track, clips: [] }]);
    await settle(editor);

    expect(orchestrator.released).toEqual([clip.id]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('editor.removeClip releases it once', async () => {
    const { editor, clip } = await drawnSpectrogramClip();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    editor.removeClip(clip.id);
    await settle(editor);

    expect(editor._arrangement.getTracks()[0]?.clips ?? []).toEqual([]);
    expect(orchestrator.released).toEqual([clip.id]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('editor.removeTrack releases it once', async () => {
    const { editor, track, clip } = await drawnSpectrogramClip();

    editor.removeTrack(track.id);
    await settle(editor);

    expect(editor._arrangement.getTracks()).toEqual([]);
    expect(orchestrator.released).toEqual([clip.id]);
    expect(orchestrator.unknown).toEqual([]);
  });

  it('a clip on a waveform track that loses its buffer or leaves asks nothing of the spectrogram', async () => {
    const { editor, track } = await drawnSpectrogramClip();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const loose = { id: 'loose', start: 0, offset: 0, duration: 1, sourceDuration: 1, gain: 1 };
    editor._arrangement.addTrack({
      ...track,
      id: 'waveform-track',
      name: 'waveform',
      renderMode: 'waveform',
      clips: [{ ...loose, audioBuffer: makeAudioBuffer(1, 48000) }],
    });
    await settle(editor);
    expect(modeOf(editor, 'waveform-track')).toBe('waveform');

    editor._arrangement.updateTrack('waveform-track', (t: typeof track) => ({
      ...t,
      clips: [loose],
    }));
    await settle(editor);
    editor._arrangement.updateTrack('waveform-track', (t: typeof track) => ({ ...t, clips: [] }));
    await settle(editor);

    expect(orchestrator.registered).toEqual([]);
    expect(orchestrator.released).toEqual([]);
    expect(orchestrator.unknown).toEqual([]);
  });
});
