/**
 * The grids of a song on a timeline: what the rulers, the grid, its stripes and
 * a snap are worked out from, the musical one and that of minutes and seconds.
 */
import { BEAT_UNITS_PER_QUARTER, beatOfUnits, beatUnits } from './beatTime';
import type { MeterChange } from './meterChanges';
import type { MusicalTime, TempoChange } from './musicalTime';
import { tempoOf } from './tempoMap';
import type { TimelineAxis } from './timelineAxis';
import type { TickAxis } from './utils/beatLines';
import type { MeterEntry } from './utils/meterDetection';
import type { SnapTempo } from './utils/snap';
import type { SecondsAxis } from './utils/timeRuler';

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

/** What core's view functions take to draw a song's beats, or to snap to them. Its ticks are units of the beat grid. */
export interface SongGrid {
  readonly meterEntries: readonly MeterEntry[];
  readonly ppqn: number;
  /** The zoom at the song's typical tempo: the ruler has one step for the whole timeline. */
  readonly ticksPerPixel: number;
  /** Where the ticks are, when they are not evenly spaced. */
  readonly axis?: TickAxis;
  /** The pixel a tick is drawn at: that of a clip that starts there. */
  readonly pixelOf: (tick: number) => number;
  readonly tempo: SnapTempo;
}

/**
 * The musical grid of a song on an axis (`timeAxis` or `beatsAxis`, made for the same
 * song). A `RangeError` for tempos that are no list of a song's (`tempoOf`).
 */
export function songGrid({ tempos, meters }: MusicalTime, axis: TimelineAxis): SongGrid {
  const song = tempoOf({ tempos });
  const secondsAt = (tick: number) => song.beatToSeconds(beatOfUnits(tick));
  // Not on the grid: a position just under the middle of two lines goes to the earlier one.
  const tickAt = (seconds: number) => song.secondsToBeat(seconds) * BEAT_UNITS_PER_QUARTER;
  const isEven = axis.timebase === 'beats' || tempos.length < 2;
  const meterEntries = meterUnits(meters);
  return {
    meterEntries,
    ppqn: BEAT_UNITS_PER_QUARTER,
    ticksPerPixel: BEAT_UNITS_PER_QUARTER / typicalPixelsPerBeat(tempos, axis),
    ...(isEven
      ? {}
      : {
          axis: {
            pixelAt: (tick: number) => axis.pixelAtBeat(beatOfUnits(tick)),
            tickAt: (pixel: number) => axis.beatAtPixel(pixel) * BEAT_UNITS_PER_QUARTER,
          },
        }),
    pixelOf: (tick) => axis.clipBox({ start: secondsAt(tick), duration: 0 }).left,
    tempo: {
      ppqn: BEAT_UNITS_PER_QUARTER,
      meterEntries,
      secondsToTicks: tickAt,
      ticksToSeconds: secondsAt,
    },
  };
}

const pixelsPerSecond = ({ sampleRate, samplesPerPixel }: TimelineAxis): number =>
  sampleRate / samplesPerPixel;

/** How wide a beat is where the song has its typical tempo. */
const typicalPixelsPerBeat = (tempos: readonly TempoChange[], axis: TimelineAxis): number =>
  axis.timebase === 'beats'
    ? axis.pixelAtBeat(1)
    : (60 * pixelsPerSecond(axis)) / typicalBpm(tempos);

/** What core's `computeTimeTicks` and `snapSample` take to draw minutes and seconds, or to snap to them. */
export interface TimeGrid {
  readonly sampleRate: number;
  /** The zoom; on even bars that at the song's typical tempo, since the ruler has one step for the whole timeline. */
  readonly samplesPerPixel: number;
  /** Where the seconds are, when bars are evenly spaced instead. */
  readonly secondsAxis?: SecondsAxis;
}

/** The grid of minutes and seconds on an axis made for a song of these tempos. */
export function timeGrid({ tempos }: Pick<MusicalTime, 'tempos'>, axis: TimelineAxis): TimeGrid {
  const { sampleRate, samplesPerPixel } = axis;
  if (axis.timebase === 'seconds') return { sampleRate, samplesPerPixel };
  const secondsPerPixel = 60 / (typicalBpm(tempos) * axis.pixelAtBeat(1));
  return { sampleRate, samplesPerPixel: sampleRate * secondsPerPixel, secondsAxis: axis };
}
