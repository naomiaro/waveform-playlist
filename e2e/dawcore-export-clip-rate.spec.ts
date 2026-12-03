/**
 * dawcore: exportAudio() and the native player place a clip at the same time
 * when its buffer's sample rate is not the context's (#1059).
 *
 * Both are run on an OfflineAudioContext, on an empty page of the
 * dawcore-native Vite example (the modules are its sources): the clip's
 * buffer is all 1.0, so the first non-zero sample of each render is where
 * the clip starts.
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const SRC = '/@fs' + process.cwd() + '/packages';

interface Starts {
  exportStart: number;
  playerStart: number;
}

test.describe('dawcore: a clip at another sample rate', { tag: ['@webcomponents'] }, () => {
  // Task 5 of the plan fixes the export and removes this mark.
  test.fail();

  test('the export and the native player start it at the same time', async ({ page }) => {
    await page.route('**/blank-probe.html', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><html><body></body></html>',
      })
    );
    await page.goto(`${BASE}/blank-probe.html`);

    const starts = await page.evaluate(async (src): Promise<Starts> => {
      const transport = await import(/* @vite-ignore */ `${src}/transport/src/index.ts`);
      const exporter = await import(
        /* @vite-ignore */ `${src}/dawcore/src/interactions/export-audio.ts`
      );
      const CONTEXT_RATE = 44100;
      const BUFFER_RATE = 48000;
      const START_SECONDS = 4;
      const RENDER_SECONDS = 6;

      const makeContext = () =>
        new OfflineAudioContext({
          numberOfChannels: 1,
          length: CONTEXT_RATE * RENDER_SECONDS,
          sampleRate: CONTEXT_RATE,
        });
      const firstSound = (rendered: AudioBuffer): number => {
        const data = rendered.getChannelData(0);
        const index = data.findIndex((sample) => Math.abs(sample) > 0.01);
        return index < 0 ? -1 : index / rendered.sampleRate;
      };

      // One second of 1.0 at the buffer's own rate, four seconds in.
      const audioBuffer = new AudioBuffer({
        numberOfChannels: 1,
        length: BUFFER_RATE,
        sampleRate: BUFFER_RATE,
      });
      audioBuffer.getChannelData(0).fill(1);
      const clip = {
        id: 'clip',
        audioBuffer,
        startSample: START_SECONDS * CONTEXT_RATE,
        durationSamples: BUFFER_RATE,
        offsetSamples: 0,
        sampleRate: BUFFER_RATE,
        sourceDurationSamples: BUFFER_RATE,
        gain: 1,
      };
      const track = {
        id: 'track',
        kind: 'audio',
        name: 'track',
        clips: [clip],
        volume: 1,
        pan: 0,
        muted: false,
        soloed: false,
      };

      const exported: AudioBuffer = await exporter.exportAudioImpl(
        {
          effectiveSampleRate: CONTEXT_RATE,
          duration: RENDER_SECONDS,
          tracks: [track],
          getMasterEffectsState: async () => [],
          getTrackEffectsState: async () => [],
        },
        { channels: 1 }
      );

      const context = makeContext();
      const tempoMap = new transport.TempoMap(960, 120);
      const timeline = new transport.SampleTimeline(CONTEXT_RATE);
      timeline.setTempoMap(tempoMap);
      const player = new transport.ClipPlayer(context, timeline, tempoMap, (t: number) => t);
      player.setTracks([track], new Map([['track', { id: 'track', input: context.destination }]]));
      for (const event of player.generate(0, tempoMap.secondsToTicks(RENDER_SECONDS))) {
        player.consume(event);
      }
      const played = await context.startRendering();

      return { exportStart: firstSound(exported), playerStart: firstSound(played) };
    }, SRC);

    expect(starts.playerStart).toBeCloseTo(4, 3);
    expect(starts.exportStart).toBeCloseTo(4, 3);
  });
});
