/**
 * A microphone whose level is the time, to test that a take is in step with
 * playback (#1294): the sample captured at second t of the microphone's life
 * has the value t / 100, so each sample of the saved clip says when it was
 * captured. A tap on the source nodes the page makes from the microphone's
 * stream keeps what the browser delivered, with the frame of the page's audio
 * context, and the page samples where the playhead was at each of those times.
 *
 * `check` compares a take with both. The take must be the delivered audio,
 * sample for sample, so audio that was lost, repeated or replaced shows. It must
 * begin where the playback rested, and its samples must be at the place that was
 * heard as they were delivered: `early` is by how much they are later, which is
 * how much sooner than the playback the take began.
 *
 * The browser puts blocks of silence into the stream, mostly 10 ms, and the
 * audio goes on after each where it stopped. They are in the tap and in the
 * take, and `silent` says how much of the take they are.
 */
import { expect, test, type Page } from '@playwright/test';

interface TakeClip {
  start: number;
  duration: number;
  offset: number;
  audioBuffer: AudioBuffer;
}

export interface TakeCheck {
  /** Samples of the take that are not the ones the browser delivered. */
  wrong: number;
  /** The first wrong one: its place in the take and, as the time each carries, both samples. */
  firstWrong: { at: number; taken: number; delivered: number | null } | null;
  /** Seconds of silence the browser delivered after the first audible sample. */
  silent: number;
  /** The clip's start minus the playhead as the take began (at rest, when the playback comes after it), in seconds. */
  moved: number;
  /** What the clip leaves out at its start for the latency, minus the latency, in seconds. */
  skipped: number;
  /** The place of a sample minus what was heard as it was delivered, in seconds, per reading. */
  early: number[];
}

/** Where the playback is, in seconds, and the part of it that is heard by now. */
interface Playhead {
  played: number;
  heard: number;
}

interface TimedMicrophone {
  followPlayhead(read: () => Playhead): void;
  stopFollowing(): void;
  check(clip: TakeClip): TakeCheck;
}

declare global {
  interface Window {
    __mic: TimedMicrophone;
  }
}

