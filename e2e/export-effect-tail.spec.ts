/**
 * An export runs on after the last clip until its effects are quiet (#1305),
 * in both editors: a half-second clip through a long tail.
 */
import { test, expect, type Page } from '@playwright/test';
import { createRequire } from 'node:module';

const RATE = 48000;

async function openBlankPage(page: Page, base: string) {
  await page.route('**/export-tail-probe.html', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
  );
  await page.goto(`${base}/export-tail-probe.html`);
}

/** What a page measures of an exported buffer, in seconds and levels. */
interface Measured {
  seconds: number;
  /** The peak between 0.6 s and 0.9 s, after the clip has ended. */
  after: number;
  /** The peak of the last 10 ms. */
  end: number;
  /** The peak of the last 2.5 ms (a period of the tone is 2.3 ms). */
  last: number;
}

/** Added to each page: `measured(buffer)` and `tone(seconds)`. */
const PAGE_HELPERS = `
  window.measured = (buffer) => {
    const peak = (from, to) => {
      let max = 0;
      for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        for (const s of buffer.getChannelData(channel).subarray(from * ${RATE}, to * ${RATE})) {
          max = Math.max(max, Math.abs(s));
        }
      }
      return max;
    };
    const seconds = buffer.length / buffer.sampleRate;
    return { seconds, after: peak(0.6, 0.9), end: peak(seconds - 0.01, seconds), last: peak(seconds - 0.0025, seconds) };
  };
  window.tone = (seconds) => {
    const buffer = new AudioBuffer({
      numberOfChannels: 1, sampleRate: ${RATE}, length: seconds * ${RATE},
    });
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / ${RATE});
    return buffer;
  };
`;

test(
  'React: the tail of a reverb and of a delay is in the file, and one-track files line up',
  { tag: ['@react', '@effects', '@export'] },
  async ({ page, baseURL }) => {
    // The hooks run on an empty page, bundled from the packages' source.
    const browserDir = process.cwd() + '/packages/browser';
    const { build } = createRequire(browserDir + '/package.json')('esbuild');
    const bundle = await build({
      stdin: {
        resolveDir: browserDir,
        loader: 'tsx',
        contents: `
          import React from 'react';
          import { createRoot } from 'react-dom/client';
          import { flushSync } from 'react-dom';
          import { getGlobalContext, getGlobalAudioContext } from '@waveform-playlist/playout';
          import { useExportWav } from './src/hooks/useExportWav';
          import { useDynamicEffects } from './src/hooks/useDynamicEffects';
          import { useTrackDynamicEffects } from './src/hooks/useTrackDynamicEffects';
          ${PAGE_HELPERS}
          getGlobalContext();
          const hooks = {};
          function Probe() {
            hooks.exporter = useExportWav();
            hooks.master = useDynamicEffects();
            hooks.tracks = useTrackDynamicEffects();
            return null;
          }
          flushSync(() => createRoot(document.body).render(<Probe />));
          const track = (id, start) => ({
            id, name: id, volume: 1, pan: 0, muted: false, soloed: false,
            clips: [{ id: id + '-clip', start, duration: 0.5, offset: 0, gain: 1, audioBuffer: tone(0.5) }],
          });
          const exported = async (tracks, trackId, duration) => {
            const file = await hooks.exporter.exportWav(tracks, [], {
              trackId,
              duration,
              autoDownload: false,
              effectsFunction: hooks.master.createOfflineEffectsFunction(),
              createOfflineTrackEffects: hooks.tracks.createOfflineTrackEffectsFunction,
            });
            return { ...measured(file.audioBuffer), reported: file.duration };
          };
          window.run = async () => {
            const one = [track('a', 0)];
            const plain = await exported(one);
            const effect = async (id, params) => {
              hooks.master.clearAllEffects();
              await hooks.master.addEffect(id);
              const { instanceId } = hooks.master.effects.getSnapshot()[0];
              for (const [name, value] of Object.entries(params)) {
                hooks.master.updateParameter(instanceId, name, value);
              }
              return exported(one);
            };
            const reverb = await effect('reverb', { decay: 5, wet: 1 });
            // Half a second of silence between one echo and the next.
            const echoes = await effect('feedbackDelay', { delayTime: 1, feedback: 0.5 });
            const endless = await effect('freeverb', { roomSize: 1 });
            // Leaves a constant offset, which neither runs on nor is faded.
            const offset = await effect('chebyshev', { order: 50 });
            hooks.master.clearAllEffects();
            await hooks.tracks.addEffectToTrack('b', 'feedbackDelay');
            const two = [track('a', 0), track('b', 1)];
            const stems = [];
            for (const id of [undefined, 'a', 'b']) stems.push((await exported(two, id)).seconds);
            // A random impulse response per render: only the given duration makes them equal.
            await hooks.master.addEffect('reverb');
            const mixed = await exported(two);
            const given = [];
            for (const id of ['a', 'b']) {
              given.push((await exported(two, id, mixed.reported)).seconds);
            }
            const equal = given.every((seconds) => seconds === mixed.seconds);
            const short = await exported(one, undefined, 0.25);
            const rate = getGlobalAudioContext().sampleRate;
            return { rate, plain, reverb, echoes, endless, offset, stems, equal, short };
          };
        `,
      },
      alias: { '@waveform-playlist/playout': browserDir + '/../playout/src/index.ts' },
      define: { 'process.env.NODE_ENV': '"development"' },
      bundle: true,
      format: 'esm',
      write: false,
    });
    await openBlankPage(page, baseURL ?? '');
    await page.addScriptTag({ type: 'module', content: bundle.outputFiles[0].text });
    await page.waitForFunction(() => 'run' in window);
    type Exported = Measured & { reported: number };
    const result = await page.evaluate(() =>
      (
        window as unknown as {
          run: () => Promise<
            Record<'plain' | 'reverb' | 'echoes' | 'endless' | 'offset' | 'short', Exported> & {
              equal: boolean;
              rate: number;
              stems: number[];
            }
          >;
        }
      ).run()
    );

    expect(result.plain.seconds).toBeCloseTo(0.5, 6);
    // The reverb rings on, and the file ends once it is quiet.
    expect(result.reverb.after).toBeGreaterThan(0.01);
    expect(result.reverb.seconds).toBeGreaterThan(2);
    expect(result.reverb.end).toBeLessThan(0.001);
    expect(result.reverb.reported).toBe(result.reverb.seconds);
    // 0.5 becomes 2^-15 after 13 echoes at half the level each.
    expect(result.echoes.seconds).toBeGreaterThan(12);
    expect(result.echoes.seconds).toBeLessThan(15);
    expect(result.echoes.end).toBeLessThan(0.001);
    // Sixty seconds after the clip, for an effect that never gets quiet.
    expect(result.endless.seconds).toBeCloseTo(60.5, 6);

    expect(result.offset.seconds).toBeCloseTo(0.5, 6);
    expect(result.offset.last).toBeGreaterThan(0.9 * result.offset.end);

    expect(result.equal).toBe(true);
    // Cut in the middle of the clip, without a fade.
    expect(result.short.seconds).toBe(0.25);
    expect(result.short.last).toBeGreaterThan(0.01);

    const [mix, a, b] = result.stems;
    expect(mix).toBeGreaterThan(2);
    expect([a, b]).toEqual([mix, mix]);
  }
);

