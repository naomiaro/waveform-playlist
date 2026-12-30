import { test, expect } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const TAGS = { tag: ['@react', '@midi', '@export'] };

test('MIDI WAV levels match the live track chain', TAGS, async ({ page, baseURL }) => {
  await openBundleProbe(
    page,
    baseURL,
    `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { flushSync } from 'react-dom';
        import { PlayoutAdapterContext } from './src/contexts/providerContexts';
        import { useExportWav } from './src/hooks/useExportWav';
        import { renderToneOffline } from './src/utils/renderToneOffline';
        import { FeedbackDelay } from 'tone';
        import { MidiToneTrack, SoundFontToneTrack, createToneAdapter } from '@waveform-playlist/playout';

        // The SoundFont is the playback adapter's.
        const adapter = createToneAdapter();
        let exportWav;
        function Probe() {
          exportWav = useExportWav().exportWav;
          return null;
        }
        const root = createRoot(document.body);
        flushSync(() => root.render(
          React.createElement(PlayoutAdapterContext, { value: { next: async () => adapter } }, React.createElement(Probe))
        ));

        // For each synth voice: the release it was built with, and the one the
        // length of the file is computed from.
        window.releases = () => {
          const voices = new MidiToneTrack({
            track: { id: 'R', name: 'R', gain: 1, muted: false, soloed: false, stereoPan: 0,
                     startTime: 0, endTime: 1 },
            clips: []
          });
          const ring = (midi, channel) => adapter.prepareMidiRender({ id: 'R', clips: [{
            start: 0, duration: 1, offset: 0,
            midiNotes: [{ midi, name: 'C4', startBeat: 0, durationBeats: 2, velocity: 1, channel }]
          }] }).endTime - 1;
          const release = (synth) => Number(synth.get().envelope.release);
          const found = {
            melodic: [release(voices.synth), ring(60, 0)],
            kick: [release(voices.kickSynth), ring(36, 9)],
            snare: [release(voices.snareSynth), ring(38, 9)],
            cymbal: [release(voices.cymbalSynth), ring(42, 9)],
            tom: [release(voices.tomSynth), ring(45, 9)]
          };
          voices.dispose();
          return found;
        };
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
          adapter.setSoundFontCache(soundFontCache);
          const notes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 1, channel: 0 }];
          const track = {
            id: 'M', name: 'M', kind: 'midi', volume: 0.5, pan: 0, muted: false, soloed: false,
            clips: [{ id: 'c', start: 0, duration: 1, offset: 0, midiNotes: notes }]
          };
          const { blob, audioBuffer } = await exportWav([track], [], {
            autoDownload: false, bitDepth: 32
          });
          const wav = new Float32Array(await blob.arrayBuffer(), 44);
          const rate = audioBuffer.sampleRate;
          // Render the same note through the normal playback constructor.
          // It starts a block of the offline clock later (a hair before it, as in
          // the export): an oscillator cannot start in the clock's first block.
          const lead = 128;
          let live;
          const reference = await renderToneOffline(context => {
            const options = {
              track: { ...track, gain: track.volume, stereoPan: 0, startTime: 0, endTime: 1 },
              clips: [{
                notes: [{ note: notes[0], start: 0, duration: 0.5 }],
                startTime: 0, duration: 1, offset: 0
              }],
              destination: context.destination
            };
            live = sampled ? new SoundFontToneTrack({ ...options, soundFontCache })
                           : new MidiToneTrack(options);
            context.transport.start((lead - 1 / 512) / rate);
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
            live: rms(i => reference.getChannelData(ch)[i + lead])
          }));
        };
        // A note through a delay of its track: it is heard half a second later.
        window.measureDelay = async () => {
          const notes = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 0.4, velocity: 1, channel: 0 }];
          const track = {
            id: 'M', name: 'M', kind: 'midi', volume: 0.5, pan: 0, muted: false, soloed: false,
            clips: [{ id: 'c', start: 0, duration: 1, offset: 0, midiNotes: notes }]
          };
          const effect = (input, output) => {
            const delay = new FeedbackDelay({ delayTime: 0.5, feedback: 0, wet: 1 });
            input.connect(delay);
            delay.connect(output);
          };
          const files = [];
          for (const createOfflineTrackEffects of [undefined, () => effect]) {
            const { audioBuffer } = await exportWav([track], [], {
              autoDownload: false, createOfflineTrackEffects
            });
            files.push(audioBuffer);
          }
          const [dry, wet] = files;
          const level = (file, from) => {
            const at = Math.round(from * file.sampleRate);
            const part = file.getChannelData(0).slice(at, at + file.sampleRate / 10);
            return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
          };
          return {
            durations: [dry.duration, wet.duration],
            dry: level(dry, 0.05), early: level(wet, 0.05), delayed: level(wet, 0.55)
          };
        };
      `
  );
  await page.waitForFunction(() => 'measure' in window);
  const releases = await page.evaluate(() =>
    (window as unknown as { releases: () => Record<string, number[]> }).releases()
  );
  for (const [voice, [built, counted]] of Object.entries(releases)) {
    expect(counted, voice).toBeCloseTo(built, 6);
  }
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

  const delay = await page.evaluate(() =>
    (
      window as unknown as {
        measureDelay: () => Promise<{
          durations: number[];
          dry: number;
          early: number;
          delayed: number;
        }>;
      }
    ).measureDelay()
  );
  // Tone's cross-fade leaves about 1e-17 of the dry signal.
  expect(delay.early).toBeLessThan(1e-9);
  expect(delay.delayed).toBeCloseTo(delay.dry, 4);
  // The tail of the effect: the fading note, half a second later.
  expect(delay.durations[1]).toBeGreaterThan(delay.durations[0] + 0.05);
});

