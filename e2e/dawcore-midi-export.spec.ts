/**
 * <daw-editor>: exportAudio() renders MIDI tracks with the voices of the
 * adapter, as React's exportWav() does (#759). Both run in one page, bundled
 * from the packages' sources, on one Tone.js adapter.
 */
import { test, expect, type Page } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TAGS = { tag: ['@webcomponents', '@midi', '@export'] };

const PROBE = `
  import React from 'react';
  import { createRoot } from 'react-dom/client';
  import { flushSync } from 'react-dom';
  import '@dawcore/components';
  import { NativePlayoutAdapter } from '@dawcore/transport';
  import {
    SoundFontCache, configureGlobalContext, createToneAdapter, supportsNativeContextMode
  } from '@waveform-playlist/playout';
  import { PlayoutAdapterContext } from './src/contexts/providerContexts';
  import { useExportWav } from './src/hooks/useExportWav';

  // A SoundFont of one looping square wave of the given level.
  const soundFont = (level) => {
    const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: 48000, length: 480 });
    buffer.getChannelData(0).forEach((_, i, data) => { data[i] = i % 240 < 120 ? level : -level; });
    return {
      isLoaded: true,
      getAudioBuffer: () => ({
        buffer, playbackRate: 1, loopMode: 1, loopStart: 0, loopEnd: 0.01, attackVolEnv: 0.01,
        holdVolEnv: 0, decayVolEnv: 0.01, sustainVolEnv: 1, releaseVolEnv: 0.3
      })
    };
  };
  /** Times in seconds: a beat is half a second. */
  const note = (midi, time, duration) => ({
    midi, name: 'C4', startBeat: time * 2, durationBeats: duration * 2, velocity: 0.8, channel: 0
  });
  const NOTES = [note(60, 0, 1.5), note(64, 1, 0.4), note(67, 2, 0.5)];

  /** An editor with one MIDI track: notes from 1 s on, the last one to the end of its clip. */
  async function openEditor(adapter, notes = NOTES) {
    const editor = document.createElement('daw-editor');
    editor.adapter = adapter;
    document.body.append(editor);
    await editor.updateComplete;
    await editor.addTrack({
      name: 'M', volume: 0.5, pan: -0.3,
      midi: { notes }
    });
    return editor;
  }
  function reactExport(adapter) {
    let exportWav;
    function Probe() { exportWav = useExportWav().exportWav; return null; }
    const root = createRoot(document.body.appendChild(document.createElement('div')));
    flushSync(() => root.render(
      <PlayoutAdapterContext value={{ next: async () => adapter }}><Probe /></PlayoutAdapterContext>
    ));
    return exportWav;
  }
  const rms = (buffer, from, to) => {
    const part = buffer.getChannelData(0).slice(from * buffer.sampleRate, to * buffer.sampleRate);
    return Math.sqrt(part.reduce((sum, value) => sum + value * value, 0) / part.length);
  };
  const largestDifference = (a, b, offset = 0) => {
    let largest = 0;
    for (let channel = 0; channel < a.numberOfChannels; channel++) {
      const [x, y] = [a.getChannelData(channel), b.getChannelData(channel)];
      for (let i = 0; i < x.length; i++) {
        largest = Math.max(largest, Math.abs(x[i] - y[i + offset]));
      }
    }
    return largest;
  };

  window.probe = {
    async compare(voice) {
      const adapter = createToneAdapter(voice === 'SoundFont' ? { soundFontCache: soundFont(0.5) } : {});
      const editor = await openEditor(adapter);
      const file = await editor.exportAudio();
      const { audioBuffer } = await reactExport(adapter)(
        editor.arrangement.getTracks(), [], { autoDownload: false }
      );
      const sampleRate = file.sampleRate;
      // Starts inside the first note.
      const startTime = Math.round(0.7 * sampleRate) / sampleRate;
      const part = await editor.exportAudio({ startTime, duration: 1 });
      return {
        session: editor.duration,
        length: [file.length, audioBuffer.length],
        rates: [sampleRate, audioBuffer.sampleRate],
        level: rms(file, 0.2, 0.8),
        partLength: part.length / sampleRate,
        difference: largestDifference(file, audioBuffer),
        partDifference: largestDifference(part, file, Math.round(startTime * sampleRate)),
      };
    },
    // Windows late in a session, against the whole file. A note at 0 has the
    // whole file rendered from there; the windows are rendered from their first note.
    async lateWindows(voice) {
      const adapter = createToneAdapter(voice === 'SoundFont' ? { soundFontCache: soundFont(0.5) } : {});
      const notes = [note(60, 0, 0.1)];
      // Off the grid of ticks and of blocks. Kick, tom and hi-hat on channel 9;
      // in Firefox the oscillators of a hi-hat have other phases in each render.
      const drums = navigator.userAgent.includes('Firefox') ? [36, 45] : [36, 45, 42];
      for (let i = 0; i < 60; i++) notes.push(note(48 + (i * 7) % 24, 0.3 + i * 0.3137, 0.21));
      for (let i = 0; i < 40; i++) {
        notes.push({ ...note(drums[i % drums.length], 0.4 + i * 0.4711, 0.1), channel: 9 });
      }
      // On the edge of a block at 48 kHz, where the clock's tick and the note meet.
      for (let i = 0; i < 48; i++) notes.push(note(79, 2 + i / 3, 0.1));
      const editor = await openEditor(adapter, notes);
      const file = await editor.exportAudio();
      const largest = [];
      const relative = [];
      for (const from of [4.1, 11.77, 17.9]) {
        const startTime = Math.round(from * file.sampleRate) / file.sampleRate;
        const part = await editor.exportAudio({ startTime, duration: 0.8 });
        const at = Math.round(startTime * file.sampleRate);
        largest.push(largestDifference(part, file, at));
        const [x, y] = [part.getChannelData(0), file.getChannelData(0)];
        let difference = 0;
        let level = 0;
        for (let i = 0; i < x.length; i++) {
          difference += (x[i] - y[i + at]) ** 2;
          level += y[i + at] ** 2;
        }
        relative.push(Math.sqrt(difference / level));
      }
      return { level: rms(file, 17.9, 18.7), largest, relative };
    },
    async whilePlaying() {
      const adapter = createToneAdapter({ soundFontCache: soundFont(0.5) });
      const editor = await openEditor(adapter);
      const still = await editor.exportAudio();
      await editor.play(0);
      const exporting = editor.exportAudio();
      // Another SoundFont, once the export has started.
      adapter.setSoundFontCache(soundFont(0.1));
      const playing = await exporting;
      const isPlaying = editor.engine.getState().isPlaying;
      editor.stop();
      return { difference: largestDifference(playing, still), level: rms(playing, 0.2, 0.8), isPlaying };
    },
    async masterDelay() {
      if (!supportsNativeContextMode()) return null;
      configureGlobalContext({ nativeAudioContext: true });
      const editor = await openEditor(createToneAdapter({ soundFontCache: soundFont(0.5) }));
      const dry = await editor.exportAudio();
      editor.addEffect('native-delay', { delayTime: 0.5, feedback: 0, mix: 1 });
      const wet = await editor.exportAudio();
      return { dry: dry.duration, wet: wet.duration };
    },
    /** What the editor announces of an export, and of one whose MIDI fails. */
    async announced() {
      const adapter = createToneAdapter();
      const editor = await openEditor(adapter);
      const said = async () => {
        await new Promise((resolve) => setTimeout(resolve, 500));
        const regions = [...editor.shadowRoot.querySelectorAll('.announcements > div')];
        return regions.map((region) => [...region.children].map((message) => message.textContent));
      };
      await said();
      // What loaded is no longer there: each message stays for some seconds.
      await new Promise((resolve) => setTimeout(resolve, 8000));
      await editor.exportAudio();
      const finished = await said();
      adapter.prepareMidiRender = () => { throw new Error('no voice'); };
      await editor.exportAudio().catch(() => {});
      return { finished, failed: await said() };
    },
    async nativeAdapter() {
      const editor = await openEditor(new NativePlayoutAdapter(new AudioContext()));
      const file = await editor.exportAudio();
      return { session: editor.duration, duration: file.duration, level: rms(file, 0, file.duration) };
    }
  };
`;