test(
  'dawcore: the tail is in the buffer, unless the caller gives a duration',
  { tag: ['@webcomponents', '@effects', '@export'] },
  async ({ page }) => {
    await openBlankPage(page, process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273');
    await page.addScriptTag({ content: PAGE_HELPERS });
    const result = await page.evaluate(
      async ({ src, rate }) => {
        const exporter = await import(
          /* @vite-ignore */ `${src}/dawcore/src/interactions/export-audio.ts`
        );
        const { registerEffect } = await import(/* @vite-ignore */ `${src}/core/src/index.ts`);
        const helpers = window as unknown as {
          measured: (buffer: AudioBuffer) => Measured;
          tone: (seconds: number) => AudioBuffer;
        };
        // Three seconds of decaying noise, 60 dB down at its end.
        registerEffect('test-reverb', {
          label: 'Reverb',
          category: 'reverb',
          defaults: {},
          params: {},
          create: (context: BaseAudioContext) => {
            const node = context.createConvolver();
            const response = context.createBuffer(1, 3 * rate, rate);
            const data = response.getChannelData(0);
            for (let i = 0; i < data.length; i++) {
              data[i] = (Math.random() * 2 - 1) * 10 ** (-i / rate);
            }
            node.buffer = response;
            return { input: node, output: node, applyParams: () => {} };
          },
        });
        const clip = {
          id: 'c',
          audioBuffer: helpers.tone(0.5),
          start: 0,
          duration: 0.5,
          offset: 0,
        };
        const track = { id: 't', clips: [clip], volume: 1, pan: 0, muted: false, soloed: false };
        const exported = async (type: string | null, options?: { duration: number }) =>
          helpers.measured(
            await exporter.exportAudioImpl(
              {
                effectiveSampleRate: rate,
                duration: 0.5,
                tracks: [track],
                getMasterEffectsState: async () =>
                  type ? [{ kind: 'native', type, params: {}, bypassed: false }] : [],
                getTrackEffectsState: async () => [],
              },
              options
            )
          );
        return {
          plain: await exported(null),
          reverb: await exported('test-reverb'),
          delay: await exported('native-delay'),
          exact: await exported('test-reverb', { duration: 0.75 }),
        };
      },
      { src: '/@fs' + process.cwd() + '/packages', rate: RATE }
    );

    expect(result.plain.seconds).toBe(0.5);
    expect(result.reverb.after).toBeGreaterThan(0.01);
    expect(result.reverb.seconds).toBeGreaterThan(2);
    // No later than the clip and the impulse response together.
    expect(result.reverb.seconds).toBeLessThanOrEqual(3.6);
    expect(result.delay.seconds).toBeGreaterThan(1.5);
    expect(result.delay.end).toBeLessThan(0.001);
    expect(result.exact.seconds).toBe(0.75);
  }
);
