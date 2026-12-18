// A clip whose buffer is at another rate than the editor's context (an
// arrangement the app hands in with buffers it decoded itself): its waveform
// and its spectrogram fill the clip's box, under the ruler's time (#1263).
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import WaveformData from 'waveform-data';
import type { ViewportState } from '@dawcore/spectrogram';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { SpectrogramController } from '../controllers/spectrogram-controller';
import { makeAudioBuffer, makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  vi.restoreAllMocks();
  document.body.innerHTML = '';
});

const BUFFER_RATE = 44100;
const SECONDS = 20;
// 20 s at 48 kHz and 1024 samples per pixel.
const BOX_PX = 937;

/** Real peaks data of scale 128, as the worker makes it, for the buffer. */
function peaksOf(buffer: AudioBuffer): WaveformData {
  const length = Math.ceil(buffer.length / 128);
  return WaveformData.create({
    version: 2,
    channels: 1,
    sample_rate: buffer.sampleRate,
    samples_per_pixel: 128,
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
    expect(Math.abs(editor._peaksData.get(clip.id).length - BOX_PX)).toBeLessThanOrEqual(1);
  });

  it('its peaks still fill the box after a zoom, and at the zoom floor', async () => {
    const { editor, clip } = await mountMixedRate();
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    for (const zoom of [512, 1]) {
      editor.samplesPerPixel = zoom;
      await editor.updateComplete;
      const width = parseInt(boxWidth(editor), 10);
      const { length } = editor._peaksData.get(clip.id);
      // Peaks are cut at whole scales: at most half a sample in 128 off.
      expect(Math.abs(length - width) / width).toBeLessThan(0.005);
    }
    expect(editor.samplesPerPixel).toBe(140); // scale 128 at 44.1 kHz, in 48 kHz samples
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
    expect(Math.abs(editor._peaksData.get(clip.id).length - 1875)).toBeLessThanOrEqual(2);
    // The floor too: scale 128 at 44.1 kHz, in 96 kHz samples.
    editor.samplesPerPixel = 1;
    expect(editor.samplesPerPixel).toBe(279);
  });

  it('the zoom floor of a preview stays when only the rate changes', async () => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const editor: any = await mountEditor({ adapter: null });
    editor._raiseZoomFloor(256);

    editor.adapter = makeFakeAdapter({ sampleRate: 96000 }).adapter;
    await editor.updateComplete;
    editor.samplesPerPixel = 1;

    expect(editor.samplesPerPixel).toBe(256);
  });
});
