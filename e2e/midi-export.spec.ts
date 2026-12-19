import { test, expect } from '@playwright/test';
import { createRequire } from 'node:module';

// Bundle the hook and the live track classes together so they share Tone's
// global context. Use the browser package's own React and esbuild.
const browserDir = process.cwd() + '/packages/browser';
const { build } = createRequire(browserDir + '/package.json')('esbuild');

test(
  'MIDI WAV levels match the live track chain',
  { tag: ['@react', '@midi'] },
  async ({ page, baseURL }) => {
    const bundle = await build({
      stdin: {
        resolveDir: browserDir,
        contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { useExportWav } from './src/hooks/useExportWav';
        import { renderToneOffline } from './src/utils/renderToneOffline';
        import { MidiToneTrack, SoundFontToneTrack } from '@waveform-playlist/playout';

        let exportWav;
        function Probe() {
          exportWav = useExportWav().exportWav;
          return null;
        }
        const root = createRoot(document.body);
        flushSync(() => root.render(React.createElement(Probe)));

        window.measure = async (sampled) => {
          const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: 48000, length: 48000 });
          buffer.getChannelData(0).fill(0.5);
          const soundFontCache = sampled ? {
            isLoaded: true,
            getAudioBuffer: () => ({
              buffer, playbackRate: 1, loopMode: 0, attackVolEnv: 0.01, holdVolEnv: 0,
              decayVolEnv: 0.01, sustainVolEnv: 1, releaseVolEnv: 0.01
            })
          } : undefined;
          const notes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 1, channel: 0 }];
          const track = {
            id: 'M', name: 'M', kind: 'midi', volume: 0.5, pan: 0, muted: false, soloed: false,
            clips: [{ id: 'c', start: 0, duration: 1, offset: 0, midiNotes: notes }]
          };
          const { blob, audioBuffer } = await exportWav([track], [], {
            autoDownload: false, bitDepth: 32, soundFontCache
          });
          const wav = new Float32Array(await blob.arrayBuffer(), 44);
          const rate = audioBuffer.sampleRate;
          // Render the same note through the normal playback constructor.
          let live;
          const reference = await renderToneOffline(context => {
            const options = {
              track: { ...track, gain: track.volume, stereoPan: 0, startTime: 0, endTime: 1 },
              clips: [{ notes, startTime: 0, duration: 1, offset: 0 }],
              destination: context.destination
            };
            live = sampled ? new SoundFontToneTrack({ ...options, soundFontCache })
                           : new MidiToneTrack(options);
            context.transport.start(0);
          }, 1.1, 2, rate);
          live.dispose();

          // Measure the sustained note, away from the envelope edges.
          function rms(sample) {
            let sum = 0;
            const n = Math.floor(rate / 10);
            for (let i = n; i < 3 * n; i++) sum += sample(i) ** 2;
            return Math.sqrt(sum / (2 * n));
          }
          return [0, 1].map(ch => ({
            exported: rms(i => wav[2 * i + ch]),
            live: rms(i => reference.getChannelData(ch)[i])
          }));
        };
      `,
      },
      alias: { '@waveform-playlist/playout': browserDir + '/../playout/src/index.ts' },
      bundle: true,
      write: false,
    });
    await page.route('**/midi-export-probe.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
    );
    await page.goto(`${baseURL}/midi-export-probe.html`);
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    for (const sampled of [false, true]) {
      const levels = await page.evaluate((sampled) => {
        const probe = window as Window & {
          measure: (sampled: boolean) => Promise<{ exported: number; live: number }[]>;
        };
        return probe.measure(sampled);
      }, sampled);
      for (const { exported, live } of levels) {
        expect(exported).toBeGreaterThan(0.001);
        expect(exported).toBeCloseTo(live, 5);
        if (sampled) expect(exported).toBeCloseTo(0.5 * 0.5 * Math.SQRT1_2, 5);
      }
    }
  }
);
