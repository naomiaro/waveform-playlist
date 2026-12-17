// New audio for the spectrogram, by `@dawcore/spectrogram`'s `clipAudioChanges`
// (#1003), the rule the React provider follows too (`spectrogram`'s
// `unfinishedPass.test.tsx`). A clip's audio replaced under the same clip id (a
// page's `setTracks` with a new AudioBuffer, or an `updateTrack` that replaces
// it, and its undo and redo) is handed to the spectrogram controller (whose
// `SpectrogramOrchestrator.registerClip` draws a clip that has canvases again),
// and the waveform's peaks are made from it. A recorded take is handed over
// once, and a clip without audio never.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import type { ClipRegistration } from '@dawcore/spectrogram';
import { createArrangement } from '@waveform-playlist/engine';
import { addRecordedClip } from '../interactions/recording-clip';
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

  it('an updateTrack that replaces the buffer, its undo and its redo each hand over the audio', async () => {
    const { editor, track, clip, registered, pipeline } = await drawnSpectrogramClip();
    const a = clip.audioBuffer as AudioBuffer;
    const b = makeAudioBuffer(2, 48000);
    const steps: Array<{ registered: Float32Array[]; peaksFrom: unknown[] }> = [];
    const step = async (change: () => void) => {
      change();
      await settle(editor);
      steps.push({
        registered: registered.map((r) => r.channelData[0]),
        peaksFrom: pipeline.generatePeaks.mock.calls.map((call) => call[0]),
      });
      registered.length = 0;
      pipeline.generatePeaks.mockClear();
    };

    await step(() =>
      editor._arrangement.updateTrack(track.id, (t: typeof track) => ({
        ...t,
        clips: [{ ...t.clips[0], audioBuffer: b }],
      }))
    );
    await step(() => editor._arrangement.undo());
    await step(() => editor._arrangement.redo());

    expect(steps).toEqual([
      { registered: [b.getChannelData(0)], peaksFrom: [b] },
      { registered: [a.getChannelData(0)], peaksFrom: [a] },
      { registered: [b.getChannelData(0)], peaksFrom: [b] },
    ]);
    expect(editor._clipBuffers.get(clip.id)).toBe(b);
  });

  it('a clip without audio beside a clip with audio is never handed over, nor drawn from it', async () => {
    const { editor, track, clip, registered, pipeline } = await drawnSpectrogramClip();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const bare = { id: 'bare-1', start: 5, offset: 0, duration: 1, sourceDuration: 1, gain: 1 };

    editor._arrangement.setTracks([{ ...track, clips: [clip, bare] }]);
    await settle(editor);
    // A later change of the track (a rename) hands nothing over either.
    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({ ...t, name: 'renamed' }));
    await settle(editor);

    expect(registered).toEqual([]);
    expect(pipeline.generatePeaks).not.toHaveBeenCalled();
    expect(editor._clipBuffers.has('bare-1')).toBe(false);
  });

  it('a recorded take is handed over once', async () => {
    const { editor, track, registered } = await drawnSpectrogramClip();
    const take = makeAudioBuffer(1, 48000);

    addRecordedClip(editor, track.id, take, 5, 1);
    for (let i = 0; i < 50 && editor._arrangement.getTracks()[0].clips.length < 2; i++) {
      await tick();
    }
    await settle(editor);
    const takeClip = editor._arrangement
      .getTracks()[0]
      .clips.find((c: { audioBuffer?: AudioBuffer }) => c.audioBuffer === take);
    // A later change of the track hands nothing over again.
    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({ ...t, name: 'renamed' }));
    await settle(editor);

    expect(takeClip, 'the take entered the arrangement').toBeDefined();
    expect(registered.map((r) => r.clipId)).toEqual([takeClip.id]);
    expect(registered[0].channelData[0]).toBe(take.getChannelData(0));
  });

  it('an arrangement swap that keeps the clip ids hands each clip over once', async () => {
    const { editor, clip, registered } = await drawnSpectrogramClip();

    editor.arrangement = createArrangement({ tracks: editor._arrangement.getTracks() });
    await settle(editor);
    await tick(5);

    expect(registered.map((r) => r.clipId)).toEqual([clip.id]);
  });

  it('a clip whose buffer an updateTrack takes away draws nothing, and its undo draws it again', async () => {
    const { editor, track, clip, registered, pipeline } = await drawnSpectrogramClip();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unregistered: string[] = [];
    vi.spyOn(SpectrogramController.prototype, 'unregisterClipAudio').mockImplementation(
      (id) => void unregistered.push(id)
    );
    const buffer = makeAudioBuffer(1, 48000);
    const loose = { id: 'loose-1', start: 5, offset: 0, duration: 1, sourceDuration: 1, gain: 1 };
    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({
      ...t,
      clips: [clip, { ...loose, audioBuffer: buffer }],
    }));
    await settle(editor);
    expect(editor._peaksData.has('loose-1'), 'fixture: drawn from its buffer').toBe(true);
    registered.length = 0;
    pipeline.generatePeaks.mockClear();

    editor._arrangement.updateTrack(track.id, (t: typeof track) => ({
      ...t,
      clips: [clip, loose],
    }));
    await settle(editor);
    expect(editor._peaksData.has('loose-1')).toBe(false);
    expect(editor._clipBuffers.has('loose-1')).toBe(false);
    expect(unregistered).toEqual(['loose-1']);

    editor._arrangement.undo();
    await settle(editor);
    expect(registered.map((r) => r.clipId)).toEqual(['loose-1']);
    expect(pipeline.generatePeaks.mock.calls.map((call) => call[0])).toEqual([buffer]);
    expect(editor._clipBuffers.get('loose-1')).toBe(buffer);
  });

  it('a clip on a waveform track that loses its buffer releases nothing from the spectrogram', async () => {
    const { editor, track } = await drawnSpectrogramClip();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const unregistered: string[] = [];
    vi.spyOn(SpectrogramController.prototype, 'unregisterClipAudio').mockImplementation(
      (id) => void unregistered.push(id)
    );
    const loose = { id: 'loose-2', start: 0, offset: 0, duration: 1, sourceDuration: 1, gain: 1 };
    const waveformTrack = {
      ...track,
      id: 'waveform-track',
      name: 'waveform',
      clips: [{ ...loose, audioBuffer: makeAudioBuffer(1, 48000) }],
    };
    editor._arrangement.addTrack(waveformTrack);
    await settle(editor);
    editor._arrangement.updateTrack('waveform-track', (t: typeof track) => ({
      ...t,
      clips: [loose],
    }));
    await settle(editor);

    expect(editor._renderModeOf('waveform-track')).toBe('waveform');
    expect(unregistered).toEqual([]);
  });

  it('new track objects on the same audio hand nothing again', async () => {
    const { editor, track, clip, registered, pipeline } = await drawnSpectrogramClip();

    editor._arrangement.setTracks([{ ...track, clips: [{ ...clip }] }]);
    await settle(editor);

    expect(registered).toEqual([]);
    expect(pipeline.generatePeaks).not.toHaveBeenCalled();
  });
});
