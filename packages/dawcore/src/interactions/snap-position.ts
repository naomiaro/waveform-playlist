import {
  meterUnits,
  BEAT_UNITS_PER_QUARTER,
  beatOfUnits,
  beatUnits,
  isSnapTo,
  snapSample,
  snapsInTicks,
  snapTick,
  snapTickLine,
  type MeterChange,
  type SampleSnapGrid,
  type SnapTo,
  type TickSnapGrid,
} from '@waveform-playlist/core';
import { unitsPerPixel, type BeatView } from '../utils/beat-view';

/** What the snap of a drag reads from the editor. */
export interface SnapHost extends BeatView {
  readonly snapTo: SnapTo;
  readonly scaleMode: 'temporal' | 'beats';
  readonly effectiveSampleRate: number;
  /** The time ruler's zoom, for `'smart'` in time mode. */
  readonly samplesPerPixel: number;
  readonly _meters: readonly MeterChange[];
}

/** True when the editor's snap value snaps: a `SnapTo` other than `'off'`. */
export function isSnapping(host: SnapHost): boolean {
  return isSnapTo(host.snapTo) && host.snapTo !== 'off';
}

/** Where a view that spaces time evenly has its beats: the nearest line is the nearest in time. */
function timeAxis(host: SnapHost): TickSnapGrid['axis'] {
  const tempo = host._songTempo();
  return {
    pixelAt: (units) => tempo.beatToSeconds(beatOfUnits(units)),
    tickAt: (seconds) => tempo.secondsToBeat(seconds) * BEAT_UNITS_PER_QUARTER,
  };
}

/** The musical grid, in units of the beat grid. */
function beatGrid(host: SnapHost): TickSnapGrid {
  return {
    meterEntries: meterUnits(host._meters),
    ppqn: BEAT_UNITS_PER_QUARTER,
    ticksPerPixel: unitsPerPixel(host),
    ...(host.scaleMode === 'beats' ? {} : { axis: timeAxis(host) }),
  };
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
 * beats (from `beat` when the caller holds it, else converted), or, for a time
 * value and `'smart'` in time mode, in samples, never through beats. Unchanged
 * when the editor does not snap.
 */
export function snapSecondsAt(host: SnapHost, seconds: number, beat?: number): number {
  if (!isSnapping(host)) return seconds;
  if (snapsInTicks(host.snapTo, host.scaleMode)) {
    const tempo = host._songTempo();
    const at = beatUnits(beat ?? tempo.secondsToBeat(seconds));
    const line = snapTickLine(at, host.snapTo, beatGrid(host));
    // No grid: the time itself, not a round trip through the tempo.
    return line === null ? seconds : tempo.beatToSeconds(beatOfUnits(line));
  }
  const rate = host.effectiveSampleRate;
  return snapSample(seconds * rate, host.snapTo, sampleGrid(host)) / rate;
}

/**
 * The snap of a beat, or undefined where the editor snaps in time: the snapped
 * time says the beat then (core's `AnnotationEdgeDragMove.snap`).
 */
export function beatSnapOf(host: SnapHost): ((beat: number) => number) | undefined {
  if (!snapsInTicks(host.snapTo, host.scaleMode)) return undefined;
  return (beat) => beatOfUnits(snapTick(beatUnits(beat), host.snapTo, beatGrid(host)));
}
