import type { Midi } from '@tonejs/midi';
import { meterEntriesProblem, shownValue, type MusicalTime } from '@waveform-playlist/core';

/** What a file that names no tempo plays at. */
const DEFAULT_BPM = 120;
const DEFAULT_METER = { numerator: 4, denominator: 4 };

/**
 * One entry per tick, the later of two that share one, with `first` where the
 * file has none at 0. `@tonejs/midi` gives them in the order of their ticks.
 */
function perTick<T extends { readonly tick: number }>(entries: readonly T[], first: T): T[] {
  if (entries.length === 0) return [];
  const byTick = new Map<number, T>([[first.tick, first]]);
  for (const entry of entries) byTick.set(entry.tick, entry);
  return [...byTick.values()];
}

/** `time`, without its time signatures when a song cannot count in them (one warning). */
function withUsableMeters(time: MusicalTime & { readonly ppqn: number }): typeof time {
  if (time.meters.length === 0) return time;
  const problem = meterEntriesProblem(time.meters, time.ppqn);
  if (problem === null) return time;
  console.warn(
    `[waveform-playlist] The time signatures of the MIDI file are left out: ${problem}. ` +
      'Its notes and tempos are loaded.'
  );
  return { ...time, meters: [] };
}

/** A file's tempos and time signatures, in its own ticks. A list is empty when it has none. */
export function musicalTimeOf({ header }: Midi): MusicalTime & { readonly ppqn: number } {
  const tempos = header.tempos.map(({ ticks, bpm }) => ({ tick: ticks, bpm }));
  const bad = tempos.find(({ bpm }) => !(Number.isFinite(bpm) && bpm > 0));
  if (bad) {
    console.warn(
      `[waveform-playlist] A tempo of ${shownValue(bad.bpm)} bpm in the MIDI file is left out.`
    );
  }
  return withUsableMeters({
    ppqn: header.ppq,
    tempos: perTick(
      tempos.filter(({ bpm }) => Number.isFinite(bpm) && bpm > 0),
      { tick: 0, bpm: DEFAULT_BPM }
    ),
    meters: perTick(
      header.timeSignatures.map(({ ticks, timeSignature: [numerator, denominator] }) => ({
        tick: ticks,
        numerator,
        denominator,
      })),
      { tick: 0, ...DEFAULT_METER }
    ),
  });
}

const movedBy =
  (ticks: number) =>
  <T extends { readonly tick: number }>(entry: T): T =>
    entry.tick === 0 ? entry : { ...entry, tick: entry.tick + ticks };

/**
 * A file's time for clips that start `start` seconds into a song, and where that
 * is: its first tempo and time signature also cover the time before the clips.
 * The start is the nearest whole tick of the file, so that the tempos stay on the
 * notes they are for.
 */
export function startingAt(
  time: MusicalTime & { readonly ppqn: number },
  start: number
): { readonly start: number; readonly musicalTime: MusicalTime } {
  const ticksPerSecond = ((time.tempos[0]?.bpm ?? DEFAULT_BPM) / 60) * time.ppqn;
  const ticks = Math.round(start * ticksPerSecond);
  if (ticks === 0) return { start: 0, musicalTime: time };
  return {
    start: ticks / ticksPerSecond,
    musicalTime: withUsableMeters({
      ...time,
      tempos: time.tempos.map(movedBy(ticks)),
      meters: time.meters.map(movedBy(ticks)),
    }),
  };
}
