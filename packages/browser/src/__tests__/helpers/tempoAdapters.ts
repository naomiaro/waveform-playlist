// Fake adapters with a tempo, for the tests of what follows it.
import { recordingAdapter, type RecordingAdapter } from './arrangementProvider';

/** An adapter with one tempo, as the Tone.js one; it starts at 120 bpm. */
export function tempoAdapter(ppqn = 960): RecordingAdapter {
  let bpm = 120;
  return Object.assign(recordingAdapter(), {
    ppqn,
    setTempo: (next: number) => {
      bpm = next;
    },
    ticksToSeconds: (tick: number) => (tick * 60) / (bpm * ppqn),
    secondsToTicks: (seconds: number) => Math.round((seconds * bpm * ppqn) / 60),
    secondsToTicksExact: (seconds: number) => (seconds * bpm * ppqn) / 60,
  });
}

/** 120 bpm to tick 3840 (2 s), then the tempo that was set. */
export function tickTempoAdapter(): RecordingAdapter {
  let later = 120;
  return Object.assign(recordingAdapter(), {
    setTempo: (bpm: number) => {
      later = bpm;
    },
    ticksToSeconds: (tick: number) =>
      Math.min(tick, 3840) / 1920 + (Math.max(0, tick - 3840) * 60) / (later * 960),
    secondsToTicks: (time: number) =>
      Math.round(time <= 2 ? time * 1920 : 3840 + ((time - 2) * later * 960) / 60),
  });
}
