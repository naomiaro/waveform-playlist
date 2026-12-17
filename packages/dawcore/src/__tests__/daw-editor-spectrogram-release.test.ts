// A clip's audio leaves the spectrogram once, whichever way the clip goes
// (#1003): an `updateTrack` or a `setTracks` without it (`clipAudioChanges`'
// `removed`), an `updateTrack` that takes its buffer away (`dropped`),
// `editor.removeClip` and `editor.removeTrack` (which release it themselves,
// before the arrangement change that follows). The orchestrator here is a
// stand-in that keeps the clips it holds and records a release of a clip it
// does not hold, as the real one warns about it ("unknown clip").
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { ClipRegistration } from '@dawcore/spectrogram';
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

const orchestrator = vi.hoisted(() => ({
  held: new Set<string>(),
  registered: [] as string[],
  released: [] as string[],
  unknown: [] as string[],
}));

vi.mock('@dawcore/spectrogram', async (importActual) => {
  const actual = await importActual<typeof import('@dawcore/spectrogram')>();
  class StandInOrchestrator {
    registerClip(reg: ClipRegistration) {
      orchestrator.held.add(reg.clipId);
      orchestrator.registered.push(reg.clipId);
    }
    unregisterClip(clipId: string) {
      if (!orchestrator.held.delete(clipId)) {
        orchestrator.unknown.push(clipId);
        return;
      }
      orchestrator.released.push(clipId);
    }
    registerCanvas() {}
    unregisterCanvas() {}
    setConfig() {}
    setColorMap() {}
    setViewport() {}
    setDevicePixelRatio() {}
    dispose() {
      orchestrator.held.clear();
    }
    addEventListener() {}
    removeEventListener() {}
  }
  return { ...actual, SpectrogramOrchestrator: StandInOrchestrator };
});

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
});

beforeEach(() => {
  orchestrator.held.clear();
  orchestrator.registered.length = 0;
  orchestrator.released.length = 0;
  orchestrator.unknown.length = 0;
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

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
  for (let i = 0; i < 50 && !(loaded() && editor._clipBuffers.has(loaded().id)); i++) {
    await tick();
  }
  const [track] = editor._arrangement.getTracks();
  const [clip] = track.clips;
  // Fixture guard: the clip's audio is held.
  expect([...orchestrator.held]).toEqual([clip.id]);
  orchestrator.registered.length = 0;
  return { editor, track, clip };
}

describe('<daw-editor>: a clip that leaves releases its spectrogram audio once', () => {
  it('an updateTrack without the clip releases it, and its undo registers it again', async () => {
    const { editor, track, clip } = await drawnSpectrogramClip();

    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({ ...t, clips: [] }));
    await settle(editor);
    expect(orchestrator.released).toEqual([clip.id]);

    editor._arrangement.undo();
    await settle(editor);
    expect(orchestrator.registered).toEqual([clip.id]);
    expect([...orchestrator.held]).toEqual([clip.id]);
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
      clips: [{ ...loose, audioBuffer: makeAudioBuffer(1, 48000) }],
    });
    await settle(editor);
    expect(editor._renderModeOf('waveform-track')).toBe('waveform');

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