// An app with an export button of its own: the SoundFont is given to
// `useToneAdapter` alone. Notes start on whole seconds at 48 kHz, where Tone
// 15.1 fires them twice in an offline render, in a clip that is moved and
// trimmed, and the last one ends with the clip.
for (const voice of ['synth', 'SoundFont']) {
  test(
    `an app's own export button renders MIDI with the ${voice} that plays it`,
    TAGS,
    async ({ page, baseURL }) => {
      await page.addInitScript(() => {
        const Native = window.AudioContext;
        window.AudioContext = class extends Native {
          constructor(options?: AudioContextOptions) {
            super({ ...options, sampleRate: 48000 });
          }
        };
      });
      await openBundleProbe(
        page,
        baseURL,
        `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { useCreateArrangement } from './src/hooks/useCreateArrangement';
        import { WebAudioProvider } from './src/WebAudioProvider';
        import { useMixer, useTimeline } from './src/contexts/providerContexts';
        import { useToneAdapter } from './src/playout/useToneAdapter';
        import { useExportWav } from './src/hooks/useExportWav';

        const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: 48000, length: 24000 });
        buffer.getChannelData(0).fill(0.5);
        const soundFontCache = {
          isLoaded: true,
          getAudioBuffer: () => ({
            buffer, playbackRate: 1, loopMode: 0, attackVolEnv: 0.01, holdVolEnv: 0,
            decayVolEnv: 0.01, sustainVolEnv: 1, releaseVolEnv: 0.5
          })
        };
        const note = (time) => ({ midi: 60, name: 'C4', startBeat: time * 2, durationBeats: 0.4, velocity: 1 });
        const track = {
          id: 'M', name: 'M', kind: 'midi', volume: 1, pan: 0, muted: false, soloed: false,
          clips: [{
            id: 'c', start: 1, duration: 3.2, offset: 0.5, sourceDuration: 5, gain: 1,
            midiNotes: [note(0), note(0.5), note(2), note(3.5)]
          }]
        };

        function MyExportButton() {
          const { tracks, isReady } = useTimeline();
          const { trackStates } = useMixer();
          const { exportWav } = useExportWav();
          const onClick = async () => {
            const { audioBuffer } = await exportWav(tracks, trackStates, { autoDownload: false });
            window.exported = audioBuffer;
          };
          return <button disabled={!isReady} onClick={onClick}>My export</button>;
        }
        function App() {
          const arrangement = useCreateArrangement(() => [track]);
          const createAdapter = useToneAdapter(
            ${voice === 'SoundFont'} ? { soundFontCache } : {}
          );
          return (
            <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
              <MyExportButton />
            </WebAudioProvider>
          );
        }
        const host = document.body.appendChild(document.createElement('div'));
        createRoot(host).render(<App />);
      `
      );
      await page.getByRole('button', { name: 'My export' }).click();
      await page.waitForFunction(() => 'exported' in window);
      const file = await page.evaluate(() => {
        const { exported } = window as unknown as { exported: AudioBuffer };
        const samples = exported.getChannelData(0);
        const rms = (from: number, to: number) => {
          const part = samples.slice(from * exported.sampleRate, to * exported.sampleRate);
          return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
        };
        return {
          rate: exported.sampleRate,
          duration: exported.duration,
          before: rms(0, 0.99),
          notes: [1, 2.5, 4].map((start) => rms(start + 0.05, start + 0.15)),
          fading: rms(4.21, 4.25),
          end: rms(exported.duration - 0.05, exported.duration),
        };
      });

      expect(file.rate).toBe(48000);
      expect(file.before).toBe(0);
      // The same note three times, as loud each time: a note fired twice is not.
      const [first, ...others] = file.notes;
      for (const level of others) expect(level / first).toBeCloseTo(1, 1);
      // A constant sample at 0.5, through the mono pan law, is the SoundFont's.
      const sampled = 0.5 * Math.SQRT1_2;
      if (voice === 'SoundFont') expect(first).toBeCloseTo(sampled, 3);
      else expect(Math.abs(first - sampled)).toBeGreaterThan(0.05);
      // The last note starts at 4 s and its clip ends at 4.2 s: the SoundFont's
      // sample plays on for its 0.5 s, the synth fades out for 1 s after it.
      expect(file.duration).toBeCloseTo(voice === 'SoundFont' ? 4.5 : 5.2, 3);
      expect(file.fading).toBeGreaterThan(0.01);
      // The synth has faded out; the constant sample sounds until its own end.
      if (voice === 'SoundFont') expect(file.end).toBeCloseTo(sampled, 3);
      else expect(file.end).toBeLessThan(0.0005);
    }
  );
}

