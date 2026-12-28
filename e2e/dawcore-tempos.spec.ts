/**
 * <daw-editor>: several tempos are heard on both adapters, the native transport
 * and Tone.js: clips, MIDI notes, a loop, a bounded play and a seek while
 * playing, and in the exported file. Each test measures when the sounds of
 * beats 1 to 6 begin, in the audio thread.
 */
import { test, expect, type Page } from '@playwright/test';
import { openBundleProbe } from './bundle-probe';

const BASE = process.env.DAWCORE_NATIVE_URL ?? 'http://localhost:5273';
const TAGS = { tag: ['@webcomponents', '@midi', '@export'] };

/** 240 bpm, and 120 from beat 4. */
const STEP = [
  { tick: 0, bpm: 240 },
  { tick: 3840, bpm: 120 },
];
const STEP_TIMES = [0.25, 0.5, 0.75, 1, 1.5, 2];
/** The same, but it slows down evenly on the way to beat 4. */
const GLIDE = [
  { tick: 0, bpm: 240 },
  { tick: 3840, bpm: 120, interpolation: 'linear' },
];
const glided = (beat: number) =>
  beat <= 4 ? 2 * Math.log(8 / (8 - beat)) : 2 * Math.log(2) + (beat - 4) / 2;
const GLIDE_TIMES = [1, 2, 3, 4, 5, 6].map(glided);

/** Seconds a sound may be off; a play begins before the first one, which the native
 *  transport else starts some milliseconds late. Tone.js fires on whole ticks of its clock. */
const TOLERANCE = 0.003;

interface What {
  adapter: string;
  /** `notes`: one MIDI clip with a note on each beat, else a clip on each beat. */
  kind: 'audio' | 'midi' | 'notes';
  tempos: object[];
  /** Playback from `from` to `to` for `seconds`, in seconds. */
  play?: { from: number; to?: number; seconds: number };
  loop?: [number, number];
  /** `at` seconds after the play began, move to `to`. */
  seek?: { at: number; to: number };
}
interface Heard {
  /** When each sound began: after the first one, or in the file. */
  times: number[];
  starts: number[];
  isPlaying: boolean;
}

const PROBE = `
  import '@dawcore/components';
  import { createClipFromSeconds, createMidiClip, createTrack } from '@waveform-playlist/core';
  import { NativePlayoutAdapter } from '@dawcore/transport';
  import { createToneAdapter } from '@waveform-playlist/playout';

  const QUIET = 0.08;
  const TAP = \`registerProcessor('onsets', class extends AudioWorkletProcessor {
    process([input]) {
      (input[0] ?? []).forEach((value, i) => {
        if (Math.abs(value) < 0.02) return;
        const at = (currentFrame + i) / sampleRate;
        if (this.last === undefined || at - this.last > \${QUIET}) this.port.postMessage(at);
        this.last = at;
      });
      return true;
    }
  });\`;
  /** A SoundFont of one square wave that is silent soon after its note. */
  const soundFont = () => {
    const buffer = new AudioBuffer({ numberOfChannels: 1, sampleRate: 48000, length: 480 });
    buffer.getChannelData(0).forEach((_, i, data) => (data[i] = i % 240 < 120 ? 0.9 : -0.9));
    return {
      isLoaded: true,
      getAudioBuffer: () => ({
        buffer, playbackRate: 1, loopMode: 1, loopStart: 0, loopEnd: 0.01, attackVolEnv: 0.001,
        holdVolEnv: 0, decayVolEnv: 0.001, sustainVolEnv: 1, releaseVolEnv: 0.01
      })
    };
  };
  const pause = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

  window.probe = async ({ adapter: name, kind, tempos, play, loop, seek }) => {
    const isTone = name === 'Tone.js';
    const adapter = isTone
      ? createToneAdapter({ ppqn: 960, soundFontCache: soundFont() })
      : new NativePlayoutAdapter(new AudioContext());
    const editor = Object.assign(document.createElement('daw-editor'), { adapter });
    document.body.append(editor);
    await editor.ready();
    const audioBuffer = adapter.audioContext.createBuffer(1, 960, adapter.audioContext.sampleRate);
    audioBuffer.getChannelData(0).fill(0.8);
    const note = (startBeat) => ({ midi: 72, name: 'C5', startBeat, durationBeats: 0.04, velocity: 1 });
    const midiNotes = [note(0)];
    // Beats 1 to 6 at 120 bpm: the tempos below move them.
    const beats = [1, 2, 3, 4, 5, 6];
    const clips = kind === 'notes' ? [createMidiClip({ midiNotes: beats.map(note), duration: 4 })] : beats.map((beat) =>
      kind === 'midi'
        ? createMidiClip({ midiNotes, duration: 0.05, start: beat / 2 })
        : createClipFromSeconds({ audioBuffer, duration: 0.02, start: beat / 2 }));
    editor.arrangement.setTracks([createTrack({ name: 't', kind: kind === 'audio' ? kind : 'midi', timebase: 'ticks', clips })]);
    editor.arrangement.setMusicalTime({ tempos, meters: [] });
    const starts = editor.arrangement.getTracks()[0].clips.map((clip) => clip.start);

    if (!play) {
      const file = await editor.exportAudio();
      const times = [];
      let last = -1;
      file.getChannelData(0).forEach((value, i) => {
        if (Math.abs(value) < 0.02) return;
        const at = i / file.sampleRate;
        if (last < 0 || at - last > QUIET) times.push(at);
        last = at;
      });
      return { times, starts, isPlaying: false };
    }

    await adapter.init();
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
    await adapter.audioContext.audioWorklet.addModule(url);
    const tap = isTone
      ? adapter.createAudioWorkletNode('onsets')
      : new AudioWorkletNode(adapter.audioContext, 'onsets');
    const heard = [];
    tap.port.onmessage = ({ data }) => heard.push(data);
    adapter.masterOutputNode.connect(tap);
    if (loop) {
      editor.engine.setLoopRegion(...loop);
      editor.engine.setLoopEnabled(true);
    }
    await editor.play(play.from, play.to);
    if (seek) {
      await pause(seek.at);
      editor.seekTo(seek.to);
    }
    await pause(play.seconds);
    const { isPlaying } = editor;
    editor.stop();
    return { times: heard.map((at) => at - heard[0]), starts, isPlaying };
  };
`;

