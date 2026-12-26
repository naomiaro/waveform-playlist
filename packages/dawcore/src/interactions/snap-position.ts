import {
  isSnapTo,
  snapSample,
  snapsInTicks,
  snapTick,
  snapTickLine,
  type AnnotationTempo,
  type MeterEntry,
  type SampleSnapGrid,
  type SnapTo,
  type TickSnapGrid,
} from '@waveform-playlist/core';

type Tempo = Pick<AnnotationTempo, 'secondsToTicks' | 'ticksToSeconds'>;

/** What the snap of a drag reads from the editor. */
export interface SnapHost {
  readonly snapTo: SnapTo;
  readonly scaleMode: 'temporal' | 'beats';
  readonly effectiveSampleRate: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  readonly samplesPerPixel: number;
  /** The beats ruler's zoom, for `'smart'` in beats mode. */
  readonly ticksPerPixel: number;
  readonly ppqn: number;
  readonly _meterEntries: readonly MeterEntry[];
  _secondsToTicks(seconds: number): number;
  _ticksToSeconds(ticks: number): number;
}

/** True when the editor's snap value snaps: a `SnapTo` other than `'off'`. */
export function isSnapping(host: SnapHost): boolean {
  return isSnapTo(host.snapTo) && host.snapTo !== 'off';
}

function tickGrid(host: SnapHost): TickSnapGrid {
  return { meterEntries: host._meterEntries, ppqn: host.ppqn, ticksPerPixel: host.ticksPerPixel };
}

function sampleGrid(host: SnapHost): SampleSnapGrid {
  return {
    scaleMode: host.scaleMode,
    sampleRate: host.effectiveSampleRate,
    samplesPerPixel: host.samplesPerPixel,
  };
}

/**
 * A time in seconds, snapped with the editor's value: on the musical grid in
 * ticks (from `tick` when the caller holds it, else converted), or, for a time
 * value and `'smart'` in time mode, in samples, never through ticks. Unchanged
 * when the editor does not snap.
 */
export function snapSecondsAt(host: SnapHost, seconds: number, tick?: number): number {
  if (!isSnapping(host)) return seconds;
  if (snapsInTicks(host.snapTo, host.scaleMode)) {
    const at = tick ?? host._secondsToTicks(seconds);
    const line = snapTickLine(at, host.snapTo, tickGrid(host));
    // No grid: the time itself, not a round trip through the page's tempo.
    return line === null ? seconds : host._ticksToSeconds(line);
  }
  const rate = host.effectiveSampleRate;
  return snapSample(seconds * rate, host.snapTo, sampleGrid(host)) / rate;
}

/**
 * A position in ticks, snapped with the editor's value: on the musical grid,
 * or, for a time value, at the snapped time of the tick, converted back
 * (with rounding tempo callbacks, a whole tick). `tempo` is the tempo the tick
 * is at. Unchanged when the editor does not snap.
 */
export function snapTickAt(host: SnapHost, tick: number, tempo: Tempo): number {
  if (!isSnapping(host)) return tick;
  if (snapsInTicks(host.snapTo, host.scaleMode)) {
    return snapTick(tick, host.snapTo, tickGrid(host));
  }
  const rate = host.effectiveSampleRate;
  const seconds = tempo.ticksToSeconds(tick);
  return tempo.secondsToTicks(snapSample(seconds * rate, host.snapTo, sampleGrid(host)) / rate);
}