test(
  'the end of an export with MIDI, or why it failed, is announced once',
  TAGS,
  async ({ page, baseURL }) => {
    await openBundleProbe(
      page,
      baseURL,
      `
    import React from 'react';
    import { createRoot } from 'react-dom/client';
    import { useCreateArrangement } from './src/hooks/useCreateArrangement';
    import { WebAudioProvider } from './src/WebAudioProvider';
    import { useTimeline } from './src/contexts/providerContexts';
    import { useToneAdapter } from './src/playout/useToneAdapter';
    import { ExportWavButton } from './src/components/ExportControls';

    const track = {
      id: 'M', name: 'M', kind: 'midi', volume: 1, pan: 0, muted: false, soloed: false,
      clips: [{
        id: 'c', start: 0, duration: 1, offset: 0, sourceDuration: 1, gain: 1,
        midiNotes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 0.4, velocity: 1 }]
      }]
    };
    function App() {
      const arrangement = useCreateArrangement(() => [track]);
      const makeAdapter = useToneAdapter();
      const createAdapter = React.useCallback(
        async () => (window.adapter = await makeAdapter()), [makeAdapter]
      );
      return (
        <WebAudioProvider arrangement={arrangement} createAdapter={createAdapter}>
          <ExportWavButton />
        </WebAudioProvider>
      );
    }
    const host = document.body.appendChild(document.createElement('div'));
    createRoot(host).render(<App />);
  `
    );
    const said = (region: string) =>
      page.locator(`[data-announcements] > [aria-live="${region}"] > *`).allTextContents();
    const button = page.getByRole('button', { name: 'Export WAV' });
    await button.click();
    await expect.poll(() => said('polite')).toEqual(['Export finished']);
    expect(await said('assertive')).toEqual([]);
    await page.evaluate(() => {
      const { adapter } = window as unknown as { adapter: { prepareMidiRender: () => never } };
      adapter.prepareMidiRender = () => {
        throw new Error('no voice');
      };
    });
    await button.click();
    await expect.poll(() => said('assertive')).toEqual(['Export failed: no voice']);
    await page.waitForTimeout(500);
    expect(await said('assertive')).toHaveLength(1);
    expect((await said('polite')).length).toBeLessThan(2);
  }
);
