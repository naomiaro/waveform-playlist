// A clip whose buffer is at another rate than the editor's context (an
// arrangement the app hands in with buffers it decoded itself): its waveform
// and its spectrogram fill the clip's box, under the ruler's time (#1263).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import type { ViewportState } from '@dawcore/spectrogram';
import { audioTrack, createClipFromSeconds, createTrack } from '@waveform-playlist/core';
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

const BUFFER_RATE = 44100;
const SECONDS = 20;
// 20 s at 48 kHz and 1024 samples per pixel.
const BOX_PX = 937;

/** Real peaks data for the buffer, by default of scale 128, as the worker generates it. */
function peaksOf(buffer: AudioBuffer, scale = 128): WaveformData {
  const length = Math.ceil(buffer.length / scale);
  return WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: buffer.sampleRate,
    samples_per_pixel: scale,
    bits: 16,
    length,
    data: new Array(length * 2).fill(100),
  });
}

async function mountMixedRate(contextRate = 48000) {
  for (const method of ['registerClipAudio', 'registerCanvas', 'setViewport'] as const) {
    vi.spyOn(SpectrogramController.prototype, method).mockImplementation(() => {});
  }
  const audioBuffer = makeAudioBuffer(SECONDS, BUFFER_RATE);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const editor: any = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: contextRate }).adapter,
    before: (e) => {
      (
        e as unknown as {
          _peakPipeline: { cacheWaveformData(b: AudioBuffer, w: WaveformData): void };
        }
      )._peakPipeline.cacheWaveformData(audioBuffer, peaksOf(audioBuffer));
    },
  });
  const clip = createClipFromSeconds({ audioBuffer, start: 0 });
  const track = createTrack({ name: 't', clips: [clip] });
  editor.arrangement = createArrangement({ tracks: [track] });
  for (let i = 0; i < 50 && !editor._peaksData.has(clip.id); i++) await tick();
  await editor.updateComplete;
  return { editor, track, clip };
}

const boxWidth = (editor: HTMLElement) =>
  (editor.shadowRoot!.querySelector('.clip-container') as HTMLElement).style.width;

describe('<daw-editor>: a clip at another sample rate than the context (#1263)', () => {
  it('its peaks fill the clip box', async () => {
    const { editor, clip } = await mountMixedRate();

    expect(boxWidth(editor)).toBe(BOX_PX + 'px');
    expect(editor._peaksData.get(clip.id).length).toBe(BOX_PX);
  });

  it('its peaks still fill the box after a zoom, and at the zoom floor', async () => {
    const { editor, clip } = await mountMixedRate();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    for (const zoom of [512, 256, 1]) {
      editor.samplesPerPixel = zoom;
      await editor.updateComplete;
      const width = parseInt(boxWidth(editor), 10);
      const { length } = editor._peaksData.get(clip.id);
      expect(length).toBe(width);
    }
    expect(editor.samplesPerPixel).toBe(140); // scale 128 at 44.1 kHz, in 48 kHz samples
  });

  it('moves the same audio across a pixel boundary and back (#1279)', async () => {
    const { editor, clip } = await mountMixedRate();
    editor.arrangement.moveClip(clip.id, 0.012);
    await tick();
    expect(boxWidth(editor)).toBe('938px');
    expect(editor._peaksData.get(clip.id).length).toBe(938);

    editor.arrangement.undo();
    await tick();
    expect(boxWidth(editor)).toBe('937px');
    expect(editor._peaksData.get(clip.id).length).toBe(937);
  });

  it('fits the box in beats mode when the zoom falls between whole scales (#1279)', async () => {
    const { editor, clip } = await mountMixedRate();
    editor.scaleMode = 'beats';
    editor.bpm = 121;
    editor.ticksPerPixel = 13;
    await editor.updateComplete;
    expect(editor._peaksData.get(clip.id).length).toBe(parseInt(boxWidth(editor), 10));
  });

  it('its spectrogram is as wide as the box, and the viewport is sent with the rate', async () => {
    const { editor, track } = await mountMixedRate();
    Object.defineProperty(editor._viewport, 'attached', { value: true });

    editor.updateTrack(track.id, { renderMode: 'spectrogram' });
    await editor.updateComplete;
    editor.requestUpdate();
    await editor.updateComplete;

    const drawn = editor.shadowRoot.querySelector('daw-spectrogram');
    expect(drawn.length).toBe(BOX_PX);
    expect(drawn.style.width).toBe(BOX_PX + 'px');
    const calls = vi.mocked(SpectrogramController.prototype.setViewport).mock.calls as [
      ViewportState,
    ][];
    expect(calls.length).toBeGreaterThan(0);
    expect(calls[calls.length - 1][0]).toMatchObject({ samplesPerPixel: 1024, sampleRate: 48000 });

    // The rate alone changes: sent again, with the new one.
    const sent = calls.length;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.adapter = makeFakeAdapter({ sampleRate: 96000 }).adapter;
    editor.requestUpdate();
    await editor.updateComplete;
    expect(calls.length).toBeGreaterThan(sent);
    expect(calls[calls.length - 1][0]).toMatchObject({ samplesPerPixel: 1024, sampleRate: 96000 });
  });

  it('peaks kept for a new adapter at another rate are cut again for it', async () => {
    const { editor, clip } = await mountMixedRate();
    const parent = editor.parentElement!;
    editor.remove();
    editor.adapter = makeFakeAdapter({ sampleRate: 96000 }).adapter;
    parent.appendChild(editor);
    await tick(3);
    await editor.updateComplete;

    expect(boxWidth(editor)).toBe('1875px');
    expect(editor._peaksData.get(clip.id).length).toBe(1875);
    // The floor too: scale 128 at 44.1 kHz, in 96 kHz samples.
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(279);
  });

  it('refits mixed-rate peaks when a new adapter changes only ppqn in beats mode (#1279)', async () => {
    const { editor, clip } = await mountMixedRate();
    editor.scaleMode = 'beats';
    editor.ticksPerPixel = 12;
    await editor.updateComplete;
    expect(editor.ppqn).toBe(960);
    expect(boxWidth(editor)).toBe('3200px');
    expect(editor._peaksData.get(clip.id).length).toBe(3200);

    const parent = editor.parentElement!;
    editor.remove();
    const next = makeFakeAdapter({ sampleRate: 48000 }).adapter;
    next.ppqn = 480;
    editor.adapter = next;
    parent.appendChild(editor);
    await editor.updateComplete;

    expect(editor.ppqn).toBe(480);
    expect(editor.renderSamplesPerPixel).toBe(600);
    expect(boxWidth(editor)).toBe('1600px');
    const wave = editor.shadowRoot.querySelector('daw-waveform');
    expect(editor._peaksData.get(clip.id).length).toBe(1600);
    expect(wave.length).toBe(1600);
    expect(wave.peaks.length / 2).toBe(1600);
  });

  it('the zoom floor of a preview is counted at the rate of a new adapter', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({ adapter: null });
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    fake.holdDecode('/a.wav');
    editor.adapter = fake.adapter;
    const waveformData = peaksOf(makeAudioBuffer(2, 48000), 256);
    editor.arrangement = createArrangement({
      tracks: [audioTrack({ src: '/a.wav', name: 't', waveformData })],
    });
    await tick();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(256);

    editor.adapter = makeFakeAdapter({ sampleRate: 96000 }).adapter;
    await editor.updateComplete;
    editor.samplesPerPixel = 1;

    expect(editor.samplesPerPixel).toBe(512);
  });
});
