import {
  BEAT_UNITS_PER_QUARTER,
  beatOfUnits,
  beatUnits,
  meterChangesProblem,
  tempoOf,
  type MeterChange,
  type MusicalTime,
  type TempoChange,
  type TempoInterpolation,
} from '@waveform-playlist/core';
import { SAME_PLACE, SAME_TEMPO } from './fileTime';

const FIRST_TEMPO: TempoChange = { beat: 0, bpm: 120 };
const FIRST_METER: MeterChange = { beat: 0, numerator: 4, denominator: 4 };
const NEAR = SAME_PLACE * BEAT_UNITS_PER_QUARTER;

/** What a file covers of a song. */
export interface FileStretch {
  /** Where its clips start, in seconds. */
  readonly start: number;
  /** Where its last note ends, in quarter notes from there. */
  readonly lengthBeats: number;
  /** Where its clips end, in seconds from there, when they are shorter than that. */
  readonly duration?: number | null;
}

const isSameSignature = (a: MeterChange, b: MeterChange) =>
  a.numerator === b.numerator && a.denominator === b.denominator;

const isSameMeters = (a: readonly MeterChange[], b: readonly MeterChange[]) =>
  a.length === b.length &&
  a.every((meter, i) => meter.beat === b[i].beat && isSameSignature(meter, b[i]));

const barUnits = ({ numerator, denominator }: MeterChange) =>
  (numerator * 4 * BEAT_UNITS_PER_QUARTER) / denominator;

/** The entry that counts at `units`, of a list from beat 0 on. */
const entryAt = <T extends { readonly beat: number }>(entries: readonly T[], units: number): T =>
  entries.filter(({ beat }) => beatUnits(beat) <= units).pop() ?? entries[0];

/** The first bar line at `units` or after it; one just before it counts too. */
function barLineFrom(units: number, meters: readonly MeterChange[]): number {
  const meter = entryAt(meters, units);
  const from = beatUnits(meter.beat);
  // Not past the next time signature, which begins on a bar line of this one.
  return from + Math.ceil((units - NEAR - from) / barUnits(meter)) * barUnits(meter);
}

const before = <T extends { readonly beat: number }>(entries: readonly T[], units: number) =>
  entries.filter(({ beat }) => beatUnits(beat) < units);
const after = <T extends { readonly beat: number }>(entries: readonly T[], units: number) =>
  entries.filter(({ beat }) => beatUnits(beat) > units);

/** How a tempo is reached over `share` of the way it was reached over before: the same line, cut. */
function cut(interpolation: TempoInterpolation | undefined, share: number) {
  if (typeof interpolation !== 'object' || share === 1) return interpolation;
  // The curve is an exponential, whose rate is twice this logarithm: a part of it has that part of the rate.
  const { slope } = interpolation;
  const rate = Math.log((1 - slope) / slope) * share;
  return { ...interpolation, slope: 1 / (1 + Math.exp(rate)) };
}

/** Not at once. */
const isReached = (tempo: TempoChange | undefined): boolean =>
  tempo?.interpolation !== undefined && tempo.interpolation !== 'step';

/** The song's tempos before `start`, with the part of a ramp that crosses it. */
function temposUpTo(tempos: readonly TempoChange[], start: number): TempoChange[] {
  const kept = before(tempos, start);
  const next = tempos[kept.length];
  const last = kept[kept.length - 1];
  // A beat has one tempo, and the file's is at `start`: the ramp ends one unit before.
  const end = start - 1;
  if (!next || !isReached(next) || !last || beatUnits(last.beat) >= end) return kept;
  const from = beatUnits(last.beat);
  const beat = beatOfUnits(end);
  const share = (end - from) / (beatUnits(next.beat) - from);
  const bpm = tempoOf({ tempos }).bpmAt(beat);
  return [...kept, { beat, bpm, interpolation: cut(next.interpolation, share) }];
}

/** The song's tempos from `end` on: the one it has there, then its later changes. */
function temposFrom(tempos: readonly TempoChange[], end: number): TempoChange[] {
  const beat = beatOfUnits(end);
  const [next, ...later] = after(tempos, end);
  const own = { beat, bpm: tempoOf({ tempos }).bpmAt(beat) };
  if (!next) return [own];
  if (!isReached(next)) return [own, next, ...later];
  const from = beatUnits(entryAt(tempos, end).beat);
  const to = beatUnits(next.beat);
  const rest = cut(next.interpolation, (to - end) / (to - from));
  return [own, { ...next, interpolation: rest }, ...later];
}

/** Without the tempos from `start` to `end` that go on with the one before them. */
function withoutRepeats(tempos: readonly TempoChange[], start: number, end: number): TempoChange[] {
  return tempos.reduce<TempoChange[]>((kept, tempo, index) => {
    const last = kept[kept.length - 1];
    const isRepeat =
      last !== undefined &&
      beatUnits(tempo.beat) >= start &&
      beatUnits(tempo.beat) <= end &&
      !isReached(tempos[index + 1]) &&
      last.bpm === tempo.bpm;
    return isRepeat ? kept : [...kept, tempo];
  }, []);
}