/** Runs in the page, before its scripts. */
function installTimedMicrophone() {
  const LEVEL_PER_SECOND = 1 / 100;
  const BLOCK = 128;
  let context: AudioContext | null = null;
  let startedAt = 0;
  /** What one source node delivered, in order: each block with the frame it was labelled with. */
  interface Tap {
    context: BaseAudioContext;
    blocks: { frame: number; samples: Float32Array }[];
    /** Where the playback rested as the node was made: a take starts at rest. */
    restedAt: number | undefined;
    playhead: (Playhead & { at: number })[];
  }
  const taps: Tap[] = [];
  let readPlayhead: (() => Playhead) | undefined;
  let following: ReturnType<typeof setInterval> | undefined;
  const tapModules = new WeakMap<BaseAudioContext, { ready: boolean; loading: Promise<void> }>();
  const TAP = `registerProcessor('timed-tap', class extends AudioWorkletProcessor {
    process([input]) {
      if (input[0]) this.port.postMessage({ frame: currentFrame, samples: input[0].slice() });
      return true;
    }
  });`;

  const addTap = (source: MediaStreamAudioSourceNode) => {
    const tap: Tap = {
      context: source.context,
      blocks: [],
      restedAt: readPlayhead?.().played,
      playhead: [],
    };
    const node = new AudioWorkletNode(source.context, 'timed-tap', { numberOfOutputs: 0 });
    node.port.onmessage = ({ data }) => tap.blocks.push(data);
    source.connect(node);
    taps.push(tap);
  };
  const createSource = AudioContext.prototype.createMediaStreamSource;
  AudioContext.prototype.createMediaStreamSource = function (stream) {
    const source = createSource.call(this, stream);
    let tapModule = tapModules.get(this);
    if (!tapModule) {
      const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }));
      const added = { ready: false, loading: this.audioWorklet.addModule(url) };
      added.loading = added.loading.then(() => void (added.ready = true));
      tapModule = added;
      tapModules.set(this, tapModule);
    }
    // At once when it can: the source of a take is made as the take starts.
    if (tapModule.ready) addTap(source);
    else void tapModule.loading.then(() => addTap(source));
    return source;
  };

  const mediaDevices = navigator.mediaDevices;
  mediaDevices.getUserMedia = async () => {
    context = new AudioContext({ sampleRate: 48000 });
    const source = new ConstantSourceNode(context, { offset: 0 });
    const destination = new MediaStreamAudioDestinationNode(context, { channelCount: 1 });
    source.connect(destination);
    startedAt = context.currentTime + 0.05;
    source.offset.setValueAtTime(0, startedAt);
    source.offset.linearRampToValueAtTime(1, startedAt + 1 / LEVEL_PER_SECOND);
    source.start();
    const track = destination.stream.getAudioTracks()[0];
    const getSettings = track.getSettings.bind(track);
    track.getSettings = () => ({
      ...getSettings(),
      deviceId: 'timed',
      channelCount: 1,
      sampleRate: 48000,
    });
    return destination.stream;
  };
  mediaDevices.enumerateDevices = async () =>
    [
      { kind: 'audioinput', deviceId: 'timed', label: 'Timed microphone', groupId: 'g' },
    ] as MediaDeviceInfo[];

  window.__mic = {
    followPlayhead(read) {
      readPlayhead = read;
      following = setInterval(() => {
        const now = read();
        for (const { context, playhead } of taps)
          playhead.push({ at: context.currentTime, ...now });
      }, 8);
    },
    stopFollowing: () => clearInterval(following),
    check({ start, offset, audioBuffer }) {
      const samples = audioBuffer.getChannelData(0);
      const rate = audioBuffer.sampleRate;
      const audible = samples.findIndex((sample) => sample > 0);
      if (audible < 0) throw new Error('The take is silent.');
      // The level rises with every sample, so one sample names its place.
      let found: { tap: Tap; first: number } | null = null;
      for (const tap of taps) {
        tap.blocks.forEach((block, n) => {
          const index = block.samples.indexOf(samples[audible]);
          if (index >= 0) found = { tap, first: n * BLOCK + index - audible };
        });
      }
      if (!found) throw new Error('No source node delivered the beginning of the take.');
      const { tap, first } = found as { tap: Tap; first: number };
      const delivered = (n: number) => tap.blocks[Math.floor(n / BLOCK)]?.samples[n % BLOCK];
      // Chromium labels a block now and then with the frame of the next one.
      const labels = tap.blocks
        .map(({ frame }, n) => ({ n, label: frame - n * BLOCK }))
        .filter(({ n }) => n * BLOCK >= first && n * BLOCK < first + samples.length)
        .map(({ label }) => label)
        .sort((a, b) => a - b);
      const startFrame = first + labels[Math.floor(labels.length / 2)];
      let wrong = 0;
      let firstWrong: TakeCheck['firstWrong'] = null;
      let silent = 0;
      for (let i = audible; i < samples.length; i++) {
        if (samples[i] === 0) silent++;
        const expected = delivered(first + i);
        if (samples[i] === expected) continue;
        wrong++;
        firstWrong ??= {
          at: i / rate,
          taken: samples[i] / LEVEL_PER_SECOND,
          delivered: expected === undefined ? null : expected / LEVEL_PER_SECOND,
        };
      }
      const { restedAt } = tap;
      if (restedAt === undefined) throw new Error('The take began before followPlayhead().');
      const takeAt = startFrame / rate;
      // Before 0.3 s the playback may not have begun, and as the last samples
      // come in the stop has already moved the playhead.
      const readings = tap.playhead.filter(
        ({ at }) => at - takeAt >= 0.3 && at - takeAt <= samples.length / rate - 0.1
      );
      const latencies = readings.map(({ played, heard }) => played - heard).sort((a, b) => a - b);
      return {
        wrong,
        firstWrong,
        silent: silent / rate,
        moved: start - restedAt,
        skipped: offset - latencies[Math.floor(latencies.length / 2)],
        early: readings.map(({ at, heard }) => start - offset + (at - takeAt) - heard),
      };
    },
  };
}

export function addTimedMicrophone(page: Page) {
  return page.addInitScript(installTimedMicrophone);
}

/**
 * The take is the audio the browser delivered, in step with playback. Silence
 * the browser put into the stream makes what follows it later than playback;
 * no recorder can tell, so it is a note on the test's result.
 */
export function expectInStep(
  check: TakeCheck,
  seconds: number,
  /** The page starts the playback after the take, and the clip keeps what it leaves out. */
  { isPlayedAfter }: { isPlayedAfter: boolean }
) {
  const { wrong, firstWrong, silent, moved, skipped } = check;
  if (silent > 0) {
    const description = `The browser delivered ${Math.round(silent * 1000)} ms of silence in this take.`;
    test.info().annotations.push({ type: 'silence', description });
  }
  expect({ wrong, firstWrong }).toEqual({ wrong: 0, firstWrong: null });
  // One reading in 8 ms at best.
  expect(check.early.length).toBeGreaterThan(seconds * 10 - 6);
  const early = [...check.early].sort((a, b) => a - b);
  // The audio clock moves in blocks, and the browser's latency varies by one or two.
  expect(early[early.length - 1] - early[0]).toBeLessThan(0.03);
  const median = early[Math.floor(early.length / 2)];
  expect(median).toBeGreaterThan(-0.004);
  if (!isPlayedAfter) {
    // Blocks of 2.7 ms: up to three.
    expect(median).toBeLessThan(0.0095);
    return;
  }
  // The time between the two starts grows with the load of the machine, so the
  // clip's own numbers are what shows a shift.
  expect(median).toBeLessThan(0.2);
  expect(Math.abs(moved)).toBeLessThan(0.004);
  expect(Math.abs(skipped)).toBeLessThan(0.008);
}
