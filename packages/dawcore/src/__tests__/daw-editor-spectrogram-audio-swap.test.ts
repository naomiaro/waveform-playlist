// A clip's audio replaced under the same clip id (#1003): the page puts a new
// AudioBuffer on a clip the editor has drawn, with `setTracks` on the editor's
// arrangement (an undo of that change does the same). The editor draws the clip
// from the new audio: the spectrogram controller gets it (and
// `SpectrogramOrchestrator.registerClip` draws a clip that has canvases again),
// and the waveform's peaks are made from it. The React provider draws the
// spectrogram again too (`spectrogram`'s `unfinishedPass.test.tsx`).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { ClipRegistration } from '@dawcore/spectrogram';
import { SpectrogramController } from '../controllers/spectrogram-controller';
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

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
});

afterEach(() => {
  restoreFetch();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

describe('<daw-editor>: a clip whose audio is replaced under the same id', () => {
  async function drawnSpectrogramClip() {
    const registered: ClipRegistration[] = [];
    // The controller's orchestrator needs a Worker, which happy-dom lacks.
    vi.spyOn(SpectrogramController.prototype, 'registerClipAudio').mockImplementation(
      (reg) => void registered.push(reg)
    );
    const fake = makeFakeAdapter();
    stubFetch({ '/a.opus': 'ok' });
    let pipeline!: ReturnType<typeof stubPeakPipeline>;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({
      adapter: fake.adapter,
      before: (e) => {
        pipeline = stubPeakPipeline(e);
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
    // Fixture guard: the clip was drawn from its first audio.
    expect(registered.map((r) => r.clipId)).toEqual([clip.id]);
    expect(editor._clipBuffers.get(clip.id)).toBe(clip.audioBuffer);
    registered.length = 0;
    pipeline.generatePeaks.mockClear();
    return { editor, track, clip, registered, pipeline };
  }

  it('hands the new audio to the spectrogram controller', async () => {
    const { editor, track, clip, registered } = await drawnSpectrogramClip();
    const replacement = makeAudioBuffer(2, 48000);

    editor._arrangement.setTracks([{ ...track, clips: [{ ...clip, audioBuffer: replacement }] }]);
    await settle(editor);

    expect(registered.map((r) => r.clipId)).toEqual([clip.id]);
    expect(registered[0].channelData[0]).toBe(replacement.getChannelData(0));
  });

  it('makes the waveform peaks from the new audio', async () => {
    const { editor, track, clip, pipeline } = await drawnSpectrogramClip();
    const replacement = makeAudioBuffer(2, 48000);

    editor._arrangement.setTracks([{ ...track, clips: [{ ...clip, audioBuffer: replacement }] }]);
    await settle(editor);

    expect(pipeline.generatePeaks).toHaveBeenCalledTimes(1);
    expect(pipeline.generatePeaks.mock.calls[0][0]).toBe(replacement);
    expect(editor._clipBuffers.get(clip.id)).toBe(replacement);
  });

  it('new track objects on the same audio hand nothing again', async () => {
    const { editor, track, clip, registered, pipeline } = await drawnSpectrogramClip();

    editor._arrangement.setTracks([{ ...track, clips: [{ ...clip }] }]);
    await settle(editor);

    expect(registered).toEqual([]);
    expect(pipeline.generatePeaks).not.toHaveBeenCalled();
  });
});
