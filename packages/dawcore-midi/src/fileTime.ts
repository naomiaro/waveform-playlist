import type { Midi } from '@tonejs/midi';
import {
  BEAT_UNITS_PER_QUARTER,
  beatOfUnits,
  meterChangesProblem,
  shownValue,
  type MusicalTime,
} from '@waveform-playlist/core';

/** What a file that names no tempo plays at. */
const DEFAULT_BPM = 120;
const DEFAULT_METER = { numerator: 4, denominator: 4 };

/**
 * One entry per beat, the later of two that share one, with `first` where the
 * file has none at 0. `@tonejs/midi` gives them in the order of their ticks.
 */
function perBeat<T extends { readonly beat: number }>(entries: readonly T[], first: T): T[] {
  if (entries.length === 0) return [];
  const byBeat = new Map<number, T>([[first.beat, first]]);
  for (const entry of entries) byBeat.set(entry.beat, entry);
  return [...byBeat.values()];
}

/** `time`, without its time signatures when a song cannot count in them (one warning). */
function withUsableMeters(time: MusicalTime): MusicalTime {
  if (time.meters.length === 0) return time;
  const problem = meterChangesProblem(time.meters);
  if (problem === null) return time;
  console.warn(
    `[waveform-playlist] The time signatures of the MIDI file are left out: ${problem}. ` +
      'Its notes and tempos are loaded.'
  );
  return { ...time, meters: [] };
}

/** A file's tempos and time signatures, in quarter notes. A list is empty when it has none. */
export function musicalTimeOf({ header }: Midi): MusicalTime {
  const tempos = header.tempos.map(({ ticks, bpm }) => ({ beat: ticks / header.ppq, bpm }));
  const bad = tempos.find(({ bpm }) => !(Number.isFinite(bpm) && bpm > 0));
  if (bad) {
    console.warn(
      `[waveform-playlist] A tempo of ${shownValue(bad.bpm)} bpm in the MIDI file is left out.`
    );
  }
  return withUsableMeters({
    tempos: perBeat(
      tempos.filter(({ bpm }) => Number.isFinite(bpm) && bpm > 0),
      { beat: 0, bpm: DEFAULT_BPM }
    ),
    meters: perBeat(
      header.timeSignatures.map(({ ticks, timeSignature: [numerator, denominator] }) => ({
        beat: ticks / header.ppq,
        numerator,
        denominator,
      })),
      { beat: 0, ...DEFAULT_METER }
    ),
  });
}

const movedBy =
  (beats: number) =>
  <T extends { readonly beat: number }>(entry: T): T =>
    entry.beat === 0 ? entry : { ...entry, beat: entry.beat + beats };

/**
 * A file's time for clips that start `start` seconds into a song, and where that
 * is: its first tempo and time signature also cover the time before the clips.
 * The start is on the grid of beats, so that the tempos stay on the notes they
 * are for.
 */
export function startingAt(
  time: MusicalTime,
  start: number
): { readonly start: number; readonly musicalTime: MusicalTime } {
  const beatsPerSecond = (time.tempos[0]?.bpm ?? DEFAULT_BPM) / 60;
  const beats = beatOfUnits(Math.round(start * beatsPerSecond * BEAT_UNITS_PER_QUARTER));
  if (beats === 0) return { start: 0, musicalTime: time };
  return {
    start: beats / beatsPerSecond,
    musicalTime: withUsableMeters({
      tempos: time.tempos.map(movedBy(beats)),
      meters: time.meters.map(movedBy(beats)),
    }),
  };
}
