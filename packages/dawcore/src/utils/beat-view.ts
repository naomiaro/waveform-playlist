/**
 * Beats and pixels of a view that draws bars evenly. The song counts in beats;
 * `ticks-per-pixel` counts 960 ticks to one, and core's view functions
 * (`computeMusicalTicks`, `snapTick`, `ticksToBarBeat`) get the units of the
 * beat grid as their ticks. A place goes to its unit before it goes to a pixel,
 * as the lines of the grid do, so a clip on a line is drawn on its pixel.
 */
import { BEAT_UNITS_PER_QUARTER, beatUnits } from '@waveform-playlist/core';
import type { MeterChange, MeterEntry, SongTempo } from '@waveform-playlist/core';

/** The ticks in a beat of `ticks-per-pixel`. */
export const TICKS_PER_BEAT = 960;

/** The zoom of a view that draws bars evenly. */
export interface BeatZoom {
  readonly ticksPerPixel: number;
}

/** Such a view of a song. */
export interface BeatView extends BeatZoom {
  _songTempo(): SongTempo;
}

/** The units of the beat grid in one pixel. */
export const unitsPerPixel = ({ ticksPerPixel }: BeatZoom): number =>
  (ticksPerPixel * BEAT_UNITS_PER_QUARTER) / TICKS_PER_BEAT;

/** The unit a time is on. */
export const unitsAt = (tempo: SongTempo, seconds: number): number =>
  beatUnits(tempo.secondsToBeat(seconds));

/** Where a beat is drawn: not a whole pixel. */
export const pixelAtBeat = (beat: number, zoom: BeatZoom): number =>
  beatUnits(beat) / unitsPerPixel(zoom);

/** The beat at a pixel, not rounded. */
export const beatAtPixel = (pixel: number, { ticksPerPixel }: BeatZoom): number =>
  (pixel * ticksPerPixel) / TICKS_PER_BEAT;

/** Where a time is drawn: not a whole pixel. */
export const pixelAtSeconds = (seconds: number, view: BeatView): number =>
  pixelAtBeat(view._songTempo().secondsToBeat(seconds), view);

/** The time at a pixel. */
export const secondsAtPixel = (pixel: number, view: BeatView): number =>
  view._songTempo().beatToSeconds(beatAtPixel(pixel, view));

const counted = new WeakMap<readonly MeterChange[], readonly MeterEntry[]>();

/** Time signatures in units of the beat grid, for core's view functions: the same list for the same one. */
export function meterUnits(meters: readonly MeterChange[]): readonly MeterEntry[] {
  const known = counted.get(meters);
  if (known) return known;
  const entries = meters.map(({ beat, numerator, denominator }) => ({
    tick: beatUnits(beat),
    numerator,
    denominator,
  }));
  counted.set(meters, entries);
  return entries;
}