async function hear(page: Page, what: What): Promise<Heard> {
  await openBundleProbe(page, BASE, PROBE);
  await page.waitForFunction(() => 'probe' in window);
  return page.evaluate(
    (given) => (window as unknown as { probe(what: What): Promise<Heard> }).probe(given),
    what
  );
}

function expectTimes(times: number[], expected: number[]) {
  const said = `heard ${times.map((t) => t.toFixed(4)).join(' ')}`;
  expect(times.length, said).toBeGreaterThanOrEqual(expected.length);
  expected.forEach((at, i) =>
    expect(Math.abs(times[i] - at), `${said}, expected ${expected}`).toBeLessThan(TOLERANCE)
  );
}
const afterFirst = (times: number[]) => times.map((at) => at - times[0]);

test.describe('<daw-editor>: several tempos', TAGS, () => {
  for (const [name, tempos, times] of [
    ['a step', STEP, STEP_TIMES],
    ['a glide', GLIDE, GLIDE_TIMES],
  ] as const) {
    for (const [adapter, kind] of [
      ['native', 'audio'],
      ['Tone.js', 'audio'],
      ['Tone.js', 'midi'],
      ['Tone.js', 'notes'],
    ] as const) {
      const what = { adapter, kind, tempos: [...tempos] };

      test(`${name}, ${kind}, ${adapter}: played and drawn on the beats`, async ({ page }) => {
        const heard = await hear(page, { ...what, play: { from: 0, seconds: 3 } });
        expect(heard.times).toHaveLength(6);
        expectTimes(heard.times, afterFirst(times));
        const starts = kind === 'notes' ? [0] : times;
        heard.starts.forEach((start, i) => expect(start).toBeCloseTo(starts[i], 8));
      });

      test(`${name}, ${kind}, ${adapter}: exported on the beats`, async ({ page }) => {
        const { times: found } = await hear(page, what);
        expect(found).toHaveLength(6);
        expectTimes(found, [...times]);
      });
    }
  }

  for (const adapter of ['native', 'Tone.js']) {
    const what: What = { adapter, kind: 'audio', tempos: STEP };

    test(`${adapter}: a loop over the change goes round on the beats`, async ({ page }) => {
      const heard = await hear(page, {
        ...what,
        loop: [0.75, 1.5], // beats 3 to 5
        play: { from: 0.7, seconds: 2.4 },
      });
      expectTimes(heard.times, [0, 0.25, 0.75, 1, 1.5, 1.75]);
      expect(heard.isPlaying).toBe(true);
    });

    test(`${adapter}: a bounded play over the change ends on its beat`, async ({ page }) => {
      const heard = await hear(page, { ...what, play: { from: 0.7, to: 1.5, seconds: 1.8 } });
      expect(heard.times).toHaveLength(2);
      expectTimes(heard.times, [0, 0.25]);
      expect(heard.isPlaying).toBe(false);
    });

    test(`${adapter}: a seek while it plays goes on at the tempo there`, async ({ page }) => {
      const heard = await hear(page, {
        ...what,
        play: { from: 0, seconds: 2 },
        // After beat 1 (at 0.25 s, and Tone.js plays 0.1 s ahead), to just before beat 4.
        seek: { at: 0.45, to: 0.9 },
      });
      // Beat 1, then 4, 5 and 6.
      expect(heard.times).toHaveLength(4);
      expectTimes(afterFirst(heard.times.slice(1)), [0, 0.5, 1]);
    });
  }
});
