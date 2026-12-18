/**
 * dawcore: exportAudio({ channels: 1 }) is the mix of both sides,
 * (left + right) / 2, of what two channels give (#942).
 *
 * The export runs on an empty page of the dawcore-native Vite example (the
 * modules are its sources), from a clip whose two sides differ.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

test.describe('dawcore: the channels of an export', { tag: ['@webcomponents'] }, () => {
  test('two by default; one is the mix of both sides', async ({ page }) => {
    await page.route('**/blank-probe.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body></body></html>',
      })
    );
    await page.goto(`${BASE}/blank-probe.html`);

    const result = await page.evaluate(async (src) => {
      const exporter = await import(
        /* @vite-ignore */ `${src}/dawcore/src/interactions/export-audio.ts`
      );
      const RATE = 48000;
      const audioBuffer = new AudioBuffer({ numberOfChannels: 2, length: RATE, sampleRate: RATE });
      // Two tones, so that neither side nor their sum repeats the other.
      for (const [channel, frequency] of [300, 700].entries()) {
        const data = audioBuffer.getChannelData(channel);
        for (let i = 0; i < data.length; i++) {
          data[i] = 0.5 * Math.sin((2 * Math.PI * frequency * i) / RATE);
        }
      }
      const clip = { id: 'clip', audioBuffer, start: 0, duration: 1, offset: 0, gain: 1 };
      const track = { id: 'track', clips: [clip], volume: 1, pan: 0, muted: false, soloed: false };
      const render = (options: { channels?: 1 | 2 }): Promise<AudioBuffer> =>
        exporter.exportAudioImpl(
          {
            effectiveSampleRate: RATE,
            duration: 1,
            tracks: [track],
            getMasterEffectsState: async () => [],
            getTrackEffectsState: async () => [],
          },
          options
        );

      const stereo = await render({});
      const mono = await render({ channels: 1 });
      const [left, right] = [stereo.getChannelData(0), stereo.getChannelData(1)];
      const mixed = mono.getChannelData(0);
      let offMix = 0;
      let offLeft = 0;
      let offRight = 0;
      for (let i = 0; i < mixed.length; i++) {
        offMix = Math.max(offMix, Math.abs(mixed[i] - (left[i] + right[i]) / 2));
        offLeft = Math.max(offLeft, Math.abs(mixed[i] - left[i]));
        offRight = Math.max(offRight, Math.abs(mixed[i] - right[i]));
      }
      return {
        channels: [stereo.numberOfChannels, mono.numberOfChannels],
        lengths: [stereo.length, mono.length],
        offMix,
        offLeft,
        offRight,
      };
    }, SRC);

    expect(result.channels).toEqual([2, 1]);
    expect(result.lengths).toEqual([48000, 48000]);
    expect(result.offMix).toBeLessThan(1e-6);
    // The sides differ, so the mix is neither of them.
    expect(result.offLeft).toBeGreaterThan(0.1);
    expect(result.offRight).toBeGreaterThan(0.1);
  });
});
