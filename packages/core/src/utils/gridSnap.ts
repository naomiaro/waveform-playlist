/** Snapping a tick to the lines of a musical grid. */
import { isPositiveFinite } from '../positiveFinite';
import type { TickAxis } from './beatLines';
import { ticksPerBar } from './beatsAndBars';
import type { MeterEntry } from './meterDetection';
import { snapToTicks, type SnapTo } from './musicalTicks';

/**
 * Snaps a tick position to the nearest grid boundary defined by `snapTo`.
 *
 * Finds the meter entry active at the tick position, then the BAR containing
 * the tick, and snaps relative to that bar's start: grid lines restart at
 * each bar line (the same rule as `@dawcore/transport`'s `quantizeTick` and
 * the drawn ruler grid), so odd meters stay aligned — in 7/8 at 960 PPQN a
 * quarter-note grid is 0, 960, 1920, 2880 and then the bar line at 3360,
 * never 3840. A subdivision longer than the bar leaves only the bar lines.
 * An exact tie snaps up; a tick already on a line stays put. Unlike
 * `quantizeTick`, the result is not rounded (a fractional grid size at an
 * unusual PPQN gives a fractional tick), triplet steps use the rounded
 * `snapToTicks` value, negative ticks are accepted (the lattice extends
 * backwards) and meter entries need not sit on bar boundaries of the
 * preceding meter (the next line is capped at the following entry).
 *
 * Returns the original tick unchanged when `snapTo` is not a musical value
 * (`'off'`, `'smart'`, a time value, or a string that is not a `SnapTo`),
 * when `ppqn` is one `isValidPpqn` refuses, or where the time signature gives
 * no grid (a denominator of 0).
 */
export function snapTickToGrid(
  tick: number,
  snapTo: SnapTo,
  meterEntries: readonly MeterEntry[],
  ppqn = 960
): number {
  const lines = gridLinesAround(tick, snapTo, meterEntries, ppqn);
  return lines ? nearerLine(tick, lines) : tick;
}

/**
 * The nearer of two grid lines on the timeline drawn; a tie goes to the later
 * one. A tie is within a rounding step of one: a position worked out from
 * seconds can land a hair below it.
 */
export function nearerLine(
  tick: number,
  [previous, next]: readonly [number, number],
  axis?: TickAxis
): number {
  if (tick === previous) return previous;
  const place = (tick: number) => (axis ? axis.pixelAt(tick) : tick);
  const at = place(tick);
  const [before, after] = [at - place(previous), place(next) - at];
  return before < after * (1 - 1e-9) ? previous : next;
}

/** The lines of a musical snap value at or before a tick and after it, or `null` where there is no grid. */
export function gridLinesAround(
  tick: number,
  snapTo: SnapTo,
  meterEntries: readonly MeterEntry[],
  ppqn: number
): [number, number] | null {
  if (snapTo === 'off') return null;

  // Find the active meter entry for this tick, and where the next one starts
  let meter = meterEntries[0] ?? { tick: 0, numerator: 4, denominator: 4 };
  let nextEntryTick = Infinity;
  for (const entry of meterEntries) {
    if (entry.tick <= tick) {
      meter = entry;
    } else {
      nextEntryTick = entry.tick;
      break;
    }
  }

  const ts: [number, number] = [meter.numerator, meter.denominator];
  const gridSize = snapToTicks(snapTo, ts, ppqn);
  const barLength = ticksPerBar(ts, ppqn);
  // No grid (a denominator of 0), or a tick that is no place.
  if (
    !isPositiveFinite(gridSize) ||
    barLength === Infinity ||
    !Number.isFinite(tick - meter.tick)
  ) {
    return null;
  }
  if (!(barLength > 0)) {
    // Degenerate entry (numerator 0): no bars to anchor to — a plain grid from
    // the entry rather than a NaN that would flow into clip positions.
    const line = meter.tick + Math.floor((tick - meter.tick) / gridSize) * gridSize;
    return [line, line + gridSize];
  }

  // Snap within the bar containing the tick; the line after the bar's last
  // whole subdivision is the next bar line — or the next meter entry, when
  // a hand-built map puts one off the bar grid (the drawn grid ends the
  // segment there too).
  const barStart = meter.tick + Math.floor((tick - meter.tick) / barLength) * barLength;
  const previous = barStart + Math.floor((tick - barStart) / gridSize) * gridSize;
  return [previous, Math.min(previous + gridSize, barStart + barLength, nextEntryTick)];
}
