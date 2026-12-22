/**
 * A microphone whose level is the time, to test that a take is in step with
 * playback (#1294): the sample captured at second t of the microphone's life
 * has the value t / 100, so each sample of the saved clip says when it was
 * captured. The page samples where the playhead was at each of those times;
 * `drift` is a clip sample's place on the timeline minus the playhead's when
 * the sample was captured. In step it is the same all through the clip: a
 * constant (the latency the readout runs ahead by) and no jump.
 */
import type { Page } from '@playwright/test';

interface TakeClip {
  start: number;
  duration: number;
  offset: number;
  audioBuffer: AudioBuffer;
}

interface TimedMicrophone {
  followPlayhead(read: () => number): void;
  drift(clip: TakeClip): number[];
}

declare global {
  interface Window {
    __mic: TimedMicrophone;
  }
}

/** Runs in the page, before its scripts. */
function installTimedMicrophone() {
  const LEVEL_PER_SECOND = 1 / 100;
  let context: AudioContext | null = null;
  let startedAt = 0;
  const playhead: { mic: number; head: number }[] = [];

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
      setInterval(() => {
        if (context) playhead.push({ mic: context.currentTime - startedAt, head: read() });
      }, 8);
    },
    drift({ start, offset, audioBuffer }) {
      const samples = audioBuffer.getChannelData(0);
      const rate = audioBuffer.sampleRate;
      const out: number[] = [];
      // From 0.3 s in: before that the readout may still be at the start.
      for (let i = Math.round(0.3 * rate); i < samples.length; i += Math.round(0.1 * rate)) {
        const captured = samples[i] / LEVEL_PER_SECOND;
        const seen = playhead.find(({ mic }) => mic >= captured);
        if (seen) out.push(start + i / rate - offset - seen.head);
      }
      return out;
    },
  };
}

export function addTimedMicrophone(page: Page) {
  return page.addInitScript(installTimedMicrophone);
}

/** How far a take moves against playback, and by how much it is off, in seconds. */
export function stepOf(drift: readonly number[]) {
  return {
    points: drift.length,
    spread: Math.max(...drift) - Math.min(...drift),
    largest: Math.max(...drift.map(Math.abs)),
  };
}
