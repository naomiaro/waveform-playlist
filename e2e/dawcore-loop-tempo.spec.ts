/**
 * <daw-editor>: a loop stays on its beats when `bpm` changes. What the engine
 * reports, what is drawn and what is heard are the same loop. Unit tests cover
 * the rule with fake adapters; this runs it on the native transport.
 *
 * Runs against the dawcore-native Vite example (`programmatic.html`; started
 * by `playwright.config.ts`, port 5273 by default).
 */
import { test, expect } from '@playwright/test';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';

interface Engine {
  getState(): { loopStart: number; loopEnd: number };
  setLoopRegion(start: number, end: number): void;
  setLoopEnabled(enabled: boolean): void;
}

interface Editor extends HTMLElement {
  bpm: number;
  engine: Engine | null;
  adapter: { audioContext: AudioContext; masterOutputNode: AudioNode };
  arrangement: {
    setTracks(tracks: object[]): void;
    getTracks(): { clips: { start: number }[] }[];
  };
  canPlay: boolean;
  effectiveSampleRate: number;
  samplesPerPixel: number;
  play(from?: number): Promise<void>;
  stop(): void;
}

test(
  'a loop follows its beats to a new tempo: reported, drawn and heard',
  {
    tag: '@webcomponents',
  },
  async ({ page }) => {
    await page.goto(`${BASE}/programmatic.html`);
    await page.waitForFunction(() => (document.getElementById('editor') as Editor | null)?.engine);
    // A clip at 2 s whose level is its own time: at `t` seconds of it, t / 10.
    await page.evaluate(() => {
      const editor = document.getElementById('editor') as Editor;
      const context = editor.adapter.audioContext;
      const buffer = context.createBuffer(1, context.sampleRate * 5, context.sampleRate);
      buffer.getChannelData(0).forEach((_, i, data) => (data[i] = i / context.sampleRate / 10));
      editor.arrangement.setTracks([
        {
          id: 'ramp',
          kind: 'audio',
          timebase: 'beats', // the clip follows its beats, as the loop does
          name: 'ramp',
          muted: false,
          soloed: false,
          volume: 1,
          pan: 0,
          clips: [
            {
              id: 'ramp-clip',
              audioBuffer: buffer,
              start: 2,
              duration: 5,
              offset: 0,
              sourceDuration: 5,
              gain: 1,
            },
          ],
        },
      ]);
    });
    await page.waitForFunction(() => (document.getElementById('editor') as Editor).canPlay);

    const measured = await page.evaluate(async () => {
      const editor = document.getElementById('editor') as Editor;
      const engine = editor.engine!;
      const analyser = editor.adapter.audioContext.createAnalyser();
      analyser.fftSize = 256;
      editor.adapter.masterOutputNode.connect(analyser);
      const samples = new Float32Array(analyser.fftSize);
      const playhead = editor.shadowRoot!.querySelector('daw-playhead')!;
      const frame = () => new Promise(requestAnimationFrame);
      const drawnAt = () => {
        const line = playhead.shadowRoot!.querySelector('div')!;
        const x = new DOMMatrix(getComputedStyle(line).transform).m41;
        return (x * editor.samplesPerPixel) / editor.effectiveSampleRate;
      };

      engine.setLoopRegion(2, 2.6);
      engine.setLoopEnabled(true);
      await editor.play(2.05);
      const settle = performance.now() + 300;
      while (performance.now() < settle) await frame();
      // The tempo changes at rest.
      editor.pause();
      editor.bpm = 140;
      await editor.play();
      // The pass that the pause cut ends first.
      const quiet = performance.now() + 700;
      while (performance.now() < quiet) await frame();

      const drawn: number[] = [];
      const heard: number[] = [];
      const end = performance.now() + 1600;
      while (performance.now() < end) {
        await frame();
        analyser.getFloatTimeDomainData(samples);
        // Centre pan takes 3 dB off a mono clip.
        heard.push((samples[samples.length - 1] * 10) / Math.SQRT1_2);
        drawn.push(drawnAt());
      }
      const { loopStart, loopEnd } = engine.getState();
      editor.stop();
      return {
        loopStart,
        loopEnd,
        clipStart: editor.arrangement.getTracks()[0].clips[0].start,
        drawn: [Math.min(...drawn), Math.max(...drawn)],
        heard: [Math.min(...heard), Math.max(...heard)],
      };
    });

    const start = (2 * 120) / 140;
    const length = (0.6 * 120) / 140;
    expect(measured.loopStart).toBeCloseTo(start, 6);
    expect(measured.loopEnd).toBeCloseTo(start + length, 6);
    expect(measured.clipStart).toBe(measured.loopStart);
    // Within a few frames of each end, and a pixel (21 ms) outside at most.
    expect(measured.drawn[0]).toBeGreaterThan(start - 0.03);
    expect(measured.drawn[0]).toBeLessThan(start + 0.08);
    expect(measured.drawn[1]).toBeGreaterThan(start + length - 0.08);
    expect(measured.drawn[1]).toBeLessThan(start + length + 0.03);
    // The loop begins with the clip, so it is heard from the clip's beginning.
    expect(measured.heard[0]).toBeLessThan(0.08);
    expect(measured.heard[1]).toBeGreaterThan(length - 0.08);
    expect(measured.heard[1]).toBeLessThan(length + 0.01);
  }
);
