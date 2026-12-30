import type { Midi } from '@tonejs/midi';
import {
  beatOfUnits,
  beatUnits,
  isValidTempo,
  meterChangesProblem,
  shownValue,
  tempoOf,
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
  const bad = tempos.find(({ bpm }) => !isValidTempo(bpm));
  if (bad) {
    console.warn(
      `[waveform-playlist] A tempo of ${shownValue(bad.bpm)} bpm in the MIDI file is left out: a song has 1 to 1000 bpm.`
    );
  }
  return withUsableMeters({
    tempos: perBeat(
      tempos.filter(({ bpm }) => isValidTempo(bpm)),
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

/**
 * Bpm. A MIDI file holds whole microseconds per beat, so a tempo comes back up to 0.0084
 * off (at 1000 bpm). Tempos further apart than this print as two numbers with two decimals.
 */
export const SAME_TEMPO = 0.01;
/** Beats. A file is put on its own grid of beats, so it can start a hair before a tempo change or a bar line of the song. */
export const SAME_PLACE = 0.01;

const movedBy =
  (beats: number) =>
  <T extends { readonly beat: number }>(entry: T): T =>
    entry.beat === 0
      ? entry
      : { ...entry, beat: beatOfUnits(beatUnits(entry.beat) + beatUnits(beats)) };

const secondsPerBeat = ({ tempos }: MusicalTime): number => 60 / (tempos[0]?.bpm ?? DEFAULT_BPM);

/**
 * `start` on the grid of beats at the file's first tempo, in seconds: the tempos of
 * the file then stay on the notes they are for.
 */
export function startOnGrid(time: MusicalTime, start: number): number {
  const beat = secondsPerBeat(time);
  return beatOfUnits(beatUnits(start / beat)) * beat;
}

/**
 * The tempos of a song that takes those of a file whose clips start at `start`
 * seconds. The first one also covers the time before the clips.
 */
export const temposFrom = (time: MusicalTime, start: number): MusicalTime['tempos'] =>
  time.tempos.map(movedBy(start / secondsPerBeat(time)));

/** The same for the time signatures, in a song at `tempos`. Those it cannot count in are left out (one warning). */
export const metersFrom = (
  { meters }: MusicalTime,
  start: number,
  tempos: MusicalTime['tempos']
): MusicalTime['meters'] =>
  withUsableMeters({
    tempos,
    meters: meters.map(movedBy(tempoOf({ tempos }).secondsToBeat(start))),
  }).meters;