interface Probe {
  compare(voice: string): Promise<{
    session: number;
    length: number[];
    rates: number[];
    level: number;
    partLength: number;
    difference: number;
    partDifference: number;
  }>;
  lateWindows(voice: string): Promise<{ level: number; largest: number[]; relative: number[] }>;
  whilePlaying(): Promise<{ difference: number; level: number; isPlaying: boolean }>;
  masterDelay(): Promise<{ dry: number; wet: number } | null>;
  announced(): Promise<{ finished: string[][]; failed: string[][] }>;
  nativeAdapter(): Promise<{ session: number; duration: number; level: number }>;
}

/** Runs one method of the probe. */
async function run<Name extends keyof Probe>(
  page: Page,
  name: Name,
  arg?: string
): Promise<Awaited<ReturnType<Probe[Name]>>> {
  await openBundleProbe(page, BASE, PROBE);
  await page.waitForFunction(() => 'probe' in window);
  return page.evaluate(
    ([method, value]) => {
      const { probe } = window as unknown as {
        probe: Record<string, (value?: string) => Promise<unknown>>;
      };
      return probe[method as string](value);
    },
    [name, arg] as const
  ) as Promise<Awaited<ReturnType<Probe[Name]>>>;
}

test.describe('<daw-editor>: MIDI in exportAudio() (#759)', TAGS, () => {
  for (const [voice, release] of [
    ['synth', 1],
    ['SoundFont', 0.3],
  ] as const) {
    test(`the file is the one React makes, with the ${voice}`, async ({ page }) => {
      const file = await run(page, 'compare', voice);
      expect(file.rates[0]).toBe(file.rates[1]);
      expect(file.length[0]).toBe(file.length[1]);
      expect(file.level).toBeGreaterThan(0.01);
      expect(file.difference).toBeLessThan(1e-5);
      // The last note ends with the session, and rings on.
      expect(file.length[0] / file.rates[0]).toBeCloseTo(file.session + release, 2);
      // A note that began before the window goes on in it.
      expect(file.partLength).toBeCloseTo(1, 4);
      expect(file.partDifference).toBeLessThan(1e-5);
    });
  }

  for (const voice of ['synth', 'SoundFont']) {
    test(`a window late in the session is cut from the same sound, with the ${voice}`, async ({
      page,
    }) => {
      const file = await run(page, 'lateWindows', voice);
      expect(file.level).toBeGreaterThan(0.01);
      if (voice === 'SoundFont') expect(Math.max(...file.largest)).toBeLessThan(1e-5);
      // Chromium starts the oscillator of some synth notes a sample apart in two
      // renders that schedule them at the same times (0.003 here). One that starts a block apart is far over this.
      else expect(Math.max(...file.relative)).toBeLessThan(0.005);
    });
  }

  test('during playback, with the SoundFont that plays when it starts', async ({ page }) => {
    const file = await run(page, 'whilePlaying');
    expect(file.level).toBeGreaterThan(0.1);
    expect(file.difference).toBeLessThan(1e-5);
    expect(file.isPlaying).toBe(true);
  });

  test('a delay on the master runs on after the last note (#1305)', async ({ page }) => {
    const file = await run(page, 'masterDelay');
    test.skip(file === null, 'this browser runs no effects on the Tone.js adapter');
    expect(file!.wet).toBeGreaterThan(file!.dry + 0.4);
  });

  test('its end, or why it failed, is announced once', async ({ page }) => {
    const { finished, failed } = await run(page, 'announced');
    expect(finished).toEqual([['Export finished'], []]);
    expect(failed).toEqual([['Export finished'], ['Export failed: no voice']]);
  });

  test('an adapter that plays no MIDI leaves it out, with a warning', async ({ page }) => {
    const warnings: string[] = [];
    page.on('console', (message) => {
      if (message.type() === 'warning') warnings.push(message.text());
    });
    const file = await run(page, 'nativeAdapter');
    expect(file.level).toBe(0);
    expect(file.duration).toBeCloseTo(file.session, 3);
    expect(warnings.filter((text) => text.includes('is left out of the audio'))).toHaveLength(1);
  });
});
