/**
 * The musical grid of a song on a timeline that spaces time evenly: what the
 * beats ruler, the grid, its stripes and a musical snap are worked out from.
 */
import { BEAT_UNITS_PER_QUARTER, beatOfUnits, beatUnits } from './beatTime';
import { clipTimelineSamples } from './clipTime';
import type { MeterChange } from './meterChanges';
import type { MusicalTime, TempoChange } from './musicalTime';
import { tempoOf } from './tempoMap';
import type { TickAxis } from './utils/beatLines';
import type { MeterEntry } from './utils/meterDetection';
import type { SnapTempo } from './utils/snap';

/** The tempo of a song in which none was set. */
const DEFAULT_BPM = 120;

interface Counted {
  /** The time signatures as they were when counted: a list can be changed in place. */
  snapshot: readonly MeterChange[];
  entries: readonly MeterEntry[];
}

const counted = new WeakMap<readonly MeterChange[], Counted>();

const isAsCounted = (snapshot: readonly MeterChange[], meters: readonly MeterChange[]): boolean =>
  snapshot.length === meters.length &&
  snapshot.every(
    ({ beat, numerator, denominator }, i) =>
      beat === meters[i].beat &&
      numerator === meters[i].numerator &&
      denominator === meters[i].denominator
  );

/**
 * Time signatures with their beats in units of the beat grid
 * (`BEAT_UNITS_PER_QUARTER`), which is what core's view functions
 * (`computeMusicalTicks`, `snapTick`, `ticksToBarBeat`) take as their ticks. The
 * same list for the same one, while its values stay the same.
 */
export function meterUnits(meters: readonly MeterChange[]): readonly MeterEntry[] {
  const known = counted.get(meters);
  if (known && isAsCounted(known.snapshot, meters)) return known.entries;
  const entries = meters.map(({ beat, numerator, denominator }) => ({
    tick: beatUnits(beat),
    numerator,
    denominator,
  }));
  counted.set(meters, { snapshot: meters.map((meter) => ({ ...meter })), entries });
  return entries;
}

/**
 * The tempo the ruler's one step is chosen for: the middle one of the song's
 * tempos by size, the faster of two. Not an average, which one very fast or slow
 * passage would move.
 */
function typicalBpm(tempos: readonly TempoChange[]): number {
  if (tempos.length === 0) return DEFAULT_BPM;
  const sorted = tempos.map(({ bpm }) => bpm).sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}

/** Past every view, and still a number the pixel arithmetic can go on with. */
const FARTHEST_SECOND = 1e200;

const between = (value: number, limit: number): number => Math.max(-limit, Math.min(limit, value));

/**
 * A conversion of the tempo map, which throws past what a number can hold. An
 * extreme tempo gets there inside a view, where a throw would take the page
 * down: `NaN`, which is no place, and `farthest` for a line that is drawn nowhere.
 */
function converted(convert: (at: number) => number, at: number, farthest = NaN): number {
  try {
    return convert(at);
  } catch {
    return Math.sign(at) * farthest;
  }
}

/** What core's view functions take to draw a song's beats, or to snap to them. Its ticks are units of the beat grid. */
export interface SongGrid {
  readonly meterEntries: readonly MeterEntry[];
  readonly ppqn: number;
  /** The zoom at the song's typical tempo: the ruler has one step for the whole timeline. */
  readonly ticksPerPixel: number;
  /** Where the ticks are, for a song of several tempos. */
  readonly axis?: TickAxis;
  /** The pixel a tick is drawn at: that of a clip that starts there. */
  readonly pixelOf: (tick: number) => number;
  readonly tempo: SnapTempo;
}

/**
 * The grid of a song on a view of `sampleRate` and `samplesPerPixel`. A
 * `RangeError` for tempos that are no list of a song's (`tempoOf`).
 */
export function songGrid(
  { tempos, meters }: MusicalTime,
  { sampleRate, samplesPerPixel }: { sampleRate: number; samplesPerPixel: number }
): SongGrid {
  const song = tempoOf({ tempos });
  const secondsAt = (tick: number) => song.beatToSeconds(beatOfUnits(tick));
  // Not on the grid: a position just under the middle of two lines goes to the earlier one.
  const tickAt = (seconds: number) => song.secondsToBeat(seconds) * BEAT_UNITS_PER_QUARTER;
  const drawnSecond = (tick: number) =>
    between(converted(secondsAt, tick, FARTHEST_SECOND), FARTHEST_SECOND);
  const pixelsPerSecond = sampleRate / samplesPerPixel;
  const meterEntries = meterUnits(meters);
  return {
    meterEntries,
    ppqn: BEAT_UNITS_PER_QUARTER,
    ticksPerPixel: (typicalBpm(tempos) * BEAT_UNITS_PER_QUARTER) / (60 * pixelsPerSecond),
    ...(tempos.length > 1
      ? {
          axis: {
            pixelAt: (tick: number) => drawnSecond(tick) * pixelsPerSecond,
            tickAt: (pixel: number) =>
              between(
                converted(tickAt, pixel / pixelsPerSecond, Number.MAX_SAFE_INTEGER),
                Number.MAX_SAFE_INTEGER
              ),
          },
        }
      : {}),
    pixelOf: (tick) =>
      Math.floor(
        clipTimelineSamples({ start: drawnSecond(tick), duration: 0 }, sampleRate).startSample /
          samplesPerPixel
      ),
    tempo: {
      ppqn: BEAT_UNITS_PER_QUARTER,
      meterEntries,
      secondsToTicks: (seconds) => converted(tickAt, seconds),
      ticksToSeconds: (tick) => converted(secondsAt, tick),
    },
  };
}