const isSameList = (a: readonly TempoChange[], b: readonly TempoChange[]): boolean =>
  a.length === b.length &&
  a.every((tempo, i) => {
    const other = b[i];
    return (
      beatUnits(tempo.beat) === beatUnits(other.beat) &&
      tempo.bpm === other.bpm &&
      (tempo.interpolation === other.interpolation || (!isReached(tempo) && !isReached(other)))
    );
  });

const movedTo = <T extends { readonly beat: number }>(entries: readonly T[], start: number): T[] =>
  entries.map((entry) => ({ ...entry, beat: beatOfUnits(start + beatUnits(entry.beat)) }));

/** Whether the song counts its bars as the file does, from `start` to `end`. */
function countsAlike(
  song: readonly MeterChange[],
  file: readonly MeterChange[],
  [start, end]: readonly [number, number]
) {
  const own = entryAt(song, start);
  return (
    before(file, end).every((meter) => isSameSignature(meter, own)) &&
    before(after(song, start), end).every((meter) => isSameSignature(meter, own))
  );
}

/**
 * The time signatures of a song with those of a file from `start` on, and the end of
 * the bar the file ends in. `null` when the song keeps its own: it counts as the file
 * does already, or it cannot (one warning).
 */
function withFileMeters(
  song: readonly MeterChange[],
  file: readonly MeterChange[],
  {
    start,
    isOnLine,
    endIn,
  }: { start: number; isOnLine: boolean; endIn(counted: readonly MeterChange[]): number }
): { readonly meters: readonly MeterChange[]; readonly end: number } | null {
  if (file.length === 0 || countsAlike(song, file, [start, endIn(song)])) return null;
  const counted = [...before(song, start), ...file];
  const end = endIn(counted);
  const back = { ...entryAt(song, end), beat: beatOfUnits(end) };
  const meters = [...before(counted, end), back, ...after(song, end)].filter(
    (meter, i, all) =>
      !(i > 0 && [start, end].includes(beatUnits(meter.beat)) && isSameSignature(meter, all[i - 1]))
  );
  const problem = isOnLine
    ? meterChangesProblem(meters)
    : `it starts at beat ${Number(beatOfUnits(start).toFixed(2))}, which is not on a bar line`;
  if (problem === null) return isSameMeters(meters, song) ? null : { meters, end };
  console.warn(
    '[waveform-playlist] The time signatures of a MIDI file do not fit where it is added, ' +
      `and the song keeps its own there: ${problem}`
  );
  return null;
}

/**
 * The time of a song that has the tempos of a file only where the file plays, up to
 * the end of the bar its last note ends in, and its own again after that. The time
 * signatures of the file count there too when its start and the song's later time
 * signatures are on bar lines; otherwise a console warning says that they do not.
 * `null` when nothing changes.
 */
export function withRegion(
  song: MusicalTime,
  file: MusicalTime,
  { start: seconds, lengthBeats, duration }: FileStretch
): MusicalTime | null {
  if (!(lengthBeats > 0) || (file.tempos.length === 0 && file.meters.length === 0)) return null;
  const tempos = song.tempos.length > 0 ? song.tempos : [FIRST_TEMPO];
  const meters = song.meters.length > 0 ? song.meters : [FIRST_METER];

  const own = tempoOf({ tempos });
  const given = beatUnits(own.secondsToBeat(seconds));
  const line = barLineFrom(given, meters);
  const isOnLine = Math.abs(line - given) <= NEAR;
  const start = isOnLine ? line : given;

  // The rounding of a MIDI file is not another tempo: the song's own is exact.
  const fileTempos = movedTo(file.tempos, start).map((tempo) => {
    const bpm = own.bpmAt(tempo.beat);
    return Math.abs(bpm - tempo.bpm) <= SAME_TEMPO ? { ...tempo, bpm } : tempo;
  });
  const opened =
    fileTempos.length > 0 ? [...temposUpTo(tempos, start), ...fileTempos] : [...tempos];
  const clipsEnd =
    duration == null
      ? Infinity
      : beatUnits(tempoOf({ tempos: opened }).secondsToBeat(seconds + duration));
  const lastEnd = Math.min(start + beatUnits(lengthBeats), clipsEnd);
  const endIn = (counted: readonly MeterChange[]) => {
    const end = barLineFrom(lastEnd, counted);
    return end > start ? end : barLineFrom(start + NEAR + 1, counted);
  };

  const placed = withFileMeters(meters, movedTo(file.meters, start), { start, isOnLine, endIn });
  const end = placed?.end ?? endIn(meters);
  const newMeters = placed?.meters ?? song.meters;

  const placedTempos =
    fileTempos.length > 0
      ? withoutRepeats([...before(opened, end), ...temposFrom(tempos, end)], start, end)
      : tempos;
  // A repeat of the song's own under the file is no difference either.
  const isSameTempos = isSameList(placedTempos, withoutRepeats(tempos, start, end));
  if (isSameTempos && newMeters === song.meters) return null;
  return { tempos: isSameTempos ? song.tempos : placedTempos, meters: newMeters };
}
